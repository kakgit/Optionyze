import crypto from "node:crypto";
import dns from "node:dns";

// Shark whitelists the exact source IP. This host has both IPv4 and IPv6 egress,
// and Node's default DNS order can pick either one, causing intermittent 4009
// "IP address not whitelisted" rejections against an IPv4-only whitelist.
dns.setDefaultResultOrder("ipv4first");

const gSharkFuturesBaseUrl = "https://api.sharkexchange.in";
const gDefaultReadTimeoutMs = 12000;
const gDefaultWriteTimeoutMs = 15000;

// Rate limits from https://docs.sharkexchange.in/:
// - place-order: 20 requests / 1 second
// - delete-order: 30 requests / 1 minute
// - all other endpoints: 60 requests / 1 minute
const gRateLimits = {
    placeOrder: { windowMs: 1000, maxInWindow: 18, minSpacingMs: 70 },
    deleteOrder: { windowMs: 60000, maxInWindow: 25, minSpacingMs: 250 },
    other: { windowMs: 60000, maxInWindow: 52, minSpacingMs: 220 }
};

interface RateBucket {
    windowMs: number;
    maxInWindow: number;
    minSpacingMs: number;
    timestamps: number[];
    lastScheduledMs: number;
}

const gRateBucketsByKey = new Map<string, Map<string, RateBucket>>();
const gRateQueueLocks = new Map<string, Promise<unknown>>();

const gContractCache = new Map<string, { expiresAtMs: number; contracts: SharkExchangeContract[] }>();

export type SharkOrderSide = "BUY" | "SELL";
export type SharkOrderType = "LIMIT" | "MARKET" | "STOP_MARKET" | "STOP_LIMIT";
export type SharkPlaceType = "ORDER_FORM" | "POSITION";

export interface SharkFuturesCredentials {
    apiKey: string;
    apiSecret: string;
}

export interface SharkClientOptions {
    baseUrl?: string;
    readTimeoutMs?: number;
    writeTimeoutMs?: number;
}

export interface SharkPlaceOrderInput {
    symbol?: string;
    side: SharkOrderSide | string;
    type: SharkOrderType | string;
    quantity: number;
    price?: number;
    stopPrice?: number;
    reduceOnly?: boolean;
    marginAsset?: string;
    placeType?: SharkPlaceType | string;
    positionId?: string;
    refId?: string;
    takeProfitPrice?: number;
    stopLossPrice?: number;
    includePriceOnStopMarket?: boolean;
}

export interface SharkEditOrderInput {
    clientOrderId: string;
    price?: number;
    stopPrice?: number;
    quantity?: number;
}

export interface SharkOrderIds {
    clientOrderId: string;
    refId: string;
    linkId: string;
    orderId: string;
    reconciled: boolean;
    raw: Record<string, unknown>;
}

export interface SharkFuturesWalletSummary {
    marginAsset: string;
    walletBalance: string;
    marginBalance: string;
    withdrawableBalance: string;
    lockedBalance: string;
    unrealisedPnlCross: string;
    unrealisedPnlIsolated: string;
    raw: Record<string, unknown>;
}

export interface SharkContractFilters {
    symbol: string;
    pricePrecision: number;
    quantityPrecision: number;
    tickSize: number;
    qtyStep: number;
    minQtyLimit: number;
    maxQtyLimit: number;
    minQtyMarket: number;
    maxQtyMarket: number;
    minNotional: number;
    makerFeePercent: number;
    takerFeePercent: number;
    makerFeeRate: number;
    takerFeeRate: number;
    limitPriceVarAllowed: number;
    maxLeverage: number;
}

export interface SharkOrderSizeValidation {
    ok: boolean;
    reason: string;
    quantityBtc: number;
    lots: number;
    notionalUsdt: number;
    minLotsByNotional: number;
    minLotsByQty: number;
    requiredMinLots: number;
}

interface SharkExchangeContract {
    name?: string;
    symbol?: string;
    contractName?: string;
    pricePrecision?: string | number;
    quantityPrecision?: string | number;
    makerFee?: string | number;
    takerFee?: string | number;
    maxLeverage?: string | number;
    limitPriceVarAllowed?: string | number;
    filters?: Array<Record<string, unknown>>;
    [key: string]: unknown;
}

const gErrorCodeHints: Record<string, string> = {
    "2303": "Contract pair not found",
    "2304": "Leverage value out of range",
    "2305": "Leverage cannot be updated with open position",
    "2306": "Leverage cannot be updated with open orders",
    "2310": "Contract pair not found (margin preference)",
    "2312": "Margin mode cannot be updated with open orders",
    "2313": "Margin mode cannot be updated with an open position",
    "2314": "Cross margin is not enabled",
    "2502": "No position exists with provided position id",
    "3000": "Incorrect device type in header values",
    "3001": "Symbol is missing",
    "3003": "Invalid leverage (or order type not supported for edit)",
    "3004": "Invalid order side",
    "3005": "Order price not present (or edit quantity missing)",
    "3006": "Quantity precision too fine",
    "3007": "Price precision too fine",
    "3008": "Limit price required",
    "3009": "Price outside allowed limit/stop band",
    "3010": "Order quantity out of range (minQty or 115 USDT min notional)",
    "3011": "TP/SL would activate instantly",
    "3012": "Margin asset not supported for this contract",
    "3013": "Already an open order on this contract pair",
    "3014": "Already an open position on this contract pair",
    "3015": "TP/SL orders cannot be placed while reducing position",
    "3016": "Unable to calculate base margin",
    "3017": "Unable to calculate margin in margin asset",
    "3018": "Insufficient margin",
    "3019": "refId already exists",
    "3020": "API request rate limit exceeded (place-order) / future wallet update failed (edit-order)",
    "3021": "Order type not supported",
    "3022": "Order execution error (outcome unknown - reconcile by refId)",
    "3023": "Order cancellation error",
    "3025": "Edit quantity out of range",
    "3028": "TP/SL price out of range on edit",
    "3029": "Order placement failed (HTTP 500 - outcome unknown, reconcile by refId)",
    "3030": "Failed to fetch open orders",
    "3032": "Failed to delete order",
    "3033": "Failed to fetch order history",
    "3043": "Failed to fetch order",
    "3060": "Order not found or unable to edit",
    "3061": "Quantity is not a valid edit parameter for a waiting order",
    "3062": "Price is not a valid edit parameter for STOP_MARKET",
    "3063": "Stop price is not a valid edit parameter for LIMIT",
    "3064": "At least one of price or quantity is required to edit LIMIT",
    "3065": "Edit quantity is less than already executed quantity",
    "3066": "Another edit request is already ongoing"
};

