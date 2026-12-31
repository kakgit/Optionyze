/**
 * Shark Exchange Futures — Authenticated API & Order Smoke Test (Step 2 CLI only)
 *
 * SAFETY DESIGN:
 * - Reads API keys ONLY from `shark-exchange` profiles in optionyze_delta_api_profiles
 *   (or SHARK_API_KEY / SHARK_API_SECRET env fallback). Never touches Delta keys.
 * - Secrets are never printed; API key is only printed masked.
 * - Sequential probes: only ONE test order is open on the symbol at a time, and each
 *   probe cancels its own order before the next probe starts.
 * - Never calls cancel-all-orders, bulk cancel-order, or close-all-positions.
 *   Never touches pre-existing open orders or positions.
 * - Every placed/refId-tagged order is tracked and cleaned up in a guaranteed
 *   `try/finally` block by exact `clientOrderId`, then verified absent from open-orders.
 * - Aborts write probes if open orders or positions already exist on the symbol,
 *   unless `--allow-existing` is explicitly passed (pre-existing orders stay untouched).
 * - Never blind-retries order placement on timeout/5xx/3029/3022; reconciles by refId first.
 * - Quantity must satisfy minQty and MIN_NOTIONAL; never silently inflated.
 *
 * Usage (from project root, plain `node`):
 *   node scripts/test-shark-futures-order.mjs --read-only
 *   node scripts/test-shark-futures-order.mjs --yes
 *   node scripts/test-shark-futures-order.mjs --profile "My Shark Key" --yes
 *   node scripts/test-shark-futures-order.mjs --profileId <uuid> --yes
 *
 * Flags:
 *   --read-only          Only authenticated GET checks + public filters/quote. Zero order writes.
 *   --yes, -y            Skip interactive YES confirmation for write probes (required in non-TTY).
 *   --allow-existing     Allow write probes even if BTCUSDT already has open orders (never touched).
 *                        Still aborts if BTCUSDT has an open position (avoids any position interaction).
 *   --profileId <id>     Select Shark profile by profile_id.
 *   --profile <name>     Select Shark profile by reference_name (case-insensitive).
 *   --account <id>       Filter Shark profiles by account_id (user id).
 *   --symbol <symbol>    Default BTCUSDT.
 *   --marginAsset <a>    Default: auto-detect from account's futures wallet.
 *   --lots <n>           Quantity in contracts/lots (default 3 lots = 0.003 BTC; must meet MIN_NOTIONAL).
 *   --roundtrip          OPTIONAL real MARKET fill + immediate reduceOnly close. DEFAULT OFF.
 *                        Requires explicit confirmation even with --yes unless --yes is passed
 *                        together with --roundtrip.
 */

import crypto from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import pg from "pg";

const { Pool } = pg;

// Match the server's IPv4-first egress so Shark sees the whitelisted IPv4 address.
dns.setDefaultResultOrder("ipv4first");

// ---------------------------------------------------------------------------
// .env loading (mirrors src/app/load-env.ts: never overwrite existing env vars)
// ---------------------------------------------------------------------------
function loadLocalEnv() {
    const vEnvPath = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(vEnvPath)) { return; }
    for (const vRawLine of fs.readFileSync(vEnvPath, "utf8").split(/\r?\n/)) {
        const vLine = vRawLine.trim();
        if (!vLine || vLine.startsWith("#")) { continue; }
        const vIndex = vLine.indexOf("=");
        if (vIndex <= 0) { continue; }
        const vKey = vLine.slice(0, vIndex).trim();
        if (!vKey || Object.prototype.hasOwnProperty.call(process.env, vKey)) { continue; }
        let vValue = vLine.slice(vIndex + 1).trim();
        if ((vValue.startsWith('"') && vValue.endsWith('"')) || (vValue.startsWith("'") && vValue.endsWith("'"))) {
            vValue = vValue.slice(1, -1);
        }
        process.env[vKey] = vValue;
    }
}

loadLocalEnv();

const BASE_URL = String(process.env.SHARK_TRADING_API_BASE || "https://api.sharkexchange.in").replace(/\/$/, "");

// ---------------------------------------------------------------------------
// CLI flags
// ---------------------------------------------------------------------------
function parseArgs(pArgv) {
    const objOut = {
        readOnly: false,
        yes: false,
        allowExisting: false,
        roundtrip: false,
        help: false,
        profileId: "",
        profile: "",
        account: "",
        symbol: "BTCUSDT",
        marginAsset: "",
        marginAssetExplicit: false,
        lots: 3,
        qty: null
    };
    for (let i = 2; i < pArgv.length; i += 1) {
        const vArg = pArgv[i];
        const nextVal = () => {
            if (i + 1 >= pArgv.length) { throw new Error(`Missing value for ${vArg}`); }
            i += 1;
            return pArgv[i];
        };
        switch (vArg) {
            case "--read-only": objOut.readOnly = true; break;
            case "--yes":
            case "-y": objOut.yes = true; break;
            case "--allow-existing": objOut.allowExisting = true; break;
            case "--roundtrip": objOut.roundtrip = true; break;
            case "--help":
            case "-h": objOut.help = true; break;
            case "--profileId":
            case "--profile-id": objOut.profileId = String(nextVal()).trim(); break;
            case "--profile": objOut.profile = String(nextVal()).trim(); break;
            case "--account": objOut.account = String(nextVal()).trim(); break;
            case "--symbol": objOut.symbol = String(nextVal()).trim().toUpperCase(); break;
            case "--marginAsset":
            case "--margin-asset":
                objOut.marginAsset = String(nextVal()).trim().toUpperCase();
                objOut.marginAssetExplicit = true;
                break;
            case "--lots": objOut.lots = Number(nextVal()); break;
            case "--qty": objOut.qty = Number(nextVal()); break;
            default: throw new Error(`Unknown argument: ${vArg} (use --help)`);
        }
    }
    return objOut;
}

const ARGS = parseArgs(process.argv);

if (ARGS.help) {
    console.log("Usage: node scripts/test-shark-futures-order.mjs [--read-only] [--yes] [--profileId <uuid> | --profile <name>] [--lots 3] [--allow-existing] [--roundtrip]");
    process.exit(0);
}

// ---------------------------------------------------------------------------
// Small helpers & error type
// ---------------------------------------------------------------------------
const ERROR_CODE_HINTS = {
    "2305": "Leverage cannot be updated with open position",
    "2306": "Leverage cannot be updated with open orders",
    "3000": "Incorrect device type in header values",
    "3005": "Order price not present",
    "3006": "Quantity precision too fine",
    "3007": "Price precision too fine",
    "3008": "Limit price required",
    "3009": "Price outside allowed limit/stop band",
    "3010": "Order quantity out of range / MIN_NOTIONAL",
    "3011": "TP/SL would activate instantly",
    "3012": "Margin asset not supported for this contract",
    "3013": "Already an open order on this contract pair",
    "3014": "Already an open position on this contract pair",
    "3018": "Insufficient margin",
    "3019": "refId already exists",
    "3020": "API request rate limit exceeded (place-order)",
    "3021": "Order type not supported",
    "3022": "Order execution error (outcome unknown)",
    "3025": "Edit quantity out of range",
    "3029": "Order placement failed (HTTP 500 - outcome unknown)",
    "3032": "Failed to delete order",
    "3060": "Order not found or unable to edit",
    "3061": "Quantity is not a valid edit parameter for a waiting order",
    "3062": "Price is not a valid edit parameter for STOP_MARKET",
    "3063": "Stop price is not a valid edit parameter for LIMIT",
    "3064": "At least one of price or quantity required to edit",
    "3065": "Edit quantity is less than already executed quantity",
    "3066": "Another edit request is already ongoing"
};

class ApiError extends Error {
    constructor(pArgs) {
        super(pArgs.message);
        this.name = "ApiError";
        this.httpStatus = pArgs.httpStatus || 0;
        this.code = String(pArgs.code || "");
        this.sharkMessage = String(pArgs.sharkMessage || "");
        this.isNetworkError = Boolean(pArgs.isNetworkError);
        this.isTimeout = Boolean(pArgs.isTimeout);
        this.isRateLimited = this.httpStatus === 429 || (this.code === "3020" && Boolean(pArgs.isPlaceOrder));
        this.outcomeUnknown = Boolean(pArgs.isPlaceOrder) && (
            this.isNetworkError || this.httpStatus >= 500 || this.code === "3029" || this.code === "3022"
        );
        this.rawBody = pArgs.rawBody;
    }
}

function sleep(pMs) {
    return new Promise((pResolve) => setTimeout(pResolve, pMs));
}

function asRecord(pValue) {
    return pValue && typeof pValue === "object" && !Array.isArray(pValue) ? pValue : null;
}

function unwrapData(pBody) {
    const objBody = asRecord(pBody);
    return objBody && objBody.data !== undefined && objBody.data !== null ? objBody.data : pBody;
}

function extractList(pBody) {
    const vUnwrapped = unwrapData(pBody);
    if (Array.isArray(vUnwrapped)) {
        return vUnwrapped.map(asRecord).filter(Boolean);
    }
    const objUnwrapped = asRecord(vUnwrapped);
    if (objUnwrapped) {
        for (const vKey of ["orders", "data", "items", "list", "results", "content", "positions", "trades"]) {
            if (Array.isArray(objUnwrapped[vKey])) {
                return objUnwrapped[vKey].map(asRecord).filter(Boolean);
            }
        }
        if (objUnwrapped.clientOrderId || objUnwrapped.positionId) {
            return [objUnwrapped];
        }
    }
    return [];
}

function extractSingle(pBody) {
    const vUnwrapped = unwrapData(pBody);
    if (Array.isArray(vUnwrapped)) {
        return asRecord(vUnwrapped[0]);
    }
    const objUnwrapped = asRecord(vUnwrapped);
    if (objUnwrapped) {
        for (const vKey of ["order", "data"]) {
            if (asRecord(objUnwrapped[vKey]) && (objUnwrapped[vKey].clientOrderId || objUnwrapped[vKey].symbol)) {
                return objUnwrapped[vKey];
            }
        }
    }
    return objUnwrapped;
}

