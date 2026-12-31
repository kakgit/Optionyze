import dns from "node:dns";
import type { DeltaCandleRow } from "./delta-market-data-client";
import type { FvgTimeframe } from "./fvg-detector";

// Keep Shark egress on the whitelisted IPv4 address (matches shark-futures-client).
dns.setDefaultResultOrder("ipv4first");

const gSharkFuturesApiBase = "https://api.sharkexchange.in";
const gRequestSpacingMs = 250;
const gRequestTimeoutMs = 10000;
const gMaxAttempts = 3;
const gKlineCacheTtlMs = 4000;
const gQuoteCacheTtlMs = 1500;

export interface SharkFuturesQuote {
    symbol: string;
    bestBid: number;
    bestAsk: number;
    midPrice: number;
    lastPrice: number;
    updatedAtMs: number;
}

interface SharkKlineRow {
    startTime?: string | number;
    open?: string | number;
    high?: string | number;
    low?: string | number;
    close?: string | number;
    volume?: string | number;
}

let gLastSharkFuturesRequestAtMs = 0;
let gSharkFuturesQueue: Promise<void> = Promise.resolve();

const gKlineCache = new Map<string, { expiresAtMs: number; rows: DeltaCandleRow[] }>();
const gKlineInFlight = new Map<string, Promise<DeltaCandleRow[]>>();

let gQuoteCache: { expiresAtMs: number; quote: SharkFuturesQuote } | null = null;
let gQuoteInFlight: Promise<SharkFuturesQuote> | null = null;

function sleep(pMs: number): Promise<void> {
    return new Promise((pResolve) => setTimeout(pResolve, pMs));
}

function toFinitePositive(pValue: unknown): number {
    const vNumber = Number(pValue);
    return Number.isFinite(vNumber) && vNumber > 0 ? vNumber : 0;
}

async function requestSharkFuturesJson<T>(
    pMethod: "GET" | "POST",
    pPath: string,
    pQuery?: Record<string, string>,
    pBody?: Record<string, unknown>
): Promise<T> {
    const vRun = async (): Promise<T> => {
        const vWaitMs = Math.max(0, (gLastSharkFuturesRequestAtMs + gRequestSpacingMs) - Date.now());
        if (vWaitMs > 0) {
            await sleep(vWaitMs);
        }
        gLastSharkFuturesRequestAtMs = Date.now();

        const objQuery = new URLSearchParams(pQuery || {});
        const vQueryString = objQuery.toString();
        const vUrl = `${gSharkFuturesApiBase}${pPath}${vQueryString ? `?${vQueryString}` : ""}`;
        const vBodyText = pBody ? JSON.stringify(pBody) : undefined;
        let vLastError: unknown = null;

        for (let vAttempt = 0; vAttempt < gMaxAttempts; vAttempt += 1) {
            let objResponse: Response;
            try {
                objResponse = await fetch(vUrl, {
                    method: pMethod,
                    headers: {
                        Accept: "application/json",
                        "User-Agent": "Optionyze/1.0",
                        ...(vBodyText ? { "Content-Type": "application/json" } : {})
                    },
                    body: vBodyText,
                    signal: AbortSignal.timeout(gRequestTimeoutMs)
                });
            }
            catch (objError) {
                vLastError = objError;
                if (vAttempt >= gMaxAttempts - 1) {
                    break;
                }
                await sleep(1000 * (vAttempt + 1));
                continue;
            }

            // Shark klines returns HTTP 201 on success; objResponse.ok covers both 200 and 201.
            if (objResponse.ok) {
                return await objResponse.json() as T;
            }

            const vText = await objResponse.text().catch(() => "");
            const vRetryAfterSec = Number(objResponse.headers.get("retry-after"));
            const bRetryable = objResponse.status === 429 || objResponse.status >= 500;
            vLastError = new Error(`Shark futures ${pPath} failed (${objResponse.status})${vText ? `: ${vText.slice(0, 160)}` : ""}`);

            if (!bRetryable || vAttempt >= gMaxAttempts - 1) {
                break;
            }

            const vBackoffMs = Number.isFinite(vRetryAfterSec) && vRetryAfterSec > 0
                ? Math.min(vRetryAfterSec * 1000, 8000)
                : 1200 * (vAttempt + 1);
            await sleep(vBackoffMs);
        }
        throw vLastError instanceof Error ? vLastError : new Error(`Shark futures ${pPath} request failed.`);
    };

    const vNext = gSharkFuturesQueue.then(vRun, vRun);
    gSharkFuturesQueue = vNext.then(() => undefined, () => undefined);
    return vNext;
}

