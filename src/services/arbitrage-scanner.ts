import {
    getDeltaSpotPrice,
    listDeltaOptionChain,
    listDeltaOptionExpiries,
    type DeltaOptionChainRow,
    type DeltaOptionExpiry
} from "./delta-options-client";
import {
    getBybitQuotesForSymbols,
    listBybitOptionInstruments,
    listBybitOptionsDeliveryTimes,
    toBybitExpiryDateKeyFromMs,
    type BybitOptionInstrument
} from "./bybit-options-client";

export type ArbitrageUnderlying = "BTC" | "ETH" | "XAUT";
export type ArbitrageSide = "CE" | "PE";
export type ArbitrageExpiryBucket = "daily" | "next_day" | "weekly" | "next_week";

export interface ArbitrageRow {
    underlying: ArbitrageUnderlying;
    side: ArbitrageSide;
    expiryBucket: ArbitrageExpiryBucket;
    expiryBucketLabel: string;
    expiryDateKey: string;
    expiryLabel: string;
    strike: number;
    bybitBid: number | null;
    bybitAsk: number | null;
    deltaBid: number | null;
    deltaAsk: number | null;
    bybitSymbol: string;
    deltaSymbol: string;
}

export interface ArbitrageSnapshot {
    status: "ok" | "partial" | "error";
    generatedAt: string;
    rows: ArbitrageRow[];
    warnings: string[];
    meta: {
        bucketCount: number;
        hideItm: boolean;
        daily: boolean;
        nextDay: boolean;
        weekly: boolean;
        nextWeek: boolean;
    };
}

interface BucketSelection {
    bucket: ArbitrageExpiryBucket;
    bucketLabel: string;
    expiryDateKey: string;
    bybitDeliveryTime: number;
    deltaExpiry: DeltaOptionExpiry;
}

const gBucketOrder: Array<{ bucket: ArbitrageExpiryBucket; label: string }> = [
    { bucket: "daily", label: "Daily" },
    { bucket: "next_day", label: "Next Day" },
    { bucket: "weekly", label: "Weekly" },
    { bucket: "next_week", label: "Next Week" }
];

function toIsoDateKeyFromDdMmYyyy(pExpiryLabelDdMmYyyy: string): string {
    const arrParts = String(pExpiryLabelDdMmYyyy || "").trim().split("-");
    if (arrParts.length !== 3) {
        return "";
    }
    const vDay = String(arrParts[0] || "").padStart(2, "0");
    const vMonth = String(arrParts[1] || "").padStart(2, "0");
    const vYear = String(arrParts[2] || "").trim();
    if (vYear.length !== 4) {
        return "";
    }
    return `${vYear}-${vMonth}-${vDay}`;
}

function getUtcWeekday(pDateKey: string): number {
    const vDate = new Date(`${pDateKey}T00:00:00Z`);
    if (Number.isNaN(vDate.getTime())) {
        return -1;
    }
    return vDate.getUTCDay();
}

function isWeeklyExpiryDate(pDateKey: string): boolean {
    // Weekly crypto options are commonly Friday expiries.
    return getUtcWeekday(pDateKey) === 5;
}