function looksLikeErrorBody(pHttpOk, pBody) {
    if (!pHttpOk) { return true; }
    const objBody = asRecord(pBody);
    if (!objBody) { return false; }
    if (objBody.success === false || objBody.status === false) { return true; }
    if (objBody.clientOrderId || objBody.walletBalance !== undefined || objBody.data !== undefined) { return false; }
    if ((objBody.code !== undefined || objBody.errorCode !== undefined) && (objBody.message !== undefined || objBody.error !== undefined)) {
        return true;
    }
    return false;
}

function parseErrorPayload(pBody, pRawText) {
    const objBody = asRecord(pBody);
    if (!objBody) {
        return { code: "", message: typeof pBody === "string" && pBody.trim() ? pBody.trim().slice(0, 300) : pRawText.slice(0, 300) };
    }
    const objNested = asRecord(objBody.error);
    const vCode = String(objBody.code ?? objBody.errorCode ?? objBody.error_code ?? objNested?.code ?? "").trim();
    const vRawMsg = objBody.message ?? objBody.msg ?? objBody.errorMessage ?? objBody.detail ?? objNested?.message ?? (typeof objBody.error === "string" ? objBody.error : undefined);
    let vMessage = "";
    if (typeof vRawMsg === "string") { vMessage = vRawMsg.trim(); }
    else if (vRawMsg !== undefined && vRawMsg !== null) { vMessage = JSON.stringify(vRawMsg); }
    const vDetails = typeof objBody.details === "string" ? objBody.details.trim() : "";
    if (vDetails && !vMessage.toLowerCase().includes(vDetails.toLowerCase())) {
        vMessage = `${vMessage ? `${vMessage} ` : ""}(${vDetails})`;
    }
    if (!vCode) {
        const vLower = vMessage.toLowerCase();
        if (vLower.includes("ref id already exists")) { vCode = "3019"; }
        else if (vLower.includes("order quantity is out of range")) { vCode = "3010"; }
        else if (vLower.includes("limit price is out of allowed values")) { vCode = "3009"; }
    }
    return { code: vCode, message: vMessage || pRawText.slice(0, 300) };
}

function formatErr(pError) {
    if (pError instanceof ApiError) {
        const vHint = pError.code && ERROR_CODE_HINTS[pError.code] ? ` (${ERROR_CODE_HINTS[pError.code]})` : "";
        return `[HTTP ${pError.httpStatus}${pError.code ? `, code ${pError.code}` : ""}] ${pError.sharkMessage || pError.message}${vHint}`;
    }
    return pError instanceof Error ? pError.message : String(pError);
}

function redact(pText) {
    let vText = String(pText ?? "");
    for (const vSecret of [gCredentials?.apiSecret, gCredentials?.apiKey].filter((s) => s && s.length >= 6)) {
        vText = vText.split(vSecret).join("***REDACTED***");
    }
    return vText;
}

function maskKey(pKey) {
    const vKey = String(pKey || "");
    if (vKey.length <= 8) { return `${vKey.slice(0, 2)}***`; }
    return `${vKey.slice(0, 4)}...${vKey.slice(-4)}`;
}

// Decimal rounding helpers (identical to shark-futures-client.ts)
function getDecimalsFromStep(pStep) {
    for (let vDecimals = 0; vDecimals <= 10; vDecimals += 1) {
        const vScaled = pStep * Math.pow(10, vDecimals);
        if (Math.abs(vScaled - Math.round(vScaled)) < 1e-8) { return vDecimals; }
    }
    return 8;
}

function roundToStep(pValue, pStep, pMode = "nearest") {
    const vStep = Number(pStep);
    if (!Number.isFinite(vStep) || vStep <= 0) { return Number(Number(pValue).toFixed(8)); }
    const vScaled = pValue / vStep;
    const vUnits = pMode === "down" ? Math.floor(vScaled + 1e-9)
        : pMode === "up" ? Math.ceil(vScaled - 1e-9)
            : Math.round(vScaled);
    return Number((vUnits * vStep).toFixed(getDecimalsFromStep(vStep)));
}

// ---------------------------------------------------------------------------
// Profile resolution (shark-exchange ONLY)
// ---------------------------------------------------------------------------
async function resolveCredentials() {
    const vEnvKey = String(process.env.SHARK_API_KEY || "").trim();
    const vEnvSecret = String(process.env.SHARK_API_SECRET || "").trim();
    const bHasExplicitSelector = Boolean(ARGS.profileId || ARGS.profile || ARGS.account);

    let objPool = null;
    const arrRows = [];
    try {
        if (String(process.env.DATABASE_URL || "").trim()) {
            objPool = new Pool({
                connectionString: process.env.DATABASE_URL,
                ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: false }
            });
            const objRes = await objPool.query(
                `SELECT profile_id, account_id, exchange, reference_name, api_key, api_secret
                 FROM optionyze_delta_api_profiles
                 WHERE lower(exchange) = 'shark-exchange'
                 ORDER BY updated_at DESC, reference_name ASC`
            );
            arrRows.push(...objRes.rows.map((r) => ({
                profileId: String(r.profile_id),
                accountId: String(r.account_id),
                exchange: String(r.exchange),
                referenceName: String(r.reference_name || ""),
                apiKey: String(r.api_key || "").trim(),
                apiSecret: String(r.api_secret || "").trim(),
                source: "postgres"
            })));
        }
        else {
            const vFile = path.resolve(process.cwd(), "data", "delta-api", "profiles.json");
            if (fs.existsSync(vFile)) {
                const arrJson = JSON.parse(fs.readFileSync(vFile, "utf8") || "[]");
                for (const r of arrJson) {
                    if (String(r.exchange || "").trim().toLowerCase() !== "shark-exchange") { continue; }
                    arrRows.push({
                        profileId: String(r.profileId || ""),
                        accountId: String(r.accountId || ""),
                        exchange: String(r.exchange),
                        referenceName: String(r.referenceName || ""),
                        apiKey: String(r.apiKey || "").trim(),
                        apiSecret: String(r.apiSecret || "").trim(),
                        source: "json"
                    });
                }
            }
        }
    }
    finally {
        if (objPool) {
            await objPool.end().catch(() => undefined);
        }
    }

    // Defense in depth: never use non-shark-exchange rows under any circumstance.
    const arrSharkOnly = arrRows.filter((r) => r.exchange.trim().toLowerCase() === "shark-exchange");

    let arrFiltered = arrSharkOnly;
    if (ARGS.profileId) {
        arrFiltered = arrFiltered.filter((r) => r.profileId === ARGS.profileId);
        if (arrFiltered.length && arrFiltered[0].exchange.trim().toLowerCase() !== "shark-exchange") {
            throw new Error("Selected profile is not a shark-exchange profile. Aborting.");
        }
    }
    if (ARGS.profile) {
        arrFiltered = arrFiltered.filter((r) => r.referenceName.toLowerCase() === ARGS.profile.toLowerCase());
    }
    if (ARGS.account) {
        arrFiltered = arrFiltered.filter((r) => r.accountId === ARGS.account);
    }

    if (arrFiltered.length === 1) {
        const objChosen = arrFiltered[0];
        if (!objChosen.apiKey || !objChosen.apiSecret) {
            throw new Error(`Profile "${objChosen.referenceName}" has an empty apiKey or apiSecret.`);
        }
        return {
            apiKey: objChosen.apiKey,
            apiSecret: objChosen.apiSecret,
            label: `${objChosen.referenceName} (${objChosen.profileId})`,
            exchange: objChosen.exchange,
            source: objChosen.source
        };
    }

    if (bHasExplicitSelector || arrFiltered.length > 1) {
        if (arrFiltered.length === 0) {
            throw new Error(
                `No shark-exchange API profile matched the given selector (--profileId/--profile/--account). `
                + `Found ${arrSharkOnly.length} shark-exchange profile(s) total. Add one at /account/delta-exchange-api (Exchange = shark-exchange).`
            );
        }
        const arrListText = arrFiltered.map((r) => `  - ${r.referenceName} | profileId=${r.profileId} | accountId=${r.accountId} | key=${maskKey(r.apiKey)}`).join("\n");
        throw new Error(`Multiple Shark API profiles matched. Re-run with --profileId <uuid> or --profile "<referenceName>":\n${arrListText}`);
    }

    // No Shark profiles in DB — allow env var fallback.
    if (vEnvKey && vEnvSecret) {
        return {
            apiKey: vEnvKey,
            apiSecret: vEnvSecret,
            label: `env SHARK_API_KEY (${maskKey(vEnvKey)})`,
            exchange: "shark-exchange",
            source: "env"
        };
    }

    throw new Error(
        `No shark-exchange API profile found in database and SHARK_API_KEY/SHARK_API_SECRET env vars are not set.\n`
        + `Create one in the UI at /account/delta-exchange-api with Exchange = "shark-exchange" (Futures read + trade permission, no withdrawal).\n`
        + `If a profile already exists under another exchange name, edit that profile's Exchange to shark-exchange first.`
    );
}

let gCredentials = null;

// ---------------------------------------------------------------------------
// Authenticated & public HTTP with per-endpoint rate buckets
// ---------------------------------------------------------------------------
const RATE_LIMITS = {
    placeOrder: { maxInWindow: 18, windowMs: 1000, minSpacingMs: 80 },
    deleteOrder: { maxInWindow: 24, windowMs: 60000, minSpacingMs: 400 },
    other: { maxInWindow: 50, windowMs: 60000, minSpacingMs: 230 }
};
const gBucketState = {
    placeOrder: { timestamps: [], lastScheduledMs: 0 },
    deleteOrder: { timestamps: [], lastScheduledMs: 0 },
    other: { timestamps: [], lastScheduledMs: 0 }
};

