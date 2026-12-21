const gSharkOptionsApiBase = "https://api-options.sharkexchange.in/v1";

export interface SharkOptionInstrument {
    symbol: string;
    displayName: string;
    underlying: "BTC" | "ETH";
    quoteCoin: string;
    side: "CE" | "PE";
    strike: number;
    deliveryTime: number;
    expiryLabel: string;
}

export interface SharkOptionQuote {
    symbol: string;
    bid: number | null;
    ask: number | null;
    markPrice: number | null;
}

interface SharkInstrumentRow {
    symbol?: string;
    displayName?: string;
    strikePrice?: string | number;
    baseCoin?: string;
    quoteCoin?: string;
    optionsType?: string;
    deliveryTime?: string | number;
    markPrice?: string | number;
    lastPrice?: string | number;
}

interface SharkOrderBookRow {
    symbol?: string;
    bids?: Array<[string | number, string | number]>;
    asks?: Array<[string | number, string | number]>;
}

function toNumber(pValue: unknown): number | null {
    if (pValue === null || pValue === undefined || pValue === "") {
        return null;
    }
    const vNumber = Number(pValue);
    return Number.isFinite(vNumber) ? vNumber : null;
}

function normalizeUnderlying(pValue: unknown): "BTC" | "ETH" | "" {
    const v = String(pValue || "").trim().toUpperCase();
    if (v === "BTC" || v === "ETH") {
        return v;
    }
    return "";
}

function normalizeSide(pValue: unknown): "CE" | "PE" | "" {
    const v = String(pValue || "").trim().toUpperCase();
    if (v === "CALL" || v === "CE" || v === "C") {
        return "CE";
    }
    if (v === "PUT" || v === "PE" || v === "P") {
        return "PE";
    }
    return "";
}

export function formatSharkExpiryLabel(pDeliveryTimeMs: number): string {
    const objDate = new Date(Number(pDeliveryTimeMs));
    if (Number.isNaN(objDate.getTime())) {
        return String(pDeliveryTimeMs || "");
    }
    const vDay = String(objDate.getUTCDate()).padStart(2, "0");
    const vMonth = objDate.toLocaleString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase();
    const vYear = String(objDate.getUTCFullYear()).slice(-2);
    return `${vDay}${vMonth}${vYear}`;
}

export function toExpiryDateKeyFromMs(pDeliveryTimeMs: number): string {
    const objDate = new Date(Number(pDeliveryTimeMs));
    if (Number.isNaN(objDate.getTime())) {
        return "";
    }
    const vYear = objDate.getUTCFullYear();
    const vMonth = String(objDate.getUTCMonth() + 1).padStart(2, "0");
    const vDay = String(objDate.getUTCDate()).padStart(2, "0");
    return `${vYear}-${vMonth}-${vDay}`;
}

let gLastSharkRequestAtMs = 0;
let gSharkRequestQueue: Promise<void> = Promise.resolve();

async function sleep(pMs: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, pMs));
}