function mapKlineRows(pRows: unknown): DeltaCandleRow[] {
    const arrSource = Array.isArray(pRows)
        ? pRows
        : (pRows && typeof pRows === "object" && Array.isArray((pRows as { data?: unknown }).data)
            ? (pRows as { data: unknown[] }).data
            : []);

    const objByTime = new Map<number, DeltaCandleRow>();
    for (const pItem of arrSource) {
        if (!pItem || typeof pItem !== "object") { continue; }
        const objRow = pItem as SharkKlineRow;
        const vRawStart = Number(objRow.startTime);
        const vTimeSec = Number.isFinite(vRawStart) && vRawStart > 0
            ? Math.floor(vRawStart > 1e11 ? vRawStart / 1000 : vRawStart)
            : 0;
        const vOpen = toFinitePositive(objRow.open);
        const vHigh = toFinitePositive(objRow.high);
        const vLow = toFinitePositive(objRow.low);
        const vClose = toFinitePositive(objRow.close);
        if (!vTimeSec || !vOpen || !vHigh || !vLow || !vClose) { continue; }
        objByTime.set(vTimeSec, {
            time: vTimeSec,
            open: vOpen,
            high: vHigh,
            low: vLow,
            close: vClose,
            volume: Number.isFinite(Number(objRow.volume)) ? Number(objRow.volume) : 0
        });
    }

    return Array.from(objByTime.values()).sort((pLeft, pRight) => pLeft.time - pRight.time);
}

function aggregateTwoMinuteCandles(pOneMinuteCandles: DeltaCandleRow[]): DeltaCandleRow[] {
    const objBuckets = new Map<number, { candle: DeltaCandleRow; count: number }>();
    const arrSorted = pOneMinuteCandles.slice().sort((pLeft, pRight) => pLeft.time - pRight.time);
    for (const objRow of arrSorted) {
        const vBucket = Math.floor(objRow.time / 120) * 120;
        const objExisting = objBuckets.get(vBucket);
        if (!objExisting) {
            objBuckets.set(vBucket, {
                candle: { ...objRow, time: vBucket },
                count: 1
            });
        }
        else {
            objExisting.candle.high = Math.max(objExisting.candle.high, objRow.high);
            objExisting.candle.low = Math.min(objExisting.candle.low, objRow.low);
            objExisting.candle.close = objRow.close;
            objExisting.candle.volume = Number((objExisting.candle.volume + objRow.volume).toFixed(6));
            objExisting.count += 1;
        }
    }

    const arrAll = Array.from(objBuckets.values()).sort((pLeft, pRight) => pLeft.candle.time - pRight.candle.time);
    const arrComplete = arrAll.filter((pEntry) => pEntry.count >= 2).map((pEntry) => pEntry.candle);
    // Complete 1m pairs are preferred; fall back to partial pairs only if history is sparse.
    const arrSelected = arrComplete.length >= 22 ? arrComplete : arrAll.map((pEntry) => pEntry.candle);
    return arrSelected.slice(-40);
}

async function fetchSharkKlinesUncached(
    pSymbol: string,
    pTimeframe: FvgTimeframe
): Promise<DeltaCandleRow[]> {
    if (pTimeframe === "2m") {
        // Shark futures klines rejects interval=2m; build exact UTC-aligned 2m bars from 1m candles.
        const arrOneMinute = mapKlineRows(await requestSharkFuturesJson<unknown>(
            "POST",
            "/v1/market/klines",
            { priceType: "LAST_PRICE" },
            { pair: pSymbol, interval: "1m", limit: 64 }
        ));
        return aggregateTwoMinuteCandles(arrOneMinute);
    }

    return (await mapKlineRows(await requestSharkFuturesJson<unknown>(
        "POST",
        "/v1/market/klines",
        { priceType: "LAST_PRICE" },
        { pair: pSymbol, interval: pTimeframe, limit: 40 }
    ))).slice(-40);
}

export async function fetchSharkFuturesCandles(
    pSymbol: string,
    pTimeframe: FvgTimeframe
): Promise<DeltaCandleRow[]> {
    const vSymbol = String(pSymbol || "BTCUSDT").trim().toUpperCase() || "BTCUSDT";
    const vKey = `${vSymbol}:${pTimeframe}`;
    const vNow = Date.now();
    const objCached = gKlineCache.get(vKey);
    if (objCached && objCached.expiresAtMs > vNow) {
        return objCached.rows.map((pRow) => ({ ...pRow }));
    }

    const objExistingFlight = gKlineInFlight.get(vKey);
    if (objExistingFlight) {
        return (await objExistingFlight).map((pRow) => ({ ...pRow }));
    }

    const vFlight = fetchSharkKlinesUncached(vSymbol, pTimeframe)
        .then((arrRows) => {
            gKlineCache.set(vKey, { expiresAtMs: Date.now() + gKlineCacheTtlMs, rows: arrRows });
            return arrRows;
        })
        .finally(() => {
            gKlineInFlight.delete(vKey);
        });
    gKlineInFlight.set(vKey, vFlight);
    return (await vFlight).map((pRow) => ({ ...pRow }));
}