function pickCommonBuckets(
    pBybitDeliveryTimes: number[],
    pDeltaExpiries: DeltaOptionExpiry[]
): BucketSelection[] {
    const mapDeltaByDate = new Map<string, DeltaOptionExpiry>();
    for (const objExpiry of pDeltaExpiries) {
        const vKey = String(objExpiry.dateKey || "").trim();
        if (vKey && !mapDeltaByDate.has(vKey)) {
            mapDeltaByDate.set(vKey, objExpiry);
        }
    }

    const mapBybitByDate = new Map<string, number>();
    for (const vDeliveryTime of pBybitDeliveryTimes) {
        const vKey = toBybitExpiryDateKeyFromMs(vDeliveryTime);
        if (vKey && !mapBybitByDate.has(vKey)) {
            mapBybitByDate.set(vKey, vDeliveryTime);
        }
    }

    const arrCommonDateKeys = Array.from(mapBybitByDate.keys())
        .filter((pKey) => mapDeltaByDate.has(pKey))
        .sort((a, b) => a.localeCompare(b));

    if (arrCommonDateKeys.length === 0) {
        return [];
    }

    const vDaily = arrCommonDateKeys[0] || "";
    const vNextDay = arrCommonDateKeys.find((pKey) => pKey > vDaily) || "";

    const arrWeeklyCandidates = arrCommonDateKeys.filter((pKey) => isWeeklyExpiryDate(pKey));
    const vWeekly = arrWeeklyCandidates.find((pKey) => pKey >= vDaily) || "";
    const vNextWeek = arrWeeklyCandidates.find((pKey) => vWeekly && pKey > vWeekly) || "";

    const arrSelected: Array<{ bucket: ArbitrageExpiryBucket; label: string; dateKey: string }> = [];
    const setUsed = new Set<string>();

    function addBucket(pBucket: ArbitrageExpiryBucket, pLabel: string, pDateKey: string): void {
        const vKey = String(pDateKey || "").trim();
        if (!vKey) {
            return;
        }
        // Avoid repeating the same expiry across multiple buckets (e.g. next day is also weekly).
        if (arrSelected.some((pRow) => pRow.dateKey === vKey)) {
            return;
        }
        if (setUsed.has(`${pBucket}:${vKey}`)) {
            return;
        }
        setUsed.add(`${pBucket}:${vKey}`);
        arrSelected.push({ bucket: pBucket, label: pLabel, dateKey: vKey });
    }

    addBucket("daily", "Daily", vDaily);
    addBucket("next_day", "Next Day", vNextDay);
    addBucket("weekly", "Weekly", vWeekly);
    addBucket("next_week", "Next Week", vNextWeek);

    // Fallback: if weekly buckets missing, fill from remaining common dates (still labeled clearly).
    for (const objDef of gBucketOrder) {
        if (arrSelected.some((pRow) => pRow.bucket === objDef.bucket)) {
            continue;
        }
        const vFallback = arrCommonDateKeys.find((pKey) => !arrSelected.some((pRow) => pRow.dateKey === pKey));
        if (vFallback) {
            addBucket(objDef.bucket, objDef.label, vFallback);
        }
    }

    return arrSelected
        .map((pRow) => {
            const objDelta = mapDeltaByDate.get(pRow.dateKey);
            const vBybitDelivery = mapBybitByDate.get(pRow.dateKey);
            if (!objDelta || !vBybitDelivery) {
                return null;
            }
            return {
                bucket: pRow.bucket,
                bucketLabel: pRow.label,
                expiryDateKey: pRow.dateKey,
                bybitDeliveryTime: vBybitDelivery,
                deltaExpiry: objDelta
            } as BucketSelection;
        })
        .filter((pRow): pRow is BucketSelection => Boolean(pRow));
}

function toDeltaSide(pSide: ArbitrageSide): "call" | "put" {
    return pSide === "CE" ? "call" : "put";
}

function isItmStrike(pSide: ArbitrageSide, pStrike: number, pSpotPrice: number | null): boolean {
    if (!Number.isFinite(pStrike) || pSpotPrice === null || !Number.isFinite(pSpotPrice) || pSpotPrice <= 0) {
        return false;
    }
    if (pSide === "CE") {
        return pStrike < pSpotPrice;
    }
    return pStrike > pSpotPrice;
}