export class SharkFuturesApiError extends Error {
    httpStatus: number;
    code: string;
    sharkMessage: string;
    method: string;
    path: string;
    isNetworkError: boolean;
    isTimeout: boolean;
    isRateLimited: boolean;
    isDuplicateRefId: boolean;
    outcomeUnknown: boolean;
    rawBody: unknown;

    constructor(pArgs: {
        message: string;
        httpStatus: number;
        code?: string;
        sharkMessage?: string;
        method: string;
        path: string;
        isNetworkError?: boolean;
        isTimeout?: boolean;
        rawBody?: unknown;
        isPlaceOrder?: boolean;
    }) {
        super(pArgs.message);
        this.name = "SharkFuturesApiError";
        this.httpStatus = pArgs.httpStatus;
        this.code = String(pArgs.code || "").trim();
        this.sharkMessage = String(pArgs.sharkMessage || "").trim();
        this.method = pArgs.method;
        this.path = pArgs.path;
        this.isNetworkError = Boolean(pArgs.isNetworkError);
        this.isTimeout = Boolean(pArgs.isTimeout);
        this.isRateLimited = pArgs.httpStatus === 429 || (this.code === "3020" && Boolean(pArgs.isPlaceOrder));
        // Live Shark returns HTTP 400 "Ref id already exists" without numeric code 3019.
        this.isDuplicateRefId = this.code === "3019"
            || /ref[\s_-]*id\s+already\s+exists/i.test(`${this.message} ${this.sharkMessage}`);
        // Never blind-retry a MARKET/LIMIT entry when the exchange may already have accepted it.
        this.outcomeUnknown = Boolean(pArgs.isPlaceOrder) && (
            this.isNetworkError
            || this.httpStatus >= 500
            || this.code === "3029"
            || this.code === "3022"
        );
        this.rawBody = pArgs.rawBody;
    }
}

function sleep(pMs: number): Promise<void> {
    return new Promise((pResolve) => setTimeout(pResolve, pMs));
}

function asRecord(pValue: unknown): Record<string, unknown> | null {
    return pValue && typeof pValue === "object" && !Array.isArray(pValue)
        ? pValue as Record<string, unknown>
        : null;
}

function unwrapData(pBody: unknown): unknown {
    const objBody = asRecord(pBody);
    if (objBody && objBody.data !== undefined && objBody.data !== null) {
        return objBody.data;
    }
    return pBody;
}

function extractOrderList(pBody: unknown): Record<string, unknown>[] {
    const vUnwrapped = unwrapData(pBody);
    if (Array.isArray(vUnwrapped)) {
        return vUnwrapped.map(asRecord).filter((pRow): pRow is Record<string, unknown> => Boolean(pRow));
    }
    const objUnwrapped = asRecord(vUnwrapped);
    if (objUnwrapped) {
        for (const vKey of ["orders", "data", "items", "list", "results", "content"]) {
            if (Array.isArray(objUnwrapped[vKey])) {
                return (objUnwrapped[vKey] as unknown[])
                    .map(asRecord)
                    .filter((pRow): pRow is Record<string, unknown> => Boolean(pRow));
            }
        }
        if (objUnwrapped.clientOrderId || objUnwrapped.positionId) {
            return [objUnwrapped];
        }
    }
    return [];
}

function extractSingleObject(pBody: unknown): Record<string, unknown> | null {
    const objList = extractOrderList(pBody);
    if (objList.length === 1 && !Array.isArray(unwrapData(pBody))) {
        return objList[0];
    }
    const vUnwrapped = unwrapData(pBody);
    if (Array.isArray(vUnwrapped)) {
        const objFirst = asRecord(vUnwrapped[0]);
        return objFirst || null;
    }
    return asRecord(vUnwrapped);
}

function parseSharkErrorPayload(pBody: unknown, pRawText: string): { code: string; message: string } {
    const objBody = asRecord(pBody);
    let vCode = "";
    let vMessage = "";

    if (objBody) {
        const objNestedError = asRecord(objBody.error);
        vCode = String(objBody.code ?? objBody.errorCode ?? objBody.error_code ?? objNestedError?.code ?? "").trim();
        const vRawMsg = objBody.message ?? objBody.msg ?? objBody.errorMessage ?? objBody.detail ?? objNestedError?.message ?? objBody.error;
        if (typeof vRawMsg === "string") {
            vMessage = vRawMsg.trim();
        }
        else if (vRawMsg !== undefined && vRawMsg !== null) {
            vMessage = JSON.stringify(vRawMsg);
        }
        if (!vMessage && vCode) {
            vMessage = `Shark error code ${vCode}`;
        }
        const vDetails = typeof objBody.details === "string" ? objBody.details.trim() : "";
        if (vDetails && !vMessage.toLowerCase().includes(vDetails.toLowerCase())) {
            vMessage = `${vMessage ? `${vMessage} ` : ""}(${vDetails})`;
        }
    }
    else if (typeof pBody === "string" && pBody.trim()) {
        vMessage = pBody.trim().slice(0, 300);
    }

    if (!vMessage && pRawText) {
        vMessage = pRawText.slice(0, 300);
    }

    const vCodeNum = Number(vCode);
    if (!vMessage && Number.isFinite(vCodeNum)) {
        vCode = String(vCodeNum);
    }

    return { code: vCode, message: vMessage };
}

function looksLikeErrorBody(pHttpOk: boolean, pBody: unknown): boolean {
    if (!pHttpOk) {
        return true;
    }
    const objBody = asRecord(pBody);
    if (!objBody) {
        return false;
    }
    if (objBody.success === false || objBody.status === false) {
        return true;
    }
    if (objBody.clientOrderId || objBody.walletBalance !== undefined || objBody.data !== undefined) {
        return false;
    }
    if ((objBody.code !== undefined || objBody.errorCode !== undefined) && (objBody.message !== undefined || objBody.error !== undefined)) {
        return true;
    }
    return false;
}

function buildSignedQueryString(pParams: Record<string, unknown>): string {
    const objSearch = new URLSearchParams();
    for (const [vKey, vValue] of Object.entries(pParams || {})) {
        if (vValue === undefined || vValue === null || vValue === "") {
            continue;
        }
        objSearch.append(vKey, String(vValue));
    }
    objSearch.append("timestamp", String(Date.now()));
    return objSearch.toString();
}