function extractBestLevels(pDepthData: unknown): { bestBid: number; bestAsk: number } {
    const objData = (pDepthData && typeof pDepthData === "object" ? pDepthData : {}) as Record<string, unknown>;
    const objBook = (objData.data && typeof objData.data === "object" ? objData.data : objData) as Record<string, unknown>;
    const arrBids = Array.isArray(objBook.b) ? objBook.b : (Array.isArray(objBook.bids) ? objBook.bids : []);
    const arrAsks = Array.isArray(objBook.a) ? objBook.a : (Array.isArray(objBook.asks) ? objBook.asks : []);

    // Shark's depth arrays are sorted ascending (b worst->best, a best->worst). Compute
    // max bid / min ask explicitly instead of assuming a fixed array index.
    let vBestBid = 0;
    for (const pLevel of arrBids) {
        const vPrice = Array.isArray(pLevel) ? toFinitePositive(pLevel[0]) : 0;
        if (vPrice > vBestBid) { vBestBid = vPrice; }
    }

    let vBestAsk = Number.POSITIVE_INFINITY;
    for (const pLevel of arrAsks) {
        const vPrice = Array.isArray(pLevel) ? toFinitePositive(pLevel[0]) : 0;
        if (vPrice > 0 && vPrice < vBestAsk) { vBestAsk = vPrice; }
    }

    return { bestBid: vBestBid, bestAsk: Number.isFinite(vBestAsk) ? vBestAsk : 0 };
}

export async function fetchSharkFuturesQuote(pSymbol = "BTCUSDT"): Promise<SharkFuturesQuote> {
    const vSymbol = String(pSymbol || "BTCUSDT").trim().toUpperCase() || "BTCUSDT";
    const vNow = Date.now();
    if (gQuoteCache && gQuoteCache.quote.symbol === vSymbol && gQuoteCache.expiresAtMs > vNow) {
        return { ...gQuoteCache.quote };
    }
    if (gQuoteInFlight) {
        return { ...(await gQuoteInFlight) };
    }

    const vFlight = (async (): Promise<SharkFuturesQuote> => {
        const objDepth = await requestSharkFuturesJson<unknown>("GET", `/v1/market/depth/${encodeURIComponent(vSymbol)}`);
        const { bestBid, bestAsk } = extractBestLevels(objDepth);
        if (!(bestBid > 0) || !(bestAsk > 0)) {
            throw new Error(`Shark futures depth for ${vSymbol} did not return a valid Bid/Ask.`);
        }
        const vMid = Number(((bestBid + bestAsk) / 2).toFixed(4));

        let vLastPrice = vMid;
        try {
            const objTicker = await requestSharkFuturesJson<{ data?: { c?: string | number } }>(
                "GET",
                `/v1/market/ticker24Hr/${encodeURIComponent(vSymbol)}`
            );
            const vTickerLast = toFinitePositive(objTicker?.data?.c);
            if (vTickerLast > 0) { vLastPrice = vTickerLast; }
        }
        catch (_objTickerError) {
            // Depth midpoint is a reliable fallback when 24hr ticker is unavailable.
        }

        const objQuote: SharkFuturesQuote = {
            symbol: vSymbol,
            bestBid,
            bestAsk,
            midPrice: vMid,
            lastPrice: vLastPrice,
            updatedAtMs: Date.now()
        };
        gQuoteCache = { expiresAtMs: Date.now() + gQuoteCacheTtlMs, quote: objQuote };
        return objQuote;
    })().finally(() => {
        gQuoteInFlight = null;
    });

    gQuoteInFlight = vFlight;
    return { ...(await vFlight) };
}

let gConversionRateCache: { expiresAtMs: number; rates: Record<string, number> } | null = null;
let gConversionRateInFlight: Promise<Record<string, number>> | null = null;

async function fetchSharkConversionRates(): Promise<Record<string, number>> {
    const vNow = Date.now();
    if (gConversionRateCache && gConversionRateCache.expiresAtMs > vNow) {
        return gConversionRateCache.rates;
    }
    if (gConversionRateInFlight) {
        return gConversionRateInFlight;
    }
    const vFlight = (async (): Promise<Record<string, number>> => {
        const objInfo = await requestSharkFuturesJson<{ conversionRates?: Record<string, unknown> }>(
            "GET",
            "/v1/exchange/exchangeInfo"
        );
        const objRates: Record<string, number> = {};
        for (const [vKey, vRaw] of Object.entries(objInfo?.conversionRates || {})) {
            const vRate = toFinitePositive(vRaw);
            if (vRate > 0) { objRates[vKey] = vRate; }
        }
        gConversionRateCache = { expiresAtMs: Date.now() + 5 * 60 * 1000, rates: objRates };
        return objRates;
    })().finally(() => {
        gConversionRateInFlight = null;
    });
    gConversionRateInFlight = vFlight;
    return vFlight;
}

// Returns how many USDT one unit of pMarginAsset is worth (e.g. INR -> 1/106).
// Returns 0 when the rate is unavailable.
export async function getSharkMarginAssetUsdtRate(pMarginAsset: string): Promise<number> {
    const vAsset = String(pMarginAsset || "").trim().toUpperCase();
    if (!vAsset || vAsset === "USDT") { return 0; }
    try {
        const objRates = await fetchSharkConversionRates();
        const vRate = toFinitePositive(objRates[`${vAsset}_MARGIN_USDT`] ?? objRates[`${vAsset}_SETTLEMENT_USDT`]);
        return vRate > 0 ? 1 / vRate : 0;
    }
    catch (_objError) {
        return 0;
    }
}
