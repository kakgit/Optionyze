import type { DeltaCandleRow } from "./delta-market-data-client";
import { FVG_RECENT_CANDLE_LIMIT, getFvgTimeframeSeconds, type FvgTimeframe } from "./fvg-detector";

export const FVG_SWING_LOOKBACK = 2;

export interface SwingPoint {
    price: number;
    candleTime: number;
    index: number;
}

export interface SwingDetectionResult {
    swingHigh: SwingPoint | null;
    swingLow: SwingPoint | null;
    lookback: number;
    candleCount: number;
}

function hasValidOhlc(pCandle: DeltaCandleRow): boolean {
    return Number.isFinite(pCandle?.time)
        && Number.isFinite(pCandle?.open)
        && Number.isFinite(pCandle?.high)
        && Number.isFinite(pCandle?.low)
        && Number.isFinite(pCandle?.close);
}

/**
 * Finds the latest confirmed swing high and swing low from completed candles.
 * A swing point needs `lookback` candles on both sides, and comparisons are
 * strict so equal highs or equal lows do not qualify.
 */
export function detectLatestSwings(
    pCandles: DeltaCandleRow[],
    pTimeframe: FvgTimeframe,
    pNowSec: number = Math.floor(Date.now() / 1000),
    pLookback: number = FVG_SWING_LOOKBACK
): SwingDetectionResult {
    const vSeconds = getFvgTimeframeSeconds(pTimeframe);
    const vCurrentBucket = Math.floor(pNowSec / vSeconds) * vSeconds;
    const vLookback = Math.max(1, Math.floor(Number(pLookback) || FVG_SWING_LOOKBACK));
    const arrCompleted = (Array.isArray(pCandles) ? pCandles : [])
        .filter((pCandle) => hasValidOhlc(pCandle) && pCandle.time < vCurrentBucket)
        .slice()
        .sort((pLeft, pRight) => pLeft.time - pRight.time)
        .slice(-FVG_RECENT_CANDLE_LIMIT);

    const objEmpty: SwingDetectionResult = {
        swingHigh: null,
        swingLow: null,
        lookback: vLookback,
        candleCount: arrCompleted.length
    };
    if (arrCompleted.length < vLookback * 2 + 1) {
        return objEmpty;
    }

    let objSwingHigh: SwingPoint | null = null;
    let objSwingLow: SwingPoint | null = null;

    for (let vIndex = vLookback; vIndex < arrCompleted.length - vLookback; vIndex += 1) {
        const objCandle = arrCompleted[vIndex];
        let bIsSwingHigh = true;
        let bIsSwingLow = true;

        for (let vCompare = vIndex - vLookback; vCompare <= vIndex + vLookback; vCompare += 1) {
            if (vCompare === vIndex) {
                continue;
            }
            const objCompare = arrCompleted[vCompare];
            if (!(objCandle.high > objCompare.high)) {
                bIsSwingHigh = false;
            }
            if (!(objCandle.low < objCompare.low)) {
                bIsSwingLow = false;
            }
            if (!bIsSwingHigh && !bIsSwingLow) {
                break;
            }
        }

        if (bIsSwingHigh) {
            objSwingHigh = { price: objCandle.high, candleTime: objCandle.time, index: vIndex };
        }
        if (bIsSwingLow) {
            objSwingLow = { price: objCandle.low, candleTime: objCandle.time, index: vIndex };
        }
    }

    return {
        swingHigh: objSwingHigh,
        swingLow: objSwingLow,
        lookback: vLookback,
        candleCount: arrCompleted.length
    };
}