function signHmacHex(pSecret: string, pPayload: string): string {
    return crypto.createHmac("sha256", pSecret).update(pPayload, "utf8").digest("hex");
}

function cleanDecimalNumber(pValue: number, pMaxDecimals = 8): number {
    return Number(pValue.toFixed(pMaxDecimals));
}

function getDecimalsFromStep(pStep: number): number {
    if (!Number.isFinite(pStep) || pStep <= 0) {
        return 8;
    }
    for (let vDecimals = 0; vDecimals <= 10; vDecimals += 1) {
        const vScaled = pStep * Math.pow(10, vDecimals);
        if (Math.abs(vScaled - Math.round(vScaled)) < 1e-8) {
            return vDecimals;
        }
    }
    return 8;
}

export function roundPriceToTick(pPrice: number, pTickSize: number, pMode: "nearest" | "up" | "down" = "nearest"): number {
    const vTick = Number(pTickSize);
    if (!Number.isFinite(vTick) || vTick <= 0) {
        return cleanDecimalNumber(pPrice, 8);
    }
    const vScaled = pPrice / vTick;
    const vUnits = pMode === "down"
        ? Math.floor(vScaled + 1e-9)
        : pMode === "up"
            ? Math.ceil(vScaled - 1e-9)
            : Math.round(vScaled);
    return Number((vUnits * vTick).toFixed(getDecimalsFromStep(vTick)));
}

export function roundQuantityToStep(pQuantity: number, pQtyStep: number, pMode: "down" | "up" | "nearest" = "down"): number {
    const vStep = Number(pQtyStep);
    if (!Number.isFinite(vStep) || vStep <= 0) {
        return cleanDecimalNumber(pQuantity, 8);
    }
    const vScaled = pQuantity / vStep;
    const vUnits = pMode === "up"
        ? Math.ceil(vScaled - 1e-9)
        : pMode === "nearest"
            ? Math.round(vScaled)
            : Math.floor(vScaled + 1e-9);
    return Number((vUnits * vStep).toFixed(getDecimalsFromStep(vStep)));
}

export function validateSharkOrderSize(pArgs: {
    quantityBtc: number;
    referencePrice: number;
    minQty: number;
    minNotional: number;
    qtyStep: number;
}): SharkOrderSizeValidation {
    const vQtyStep = pArgs.qtyStep > 0 ? pArgs.qtyStep : 0.001;
    const vMinQty = Math.max(pArgs.minQty || 0, vQtyStep);
    const vMinNotional = Math.max(0, pArgs.minNotional || 0);
    const vRefPrice = pArgs.referencePrice > 0 ? pArgs.referencePrice : 0;
    const vQuantity = roundQuantityToStep(Number(pArgs.quantityBtc), vQtyStep, "down");
    const vLots = vQtyStep > 0 ? Math.round(vQuantity / vQtyStep) : 0;
    const vNotional = Number((vQuantity * vRefPrice).toFixed(2));

    const vMinLotsByQty = vQtyStep > 0 ? Math.ceil((vMinQty - 1e-12) / vQtyStep) : 1;
    const vMinLotsByNotional = vRefPrice > 0 && vMinNotional > 0
        ? Math.ceil((vMinNotional - 1e-9) / (vRefPrice * vQtyStep))
        : vMinLotsByQty;
    const vRequiredMinLots = Math.max(vMinLotsByQty, vMinLotsByNotional, 1);

    if (!Number.isFinite(vQuantity) || vQuantity <= 0) {
        return { ok: false, reason: "Quantity must be greater than 0.", quantityBtc: vQuantity, lots: vLots, notionalUsdt: vNotional, minLotsByNotional: vMinLotsByNotional, minLotsByQty: vMinLotsByQty, requiredMinLots: vRequiredMinLots };
    }
    if (vQuantity < vMinQty - 1e-12) {
        return {
            ok: false,
            reason: `Quantity ${vQuantity} is below Shark minQty ${vMinQty} (minimum ${vRequiredMinLots} lots = ${Number((vRequiredMinLots * vQtyStep).toFixed(8))} BTC).`,
            quantityBtc: vQuantity,
            lots: vLots,
            notionalUsdt: vNotional,
            minLotsByNotional: vMinLotsByNotional,
            minLotsByQty: vMinLotsByQty,
            requiredMinLots: vRequiredMinLots
        };
    }
    if (vRefPrice <= 0) {
        return { ok: false, reason: "Reference price is required to validate minimum notional.", quantityBtc: vQuantity, lots: vLots, notionalUsdt: 0, minLotsByNotional: vMinLotsByNotional, minLotsByQty: vMinLotsByQty, requiredMinLots: vRequiredMinLots };
    }
    if (vNotional < vMinNotional - 1e-9) {
        return {
            ok: false,
            reason: `Order notional ${vNotional} USDT is below Shark MIN_NOTIONAL ${vMinNotional} USDT at price ${vRefPrice} (minimum ${vRequiredMinLots} lots).`,
            quantityBtc: vQuantity,
            lots: vLots,
            notionalUsdt: vNotional,
            minLotsByNotional: vMinLotsByNotional,
            minLotsByQty: vMinLotsByQty,
            requiredMinLots: vRequiredMinLots
        };
    }

    return { ok: true, reason: "OK", quantityBtc: vQuantity, lots: vLots, notionalUsdt: vNotional, minLotsByNotional: vMinLotsByNotional, minLotsByQty: vMinLotsByQty, requiredMinLots: vRequiredMinLots };
}

function maskApiKey(pApiKey: string): string {
    const vKey = String(pApiKey || "").trim();
    if (!vKey) { return ""; }
    if (vKey.length <= 8) { return `${vKey.slice(0, 2)}***`; }
    return `${vKey.slice(0, 4)}...${vKey.slice(-4)}`;
}

export { maskApiKey as maskSharkApiKey };

async function withRateBucketLock<T>(pKey: string, pWork: () => Promise<T>): Promise<T> {
    const vPrev = gRateQueueLocks.get(pKey) || Promise.resolve();
    const vRun = vPrev.catch(() => undefined).then(pWork);
    gRateQueueLocks.set(pKey, vRun.then(() => undefined, () => undefined));
    return vRun;
}