async function acquireRateSlot(pPath) {
    const vName = pPath === "/v1/order/place-order" ? "placeOrder"
        : pPath === "/v1/order/delete-order" ? "deleteOrder" : "other";
    const vCfg = RATE_LIMITS[vName];
    const vBucket = gBucketState[vName];
    const vNow = Date.now();
    vBucket.timestamps = vBucket.timestamps.filter((t) => t > vNow - vCfg.windowMs);
    let vCandidate = Math.max(vNow, vBucket.lastScheduledMs + vCfg.minSpacingMs);
    while (vBucket.timestamps.filter((t) => t > vCandidate - vCfg.windowMs).length >= vCfg.maxInWindow) {
        const arrActive = vBucket.timestamps.filter((t) => t > vCandidate - vCfg.windowMs).sort((a, b) => a - b);
        vCandidate = (arrActive[0] || vNow) + vCfg.windowMs + 10;
    }
    vBucket.timestamps.push(vCandidate);
    vBucket.lastScheduledMs = vCandidate;
    const vWaitMs = vCandidate - Date.now();
    if (vWaitMs > 0) { await sleep(vWaitMs); }
}

function signHmacHex(pPayload) {
    return crypto.createHmac("sha256", gCredentials.apiSecret).update(pPayload, "utf8").digest("hex");
}

async function apiRequest(pMethod, pPath, pOptions = {}) {
    await acquireRateSlot(pPath);
    const vMethod = pMethod.toUpperCase();
    const bBodyMethod = vMethod === "POST" || vMethod === "PATCH" || vMethod === "PUT" || vMethod === "DELETE";
    let vUrl = `${BASE_URL}${pPath}`;
    let vBodyText;
    let vSignData;

    if (bBodyMethod) {
        const objBody = { ...(pOptions.body || {}) };
        objBody.timestamp = String(Date.now());
        vBodyText = JSON.stringify(objBody);
        vSignData = vBodyText;
    }
    else {
        const objParams = { ...(pOptions.query || {}), timestamp: String(Date.now()) };
        const objSearch = new URLSearchParams();
        for (const [k, v] of Object.entries(objParams)) {
            if (v !== undefined && v !== null && v !== "") { objSearch.append(k, String(v)); }
        }
        const vQueryString = objSearch.toString();
        vUrl = `${vUrl}?${vQueryString}`;
        vSignData = vQueryString;
    }

    const vSignature = signHmacHex(vSignData);
    let objResponse;
    try {
        objResponse = await fetch(vUrl, {
            method: vMethod,
            headers: {
                Accept: "application/json",
                ...(vBodyText !== undefined ? { "Content-Type": "application/json" } : {}),
                "api-key": gCredentials.apiKey,
                signature: vSignature,
                ...(pOptions.extraHeaders || {})
            },
            ...(vBodyText !== undefined ? { body: vBodyText } : {}),
            signal: AbortSignal.timeout(pOptions.timeoutMs || (vMethod === "GET" ? 12000 : 15000))
        });
    }
    catch (objError) {
        const bTimeout = objError instanceof Error && (objError.name === "TimeoutError" || objError.name === "AbortError");
        throw new ApiError({
            message: `Shark ${vMethod} ${pPath} network/timeout error: ${objError instanceof Error ? objError.message : String(objError)}`,
            httpStatus: 0,
            isNetworkError: true,
            isTimeout: bTimeout,
            isPlaceOrder: pPath === "/v1/order/place-order"
        });
    }

    const vRawText = await objResponse.text().catch(() => "");
    let objParsed = null;
    try { objParsed = vRawText ? JSON.parse(vRawText) : {}; }
    catch (_e) { objParsed = vRawText; }

    if (looksLikeErrorBody(objResponse.ok, objParsed)) {
        const objErr = parseErrorPayload(objParsed, vRawText);
        throw new ApiError({
            message: `Shark ${vMethod} ${pPath} failed`,
            httpStatus: objResponse.status,
            code: objErr.code,
            sharkMessage: objErr.message,
            rawBody: objParsed,
            isPlaceOrder: pPath === "/v1/order/place-order"
        });
    }
    return objParsed;
}