async function throttledFetchSharkJson<T>(pPath: string, pSearchParams?: URLSearchParams): Promise<T> {
    const vRun = async (): Promise<T> => {
        const vMinIntervalMs = 350;
        const vNow = Date.now();
        const vWaitMs = Math.max(0, (gLastSharkRequestAtMs + vMinIntervalMs) - vNow);
        if (vWaitMs > 0) {
            await sleep(vWaitMs);
        }
        gLastSharkRequestAtMs = Date.now();

        const vUrl = `${gSharkOptionsApiBase}${pPath}${pSearchParams ? `?${pSearchParams.toString()}` : ""}`;
        let vLastError: unknown = null;
        for (let vAttempt = 0; vAttempt < 4; vAttempt += 1) {
            const objResponse = await fetch(vUrl, {
                headers: {
                    Accept: "application/json",
                    "User-Agent": "Optionyze/1.0"
                }
            });
            if (objResponse.ok) {
                return objResponse.json() as Promise<T>;
            }

            const vBody = await objResponse.text().catch(() => "");
            const vRetryAfterHeader = Number(objResponse.headers.get("retry-after"));
            const vRetryAfterMs = Number.isFinite(vRetryAfterHeader) && vRetryAfterHeader > 0
                ? vRetryAfterHeader * 1000
                : 0;
            const bRateLimited = objResponse.status === 429 || vBody.includes("error-1015") || vBody.includes("1015");
            const bRetryable = bRateLimited || objResponse.status >= 500;
            vLastError = new Error(`Shark options request failed (${objResponse.status}) for ${pPath}${vBody ? `: ${vBody.slice(0, 120)}` : ""}`);

            if (!bRetryable || vAttempt >= 3) {
                throw vLastError;
            }

            const vBackoffMs = vRetryAfterMs > 0 ? vRetryAfterMs : (1500 * (vAttempt + 1));
            await sleep(Math.min(vBackoffMs, 8000));
        }
        throw vLastError instanceof Error ? vLastError : new Error(`Shark options request failed for ${pPath}`);
    };

    // Serialize Shark requests globally to avoid Cloudflare rate limiting.
    const vNext = gSharkRequestQueue.then(vRun, vRun);
    gSharkRequestQueue = vNext.then(() => undefined, () => undefined);
    return vNext;
}

async function fetchSharkJson<T>(pPath: string, pSearchParams?: URLSearchParams): Promise<T> {
    return throttledFetchSharkJson<T>(pPath, pSearchParams);
}

let gDeliveryTimesCache = new Map<string, { expiresAtMs: number; rows: number[] }>();

export async function listSharkDeliveryTimes(pBaseCoin: "BTC" | "ETH", pQuoteCoin = "USDT"): Promise<number[]> {
    const vBaseCoin = normalizeUnderlying(pBaseCoin);
    const vQuoteCoin = String(pQuoteCoin || "").trim().toUpperCase() || "USDT";
    const vKey = `${vBaseCoin}:${vQuoteCoin}`;
    const vNow = Date.now();
    const objCached = gDeliveryTimesCache.get(vKey);
    if (objCached && objCached.expiresAtMs > vNow) {
        return objCached.rows;
    }
    const objParams = new URLSearchParams({ baseCoin: vBaseCoin, quoteCoin: vQuoteCoin });
    const arrRows = await fetchSharkJson<number[]>("/exchange/delivery-times", objParams);
    const arrTimes = (Array.isArray(arrRows) ? arrRows : [])
        .map((pRow) => Math.floor(Number(pRow)))
        .filter((pRow) => Number.isFinite(pRow) && pRow > 0)
        .sort((a, b) => a - b);
    gDeliveryTimesCache.set(vKey, { expiresAtMs: vNow + 60_000, rows: arrTimes });
    return arrTimes;
}

let gInstrumentCache = new Map<string, { expiresAtMs: number; rows: SharkOptionInstrument[] }>();