function getRateBucket(pApiKey: string, pBucketName: "placeOrder" | "deleteOrder" | "other"): { bucket: RateBucket; lockKey: string } {
    let objBuckets = gRateBucketsByKey.get(pApiKey);
    if (!objBuckets) {
        objBuckets = new Map<string, RateBucket>();
        gRateBucketsByKey.set(pApiKey, objBuckets);
    }
    let objBucket = objBuckets.get(pBucketName);
    if (!objBucket) {
        objBucket = { ...gRateLimits[pBucketName], timestamps: [], lastScheduledMs: 0 };
        objBuckets.set(pBucketName, objBucket);
    }
    return { bucket: objBucket, lockKey: `${pApiKey}:${pBucketName}` };
}

async function acquireRateSlot(pApiKey: string, pBucketName: "placeOrder" | "deleteOrder" | "other"): Promise<void> {
    const { bucket, lockKey } = getRateBucket(pApiKey, pBucketName);
    const vSlotMs = await withRateBucketLock(lockKey, async () => {
        const vNow = Date.now();
        bucket.timestamps = bucket.timestamps.filter((vTs) => vTs > vNow - bucket.windowMs);
        let vCandidate = Math.max(vNow, bucket.lastScheduledMs + bucket.minSpacingMs);
        while (bucket.timestamps.filter((vTs) => vTs > vCandidate - bucket.windowMs).length >= bucket.maxInWindow) {
            const vActive = bucket.timestamps.filter((vTs) => vTs > vCandidate - bucket.windowMs).sort((a, b) => a - b);
            vCandidate = (vActive[0] || vNow) + bucket.windowMs + 10;
        }
        bucket.timestamps.push(vCandidate);
        bucket.lastScheduledMs = vCandidate;
        return vCandidate;
    });
    const vWaitMs = vSlotMs - Date.now();
    if (vWaitMs > 0) {
        await sleep(vWaitMs);
    }
}

// Device-type handling variants for place-order. Shark documents deviceType in
// the JSON body while error 3000 mentions device type in header values; we try
// the documented body form first and fall back only on explicit code 3000
// (which is rejected before order placement, so retrying it is safe).
type DeviceVariant = "body-fields" | "plain-body" | "body-fields-and-device-header" | "device-type-header-only" | "deviceType-header-only";
let gWorkingDeviceVariant: DeviceVariant = "body-fields";

function generateRefId(): string {
    return `opt${Date.now().toString(36)}${crypto.randomBytes(5).toString("hex")}`;
}

function matchesSymbol(pRow: Record<string, unknown>, pSymbol: string): boolean {
    if (!pSymbol) { return true; }
    const vRowSymbol = String(pRow.symbol ?? pRow.contractPair ?? "").trim().toUpperCase();
    return vRowSymbol ? vRowSymbol === pSymbol : true;
}

function buildPlaceBody(pInput: SharkPlaceOrderInput, pVariant: DeviceVariant): Record<string, unknown> {
    const vSymbol = String(pInput.symbol || "BTCUSDT").trim().toUpperCase();
    const vSide = String(pInput.side || "").trim().toUpperCase();
    const vType = String(pInput.type || "").trim().toUpperCase() as SharkOrderType;
    const vPlaceType = String(pInput.placeType || "ORDER_FORM").trim().toUpperCase() as SharkPlaceType;
    const vMarginAsset = String(pInput.marginAsset || "USDT").trim().toUpperCase();
    const vQuantity = cleanDecimalNumber(Number(pInput.quantity));

    if (!["BUY", "SELL"].includes(vSide)) {
        throw new Error(`Invalid Shark order side: ${pInput.side}`);
    }
    if (!["LIMIT", "MARKET", "STOP_MARKET", "STOP_LIMIT"].includes(vType)) {
        throw new Error(`Invalid Shark order type: ${pInput.type}`);
    }
    if (!Number.isFinite(vQuantity) || vQuantity <= 0) {
        throw new Error(`Invalid Shark order quantity: ${pInput.quantity}`);
    }
    if (!["ORDER_FORM", "POSITION"].includes(vPlaceType)) {
        throw new Error(`Invalid Shark placeType: ${pInput.placeType}`);
    }

    const objBody: Record<string, unknown> = {
        timestamp: String(Date.now()),
        placeType: vPlaceType,
        quantity: vQuantity,
        side: vSide,
        symbol: vSymbol,
        reduceOnly: Boolean(pInput.reduceOnly),
        marginAsset: vMarginAsset,
        type: vType
    };

    if (vType === "LIMIT" || vType === "STOP_LIMIT" || (vType === "STOP_MARKET" && pInput.includePriceOnStopMarket)) {
        const vPrice = Number(pInput.price);
        if (!Number.isFinite(vPrice) || vPrice <= 0) {
            throw new Error(`Price is required and must be > 0 for ${vType} orders.`);
        }
        objBody.price = cleanDecimalNumber(vPrice);
    }
    if (vType === "STOP_MARKET" || vType === "STOP_LIMIT") {
        const vStopPrice = Number(pInput.stopPrice);
        if (!Number.isFinite(vStopPrice) || vStopPrice <= 0) {
            throw new Error(`stopPrice is required and must be > 0 for ${vType} orders.`);
        }
        objBody.stopPrice = cleanDecimalNumber(vStopPrice);
    }

    const vPositionId = String(pInput.positionId || "").trim();
    if (vPlaceType === "POSITION" && !vPositionId) {
        throw new Error("positionId is required when placeType is POSITION.");
    }
    if (vPositionId) {
        objBody.positionId = vPositionId;
    }

    const vRefId = String(pInput.refId || "").trim();
    if (vRefId) {
        objBody.refId = vRefId;
    }
    if (pInput.takeProfitPrice !== undefined && Number.isFinite(Number(pInput.takeProfitPrice)) && Number(pInput.takeProfitPrice) > 0) {
        objBody.takeProfitPrice = cleanDecimalNumber(Number(pInput.takeProfitPrice));
    }
    if (pInput.stopLossPrice !== undefined && Number.isFinite(Number(pInput.stopLossPrice)) && Number(pInput.stopLossPrice) > 0) {
        objBody.stopLossPrice = cleanDecimalNumber(Number(pInput.stopLossPrice));
    }

    if (pVariant === "body-fields" || pVariant === "body-fields-and-device-header") {
        objBody.deviceType = "WEB";
        objBody.userCategory = "EXTERNAL";
    }

    return objBody;
}

