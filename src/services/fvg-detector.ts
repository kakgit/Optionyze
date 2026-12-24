import type { DeltaCandleRow } from "./delta-market-data-client";

export const FVG_TIMEFRAMES = ["1m", "2m", "3m", "5m", "15m", "30m", "1h", "2h", "4h"] as const;
export type FvgTimeframe = typeof FVG_TIMEFRAMES[number];

export const FVG_RECENT_CANDLE_LIMIT = 20;

export interface FvgTimeframeOption {
    value: FvgTimeframe;
    label: string;
    seconds: number;
}

export const FVG_TIMEFRAME_OPTIONS: FvgTimeframeOption[] = [
    { value: "1m", label: "1M", seconds: 60 },
    { value: "2m", label: "2M", seconds: 120 },
    { value: "3m", label: "3M", seconds: 180 },
    { value: "5m", label: "5M", seconds: 300 },
    { value: "15m", label: "15M", seconds: 900 },
    { value: "30m", label: "30M", seconds: 1800 },
    { value: "1h", label: "1H", seconds: 3600 },
    { value: "2h", label: "2H", seconds: 7200 },
    { value: "4h", label: "4H", seconds: 14400 }
];

export function normalizeFvgTimeframe(pValue: unknown): FvgTimeframe {
    const vValue = String(pValue || "").trim().toLowerCase();
    return (FVG_TIMEFRAMES as readonly string[]).includes(vValue) ? vValue as FvgTimeframe : "5m";
}

export function getFvgTimeframeOption(pTimeframe: FvgTimeframe): FvgTimeframeOption {
    return FVG_TIMEFRAME_OPTIONS.find((pOption) => pOption.value === pTimeframe) || FVG_TIMEFRAME_OPTIONS[3];
}

export function getFvgTimeframeSeconds(pTimeframe: FvgTimeframe): number {
    return getFvgTimeframeOption(pTimeframe).seconds;
}

export function getFvgTimeframeLabel(pTimeframe: FvgTimeframe): string {
    return getFvgTimeframeOption(pTimeframe).label;
}

export interface FvgRange {
    lower: number;
    upper: number;
    gapSize: number;
    candleTime: number;
    direction: "bullish" | "bearish";
    /** Highest high of the 3 candles forming this FVG (used as SELL SL). */
    formationHigh?: number;
    /** Lowest low of the 3 candles forming this FVG (used as BUY SL). */
    formationLow?: number;
}

export interface FvgDetectionResult {
    bullish: FvgRange | null;
    bearish: FvgRange | null;
    latest: FvgRange | null;
    previous: FvgRange | null;
    history: FvgRange[];
    recentCandles: DeltaCandleRow[];
    completedThrough: number;
    candleCount: number;
}

export interface FvgCrossover {
    latest: FvgRange;
    previous: FvgRange;
    overlapLower: number;
    overlapUpper: number;
    overlapSize: number;
}

export function getFvgRangeKey(pRange: FvgRange | null): string {
    if (!pRange) {
        return "";
    }
    return `${pRange.direction}:${pRange.candleTime}:${pRange.lower.toFixed(4)}:${pRange.upper.toFixed(4)}`;
}

function hasValidOhlc(pCandle: DeltaCandleRow): boolean {
    return Number.isFinite(pCandle?.time)
        && Number.isFinite(pCandle?.open)
        && Number.isFinite(pCandle?.high)
        && Number.isFinite(pCandle?.low)
        && Number.isFinite(pCandle?.close);
}

/**
 * Detects FVGs from every overlapping 3-candle window inside the last 20
 * COMPLETED candles. The currently forming candle is deliberately excluded so
 * results cannot repaint while the candle is still open.
 */
export function detectLatestFvgs(
    pCandles: DeltaCandleRow[],
    pTimeframe: FvgTimeframe,
    pNowSec: number = Math.floor(Date.now() / 1000)
): FvgDetectionResult {
    const vSeconds = getFvgTimeframeSeconds(pTimeframe);
    const vCurrentBucket = Math.floor(pNowSec / vSeconds) * vSeconds;
    const arrCompleted = (Array.isArray(pCandles) ? pCandles : [])
        .filter((pCandle) => hasValidOhlc(pCandle) && pCandle.time < vCurrentBucket)
        .slice()
        .sort((pLeft, pRight) => pLeft.time - pRight.time);

    const arrRecent = arrCompleted.slice(-FVG_RECENT_CANDLE_LIMIT);
    const arrHistory: FvgRange[] = [];
    const setSeen = new Set<string>();

    const pushRange = (pRange: FvgRange): void => {
        const vKey = getFvgRangeKey(pRange);
        if (setSeen.has(vKey)) {
            return;
        }
        setSeen.add(vKey);
        arrHistory.push(pRange);
    };

    for (let vIndex = 0; vIndex + 2 < arrRecent.length; vIndex += 1) {
        const objA = arrRecent[vIndex];
        // objB is the displacement candle. The classic 3-candle definition uses
        // A.high/C.low and A.low/C.high, so B is not used to widen the range.
        const objC = arrRecent[vIndex + 2];

        const objB = arrRecent[vIndex + 1];
        const vFormationHigh = Math.max(objA.high, objB.high, objC.high);
        const vFormationLow = Math.min(objA.low, objB.low, objC.low);

        if (objC.low > objA.high) {
            pushRange({
                lower: objA.high,
                upper: objC.low,
                gapSize: objC.low - objA.high,
                candleTime: objC.time,
                direction: "bullish",
                formationHigh: vFormationHigh,
                formationLow: vFormationLow
            });
        }
        if (objC.high < objA.low) {
            pushRange({
                lower: objC.high,
                upper: objA.low,
                gapSize: objA.low - objC.high,
                candleTime: objC.time,
                direction: "bearish",
                formationHigh: vFormationHigh,
                formationLow: vFormationLow
            });
        }
    }

    arrHistory.sort((pLeft, pRight) => (
        pLeft.candleTime - pRight.candleTime
        || pLeft.lower - pRight.lower
        || pLeft.direction.localeCompare(pRight.direction)
    ));

    const arrNewestFirst = arrHistory.slice().reverse();
    return {
        bullish: arrNewestFirst.find((pRange) => pRange.direction === "bullish") || null,
        bearish: arrNewestFirst.find((pRange) => pRange.direction === "bearish") || null,
        latest: arrHistory[arrHistory.length - 1] || null,
        previous: arrHistory[arrHistory.length - 2] || null,
        history: arrHistory,
        recentCandles: arrRecent,
        completedThrough: arrRecent.length ? arrRecent[arrRecent.length - 1].time : vCurrentBucket,
        candleCount: arrRecent.length
    };
}

/**
 * A crossover requires the latest and previous FVGs to be opposite directions
 * and to have a strictly positive price overlap. Touching edges do not count.
 */
export function detectFvgCrossover(pDetection: FvgDetectionResult): FvgCrossover | null {
    const objLatest = pDetection.latest;
    const objPrevious = pDetection.previous;
    if (!objLatest || !objPrevious || objLatest.direction === objPrevious.direction) {
        return null;
    }

    const vOverlapLower = Math.max(objLatest.lower, objPrevious.lower);
    const vOverlapUpper = Math.min(objLatest.upper, objPrevious.upper);
    if (!(vOverlapUpper > vOverlapLower)) {
        return null;
    }

    return {
        latest: objLatest,
        previous: objPrevious,
        overlapLower: vOverlapLower,
        overlapUpper: vOverlapUpper,
        overlapSize: vOverlapUpper - vOverlapLower
    };
}