export async function listSharkOptionInstruments(
    pBaseCoin: "BTC" | "ETH",
    pDeliveryTimeMs: number,
    pQuoteCoin = "USDT"
): Promise<SharkOptionInstrument[]> {
    const vBaseCoin = normalizeUnderlying(pBaseCoin);
    const vQuoteCoin = String(pQuoteCoin || "").trim().toUpperCase() || "USDT";
    const vDeliveryTime = Math.floor(Number(pDeliveryTimeMs));
    const vKey = `${vBaseCoin}:${vQuoteCoin}:${vDeliveryTime}`;
    const vNow = Date.now();
    const objCached = gInstrumentCache.get(vKey);
    if (objCached && objCached.expiresAtMs > vNow) {
        return objCached.rows;
    }
    const objParams = new URLSearchParams({
        baseCoin: vBaseCoin,
        quoteCoin: vQuoteCoin,
        deliveryTime: String(vDeliveryTime)
    });
    const arrRows = await fetchSharkJson<SharkInstrumentRow[]>("/exchange/instrument-info", objParams);
    const arrOut: SharkOptionInstrument[] = [];
    for (const objRow of (Array.isArray(arrRows) ? arrRows : [])) {
        const vSymbol = String(objRow.symbol || "").trim().toUpperCase();
        const vSide = normalizeSide(objRow.optionsType);
        const vStrike = Number(objRow.strikePrice);
        const vUnderlying = normalizeUnderlying(objRow.baseCoin) || vBaseCoin;
        if (!vSymbol || !vSide || !Number.isFinite(vStrike) || vStrike <= 0 || !vUnderlying) {
            continue;
        }
        arrOut.push({
            symbol: vSymbol,
            displayName: String(objRow.displayName || vSymbol).trim(),
            underlying: vUnderlying,
            quoteCoin: vQuoteCoin,
            side: vSide,
            strike: vStrike,
            deliveryTime: Math.floor(Number(objRow.deliveryTime || vDeliveryTime)),
            expiryLabel: formatSharkExpiryLabel(Math.floor(Number(objRow.deliveryTime || vDeliveryTime)))
        });
    }
    arrOut.sort((a, b) => a.strike - b.strike || a.side.localeCompare(b.side));
    gInstrumentCache.set(vKey, { expiresAtMs: vNow + 60_000, rows: arrOut });
    return arrOut;
}

let gOrderBookCache = new Map<string, { expiresAtMs: number; value: SharkOptionQuote }>();

export async function getSharkOrderBookQuote(pSymbol: string): Promise<SharkOptionQuote> {
    const vSymbol = String(pSymbol || "").trim().toUpperCase();
    if (!vSymbol) {
        return { symbol: vSymbol, bid: null, ask: null, markPrice: null };
    }
    const vNow = Date.now();
    const objCached = gOrderBookCache.get(vSymbol);
    if (objCached && objCached.expiresAtMs > vNow) {
        return objCached.value;
    }

    const objParams = new URLSearchParams({ symbol: vSymbol });
    const objBook = await fetchSharkJson<SharkOrderBookRow>("/market/orderBook", objParams);
    const arrBids = Array.isArray(objBook?.bids) ? objBook.bids : [];
    const arrAsks = Array.isArray(objBook?.asks) ? objBook.asks : [];
    const vBid = arrBids.length > 0 ? toNumber(arrBids[0]?.[0]) : null;
    const vAsk = arrAsks.length > 0 ? toNumber(arrAsks[0]?.[0]) : null;
    const objQuote: SharkOptionQuote = {
        symbol: String(objBook?.symbol || vSymbol).trim().toUpperCase(),
        bid: vBid !== null && vBid > 0 ? vBid : null,
        ask: vAsk !== null && vAsk > 0 ? vAsk : null,
        markPrice: null
    };
    gOrderBookCache.set(vSymbol, { expiresAtMs: vNow + 10_000, value: objQuote });
    return objQuote;
}

export async function getSharkQuotesForSymbols(pSymbols: string[], pConcurrency = 1): Promise<Map<string, SharkOptionQuote>> {
    const arrSymbols = Array.from(new Set((Array.isArray(pSymbols) ? pSymbols : []).map((p) => String(p || "").trim().toUpperCase()).filter(Boolean)));
    const mapOut = new Map<string, SharkOptionQuote>();
    let vIndex = 0;

    async function worker(): Promise<void> {
        while (vIndex < arrSymbols.length) {
            const vCurrent = vIndex;
            vIndex += 1;
            const vSymbol = arrSymbols[vCurrent];
            try {
                const objQuote = await getSharkOrderBookQuote(vSymbol);
                mapOut.set(vSymbol, objQuote);
            } catch (_objError) {
                mapOut.set(vSymbol, { symbol: vSymbol, bid: null, ask: null, markPrice: null });
            }
        }
    }

    const arrWorkers: Promise<void>[] = [];
    const vWorkerCount = Math.max(1, Math.min(pConcurrency, arrSymbols.length || 1));
    for (let i = 0; i < vWorkerCount; i += 1) {
        arrWorkers.push(worker());
    }
    await Promise.all(arrWorkers);
    return mapOut;
}