function getDeviceVariantOrder(): DeviceVariant[] {
    const arrRest: DeviceVariant[] = [
        "body-fields",
        "plain-body",
        "body-fields-and-device-header",
        "device-type-header-only",
        "deviceType-header-only"
    ];
    return [gWorkingDeviceVariant, ...arrRest.filter((vItem) => vItem !== gWorkingDeviceVariant)];
}

function extractOrderIds(pBody: unknown): SharkOrderIds {
    const objRaw = (asRecord(unwrapData(pBody)) || asRecord(pBody) || {});
    const objNestedOrder = asRecord(objRaw.order) || asRecord(objRaw.data) || {};
    return {
        clientOrderId: String(objRaw.clientOrderId ?? objNestedOrder.clientOrderId ?? "").trim(),
        refId: String(objRaw.refId ?? objNestedOrder.refId ?? "").trim(),
        linkId: String(objRaw.linkId ?? objNestedOrder.linkId ?? "").trim(),
        orderId: String(objRaw.orderId ?? objRaw.id ?? objNestedOrder.orderId ?? objNestedOrder.id ?? "").trim(),
        reconciled: false,
        raw: asRecord(pBody) || {}
    };
}

function orderIdsFromOrderRecord(pOrder: Record<string, unknown>, pFallbackRefId: string): SharkOrderIds {
    return {
        clientOrderId: String(pOrder.clientOrderId || "").trim(),
        refId: String(pOrder.refId || pFallbackRefId).trim(),
        linkId: String(pOrder.linkId || "").trim(),
        orderId: String(pOrder.orderId || pOrder.id || "").trim(),
        reconciled: true,
        raw: pOrder
    };
}

async function fetchPublicExchangeContracts(pBaseUrl: string): Promise<SharkExchangeContract[]> {
    const vCached = gContractCache.get(pBaseUrl);
    if (vCached && vCached.expiresAtMs > Date.now()) {
        return vCached.contracts;
    }
    const objResponse = await fetch(`${pBaseUrl}/v1/exchange/exchangeInfo`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12000)
    });
    if (!objResponse.ok) {
        throw new Error(`Shark exchangeInfo failed (HTTP ${objResponse.status}).`);
    }
    const objJson = await objResponse.json() as Record<string, unknown>;
    const arrContracts = Array.isArray(objJson.contracts)
        ? objJson.contracts as SharkExchangeContract[]
        : Array.isArray(asRecord(objJson.data)?.contracts)
            ? asRecord(objJson.data)?.contracts as SharkExchangeContract[]
            : [];
    if (arrContracts.length) {
        gContractCache.set(pBaseUrl, { expiresAtMs: Date.now() + 60000, contracts: arrContracts });
    }
    return arrContracts;
}

export async function getSharkContractFilters(pSymbol = "BTCUSDT", pBaseUrl = gSharkFuturesBaseUrl): Promise<SharkContractFilters> {
    const vSymbol = String(pSymbol || "BTCUSDT").trim().toUpperCase();
    const arrContracts = await fetchPublicExchangeContracts(pBaseUrl);
    const objContract = arrContracts.find((c) => String(c.name || c.symbol || "").toUpperCase() === vSymbol);
    if (!objContract) {
        throw new Error(`Contract ${vSymbol} not found in Shark exchangeInfo.`);
    }

    const vPricePrecision = Number(objContract.pricePrecision);
    const vQuantityPrecision = Number(objContract.quantityPrecision);
    const vPriceDecimals = Number.isFinite(vPricePrecision) && vPricePrecision >= 0 ? Math.floor(vPricePrecision) : 1;
    const vQtyDecimals = Number.isFinite(vQuantityPrecision) && vQuantityPrecision >= 0 ? Math.floor(vQuantityPrecision) : 3;

    const arrFilters = Array.isArray(objContract.filters) ? objContract.filters : [];
    const objLimitQty = arrFilters.find((f) => String(f.filterType || "") === "LIMIT_QTY_SIZE") || {};
    const objMarketQty = arrFilters.find((f) => String(f.filterType || "") === "MARKET_QTY_SIZE") || objLimitQty;
    const objMinNotional = arrFilters.find((f) => String(f.filterType || "") === "MIN_NOTIONAL") || {};

    const vMakerFeePercent = Number(objContract.makerFee || 0);
    const vTakerFeePercent = Number(objContract.takerFee || 0);

    return {
        symbol: vSymbol,
        pricePrecision: vPriceDecimals,
        quantityPrecision: vQtyDecimals,
        tickSize: Number(Math.pow(10, -vPriceDecimals).toFixed(vPriceDecimals)),
        qtyStep: Number(Math.pow(10, -vQtyDecimals).toFixed(vQtyDecimals)),
        minQtyLimit: Number(objLimitQty.minQty || objMarketQty.minQty || Math.pow(10, -vQtyDecimals)),
        maxQtyLimit: Number(objLimitQty.maxQty || 0),
        minQtyMarket: Number(objMarketQty.minQty || objLimitQty.minQty || Math.pow(10, -vQtyDecimals)),
        maxQtyMarket: Number(objMarketQty.maxQty || 0),
        minNotional: Number(objMinNotional.notional ?? objMinNotional.minNotional ?? 0),
        makerFeePercent: Number.isFinite(vMakerFeePercent) ? vMakerFeePercent : 0,
        takerFeePercent: Number.isFinite(vTakerFeePercent) ? vTakerFeePercent : 0,
        makerFeeRate: Number.isFinite(vMakerFeePercent) ? vMakerFeePercent / 100 : 0,
        takerFeeRate: Number.isFinite(vTakerFeePercent) ? vTakerFeePercent / 100 : 0,
        limitPriceVarAllowed: Number(objContract.limitPriceVarAllowed || 0.15),
        maxLeverage: Number(objContract.maxLeverage || 0)
    };
}

export class SharkFuturesClient {
    private readonly apiKey: string;
    private readonly apiSecret: string;
    private readonly baseUrl: string;
    private readonly readTimeoutMs: number;
    private readonly writeTimeoutMs: number;

    constructor(pCredentials: SharkFuturesCredentials, pOptions: SharkClientOptions = {}) {
        this.apiKey = String(pCredentials?.apiKey || "").trim();
        this.apiSecret = String(pCredentials?.apiSecret || "").trim();
        if (!this.apiKey || !this.apiSecret) {
            throw new Error("Shark API key and API secret are required.");
        }
        this.baseUrl = String(pOptions.baseUrl || process.env.SHARK_TRADING_API_BASE || gSharkFuturesBaseUrl).replace(/\/$/, "");
        this.readTimeoutMs = pOptions.readTimeoutMs || gDefaultReadTimeoutMs;
        this.writeTimeoutMs = pOptions.writeTimeoutMs || gDefaultWriteTimeoutMs;
    }