async function publicGet(pPath) {
    const objResponse = await fetch(`${BASE_URL}${pPath}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000)
    });
    if (!objResponse.ok) {
        throw new Error(`Public GET ${pPath} failed (HTTP ${objResponse.status})`);
    }
    return objResponse.json();
}

// ---------------------------------------------------------------------------
// Order placement, lookup, edit, cancel helpers with strict safety rules
// ---------------------------------------------------------------------------
const DEVICE_VARIANTS = [
    "body-fields",
    "plain-body",
    "body-fields-and-device-header",
    "device-type-header-only",
    "deviceType-header-only"
];
let gWorkingVariant = "body-fields";
let gVariantExplicitlyReported = false;

const allRunRefIds = new Set();
const allCreatedClientOrderIds = new Set();
let preExistingClientOrderIds = new Set();
let preExistingPositionIds = new Set();

function matchesSymbol(pRow, pSymbol) {
    if (!pRow || !pSymbol) { return false; }
    const vRowSym = String(pRow.symbol ?? pRow.contractPair ?? "").trim().toUpperCase();
    return vRowSym === pSymbol;
}

function buildPlaceBody(pInput, pVariant) {
    const vType = String(pInput.type || "LIMIT").toUpperCase();
    const objBody = {
        timestamp: String(Date.now()),
        placeType: pInput.placeType || "ORDER_FORM",
        quantity: Number(pInput.quantity),
        side: String(pInput.side || "BUY").toUpperCase(),
        symbol: pInput.symbol,
        reduceOnly: Boolean(pInput.reduceOnly),
        marginAsset: pInput.marginAsset || "USDT",
        type: vType
    };
    if (vType === "LIMIT" || vType === "STOP_LIMIT") {
        objBody.price = Number(pInput.price);
    }
    if (vType === "STOP_LIMIT" || vType === "STOP_MARKET") {
        objBody.stopPrice = Number(pInput.stopPrice);
    }
    if (pInput.positionId) { objBody.positionId = String(pInput.positionId); }
    if (pInput.refId) { objBody.refId = String(pInput.refId); }
    if (pVariant === "body-fields" || pVariant === "body-fields-and-device-header") {
        objBody.deviceType = "WEB";
        objBody.userCategory = "EXTERNAL";
    }
    return objBody;
}

function extractOrderIdsFromBody(pBody) {
    const objRaw = asRecord(unwrapData(pBody)) || asRecord(pBody) || {};
    const objNested = asRecord(objRaw.order) || asRecord(objRaw.data) || {};
    return {
        clientOrderId: String(objRaw.clientOrderId ?? objNested.clientOrderId ?? "").trim(),
        refId: String(objRaw.refId ?? objNested.refId ?? "").trim(),
        orderId: String(objRaw.orderId ?? objRaw.id ?? objNested.orderId ?? objNested.id ?? "").trim()
    };
}

async function fetchOpenOrders(pSymbol, pWithSymbolFilter = true) {
    const vBody = await apiRequest("GET", "/v1/order/open-orders", {
        query: {
            ...(pWithSymbolFilter && pSymbol ? { symbol: pSymbol } : {}),
            pageSize: "100",
            sortOrder: "desc"
        }
    });
    const arr = extractList(vBody);
    return pSymbol ? arr.filter((r) => matchesSymbol(r, pSymbol)) : arr;
}

async function fetchOrderByClientOrderId(pClientOrderId) {
    const arrAttempts = [
        () => apiRequest("GET", `/v1/order/${encodeURIComponent(pClientOrderId)}`),
        () => apiRequest("GET", "/v1/order", { query: { clientOrderId: pClientOrderId } }),
        () => apiRequest("GET", "/v1/order", { query: { client_order_id: pClientOrderId } })
    ];
    for (const fnAttempt of arrAttempts) {
        try {
            const vBody = await fnAttempt();
            const obj = extractSingle(vBody);
            if (obj && (obj.clientOrderId || obj.id || obj.symbol)) {
                return obj;
            }
        }
        catch (_e) {
            // Try next URL shape.
        }
    }
    return null;
}

async function findOrderByRefId(pRefId, pSymbol) {
    const arrAttempts = [
        { label: "GET /v1/order/ref-id?ref_id=...", fn: () => apiRequest("GET", "/v1/order/ref-id", { query: { ref_id: pRefId } }) },
        { label: "GET /v1/order/ref-id/{refId}", fn: () => apiRequest("GET", `/v1/order/ref-id/${encodeURIComponent(pRefId)}`) },
        { label: "GET /v1/order/ref-id?refId=...", fn: () => apiRequest("GET", "/v1/order/ref-id", { query: { refId: pRefId } }) }
    ];
    for (const objAttempt of arrAttempts) {
        try {
            const vBody = await objAttempt.fn();
            const obj = extractSingle(vBody);
            if (obj && (obj.clientOrderId || obj.id)) {
                return { order: obj, via: objAttempt.label };
            }
        }
        catch (_e) {
            // Try next URL shape.
        }
    }
    try {
        const arrOpen = await fetchOpenOrders(pSymbol, true);
        const objOpen = arrOpen.find((r) => String(r.refId || "") === pRefId);
        if (objOpen) { return { order: objOpen, via: "open-orders refId match" }; }
    }
    catch (_e) { /* continue */ }
    try {
        const vHist = await apiRequest("GET", "/v1/order/order-history", {
            query: { symbol: pSymbol, pageSize: "100", sortOrder: "desc" }
        });
        const objHist = extractList(vHist).find((r) => String(r.refId || "") === pRefId);
        if (objHist) { return { order: objHist, via: "order-history refId match" }; }
    }
    catch (_e) { /* ignore */ }
    return { order: null, via: "none" };
}

async function reconcileByRefId(pRefId, pSymbol) {
    for (let vTry = 0; vTry < 4; vTry += 1) {
        if (vTry > 0) { await sleep(1200 * vTry); }
        const { order } = await findOrderByRefId(pRefId, pSymbol);
        const vClientOrderId = String(order?.clientOrderId || "").trim();
        if (vClientOrderId && !preExistingClientOrderIds.has(vClientOrderId)) {
            allCreatedClientOrderIds.add(vClientOrderId);
            return { clientOrderId: vClientOrderId, refId: pRefId, reconciled: true, order };
        }
    }
    return null;
}

async function placeOrderTracked(pInput) {
    const vRefId = String(pInput.refId || `optsmk${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`).trim();
    const objInput = { ...pInput, refId: vRefId };
    // Register refId BEFORE any network write so finally cleanup can always find it.
    allRunRefIds.add(vRefId);

    const arrVariants = [gWorkingVariant, ...DEVICE_VARIANTS.filter((v) => v !== gWorkingVariant)];
    let objLastError = null;

    for (const vVariant of arrVariants) {
        const objBaseBody = buildPlaceBody(objInput, vVariant);
        const objExtraHeaders = {};
        if (vVariant === "body-fields-and-device-header" || vVariant === "device-type-header-only") {
            objExtraHeaders["device-type"] = "WEB";
        }
        else if (vVariant === "deviceType-header-only") {
            objExtraHeaders["deviceType"] = "WEB";
        }

        for (let vAttempt = 0; vAttempt < 3; vAttempt += 1) {
            objBaseBody.timestamp = String(Date.now());
            try {
                const vResponse = await apiRequest("POST", "/v1/order/place-order", {
                    body: objBaseBody,
                    extraHeaders: objExtraHeaders
                });
                gWorkingVariant = vVariant;
                if (!gVariantExplicitlyReported) {
                    gVariantExplicitlyReported = true;
                    console.log(`  [info] place-order deviceType variant accepted: "${vVariant}"`);
                }
                const objIds = extractOrderIdsFromBody(vResponse);
                if (objIds.clientOrderId && !preExistingClientOrderIds.has(objIds.clientOrderId)) {
                    allCreatedClientOrderIds.add(objIds.clientOrderId);
                    return { ...objIds, refId: objIds.refId || vRefId, reconciled: false, raw: vResponse, variant: vVariant };
                }
                const objRecovered = await reconcileByRefId(vRefId, objInput.symbol);
                if (objRecovered) { return { ...objRecovered, raw: vResponse, variant: vVariant }; }
                return { ...objIds, refId: vRefId, reconciled: false, raw: vResponse, variant: vVariant };
            }
            catch (objError) {
                objLastError = objError;
                if (!(objError instanceof ApiError)) { throw objError; }
                if (objError.code === "3000") {
                    break; // Rejected pre-trade on device type; try next variant (same refId).
                }
                if (objError.code === "3019") {
                    const objExisting = await reconcileByRefId(vRefId, objInput.symbol);
                    if (objExisting) { return { ...objExisting, variant: vVariant }; }
                    throw objError;
                }
                if (objError.outcomeUnknown) {
                    // Timeout/5xx/3029/3022: never blind-retry; check refId first.
                    const objExisting = await reconcileByRefId(vRefId, objInput.symbol);
                    if (objExisting) { return { ...objExisting, variant: vVariant }; }
                    throw objError;
                }
                if (objError.httpStatus >= 400 && objError.httpStatus < 500) {
                    gWorkingVariant = vVariant;
                }
                if (objError.isRateLimited && vAttempt < 2) {
                    await sleep(1500 * (vAttempt + 1));
                    continue;
                }
                throw objError;
            }
        }
    }
    throw objLastError instanceof Error ? objLastError : new Error("place-order failed");
}

async function editOrder(pClientOrderId, pFields) {
    const objBody = { clientOrderId: pClientOrderId };
    if (pFields.price !== undefined) { objBody.price = Number(pFields.price); }
    if (pFields.stopPrice !== undefined) { objBody.stopPrice = Number(pFields.stopPrice); }
    if (pFields.quantity !== undefined) { objBody.quantity = Number(pFields.quantity); }

    for (let vAttempt = 0; vAttempt < 3; vAttempt += 1) {
        try {
            return await apiRequest("PATCH", "/v1/order/edit-order", { body: objBody });
        }
        catch (objError) {
            if (objError instanceof ApiError && vAttempt < 2 && (objError.code === "3066" || objError.isRateLimited)) {
                await sleep(1500 * (vAttempt + 1));
                continue;
            }
            throw objError;
        }
    }
    return {};
}

async function cancelByClientOrderIdSafe(pClientOrderId) {
    if (!pClientOrderId) { return { ok: false, message: "empty clientOrderId" }; }
    // Never touch pre-existing orders.
    if (preExistingClientOrderIds.has(pClientOrderId) && !allCreatedClientOrderIds.has(pClientOrderId)) {
        return { ok: false, message: "Refused to cancel a pre-existing order." };
    }
    for (let vAttempt = 0; vAttempt < 3; vAttempt += 1) {
        try {
            const vRes = await apiRequest("DELETE", "/v1/order/delete-order", {
                body: { clientOrderId: pClientOrderId }
            });
            return { ok: true, response: vRes };
        }
        catch (objError) {
            // If order is already gone/cancelled, verify via open-orders.
            try {
                const arrOpen = await fetchOpenOrders(ARGS.symbol, true);
                const bStillOpen = arrOpen.some((r) => String(r.clientOrderId || "") === pClientOrderId);
                if (!bStillOpen) {
                    return { ok: true, alreadyClosed: true, response: null };
                }
            }
            catch (_e) { /* ignore check error */ }
            if (vAttempt < 2 && objError instanceof ApiError
                && (objError.isNetworkError || objError.httpStatus >= 500 || objError.isRateLimited || objError.code === "3066")) {
                await sleep(1500 * (vAttempt + 1));
                continue;
            }
            return { ok: false, message: formatErr(objError) };
        }
    }
    return { ok: false, message: "Cancel attempts exhausted." };
}

async function confirmNotOpen(pClientOrderId, pRefId) {
    for (let vTry = 0; vTry < 3; vTry += 1) {
        if (vTry > 0) { await sleep(1000); }
        try {
            const arrOpen = await fetchOpenOrders(ARGS.symbol, true);
            const bFound = arrOpen.some((r) => {
                if (pClientOrderId && String(r.clientOrderId || "") === pClientOrderId) { return true; }
                if (pRefId && r.refId && String(r.refId) === pRefId) { return true; }
                return false;
            });
            if (!bFound) { return true; }
        }
        catch (_e) {
            // Retry on transient read failure.
        }
    }
    return false;
}

// ---------------------------------------------------------------------------
// Probe reporting
// ---------------------------------------------------------------------------
const gResults = [];
function record(pStatus, pName, pDetail = "") {
    gResults.push({ status: pStatus, name: pName, detail: String(pDetail || "") });
    const vTag = pStatus === "PASS" ? "[PASS]" : pStatus === "FAIL" ? "[FAIL]" : pStatus === "SKIP" ? "[SKIP]" : "[INFO]";
    console.log(`  ${vTag} ${pName}${pDetail ? ` — ${pDetail}` : ""}`);
}

function summarizeFields(pObj, pKeys) {
    if (!pObj) { return "null"; }
    const objOut = {};
    for (const k of pKeys) {
        if (pObj[k] !== undefined) { objOut[k] = pObj[k]; }
    }
    return JSON.stringify(objOut);
}

async function confirmOrAbort(pPromptText) {
    if (ARGS.yes) { return true; }
    if (!process.stdin.isTTY) { return false; }
    const objRl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        const vAnswer = await new Promise((resolve) => {
            objRl.question(`${pPromptText}\nType YES to proceed: `, (s) => resolve(String(s || "").trim()));
        });
        return vAnswer === "YES";
    }
    finally {
        objRl.close();
    }
}

// ---------------------------------------------------------------------------
// Main flow
// ---------------------------------------------------------------------------
let gFilters = null;
let gTickSize = 0.1;
let gQtyStep = 0.001;
let gQty = 0.003;
let gRunTag = `optsmk${Date.now().toString(36)}`;
let gRoundtripPositionId = "";

function makeRef(pLabel) {
    return `${gRunTag}-${pLabel}-${crypto.randomBytes(2).toString("hex")}`.slice(0, 64);
}

async function getReferencePrice(pSymbol) {
    let vBid = 0;
    let vAsk = 0;
    let vLast = 0;
    try {
        const objDepth = await publicGet(`/v1/market/depth/${encodeURIComponent(pSymbol)}`);
        const objD = asRecord(objDepth.data) || objDepth;
        const arrBids = objD.bids || objD.buy || [];
        const arrAsks = objD.asks || objD.sell || [];
        if (Array.isArray(arrBids) && arrBids.length) {
            vBid = Number(Array.isArray(arrBids[0]) ? arrBids[0][0] : (arrBids[0].price ?? arrBids[0][0]));
        }
        if (Array.isArray(arrAsks) && arrAsks.length) {
            vAsk = Number(Array.isArray(arrAsks[0]) ? arrAsks[0][0] : (arrAsks[0].price ?? arrAsks[0][0]));
        }
    }
    catch (_e) { /* fallback to ticker24Hr */ }
    try {
        const objTicker = await publicGet(`/v1/market/ticker24Hr/${encodeURIComponent(pSymbol)}`);
        const objT = asRecord(objTicker.data) || objTicker;
        vLast = Number(objT.c || objT.lastPrice || objT.close || 0);
    }
    catch (_e) { /* fallback to mid */ }
    const vMid = vBid > 0 && vAsk > 0 ? (vBid + vAsk) / 2 : vLast;
    return { bestBid: vBid, bestAsk: vAsk, midPrice: vMid, lastPrice: vLast || vMid };
}

async function runReadOnlyChecks(pSymbol, pMarginAsset) {
    console.log("\n=== 1. READ-ONLY PRE-CHECKS ===");

    const objWallet = asRecord(unwrapData(await apiRequest("GET", "/v1/wallet/futures-wallet/details", { query: { marginAsset: pMarginAsset } }))) || {};
    console.log(`  Wallet (${pMarginAsset}): walletBalance=${objWallet.walletBalance}, marginBalance=${objWallet.marginBalance}, withdrawable=${objWallet.withdrawableBalance}, locked=${objWallet.lockedBalance}`);
    record("PASS", "Authenticated wallet details (GET /v1/wallet/futures-wallet/details)", `walletBalance=${objWallet.walletBalance} ${pMarginAsset}, available=${objWallet.withdrawableBalance} ${pMarginAsset}`);

    const objInfo = await publicGet("/v1/exchange/exchangeInfo");
    const arrContracts = Array.isArray(objInfo.contracts) ? objInfo.contracts
        : Array.isArray(objInfo?.data?.contracts) ? objInfo.data.contracts : [];
    const objContract = arrContracts.find((c) => String(c.name || c.symbol || "").toUpperCase() === pSymbol);
    if (!objContract) {
        throw new Error(`Contract ${pSymbol} not found in public exchangeInfo.`);
    }
    const vPricePrecision = Number(objContract.pricePrecision ?? 1);
    const vQtyPrecision = Number(objContract.quantityPrecision ?? 3);
    gTickSize = Number(Math.pow(10, -vPricePrecision).toFixed(vPricePrecision));
    gQtyStep = Number(Math.pow(10, -vQtyPrecision).toFixed(vQtyPrecision));
    const arrF = Array.isArray(objContract.filters) ? objContract.filters : [];
    const objLimitQty = arrF.find((f) => f.filterType === "LIMIT_QTY_SIZE") || {};
    const objMinNotional = arrF.find((f) => f.filterType === "MIN_NOTIONAL") || {};
    gFilters = {
        tickSize: gTickSize,
        qtyStep: gQtyStep,
        minQty: Number(objLimitQty.minQty || gQtyStep),
        minNotional: Number(objMinNotional.notional ?? objMinNotional.minNotional ?? 0),
        limitPriceVarAllowed: Number(objContract.limitPriceVarAllowed || 0.15),
        makerFee: objContract.makerFee,
        takerFee: objContract.takerFee,
        maxLeverage: objContract.maxLeverage,
        editOrdersEnabled: objContract.editOrdersEnabled,
        editLimitOrdersEnabled: objContract.editLimitOrdersEnabled
    };
    console.log(`  Contract filters (${pSymbol}): ${JSON.stringify(gFilters)}`);
    record("PASS", "Public contract filters (GET /v1/exchange/exchangeInfo)", `tick=${gTickSize}, qtyStep=${gQtyStep}, minQty=${gFilters.minQty}, minNotional=${gFilters.minNotional}`);

    const objQuote = await getReferencePrice(pSymbol);
    console.log(`  Market quote: bestBid=${objQuote.bestBid}, bestAsk=${objQuote.bestAsk}, mid=${objQuote.midPrice.toFixed(2)}, last=${objQuote.lastPrice}`);
    if (!(objQuote.midPrice > 0)) {
        throw new Error("Unable to determine reference price from public market endpoints.");
    }
    record("PASS", "Public quote available", `mid=${objQuote.midPrice.toFixed(2)} (${pSymbol} quote)`);

    // Compute and validate requested quantity — NEVER silently inflate.
    const vRawQty = ARGS.qty !== null ? ARGS.qty : ARGS.lots * gQtyStep;
    gQty = roundToStep(vRawQty, gQtyStep, "down");
    const vLots = Math.round(gQty / gQtyStep);
    const vNotional = gQty * objQuote.midPrice;
    const vMinLotsByQty = Math.ceil((gFilters.minQty - 1e-12) / gQtyStep);
    const vMinLotsByNotional = Math.ceil((gFilters.minNotional - 1e-9) / (objQuote.midPrice * gQtyStep));
    const vRequiredLots = Math.max(vMinLotsByQty, vMinLotsByNotional, 1);
    const vRequiredQty = Number((vRequiredLots * gQtyStep).toFixed(getDecimalsFromStep(gQtyStep)));
    console.log(`  Requested quantity: ${gQty} (${vLots} lots) -> approx notional ${vNotional.toFixed(2)} USDT at current mid`);
    console.log(`  Practical minimum: ${vRequiredLots} lots = ${vRequiredQty} BTC`);

    const arrOpenFiltered = await fetchOpenOrders(pSymbol, true);
    const arrOpenAll = await fetchOpenOrders("", false);
    preExistingClientOrderIds = new Set(arrOpenAll.map((r) => String(r.clientOrderId || "")).filter(Boolean));
    console.log(`  Open orders: ${arrOpenFiltered.length} on ${pSymbol}, ${arrOpenAll.length} account-wide.`);
    if (arrOpenFiltered.length) {
        console.log("  First open order keys:", Object.keys(arrOpenFiltered[0]).join(", "));
        console.log("  Sample open order (selected fields):", summarizeFields(arrOpenFiltered[0], ["clientOrderId", "refId", "type", "side", "price", "stopPrice", "orderAmount", "origQty", "status", "placeType", "linkId"]));
    }
    record("PASS", "Authenticated open-orders read (GET /v1/order/open-orders)", `${arrOpenFiltered.length} open on ${pSymbol}`);

    const vPosBody = await apiRequest("GET", "/v1/positions/OPEN", { query: { symbol: pSymbol, pageSize: "100", sortOrder: "desc" } });
    const arrPosAll = extractList(vPosBody);
    const arrPosSymbol = arrPosAll.filter((r) => matchesSymbol(r, pSymbol));
    preExistingPositionIds = new Set(arrPosAll.map((r) => String(r.positionId || r.id || "")).filter(Boolean));
    console.log(`  Open positions: ${arrPosSymbol.length} on ${pSymbol}, ${arrPosAll.length} returned.`);
    if (arrPosSymbol.length) {
        console.log("  Sample position (selected fields):", summarizeFields(arrPosSymbol[0], ["positionId", "symbol", "side", "quantity", "qty", "entryPrice", "avgPrice", "marginAsset", "leverage", "status"]));
    }
    record("PASS", "Authenticated open positions read (GET /v1/positions/OPEN)", `${arrPosSymbol.length} open on ${pSymbol}`);

    try {
        const arrTrades = extractList(await apiRequest("GET", "/v1/user-data/trade-history", { query: { symbol: pSymbol, pageSize: "5", sortOrder: "desc" } }));
        record("PASS", "Authenticated trade-history read (GET /v1/user-data/trade-history)", `${arrTrades.length} recent row(s) returned`);
    }
    catch (objError) {
        record("FAIL", "Authenticated trade-history read", formatErr(objError));
    }

    try {
        const arrHist = extractList(await apiRequest("GET", "/v1/order/order-history", { query: { symbol: pSymbol, pageSize: "5", sortOrder: "desc" } }));
        record("PASS", "Authenticated order-history read (GET /v1/order/order-history)", `${arrHist.length} recent row(s) returned`);
        if (arrHist.length) {
            console.log("  Latest history order status:", arrHist[0].status, "| keys:", Object.keys(arrHist[0]).join(", "));
        }
    }
    catch (objError) {
        record("FAIL", "Authenticated order-history read", formatErr(objError));
    }

    return { quote: objQuote, arrOpenFiltered, arrPosSymbol, requiredLots: vRequiredLots, requiredQty: vRequiredQty, validQty: gQty >= gFilters.minQty - 1e-12 && vNotional >= gFilters.minNotional - 1e-9 };
}

async function runWriteProbes(pCtx, pSymbol, pMarginAsset) {
    const { quote, arrOpenFiltered, arrPosSymbol, validQty } = pCtx;
    console.log("\n=== 2. ORDER WRITE PROBES (sequential, one open order at a time) ===");

    if (!validQty) {
        record("SKIP", "All order write probes", `Requested qty ${gQty} is below Shark minimums. Re-run with --lots ${pCtx.requiredLots} or higher.`);
        return;
    }
    if (arrPosSymbol.length > 0) {
        record("SKIP", "All order write probes", `Aborted: ${arrPosSymbol.length} pre-existing open position(s) on ${pSymbol}. This script never interacts with existing positions.`);
        return;
    }
    if (arrOpenFiltered.length > 0 && !ARGS.allowExisting) {
        record("SKIP", "All order write probes", `Aborted: ${arrOpenFiltered.length} pre-existing open order(s) on ${pSymbol} (codes 3013 may block new orders). Close them manually or pass --allow-existing (they still will not be touched).`);
        return;
    }

    const vBand = Math.min(0.12, Math.max(0.02, (gFilters.limitPriceVarAllowed || 0.15) * 0.6)); // ~9% default, well inside 15% band
    const pLow1 = roundToStep(quote.midPrice * (1 - vBand), gTickSize, "nearest");
    const pLow2 = roundToStep(quote.midPrice * (1 - vBand * 0.85), gTickSize, "nearest");
    const pLow3 = roundToStep(quote.midPrice * (1 - vBand * 1.05), gTickSize, "nearest");
    const pHigh1 = roundToStep(quote.midPrice * (1 + vBand), gTickSize, "nearest");
    const pHigh2 = roundToStep(quote.midPrice * (1 + vBand * 0.85), gTickSize, "nearest");

    // Helper that guarantees a probe's order is cancelled even if a check inside throws.
    async function withTempOrder(pLabel, pPlaceInput, pFn) {
        let objPlaced = null;
        try {
            objPlaced = await placeOrderTracked(pPlaceInput);
            if (!objPlaced.clientOrderId) {
                throw new Error(`place-order returned no clientOrderId (raw: ${redact(JSON.stringify(objPlaced.raw)).slice(0, 200)})`);
            }
            console.log(`  [placed] ${pLabel}: clientOrderId=${objPlaced.clientOrderId}, refId=${objPlaced.refId}${objPlaced.reconciled ? " (reconciled via lookup)" : ""}`);
            return await pFn(objPlaced);
        }
        finally {
            if (objPlaced && objPlaced.clientOrderId) {
                const vCancel = await cancelByClientOrderIdSafe(objPlaced.clientOrderId);
                const bGone = await confirmNotOpen(objPlaced.clientOrderId, objPlaced.refId);
                if (vCancel.ok && bGone) {
                    console.log(`  [cleaned] ${pLabel} cancelled (${objPlaced.clientOrderId}) and confirmed absent from open-orders.`);
                }
                else {
                    record("FAIL", `Immediate cleanup for ${pLabel}`, `cancelOk=${vCancel.ok}, absentFromOpenOrders=${bGone} ${vCancel.message || ""}`);
                }
            }
        }
    }

    // --- Probe A: LIMIT BUY ---
    let objLimitBuyOrder = null;
    await withTempOrder("LIMIT BUY", {
        placeType: "ORDER_FORM", type: "LIMIT", side: "BUY", symbol: pSymbol, marginAsset: pMarginAsset,
        quantity: gQty, price: pLow1, reduceOnly: false, refId: makeRef("lb")
    }, async (pPlaced) => {
        record("PASS", "Place LIMIT BUY (far below market)", `clientOrderId=${pPlaced.clientOrderId}`);

        // Inspect raw place response + open-orders + detail endpoint.
        console.log("  Raw place-order response keys:", pPlaced.raw ? Object.keys(pPlaced.raw).join(", ") : "(none)");
        const arrOpen = await fetchOpenOrders(pSymbol, true);
        const objOpenRow = arrOpen.find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId) || null;
        if (objOpenRow) {
            objLimitBuyOrder = objOpenRow;
            console.log("  open-orders row keys:", Object.keys(objOpenRow).join(", "));
            console.log("  open-orders row fields:", summarizeFields(objOpenRow, ["clientOrderId", "refId", "linkId", "type", "side", "price", "stopPrice", "orderAmount", "origQty", "quantity", "status", "placeType"]));
            record("PASS", "LIMIT BUY appears in open-orders", `row status=${objOpenRow.status ?? "(no status field)"}, has refId field=${Object.prototype.hasOwnProperty.call(objOpenRow, "refId")}, has stopPrice field=${Object.prototype.hasOwnProperty.call(objOpenRow, "stopPrice")}`);
        }
        else {
            record("FAIL", "LIMIT BUY appears in open-orders", "Not found in open-orders immediately after placement.");
        }

        const objDetail = await fetchOrderByClientOrderId(pPlaced.clientOrderId);
        if (objDetail) {
            console.log("  Order detail keys:", Object.keys(objDetail).join(", "));
            console.log("  Order detail fields:", summarizeFields(objDetail, ["clientOrderId", "refId", "status", "price", "stopPrice", "origQty", "orderAmount", "executedQty", "cumQty", "avgPrice"]));
            record("PASS", "Single-order detail lookup works", `status=${objDetail.status ?? "?"}, refId=${objDetail.refId ?? "(none)"}`);
        }
        else {
            record("FAIL", "Single-order detail lookup works", "All GET /v1/order URL shapes failed.");
        }

        // Edit price.
        try {
            const vEditRes = await editOrder(pPlaced.clientOrderId, { price: pLow2 });
            if (objDetail === null || true) {
                console.log("  Raw edit-order (price) response:", redact(JSON.stringify(vEditRes)).slice(0, 400));
            }
            const objAfter = await fetchOrderByClientOrderId(pPlaced.clientOrderId)
                || (await fetchOpenOrders(pSymbol, true)).find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId);
            const vNewPrice = Number(objAfter?.price || 0);
            if (Math.abs(vNewPrice - pLow2) < gTickSize * 0.5) {
                record("PASS", "Edit LIMIT order price (PATCH edit-order)", `price updated ${pLow1} -> ${vNewPrice}`);
            }
            else {
                record("FAIL", "Edit LIMIT order price (PATCH edit-order)", `expected price ${pLow2}, observed ${objAfter?.price}`);
            }
        }
        catch (objError) {
            record("FAIL", "Edit LIMIT order price (PATCH edit-order)", formatErr(objError));
        }

        // Edit quantity upward by 1 lot (still tiny notional, above min).
        try {
            const vNewQty = roundToStep(gQty + gQtyStep, gQtyStep, "down");
            await editOrder(pPlaced.clientOrderId, { quantity: vNewQty });
            const objAfterQty = await fetchOrderByClientOrderId(pPlaced.clientOrderId)
                || (await fetchOpenOrders(pSymbol, true)).find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId);
            const vObservedQty = Number(objAfterQty?.orderAmount ?? objAfterQty?.origQty ?? objAfterQty?.quantity ?? 0);
            record(Math.abs(vObservedQty - vNewQty) < gQtyStep * 0.5 ? "PASS" : "INFO", "Edit LIMIT order quantity", `requested ${vNewQty}, observed orderAmount/origQty=${vObservedQty}`);
        }
        catch (objError) {
            record("INFO", "Edit LIMIT order quantity", `Exchange rejected qty edit: ${formatErr(objError)}`);
        }

        // Duplicate refId check while this order is open — call raw endpoint so we see
        // Shark's real rejection code (3019 vs 3013) rather than client reconciliation.
        try {
            const objDupBody = buildPlaceBody({
                placeType: "ORDER_FORM", type: "LIMIT", side: "BUY", symbol: pSymbol, marginAsset: pMarginAsset,
                quantity: gQty, price: pLow3, reduceOnly: false, refId: pPlaced.refId
            }, gWorkingVariant);
            const objDupExtraHeaders = {};
            if (gWorkingVariant === "body-fields-and-device-header" || gWorkingVariant === "device-type-header-only") {
                objDupExtraHeaders["device-type"] = "WEB";
            }
            else if (gWorkingVariant === "deviceType-header-only") {
                objDupExtraHeaders["deviceType"] = "WEB";
            }
            const vDupRaw = await apiRequest("POST", "/v1/order/place-order", { body: objDupBody, extraHeaders: objDupExtraHeaders });
            const objDupIds = extractOrderIdsFromBody(vDupRaw);
            if (objDupIds.clientOrderId) {
                allCreatedClientOrderIds.add(objDupIds.clientOrderId);
            }
            if (objDupIds.clientOrderId && objDupIds.clientOrderId !== pPlaced.clientOrderId) {
                await cancelByClientOrderIdSafe(objDupIds.clientOrderId);
                await confirmNotOpen(objDupIds.clientOrderId, objDupIds.refId || pPlaced.refId);
                record("FAIL", "Duplicate refId rejected (3019 expected)", `Exchange ACCEPTED duplicate refId as separate order ${objDupIds.clientOrderId} (cancelled immediately).`);
            }
            else {
                record("INFO", "Duplicate refId response", `HTTP success, returned clientOrderId=${objDupIds.clientOrderId} (same as original = idempotent dedup).`);
            }
        }
        catch (objError) {
            const vCode = objError instanceof ApiError ? objError.code : "";
            record(vCode === "3019" ? "PASS" : "INFO", "Duplicate refId rejection code (3019 per docs)", `code=${vCode || "?"}, ${formatErr(objError)}`);
        }

        // Ref-id lookup URL variants while order exists.
        const objRefLookup = await findOrderByRefId(pPlaced.refId, pSymbol);
        record(objRefLookup.order ? "PASS" : "INFO", "Lookup order by refId", objRefLookup.order ? `works via: ${objRefLookup.via} (clientOrderId=${objRefLookup.order.clientOrderId})` : "No ref-id URL or history scan matched refId — Step 3 must track clientOrderId from place response");

        // Cancel and verify absent, plus check terminal status string in order-history.
        const vCancel = await cancelByClientOrderIdSafe(pPlaced.clientOrderId);
        const bGone = await confirmNotOpen(pPlaced.clientOrderId, pPlaced.refId);
        record(vCancel.ok && bGone ? "PASS" : "FAIL", "Cancel LIMIT BUY (DELETE delete-order) + verify absent from open-orders", vCancel.ok ? `absent=${bGone}` : vCancel.message);
        if (vCancel.response) {
            console.log("  Raw delete-order response:", redact(JSON.stringify(vCancel.response)).slice(0, 300));
        }
        try {
            const vHistBody = await apiRequest("GET", "/v1/order/order-history", { query: { symbol: pSymbol, pageSize: "20", sortOrder: "desc" } });
            const objHistRow = extractList(vHistBody).find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId);
            record(objHistRow ? "PASS" : "INFO", "Cancelled order appears in order-history", objHistRow ? `status="${objHistRow.status}"` : "not found in first 20 rows yet");
        }
        catch (objError) {
            record("INFO", "Cancelled order appears in order-history", formatErr(objError));
        }
        // Prevent withTempOrder from cancelling twice (harmless, but skip noise).
        pPlaced.clientOrderId = "";
    });

    // --- Probe B: LIMIT SELL ---
    await withTempOrder("LIMIT SELL", {
        placeType: "ORDER_FORM", type: "LIMIT", side: "SELL", symbol: pSymbol, marginAsset: pMarginAsset,
        quantity: gQty, price: pHigh1, reduceOnly: false, refId: makeRef("ls")
    }, async (pPlaced) => {
        record("PASS", "Place LIMIT SELL (far above market)", `clientOrderId=${pPlaced.clientOrderId}`);
        try {
            await editOrder(pPlaced.clientOrderId, { price: pHigh2 });
            const objAfter = await fetchOrderByClientOrderId(pPlaced.clientOrderId)
                || (await fetchOpenOrders(pSymbol, true)).find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId);
            record(Math.abs(Number(objAfter?.price || 0) - pHigh2) < gTickSize * 0.5 ? "PASS" : "FAIL", "Edit LIMIT SELL price", `expected ${pHigh2}, observed ${objAfter?.price}`);
        }
        catch (objError) {
            record("FAIL", "Edit LIMIT SELL price", formatErr(objError));
        }
    });

    // --- Probe C: STOP_LIMIT BUY (stop above market) ---
    const vSlBuyStop1 = roundToStep(quote.midPrice * (1 + vBand), gTickSize, "nearest");
    const vSlBuyPrice1 = roundToStep(vSlBuyStop1 + 10 * gTickSize, gTickSize, "nearest");
    const vSlBuyStop2 = roundToStep(vSlBuyStop1 + 25 * gTickSize, gTickSize, "nearest");
    const vSlBuyPrice2 = roundToStep(vSlBuyStop2 + 10 * gTickSize, gTickSize, "nearest");
    await withTempOrder("STOP_LIMIT BUY", {
        placeType: "ORDER_FORM", type: "STOP_LIMIT", side: "BUY", symbol: pSymbol, marginAsset: pMarginAsset,
        quantity: gQty, price: vSlBuyPrice1, stopPrice: vSlBuyStop1, reduceOnly: false, refId: makeRef("slb")
    }, async (pPlaced) => {
        record("PASS", "Place STOP_LIMIT BUY", `clientOrderId=${pPlaced.clientOrderId}, price=${vSlBuyPrice1}, stopPrice=${vSlBuyStop1}`);
        const objDetail = await fetchOrderByClientOrderId(pPlaced.clientOrderId)
            || (await fetchOpenOrders(pSymbol, true)).find((r) => String(r.clientOrderId || "") === pPlaced.clientOrderId);
        record("INFO", "Untriggered STOP_LIMIT status & fields", summarizeFields(objDetail, ["status", "type", "price", "stopPrice", "origQty", "orderAmount"]));

        try {
            await editOrder(pPlaced.clientOrderId, { stopPrice: vSlBuyStop2 });
            const objAfter = await fetchOrderByClientOrderId(pPlaced.clientOrderId);
            record(Math.abs(Number(objAfter?.stopPrice || 0) - vSlBuyStop2) < gTickSize * 0.5 ? "PASS" : "INFO", "Edit STOP_LIMIT stopPrice", `expected ${vSlBuyStop2}, observed ${objAfter?.stopPrice}`);
        }
        catch (objError) {
            record("INFO", "Edit STOP_LIMIT stopPrice", `Exchange response: ${formatErr(objError)}`);
        }

        try {
            await editOrder(pPlaced.clientOrderId, { price: vSlBuyPrice2 });
            const objAfter = await fetchOrderByClientOrderId(pPlaced.clientOrderId);
            record(Math.abs(Number(objAfter?.price || 0) - vSlBuyPrice2) < gTickSize * 0.5 ? "PASS" : "INFO", "Edit STOP_LIMIT price", `expected ${vSlBuyPrice2}, observed ${objAfter?.price}`);
        }
        catch (objError) {
            record("INFO", "Edit STOP_LIMIT price", `Exchange response: ${formatErr(objError)}`);
        }

        try {
            await editOrder(pPlaced.clientOrderId, { quantity: roundToStep(gQty + gQtyStep, gQtyStep, "down") });
            record("INFO", "Edit STOP_LIMIT quantity on waiting order", "Exchange ACCEPTED quantity edit (code 3061 not triggered)");
        }
        catch (objError) {
            record("INFO", "Edit STOP_LIMIT quantity on waiting order", `code=${objError?.code || "?"} (3061 expected per docs): ${formatErr(objError)}`);
        }
    });

    // --- Probe D: STOP_LIMIT SELL (stop below market) ---
    const vSlSellStop = roundToStep(quote.midPrice * (1 - vBand), gTickSize, "nearest");
    const vSlSellPrice = roundToStep(vSlSellStop - 10 * gTickSize, gTickSize, "nearest");
    await withTempOrder("STOP_LIMIT SELL", {
        placeType: "ORDER_FORM", type: "STOP_LIMIT", side: "SELL", symbol: pSymbol, marginAsset: pMarginAsset,
        quantity: gQty, price: vSlSellPrice, stopPrice: vSlSellStop, reduceOnly: false, refId: makeRef("sls")
    }, async (pPlaced) => {
        record("PASS", "Place STOP_LIMIT SELL", `clientOrderId=${pPlaced.clientOrderId}, price=${vSlSellPrice}, stopPrice=${vSlSellStop}`);
    });

    // --- Probe E: STOP_MARKET BUY ---
    const vSmStop1 = roundToStep(quote.midPrice * (1 + vBand * 0.95), gTickSize, "nearest");
    const vSmStop2 = roundToStep(vSmStop1 + 20 * gTickSize, gTickSize, "nearest");
    await withTempOrder("STOP_MARKET BUY", {
        placeType: "ORDER_FORM", type: "STOP_MARKET", side: "BUY", symbol: pSymbol, marginAsset: pMarginAsset,
        quantity: gQty, stopPrice: vSmStop1, reduceOnly: false, refId: makeRef("smb")
    }, async (pPlaced) => {
        record("PASS", "Place STOP_MARKET BUY (without price field)", `clientOrderId=${pPlaced.clientOrderId}, stopPrice=${vSmStop1}`);
        try {
            await editOrder(pPlaced.clientOrderId, { stopPrice: vSmStop2 });
            const objAfter = await fetchOrderByClientOrderId(pPlaced.clientOrderId);
            record(Math.abs(Number(objAfter?.stopPrice || 0) - vSmStop2) < gTickSize * 0.5 ? "PASS" : "INFO", "Edit STOP_MARKET stopPrice", `expected ${vSmStop2}, observed ${objAfter?.stopPrice}`);
        }
        catch (objError) {
            record("INFO", "Edit STOP_MARKET stopPrice", `Exchange response: ${formatErr(objError)}`);
        }
        try {
            await editOrder(pPlaced.clientOrderId, { price: roundToStep(vSmStop2 + 10 * gTickSize, gTickSize, "nearest") });
            record("INFO", "Edit STOP_MARKET price (3062 expected)", "Exchange ACCEPTED price edit on STOP_MARKET (code 3062 not triggered)");
        }
        catch (objError) {
            record("INFO", "Edit STOP_MARKET price (3062 expected)", `code=${objError?.code || "?"}: ${formatErr(objError)}`);
        }
    });

    // --- Probe F: Pre-trade validation error codes (zero fill risk; cancelled immediately if accepted) ---
    for (const objProbe of [
        { name: "Below MIN_NOTIONAL rejection code (3010 expected)", type: "LIMIT", side: "BUY", quantity: gFilters.minQty, price: roundToStep(quote.midPrice * 0.9, gTickSize, "nearest"), expectedCode: "3010" },
        { name: "Price outside 15% band rejection code (3009 expected)", type: "LIMIT", side: "BUY", quantity: gQty, price: roundToStep(quote.midPrice * 0.6, gTickSize, "nearest"), expectedCode: "3009" }
    ]) {
        try {
            const objUnexpected = await placeOrderTracked({
                placeType: "ORDER_FORM", type: objProbe.type, side: objProbe.side, symbol: pSymbol, marginAsset: pMarginAsset,
                quantity: objProbe.quantity, price: objProbe.price, reduceOnly: false, refId: makeRef("val")
            });
            if (objUnexpected.clientOrderId) {
                await cancelByClientOrderIdSafe(objUnexpected.clientOrderId);
                await confirmNotOpen(objUnexpected.clientOrderId, objUnexpected.refId);
            }
            record("FAIL", objProbe.name, `Order was unexpectedly ACCEPTED (clientOrderId=${objUnexpected.clientOrderId}, immediately cancelled).`);
        }
        catch (objError) {
            const vCode = objError instanceof ApiError ? objError.code : "";
            record(vCode === objProbe.expectedCode ? "PASS" : "INFO", objProbe.name, `code=${vCode || "?"}: ${formatErr(objError)}`);
        }
    }

    // --- Probe G: Optional real roundtrip (ONLY with explicit --roundtrip) ---
    if (ARGS.roundtrip) {
        console.log("\n  --- Optional MARKET roundtrip (--roundtrip explicitly enabled) ---");
        const objBeforePos = await apiRequest("GET", "/v1/positions/OPEN", { query: { symbol: pSymbol, pageSize: "100" } });
        const arrBeforeIds = new Set(extractList(objBeforePos).map((r) => String(r.positionId || r.id || "")));
        let objMarketBuy = null;
        try {
            objMarketBuy = await placeOrderTracked({
                placeType: "ORDER_FORM", type: "MARKET", side: "BUY", symbol: pSymbol, marginAsset: pMarginAsset,
                quantity: gQty, reduceOnly: false, refId: makeRef("rt-open")
            });
            await sleep(1500);
            const objAfterPos = await apiRequest("GET", "/v1/positions/OPEN", { query: { symbol: pSymbol, pageSize: "100" } });
            const arrPos = extractList(objAfterPos).filter((r) => matchesSymbol(r, pSymbol));
            const objNewPos = arrPos.find((r) => !arrBeforeIds.has(String(r.positionId || r.id || ""))) || arrPos[0] || null;
            if (!objNewPos) {
                record("FAIL", "Roundtrip MARKET BUY position open", "No open position found after MARKET BUY.");
            }
            else {
                const vPositionId = String(objNewPos.positionId || objNewPos.id || "");
                gRoundtripPositionId = vPositionId; // Safety net for finally.
                const vQtyHeld = Number(objNewPos.quantity ?? objNewPos.qty ?? objNewPos.positionAmount ?? gQty);
                record("PASS", "Roundtrip MARKET BUY opened position", `positionId=${vPositionId}, qty=${vQtyHeld}, entry=${objNewPos.entryPrice ?? objNewPos.avgPrice}`);
                await placeOrderTracked({
                    placeType: "POSITION", type: "MARKET", side: "SELL", symbol: pSymbol, marginAsset: pMarginAsset,
                    quantity: vQtyHeld, positionId: vPositionId, reduceOnly: true, refId: makeRef("rt-close")
                });
                await sleep(1500);
                const objVerifyPos = await apiRequest("GET", "/v1/positions/OPEN", { query: { symbol: pSymbol, pageSize: "100" } });
                const bStillOpen = extractList(objVerifyPos).some((r) => String(r.positionId || r.id || "") === vPositionId && Number(r.quantity ?? r.qty ?? 0) !== 0);
                if (!bStillOpen) {
                    gRoundtripPositionId = "";
                    record("PASS", "Roundtrip reduceOnly POSITION close", `position ${vPositionId} closed cleanly`);
                }
                else {
                    record("FAIL", "Roundtrip reduceOnly POSITION close", "Position still shows open after reduceOnly close (finally will retry close).");
                }
            }
        }
        catch (objError) {
            record("FAIL", "Roundtrip MARKET order", formatErr(objError));
        }
    }
}

// ---------------------------------------------------------------------------
// Guaranteed cleanup in finally — ONLY script-owned orders & roundtrip position
// ---------------------------------------------------------------------------
async function runGuaranteedCleanup(pSymbol, pMarginAsset) {
    console.log("\n=== 3. GUARANTEED CLEANUP & VERIFICATION ===");

    // A) Close any still-open roundtrip position (reduceOnly, exact positionId only).
    if (gRoundtripPositionId) {
        try {
            const objPosBody = await apiRequest("GET", "/v1/positions/OPEN", { query: { symbol: pSymbol, pageSize: "100" } });
            const objPos = extractList(objPosBody).find((r) => String(r.positionId || r.id || "") === gRoundtripPositionId);
            if (objPos) {
                const vQty = Math.abs(Number(objPos.quantity ?? objPos.qty ?? objPos.positionAmount ?? 0));
                if (vQty > 0) {
                    await placeOrderTracked({
                        placeType: "POSITION", type: "MARKET", side: "SELL", symbol: pSymbol, marginAsset: pMarginAsset,
                        quantity: vQty, positionId: gRoundtripPositionId, reduceOnly: true, refId: makeRef("cleanup-pos")
                    });
                    console.log(`  [cleanup] Closed leftover roundtrip position ${gRoundtripPositionId} via reduceOnly close.`);
                }
            }
        }
        catch (objError) {
            console.error(`  [cleanup WARNING] Could not close roundtrip position ${gRoundtripPositionId}: ${redact(formatErr(objError))}. Close it manually in Shark UI!`);
        }
    }

    // B) Find open orders belonging to THIS script run only.
    // An order is ours iff: clientOrderId in allCreatedClientOrderIds (and not pre-existing),
    // OR its row refId is in allRunRefIds / starts with gRunTag.
    let arrRemainingOurs = [];
    try {
        const arrOpenAll = await fetchOpenOrders("", false);
        arrRemainingOurs = arrOpenAll.filter((r) => {
            const vClientOrderId = String(r.clientOrderId || "");
            const vRefId = String(r.refId || "");
            if (preExistingClientOrderIds.has(vClientOrderId) && !allCreatedClientOrderIds.has(vClientOrderId)) {
                return false; // Strictly never touch pre-existing orders.
            }
            if (allCreatedClientOrderIds.has(vClientOrderId)) { return true; }
            if (vRefId && (allRunRefIds.has(vRefId) || vRefId.startsWith(gRunTag))) { return true; }
            return false;
        });

        for (const objOrder of arrRemainingOurs) {
            const vClientOrderId = String(objOrder.clientOrderId || "");
            if (!vClientOrderId) { continue; }
            const vCancel = await cancelByClientOrderIdSafe(vClientOrderId);
            console.log(`  [cleanup] Cancel ${vClientOrderId} (refId=${objOrder.refId || "?"}): ${vCancel.ok ? "OK" : vCancel.message}`);
        }
    }
    catch (objError) {
        console.error(`  [cleanup ERROR] Error during open-order scan/cancel: ${redact(formatErr(objError))}`);
    }

    // C) Final verification pass: check both created clientOrderIds and run refIds.
    let bClean = false;
    for (let vTry = 0; vTry < 3; vTry += 1) {
        if (vTry > 0) { await sleep(1200); }
        try {
            const arrOpenAll = await fetchOpenOrders("", false);
            const arrLeftover = arrOpenAll.filter((r) => {
                const vClientOrderId = String(r.clientOrderId || "");
                const vRefId = String(r.refId || "");
                if (preExistingClientOrderIds.has(vClientOrderId) && !allCreatedClientOrderIds.has(vClientOrderId)) { return false; }
                return allCreatedClientOrderIds.has(vClientOrderId)
                    || (vRefId && (allRunRefIds.has(vRefId) || vRefId.startsWith(gRunTag)));
            });
            if (arrLeftover.length === 0) {
                bClean = true;
                break;
            }
            console.log(`  [cleanup retry ${vTry + 1}] ${arrLeftover.length} script order(s) still open; cancelling by clientOrderId...`);
            for (const objLeft of arrLeftover) {
                if (objLeft.clientOrderId) {
                    await cancelByClientOrderIdSafe(String(objLeft.clientOrderId));
                }
            }
        }
        catch (objError) {
            console.error(`  [cleanup verify error] ${redact(formatErr(objError))}`);
        }
    }

    // Also check whether any of our refIds could exist as open orders WITHOUT refId field on open-orders rows
    // and without clientOrderId captured (extreme timeout edge case) — scan order-history for run refIds.
    if (!bClean || allRunRefIds.size > 0) {
        try {
            const arrHist = extractList(await apiRequest("GET", "/v1/order/order-history", { query: { symbol: pSymbol, pageSize: "100", sortOrder: "desc" } }));
            const vTerminalStatuses = new Set(["CANCELED", "CANCELLED", "FILLED", "REJECTED", "EXPIRED", "CLOSED"]);
            for (const r of arrHist) {
                const vRefId = String(r.refId || "");
                const vClientOrderId = String(r.clientOrderId || "");
                const bIsOurs = (vRefId && (allRunRefIds.has(vRefId) || vRefId.startsWith(gRunTag)))
                    || (vClientOrderId && allCreatedClientOrderIds.has(vClientOrderId) && !preExistingClientOrderIds.has(vClientOrderId));
                if (bIsOurs && r.status && !vTerminalStatuses.has(String(r.status).toUpperCase())) {
                    // Looks non-terminal: check open-orders membership again.
                    const arrOpen = await fetchOpenOrders(pSymbol, true);
                    if (arrOpen.some((o) => String(o.clientOrderId || "") === vClientOrderId)) {
                        await cancelByClientOrderIdSafe(vClientOrderId);
                        bClean = await confirmNotOpen(vClientOrderId, vRefId) && bClean;
                    }
                }
            }
        }
        catch (_e) { /* best-effort secondary check */ }
    }

    if (bClean) {
        record("PASS", "Final cleanup verification", "Zero script-created orders remain open; pre-existing orders untouched.");
    }
    else {
        record("FAIL", "Final cleanup verification", `Some script orders may still be open! Check open-orders for clientOrderIds: ${Array.from(allCreatedClientOrderIds).join(", ")} (run tag ${gRunTag})`);
    }
}

async function main() {
    gCredentials = await resolveCredentials();
    if (!ARGS.marginAssetExplicit) {
        const objWallet = asRecord(unwrapData(await apiRequest("GET", "/v1/wallet/futures-wallet/details"))) || {};
        ARGS.marginAsset = String(objWallet.marginAsset || "USDT").toUpperCase();
    }
    console.log("=================================================================");
    console.log(" Shark Futures Order Smoke Test (Step 2 CLI)");
    console.log("=================================================================");
    console.log(` API base      : ${BASE_URL}`);
    console.log(` Profile       : ${gCredentials.label} | exchange=${gCredentials.exchange} | source=${gCredentials.source} | key=${maskKey(gCredentials.apiKey)}`);
    console.log(` Symbol / Marg.: ${ARGS.symbol} / ${ARGS.marginAsset}`);
    console.log(` Mode          : ${ARGS.readOnly ? "READ-ONLY (zero order writes)" : "WRITE PROBES (place/edit/cancel test orders, then cleanup)"}`);
    console.log(` Roundtrip     : ${ARGS.roundtrip ? "ENABLED (real MARKET fill + reduceOnly close)" : "OFF (default — no real fills attempted)"}`);
    console.log(` Run tag       : ${gRunTag}`);
    console.log("=================================================================");

    // Handle SIGINT gracefully by running cleanup.
    let bInterrupted = false;
    const onSigint = () => {
        if (bInterrupted) { process.exit(130); }
        bInterrupted = true;
        console.log("\n[SIGINT received] Running guaranteed cleanup before exit...");
    };
    process.on("SIGINT", onSigint);

    let pCtx = null;
    try {
        pCtx = await runReadOnlyChecks(ARGS.symbol, ARGS.marginAsset);

        if (!ARGS.readOnly) {
            const bConfirmed = await confirmOrAbort(
                `About to place and cancel test LIMIT/STOP orders of ${gQty} (${ARGS.lots} lots) on ${ARGS.symbol} (${gCredentials.label}). `
                + `Roundtrip is ${ARGS.roundtrip ? "ON" : "OFF"}. All script orders are cleaned up in finally.`
            );
            if (!bConfirmed) {
                console.log("\nConfirmation not given (or non-TTY without --yes). Running cleanup check and exiting without writes.");
            }
            else {
                await runWriteProbes(pCtx, ARGS.symbol, ARGS.marginAsset);
            }
        }
    }
    finally {
        try {
            await runGuaranteedCleanup(ARGS.symbol, ARGS.marginAsset);
        }
        catch (objCleanupError) {
            console.error(`[cleanup fatal error] ${redact(formatErr(objCleanupError))}`);
            record("FAIL", "Cleanup block threw exception", redact(formatErr(objCleanupError)));
        }
        process.off("SIGINT", onSigint);
    }

    console.log("\n================ SUMMARY ================");
    for (const r of gResults) {
        console.log(`${r.status.padEnd(5)} | ${r.name}${r.detail ? ` | ${r.detail}` : ""}`);
    }
    const vPass = gResults.filter((r) => r.status === "PASS").length;
    const vFail = gResults.filter((r) => r.status === "FAIL").length;
    const vInfo = gResults.filter((r) => r.status === "INFO").length;
    const vSkip = gResults.filter((r) => r.status === "SKIP").length;
    console.log("-----------------------------------------");
    console.log(`PASS=${vPass}  FAIL=${vFail}  INFO=${vInfo}  SKIP=${vSkip}`);
    console.log("=========================================");

    process.exitCode = vFail > 0 ? 1 : 0;
}

main().catch((objError) => {
    console.error(`\n[smoke script error] ${redact(formatErr(objError))}`);
    process.exitCode = 1;
});