async function buildRowsForUnderlying(
    pUnderlying: ArbitrageUnderlying,
    pHideItm: boolean,
    pEnabledBuckets: Set<ArbitrageExpiryBucket>,
    pForceRefresh = false
): Promise<{ rows: ArbitrageRow[]; warnings: string[] }> {
    const arrWarnings: string[] = [];
    const [arrBybitDeliveryTimes, arrDeltaExpiries, vSpotPrice] = await Promise.all([
        listBybitOptionsDeliveryTimes(pUnderlying, "USDT"),
        listDeltaOptionExpiries(pUnderlying),
        getDeltaSpotPrice(pUnderlying)
    ]);

    const arrBuckets = pickCommonBuckets(arrBybitDeliveryTimes, arrDeltaExpiries).filter((pBucket) => pEnabledBuckets.has(pBucket.bucket));
    if (arrBuckets.length === 0) {
        arrWarnings.push(`${pUnderlying}: no common expiries found for selected buckets.`);
        return { rows: [], warnings: arrWarnings };
    }

    const arrRows: ArbitrageRow[] = [];
    const arrSides: ArbitrageSide[] = ["CE", "PE"];

    for (const objBucket of arrBuckets) {
        for (const vSide of arrSides) {
            try {
                const [arrBybitInstruments, objDeltaChain] = await Promise.all([
                    listBybitOptionInstruments(pUnderlying, objBucket.bybitDeliveryTime, "USDT"),
                    listDeltaOptionChain(pUnderlying, objBucket.deltaExpiry.expiryLabel, toDeltaSide(vSide))
                ]);

                const arrBybitSide = arrBybitInstruments.filter((pRow) => pRow.side === vSide);
                const mapBybitByStrike = new Map<number, BybitOptionInstrument>();
                for (const objInst of arrBybitSide) {
                    if (!mapBybitByStrike.has(objInst.strike)) {
                        mapBybitByStrike.set(objInst.strike, objInst);
                    }
                }

                const mapDeltaByStrike = new Map<number, DeltaOptionChainRow>();
                for (const objRow of objDeltaChain.rows) {
                    if (!mapDeltaByStrike.has(objRow.strike)) {
                        mapDeltaByStrike.set(objRow.strike, objRow);
                    }
                }

                const arrCommonStrikes = limitStrikesAroundMiddle(
                    Array.from(mapBybitByStrike.keys())
                        .filter((pStrike) => mapDeltaByStrike.has(pStrike))
                        .filter((pStrike) => !pHideItm || !isItmStrike(vSide, pStrike, vSpotPrice))
                        .sort((a, b) => a - b),
                    30
                );

                // Only fetch Bybit quotes for common strikes (keeps request count bounded).
                const arrCommonBybitSymbols = arrCommonStrikes
                    .map((pStrike) => mapBybitByStrike.get(pStrike)?.symbol || "")
                    .filter(Boolean);
                const mapBybitQuotes = await getBybitQuotesForSymbols(arrCommonBybitSymbols, 2, pForceRefresh);

                for (const vStrike of arrCommonStrikes) {
                    const objBybit = mapBybitByStrike.get(vStrike);
                    const objDelta = mapDeltaByStrike.get(vStrike);
                    if (!objBybit || !objDelta) {
                        continue;
                    }
                    const objQuote = mapBybitQuotes.get(objBybit.symbol);
                    const vBybitBid = objQuote?.bid ?? null;
                    const vBybitAsk = objQuote?.ask ?? null;
                    const vDeltaBid = objDelta.bid ?? null;
                    const vDeltaAsk = objDelta.ask ?? null;
                    // Drop rows with missing/invalid quotes and bids below $1 on either exchange.
                    const vInvalidBybitBid = vBybitBid === null || !Number.isFinite(vBybitBid) || vBybitBid < 1;
                    const vInvalidBybitAsk = vBybitAsk === null || !Number.isFinite(vBybitAsk) || vBybitAsk <= 0;
                    const vInvalidDeltaBid = vDeltaBid === null || !Number.isFinite(vDeltaBid) || vDeltaBid < 1;
                    if (vInvalidBybitBid || vInvalidBybitAsk || vInvalidDeltaBid) {
                        continue;
                    }
                    arrRows.push({
                        underlying: pUnderlying,
                        side: vSide,
                        expiryBucket: objBucket.bucket,
                        expiryBucketLabel: objBucket.bucketLabel,
                        expiryDateKey: objBucket.expiryDateKey,
                        expiryLabel: objBucket.deltaExpiry.expiryLabel,
                        strike: vStrike,
                        bybitBid: vBybitBid,
                        bybitAsk: vBybitAsk,
                        deltaBid: vDeltaBid,
                        deltaAsk: vDeltaAsk,
                        bybitSymbol: objBybit.symbol,
                        deltaSymbol: objDelta.symbol
                    });
                }
            } catch (objError) {
                const vMessage = objError instanceof Error ? objError.message : "Unknown error";
                arrWarnings.push(`${pUnderlying} ${objBucket.bucketLabel} ${vSide}: ${vMessage}`);
            }
        }
    }

    arrRows.sort((a, b) => {
        const vBucketDiff = gBucketOrder.findIndex((p) => p.bucket === a.expiryBucket) - gBucketOrder.findIndex((p) => p.bucket === b.expiryBucket);
        if (vBucketDiff !== 0) return vBucketDiff;
        if (a.side !== b.side) return a.side.localeCompare(b.side);
        return a.strike - b.strike;
    });

    return { rows: arrRows, warnings: arrWarnings };
}