    private async request<T = unknown>(
        pMethod: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
        pPath: string,
        pOptions: {
            query?: Record<string, unknown>;
            body?: Record<string, unknown>;
            extraHeaders?: Record<string, string>;
            timeoutMs?: number;
        } = {}
    ): Promise<T> {
        const vBucket: "placeOrder" | "deleteOrder" | "other" = pPath === "/v1/order/place-order"
            ? "placeOrder"
            : pPath === "/v1/order/delete-order"
                ? "deleteOrder"
                : "other";
        await acquireRateSlot(this.apiKey, vBucket);

        const vMethod = pMethod.toUpperCase();
        const vIsBodyMethod = vMethod === "POST" || vMethod === "PATCH" || vMethod === "PUT" || vMethod === "DELETE";
        let vUrl = `${this.baseUrl}${pPath}`;
        let vBodyText: string | undefined;
        let vSignatureData = "";

        if (vIsBodyMethod) {
            const objBody: Record<string, unknown> = { ...(pOptions.body || {}) };
            if (objBody.timestamp === undefined) {
                objBody.timestamp = String(Date.now());
            }
            vBodyText = JSON.stringify(objBody);
            vSignatureData = vBodyText;
        }
        else {
            const vQueryString = buildSignedQueryString(pOptions.query || {});
            vUrl = `${vUrl}?${vQueryString}`;
            vSignatureData = vQueryString;
        }

        const vSignature = signHmacHex(this.apiSecret, vSignatureData);
        const vTimeoutMs = pOptions.timeoutMs || (vMethod === "GET" ? this.readTimeoutMs : this.writeTimeoutMs);

        let objResponse: Response;
        try {
            objResponse = await fetch(vUrl, {
                method: vMethod,
                headers: {
                    Accept: "application/json",
                    ...(vBodyText !== undefined ? { "Content-Type": "application/json" } : {}),
                    "api-key": this.apiKey,
                    "signature": vSignature,
                    ...(pOptions.extraHeaders || {})
                },
                ...(vBodyText !== undefined ? { body: vBodyText } : {}),
                signal: AbortSignal.timeout(vTimeoutMs)
            });
        }
        catch (objError) {
            const bTimeout = objError instanceof Error && (objError.name === "TimeoutError" || objError.name === "AbortError");
            const vMsg = objError instanceof Error ? objError.message : "Network error";
            throw new SharkFuturesApiError({
                message: `Shark ${vMethod} ${pPath} network/timeout error: ${vMsg}${vMethod !== "GET" ? " — order outcome unknown; reconcile by refId/open-orders before retrying." : ""}`,
                httpStatus: 0,
                method: vMethod,
                path: pPath,
                isNetworkError: true,
                isTimeout: bTimeout,
                isPlaceOrder: pPath === "/v1/order/place-order"
            });
        }

        const vRawText = await objResponse.text().catch(() => "");
        let objParsed: unknown = null;
        try {
            objParsed = vRawText ? JSON.parse(vRawText) : {};
        }
        catch (_objParseError) {
            objParsed = vRawText;
        }

        if (looksLikeErrorBody(objResponse.ok, objParsed)) {
            const objErr = parseSharkErrorPayload(objParsed, vRawText);
            const vHint = objErr.code && gErrorCodeHints[objErr.code] ? ` (${gErrorCodeHints[objErr.code]})` : "";
            const vBaseMsg = `Shark ${vMethod} ${pPath} failed [HTTP ${objResponse.status}${objErr.code ? `, code ${objErr.code}` : ""}]: ${objErr.message || "Request rejected"}${vHint}`;
            throw new SharkFuturesApiError({
                message: vBaseMsg,
                httpStatus: objResponse.status,
                code: objErr.code,
                sharkMessage: objErr.message,
                method: vMethod,
                path: pPath,
                rawBody: objParsed,
                isPlaceOrder: pPath === "/v1/order/place-order"
            });
        }

        return objParsed as T;
    }

    async getFuturesWalletDetails(pMarginAsset = ""): Promise<SharkFuturesWalletSummary> {
        const vAsset = String(pMarginAsset || "").trim().toUpperCase();
        // Omit marginAsset when unspecified: Shark returns the account's default
        // futures wallet and its marginAsset (e.g. INR-only accounts have no USDT wallet).
        const vBody = await this.request("GET", "/v1/wallet/futures-wallet/details", {
            query: vAsset ? { marginAsset: vAsset } : {}
        });
        const objData = asRecord(unwrapData(vBody)) || {};
        const str = (pVal: unknown): string => (pVal === undefined || pVal === null ? "0" : String(pVal));
        return {
            marginAsset: String(objData.marginAsset || vAsset || "USDT"),
            walletBalance: str(objData.walletBalance ?? objData.balance ?? objData.inrBalance),
            marginBalance: str(objData.marginBalance),
            withdrawableBalance: str(objData.withdrawableBalance),
            lockedBalance: str(objData.lockedBalance),
            unrealisedPnlCross: str(objData.unrealisedPnlCross),
            unrealisedPnlIsolated: str(objData.unrealisedPnlIsolated),
            raw: asRecord(vBody) || {}
        };
    }

    async getOpenOrders(pSymbol = "BTCUSDT"): Promise<Record<string, unknown>[]> {
        const vSymbol = String(pSymbol || "").trim().toUpperCase();
        const vBody = await this.request("GET", "/v1/order/open-orders", {
            query: {
                ...(vSymbol ? { symbol: vSymbol } : {}),
                pageSize: "100",
                sortOrder: "desc"
            }
        });
        return extractOrderList(vBody).filter((r) => matchesSymbol(r, vSymbol));
    }

    async getPositions(pPositionStatus: "OPEN" | "CLOSED" | "LIQUIDATED" = "OPEN", pSymbol = "BTCUSDT"): Promise<Record<string, unknown>[]> {
        const vStatus = String(pPositionStatus || "OPEN").toUpperCase();
        const vSymbol = String(pSymbol || "").trim().toUpperCase();
        const vBody = await this.request("GET", `/v1/positions/${encodeURIComponent(vStatus)}`, {
            query: {
                ...(vSymbol ? { symbol: vSymbol } : {}),
                pageSize: "100",
                sortOrder: "desc"
            }
        });
        return extractOrderList(vBody).filter((r) => matchesSymbol(r, vSymbol));
    }

    async getPositionById(pPositionId: string): Promise<Record<string, unknown> | null> {
        const vId = String(pPositionId || "").trim();
        if (!vId) { return null; }
        try {
            const vBody = await this.request("GET", "/v1/positions", { query: { positionId: vId } });
            const arrList = extractOrderList(vBody);
            return arrList.find((r) => String(r.positionId || "") === vId) || arrList[0] || null;
        }
        catch (_objError) {
            return null;
        }
    }

    async getOrderByClientOrderId(pClientOrderId: string): Promise<Record<string, unknown> | null> {
        const vId = String(pClientOrderId || "").trim();
        if (!vId) { return null; }
        const arrAttempts: Array<() => Promise<unknown>> = [
            () => this.request("GET", `/v1/order/${encodeURIComponent(vId)}`),
            () => this.request("GET", "/v1/order", { query: { clientOrderId: vId } }),
            () => this.request("GET", "/v1/order", { query: { client_order_id: vId } })
        ];
        for (const fnAttempt of arrAttempts) {
            try {
                const vBody = await fnAttempt();
                const objSingle = extractSingleObject(vBody);
                if (objSingle && (objSingle.clientOrderId || objSingle.id || objSingle.symbol)) {
                    return objSingle;
                }
            }
            catch (_objError) {
                // Try next documented URL shape.
            }
        }
        return null;
    }

    // Checks detailed endpoint, open-orders, and recent order-history so callers
    // can verify both live status and terminal (CANCELED/FILLED) status.
    async findOrderByClientOrderId(pClientOrderId: string, pSymbol = "BTCUSDT"): Promise<{ order: Record<string, unknown> | null; source: string }> {
        const vId = String(pClientOrderId || "").trim();
        if (!vId) { return { order: null, source: "none" }; }
        const objDetailed = await this.getOrderByClientOrderId(vId);
        if (objDetailed) { return { order: objDetailed, source: "order-details" }; }

        try {
            const arrOpen = await this.getOpenOrders(pSymbol);
            const objOpen = arrOpen.find((r) => String(r.clientOrderId || "") === vId);
            if (objOpen) { return { order: objOpen, source: "open-orders" }; }
        }
        catch (_objOpenError) {
            // Continue to order-history.
        }

        try {
            const arrHistory = await this.getOrderHistory({ symbol: pSymbol || "BTCUSDT", pageSize: 100 });
            const objHist = arrHistory.find((r) => String(r.clientOrderId || "") === vId);
            if (objHist) { return { order: objHist, source: "order-history" }; }
        }
        catch (_objHistError) {
            // Ignore history lookup failure.
        }

        return { order: null, source: "none" };
    }

    async getOrderByRefId(pRefId: string, pSymbol = "BTCUSDT"): Promise<Record<string, unknown> | null> {
        const vRefId = String(pRefId || "").trim();
        if (!vRefId) { return null; }

        const arrAttempts: Array<() => Promise<unknown>> = [
            () => this.request("GET", "/v1/order/ref-id", { query: { ref_id: vRefId } }),
            () => this.request("GET", `/v1/order/ref-id/${encodeURIComponent(vRefId)}`),
            () => this.request("GET", "/v1/order/ref-id", { query: { refId: vRefId } })
        ];

        for (const fnAttempt of arrAttempts) {
            try {
                const vBody = await fnAttempt();
                const objSingle = extractSingleObject(vBody);
                if (objSingle && (objSingle.clientOrderId || objSingle.id || objSingle.symbol)) {
                    return objSingle;
                }
            }
            catch (_objError) {
                // Try next documented URL/query shape.
            }
        }

        // Fallback 1: open-orders by refId.
        try {
            const arrOpen = await this.getOpenOrders(pSymbol);
            const objOpenMatch = arrOpen.find((r) => String(r.refId || "") === vRefId);
            if (objOpenMatch) { return objOpenMatch; }
        }
        catch (_objOpenError) {
            // Continue to history fallback.
        }

        // Fallback 2: recent order history for refId match.
        try {
            const arrHistory = await this.getOrderHistory({ symbol: pSymbol || "BTCUSDT", pageSize: 100 });
            const objMatch = arrHistory.find((r) => String(r.refId || "") === vRefId);
            if (objMatch) { return objMatch; }
        }
        catch (_objHistError) {
            // Ignore history fallback failure.
        }
        return null;
    }

    async getOrderHistory(pOptions: { symbol?: string; pageSize?: number; sortOrder?: string; startTimestamp?: string | number; endTimestamp?: string | number } = {}): Promise<Record<string, unknown>[]> {
        const vSymbol = String(pOptions.symbol || "BTCUSDT").trim().toUpperCase();
        const vBody = await this.request("GET", "/v1/order/order-history", {
            query: {
                symbol: vSymbol,
                pageSize: String(pOptions.pageSize || 100),
                sortOrder: String(pOptions.sortOrder || "desc"),
                ...(pOptions.startTimestamp ? { startTimestamp: String(pOptions.startTimestamp) } : {}),
                ...(pOptions.endTimestamp ? { endTimestamp: String(pOptions.endTimestamp) } : {})
            }
        });
        return extractOrderList(vBody).filter((r) => matchesSymbol(r, vSymbol));
    }

    async getTradeHistory(pOptions: { symbol?: string; pageSize?: number; sortOrder?: string; startTimestamp?: string | number; endTimestamp?: string | number } = {}): Promise<Record<string, unknown>[]> {
        const vBody = await this.request("GET", "/v1/user-data/trade-history", {
            query: {
                symbol: String(pOptions.symbol || "BTCUSDT").toUpperCase(),
                pageSize: String(pOptions.pageSize || 100),
                sortOrder: String(pOptions.sortOrder || "desc"),
                ...(pOptions.startTimestamp ? { startTimestamp: String(pOptions.startTimestamp) } : {}),
                ...(pOptions.endTimestamp ? { endTimestamp: String(pOptions.endTimestamp) } : {})
            }
        });
        return extractOrderList(vBody);
    }