let gSnapshotCache: { expiresAtMs: number; key: string; value: ArbitrageSnapshot } | null = null;
let gSnapshotInFlight: { key: string; promise: Promise<ArbitrageSnapshot> } | null = null;

function getSnapshotCacheKey(
    pHideItm: boolean,
    pDaily: boolean,
    pNextDay: boolean,
    pWeekly: boolean,
    pNextWeek: boolean
): string {
    return [
        pHideItm ? "1" : "0",
        pDaily ? "1" : "0",
        pNextDay ? "1" : "0",
        pWeekly ? "1" : "0",
        pNextWeek ? "1" : "0"
    ].join(":");
}

function limitStrikesAroundMiddle(pStrikes: number[], pMaxCount: number): number[] {
    if (pStrikes.length <= pMaxCount) {
        return pStrikes;
    }
    const vMidIndex = Math.floor(pStrikes.length / 2);
    const vHalf = Math.floor(pMaxCount / 2);
    const vStart = Math.max(0, Math.min(vMidIndex - vHalf, pStrikes.length - pMaxCount));
    const vEnd = vStart + pMaxCount;
    return pStrikes.slice(vStart, vEnd);
}

export async function getArbitrageSnapshot(pInput?: {
    hideItm?: boolean;
    daily?: boolean;
    nextDay?: boolean;
    weekly?: boolean;
    nextWeek?: boolean;
}, pOptions?: { forceRefresh?: boolean }): Promise<ArbitrageSnapshot> {
    const objMeta = {
        bucketCount: 4,
        hideItm: pInput?.hideItm !== false,
        daily: pInput?.daily !== false,
        nextDay: pInput?.nextDay !== false,
        weekly: pInput?.weekly !== false,
        nextWeek: pInput?.nextWeek !== false
    };

    const vCacheKey = getSnapshotCacheKey(objMeta.hideItm, objMeta.daily, objMeta.nextDay, objMeta.weekly, objMeta.nextWeek);
    const vNow = Date.now();
    const vForceRefresh = Boolean(pOptions?.forceRefresh);
    if (!vForceRefresh && gSnapshotCache && gSnapshotCache.key === vCacheKey && gSnapshotCache.expiresAtMs > vNow) {
        return gSnapshotCache.value;
    }
    if (gSnapshotInFlight && gSnapshotInFlight.key === vCacheKey) {
        return gSnapshotInFlight.promise;
    }

    const vPromise = (async (): Promise<ArbitrageSnapshot> => {
        const arrUnderlyings: ArbitrageUnderlying[] = ["BTC", "ETH", "XAUT"];
        const setEnabledBuckets = new Set<ArbitrageExpiryBucket>();
        if (objMeta.daily) setEnabledBuckets.add("daily");
        if (objMeta.nextDay) setEnabledBuckets.add("next_day");
        if (objMeta.weekly) setEnabledBuckets.add("weekly");
        if (objMeta.nextWeek) setEnabledBuckets.add("next_week");

        if (setEnabledBuckets.size === 0) {
            const objEmptySnapshot: ArbitrageSnapshot = {
                status: "ok",
                generatedAt: new Date().toISOString(),
                rows: [],
                warnings: ["No expiry buckets selected."],
                meta: objMeta
            };
            gSnapshotCache = {
                expiresAtMs: Date.now() + 8000,
                key: vCacheKey,
                value: objEmptySnapshot
            };
            return objEmptySnapshot;
        }

        const arrResults = await Promise.allSettled(arrUnderlyings.map((pUnderlying) => buildRowsForUnderlying(pUnderlying, objMeta.hideItm, setEnabledBuckets, vForceRefresh)));
        const arrRows: ArbitrageRow[] = [];
        const arrWarnings: string[] = [];

        for (let i = 0; i < arrResults.length; i += 1) {
            const objResult = arrResults[i];
            const vUnderlying = arrUnderlyings[i];
            if (objResult.status === "fulfilled") {
                arrRows.push(...objResult.value.rows);
                arrWarnings.push(...objResult.value.warnings);
            } else {
                const vMessage = objResult.reason instanceof Error ? objResult.reason.message : "Unknown error";
                arrWarnings.push(`${vUnderlying}: ${vMessage}`);
            }
        }

        // Safety dedupe: same option row can appear if bucket selection logic changes upstream.
        const arrDedupedRows: ArbitrageRow[] = [];
        const setSeenRows = new Set<string>();
        for (const objRow of arrRows) {
            const vKey = [
                objRow.underlying,
                objRow.side,
                objRow.expiryDateKey,
                String(objRow.strike),
                objRow.bybitSymbol,
                objRow.deltaSymbol
            ].join("|");
            if (setSeenRows.has(vKey)) {
                continue;
            }
            setSeenRows.add(vKey);
            arrDedupedRows.push(objRow);
        }
        arrRows.length = 0;
        arrRows.push(...arrDedupedRows);

        arrRows.sort((a, b) => {
            if (a.underlying !== b.underlying) return a.underlying.localeCompare(b.underlying);
            const vBucketDiff = gBucketOrder.findIndex((p) => p.bucket === a.expiryBucket) - gBucketOrder.findIndex((p) => p.bucket === b.expiryBucket);
            if (vBucketDiff !== 0) return vBucketDiff;
            if (a.expiryDateKey !== b.expiryDateKey) return a.expiryDateKey.localeCompare(b.expiryDateKey);
            if (a.side !== b.side) return a.side.localeCompare(b.side);
            return a.strike - b.strike;
        });

        const objSnapshot: ArbitrageSnapshot = {
            status: arrWarnings.length === 0 ? "ok" : (arrRows.length > 0 ? "partial" : "error"),
            generatedAt: new Date().toISOString(),
            rows: arrRows,
            warnings: arrWarnings,
            meta: objMeta
        };
        // Cache successful/partial snapshots briefly to stay within public API rate limits.
        gSnapshotCache = {
            expiresAtMs: Date.now() + (objSnapshot.status === "error" ? 15000 : 8000),
            key: vCacheKey,
            value: objSnapshot
        };
        return objSnapshot;
    })();

    gSnapshotInFlight = { key: vCacheKey, promise: vPromise };
    try {
        return await vPromise;
    } finally {
        if (gSnapshotInFlight && gSnapshotInFlight.promise === vPromise) {
            gSnapshotInFlight = null;
        }
    }
}