    async placeOrder(pInput: SharkPlaceOrderInput): Promise<SharkOrderIds> {
        const vSymbol = String(pInput.symbol || "BTCUSDT").trim().toUpperCase();
        // Always attach a unique refId so any retry/reconciliation is idempotent
        // on Shark's side and can never create a duplicate position/order.
        const vRefId = String(pInput.refId || "").trim() || generateRefId();
        const objInputWithRef: SharkPlaceOrderInput = { ...pInput, refId: vRefId };
        const arrVariants = getDeviceVariantOrder();
        let objLastError: unknown = null;

        const reconcileByRefId = async (pLabel: string): Promise<SharkOrderIds | null> => {
            for (let vTry = 0; vTry < 4; vTry += 1) {
                if (vTry > 0) {
                    await sleep(1000 * vTry);
                }
                try {
                    const objFound = await this.getOrderByRefId(vRefId, vSymbol);
                    const vClientOrderId = String(objFound?.clientOrderId || "").trim();
                    if (objFound && vClientOrderId) {
                        return orderIdsFromOrderRecord(objFound, vRefId);
                    }
                }
                catch (_objLookupError) {
                    // Retry lookup after backoff.
                }
            }
            console.warn(`[shark-futures-client] ${pLabel}: order with refId ${vRefId} could not be confirmed via lookup. Do NOT blind-retry placement.`);
            return null;
        };

        for (const vVariant of arrVariants) {
            const objBody = buildPlaceBody(objInputWithRef, vVariant);
            const objExtraHeaders: Record<string, string> = {};
            if (vVariant === "body-fields-and-device-header" || vVariant === "device-type-header-only") {
                objExtraHeaders["device-type"] = "WEB";
            }
            else if (vVariant === "deviceType-header-only") {
                objExtraHeaders["deviceType"] = "WEB";
            }

            for (let vAttempt = 0; vAttempt < 3; vAttempt += 1) {
                objBody.timestamp = String(Date.now());
                try {
                    const vResponse = await this.request("POST", "/v1/order/place-order", {
                        body: objBody,
                        extraHeaders: objExtraHeaders
                    });
                    gWorkingDeviceVariant = vVariant;
                    const objIds = extractOrderIds(vResponse);
                    objIds.refId = objIds.refId || vRefId;
                    if (!objIds.clientOrderId) {
                        const objRecovered = await reconcileByRefId("place-order response missing clientOrderId");
                        if (objRecovered) { return objRecovered; }
                    }
                    return objIds;
                }
                catch (objError) {
                    objLastError = objError;
                    if (!(objError instanceof SharkFuturesApiError)) {
                        throw objError;
                    }
                    if (objError.code === "3000") {
                        // Rejected pre-trade due to device type — safe to try next variant
                        // because refId is identical (a placed order would return 3019).
                        break;
                    }
                    if (objError.isDuplicateRefId) {
                        // Duplicate refId: order may already exist from a prior attempt.
                        const objExisting = await reconcileByRefId(`duplicate refId (${objError.code || "ref id already exists"})`);
                        if (objExisting) { return objExisting; }
                        throw objError;
                    }
                    if (objError.outcomeUnknown) {
                        // Timeout / network / 5xx after request left us: never blind-retry.
                        const objExisting = await reconcileByRefId("place-order outcome unknown");
                        if (objExisting) { return objExisting; }
                        throw objError;
                    }
                    // Explicit 4xx business rejection (non-3000, non-3019) proves this
                    // deviceType variant passed pre-trade validation.
                    if (objError.httpStatus >= 400 && objError.httpStatus < 500) {
                        gWorkingDeviceVariant = vVariant;
                    }
                    if (objError.isRateLimited && vAttempt < 2) {
                        await sleep(1500 * (vAttempt + 1));
                        continue;
                    }
                    throw objError;
                }
            }
        }

        throw objLastError instanceof Error
            ? objLastError
            : new Error("Shark place-order failed for all deviceType variants.");
    }

    async editOrder(pInput: SharkEditOrderInput): Promise<Record<string, unknown>> {
        const vClientOrderId = String(pInput?.clientOrderId || "").trim();
        if (!vClientOrderId) {
            throw new Error("clientOrderId is required to edit an order.");
        }
        const bHasPrice = pInput.price !== undefined && pInput.price !== null;
        const bHasStopPrice = pInput.stopPrice !== undefined && pInput.stopPrice !== null;
        const bHasQty = pInput.quantity !== undefined && pInput.quantity !== null;
        if (!bHasPrice && !bHasStopPrice && !bHasQty) {
            throw new Error("At least one of price, stopPrice, or quantity is required to edit an order (Shark code 3064).");
        }

        const objBody: Record<string, unknown> = { clientOrderId: vClientOrderId };
        if (bHasPrice) { objBody.price = cleanDecimalNumber(Number(pInput.price)); }
        if (bHasStopPrice) { objBody.stopPrice = cleanDecimalNumber(Number(pInput.stopPrice)); }
        if (bHasQty) { objBody.quantity = cleanDecimalNumber(Number(pInput.quantity)); }

        for (let vAttempt = 0; vAttempt < 3; vAttempt += 1) {
            try {
                const vResponse = await this.request("PATCH", "/v1/order/edit-order", { body: objBody });
                return asRecord(vResponse) || {};
            }
            catch (objError) {
                if (objError instanceof SharkFuturesApiError && vAttempt < 2 && (objError.code === "3066" || objError.isRateLimited)) {
                    await sleep(1200 * (vAttempt + 1));
                    continue;
                }
                throw objError;
            }
        }
        return {};
    }

    async cancelOrder(pClientOrderId: string): Promise<Record<string, unknown>> {
        const vClientOrderId = String(pClientOrderId || "").trim();
        if (!vClientOrderId) {
            throw new Error("clientOrderId is required to cancel an order.");
        }

        for (let vAttempt = 0; vAttempt < 2; vAttempt += 1) {
            try {
                const vResponse = await this.request("DELETE", "/v1/order/delete-order", { body: { clientOrderId: vClientOrderId } });
                return asRecord(vResponse) || {};
            }
            catch (objError) {
                if (objError instanceof SharkFuturesApiError && vAttempt === 0 && (objError.isNetworkError || objError.httpStatus >= 500 || objError.isRateLimited)) {
                    await sleep(1200);
                    continue;
                }
                throw objError;
            }
        }
        return {};
    }
}

export async function testSharkFuturesConnection(pCredentials: SharkFuturesCredentials): Promise<SharkFuturesWalletSummary> {
    const objClient = new SharkFuturesClient(pCredentials);
    return objClient.getFuturesWalletDetails();
}
