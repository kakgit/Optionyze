import crypto from "node:crypto";
import type { Request, Response } from "express";
import { fetchDeltaCandlesPage, type DeltaCandleRow } from "../../services/delta-market-data-client";
import { getLiveOptionTicker } from "../../strategies/rolling-options-pt-de/market-data";
import {
    detectFvgCrossover,
    detectLatestFvgs,
    FVG_RECENT_CANDLE_LIMIT,
    FVG_TIMEFRAME_OPTIONS,
    getFvgRangeKey,
    getFvgTimeframeLabel,
    getFvgTimeframeSeconds,
    normalizeFvgTimeframe,
    type FvgCrossover,
    type FvgDetectionResult,
    type FvgRange,
    type FvgTimeframe
} from "../../services/fvg-detector";
import { detectLatestSwings, type SwingDetectionResult, type SwingPoint } from "../../services/swing-detector";
import {
    deleteRollingFuturesLtImportedPosition,
    getDefaultRollingFuturesLtProfile,
    listRollingFuturesLtImportedPositions,
    listRollingFuturesLtProfilesByStrategy,
    loadRollingFuturesLtProfile,
    replaceRollingFuturesLtImportedPositions,
    saveRollingFuturesLtProfile,
    type RollingFuturesLtImportedPositionRecord,
    type RollingFuturesLtProfileRecord
} from "../../storage/rolling-futures-lt-store";
import {
    appendOptionsScalperPaperClosedPositions,
    clearOptionsScalperPaperClosedPositionsByType,
    deleteOptionsScalperPaperClosedPosition,
    listOptionsScalperPaperClosedPositions,
    type OptionsScalperPaperClosedPositionRecord
} from "../../storage/options-scalper-paper-store";
import {
    clearRollingOptionsEventsByStrategy,
    deleteRollingOptionsEventByStrategy,
    listRollingOptionsEventsByStrategy,
    saveRollingOptionsEvent
} from "../../storage/rolling-options-pt-de-event-store";

const FVG_STRATEGY_CODE = "fvg-demo";
const FVG_CROSSOVER_STRATEGY_CODE = "fvg-demo-crossover";
const FVG_SYMBOL = "BTCUSD";
const FVG_BTC_LOT_SIZE = 0.001;
const FVG_DEFAULT_START_QTY = 1;
const FVG_MAX_START_QTY = 1000;

type FvgTpMultiple = 2 | 3;

interface FvgTickerQuote {
    markPrice: number;
    bestBid: number;
    bestAsk: number;
}

let gFvgBackgroundScanInFlight = false;

function getFvgScanIntervalSeconds(pTimeframe: FvgTimeframe): number {
    switch (pTimeframe) {
        case "1m": return 15;
        case "2m": return 20;
        case "3m": return 25;
        case "5m": return 30;
        case "15m": return 30;
        case "30m": return 45;
        case "1h": return 60;
        case "2h": return 60;
        case "4h": return 60;
        default: return 30;
    }
}

type FvgLogType = "fvg" | "crossover";

interface FvgSnapshot {
    bullish: FvgRange | null;
    bearish: FvgRange | null;
    scannedAt: number;
    timeframe: FvgTimeframe;
}

interface SwingSnapshot {
    timeframe: FvgTimeframe;
    swingHigh: SwingPoint | null;
    swingLow: SwingPoint | null;
    updatedAt: number;
}

interface FvgDemoState {
    userId: string;
    autoTraderEnabled: boolean;
    timeframe: FvgTimeframe;
    tpMultiple: FvgTpMultiple;
    startQty: number;
    paperTradeNote: string;
    snapshot: FvgSnapshot | null;
    swingSnapshot: SwingSnapshot | null;
    recentCandles: DeltaCandleRow[];
    lastLoggedCrossoverKey: string;
    profile: RollingFuturesLtProfileRecord;
}

function getErrorMessage(pError: unknown, pFallback: string): string {
    return pError instanceof Error && pError.message ? pError.message : pFallback;
}

function getAccountId(pReq: Request): string {
    return String(pReq.authAccount?.accountId || "demo-paper").trim() || "demo-paper";
}

function normalizeFvgLogType(pValue: unknown): FvgLogType {
    return String(pValue || "").trim().toLowerCase() === "crossover" ? "crossover" : "fvg";
}

function getStrategyCodeForLogType(pLogType: FvgLogType): string {
    return pLogType === "crossover" ? FVG_CROSSOVER_STRATEGY_CODE : FVG_STRATEGY_CODE;
}

function getLogDisplayName(pLogType: FvgLogType): string {
    return pLogType === "crossover" ? "FVG Crossover Log" : "FVG Log";
}

function hasValidCandle(pValue: unknown): pValue is DeltaCandleRow {
    if (!pValue || typeof pValue !== "object") {
        return false;
    }
    const objCandle = pValue as Record<string, unknown>;
    return [objCandle.time, objCandle.open, objCandle.high, objCandle.low, objCandle.close, objCandle.volume]
        .every((pField) => Number.isFinite(Number(pField)));
}

function normalizeStoredCandles(pValue: unknown): DeltaCandleRow[] {
    if (!Array.isArray(pValue)) {
        return [];
    }
    return pValue
        .map((pRow) => {
            const objRow = (pRow && typeof pRow === "object" ? pRow : {}) as Record<string, unknown>;
            return {
                time: Number(objRow.time),
                open: Number(objRow.open),
                high: Number(objRow.high),
                low: Number(objRow.low),
                close: Number(objRow.close),
                volume: Number(objRow.volume || 0)
            };
        })
        .filter(hasValidCandle)
        .slice(-FVG_RECENT_CANDLE_LIMIT);
}

function mergeRecentCandles(pPrior: DeltaCandleRow[], pFresh: DeltaCandleRow[]): DeltaCandleRow[] {
    const objByTime = new Map<number, DeltaCandleRow>();
    [...(Array.isArray(pPrior) ? pPrior : []), ...(Array.isArray(pFresh) ? pFresh : [])]
        .filter(hasValidCandle)
        .forEach((objCandle) => objByTime.set(objCandle.time, objCandle));
    return Array.from(objByTime.values())
        .sort((pLeft, pRight) => pLeft.time - pRight.time)
        .slice(-(FVG_RECENT_CANDLE_LIMIT + 2));
}

function normalizeRange(pValue: unknown, pDirection: "bullish" | "bearish"): FvgRange | null {
    if (!pValue || typeof pValue !== "object") {
        return null;
    }
    const objValue = pValue as Record<string, unknown>;
    const vLower = Number(objValue.lower);
    const vUpper = Number(objValue.upper);
    const vCandleTime = Number(objValue.candleTime);
    if (!Number.isFinite(vLower) || !Number.isFinite(vUpper) || !Number.isFinite(vCandleTime)) {
        return null;
    }
    return {
        lower: vLower,
        upper: vUpper,
        gapSize: Math.abs(vUpper - vLower),
        candleTime: vCandleTime,
        direction: pDirection
    };
}

function normalizeSnapshot(pValue: unknown, pTimeframe: FvgTimeframe): FvgSnapshot | null {
    if (!pValue || typeof pValue !== "object") {
        return null;
    }
    const objValue = pValue as Record<string, unknown>;
    if (normalizeFvgTimeframe(objValue.timeframe) !== pTimeframe) {
        return null;
    }
    const vScannedAt = Number(objValue.scannedAt);
    return {
        bullish: normalizeRange(objValue.bullish, "bullish"),
        bearish: normalizeRange(objValue.bearish, "bearish"),
        scannedAt: Number.isFinite(vScannedAt) ? vScannedAt : 0,
        timeframe: pTimeframe
    };
}

function normalizeSwingPoint(pValue: unknown): SwingPoint | null {
    if (!pValue || typeof pValue !== "object") {
        return null;
    }
    const objValue = pValue as Record<string, unknown>;
    const vPrice = Number(objValue.price);
    const vCandleTime = Number(objValue.candleTime);
    const vIndex = Number(objValue.index);
    if (!Number.isFinite(vPrice) || !Number.isFinite(vCandleTime) || !Number.isFinite(vIndex)) {
        return null;
    }
    return { price: vPrice, candleTime: vCandleTime, index: vIndex };
}

function normalizeSwingSnapshot(pValue: unknown, pTimeframe: FvgTimeframe): SwingSnapshot | null {
    if (!pValue || typeof pValue !== "object") {
        return null;
    }
    const objValue = pValue as Record<string, unknown>;
    if (normalizeFvgTimeframe(objValue.timeframe) !== pTimeframe) {
        return null;
    }
    const vUpdatedAt = Number(objValue.updatedAt);
    return {
        timeframe: pTimeframe,
        swingHigh: normalizeSwingPoint(objValue.swingHigh),
        swingLow: normalizeSwingPoint(objValue.swingLow),
        updatedAt: Number.isFinite(vUpdatedAt) ? vUpdatedAt : 0
    };
}

const gFvgScanLocks = new Map<string, Promise<unknown>>();

async function withFvgUserLock<T>(pUserId: string, pWork: () => Promise<T>): Promise<T> {
    const vKey = String(pUserId || "").trim() || "demo-paper";
    const vPrevious = gFvgScanLocks.get(vKey) || Promise.resolve();
    let fnRelease!: () => void;
    const vCurrent = new Promise<void>((pResolve) => {
        fnRelease = pResolve;
    });
    const vTail = vPrevious.then(() => vCurrent, () => vCurrent);
    gFvgScanLocks.set(vKey, vTail);
    await vPrevious.catch(() => undefined);
    try {
        return await pWork();
    }
    finally {
        fnRelease();
        if (gFvgScanLocks.get(vKey) === vTail) {
            gFvgScanLocks.delete(vKey);
        }
    }
}

function normalizeFvgTpMultiple(pValue: unknown): FvgTpMultiple {
    return Number(pValue) === 3 ? 3 : 2;
}

function normalizeFvgStartQty(pValue: unknown): number {
    const vQty = Math.floor(Number(pValue));
    if (!Number.isFinite(vQty) || vQty < 1) {
        return FVG_DEFAULT_START_QTY;
    }
    return Math.min(FVG_MAX_START_QTY, vQty);
}

async function readFvgDemoStateByUserId(pUserId: string): Promise<FvgDemoState> {
    const vUserId = String(pUserId || "").trim() || "demo-paper";
    const objProfile = await loadRollingFuturesLtProfile(vUserId, FVG_STRATEGY_CODE) || getDefaultRollingFuturesLtProfile(vUserId, FVG_STRATEGY_CODE);
    const objUiState = (objProfile.uiState && typeof objProfile.uiState === "object" ? objProfile.uiState : {}) as Record<string, unknown>;
    const vEnabledRaw = objUiState.autoTraderEnabled;
    const bEnabled = vEnabledRaw === true || String(vEnabledRaw || "").trim().toLowerCase() === "true";
    const vTimeframe = normalizeFvgTimeframe(objUiState.timeframe);
    return {
        userId: vUserId,
        autoTraderEnabled: bEnabled,
        timeframe: vTimeframe,
        tpMultiple: normalizeFvgTpMultiple(objUiState.paperTradeTpMultiple),
        startQty: normalizeFvgStartQty(objUiState.paperTradeStartQty),
        paperTradeNote: String(objUiState.paperTradeNote || "").trim(),
        snapshot: normalizeSnapshot(objUiState.lastFvgSnapshot, vTimeframe),
        swingSnapshot: normalizeSwingSnapshot(objUiState.lastSwingSnapshot, vTimeframe),
        recentCandles: normalizeStoredCandles(objUiState.recentCandles),
        lastLoggedCrossoverKey: String(objUiState.lastLoggedCrossoverKey || "").trim(),
        profile: objProfile
    };
}

async function readFvgDemoState(pReq: Request): Promise<FvgDemoState> {
    return readFvgDemoStateByUserId(getAccountId(pReq));
}

function formatMoney(pValue: number): string {
    return Number(pValue).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatIstDateTime(pUnixSeconds: number): string {
    if (!Number.isFinite(pUnixSeconds) || pUnixSeconds <= 0) {
        return "--";
    }
    const objDate = new Date(pUnixSeconds * 1000);
    const arrParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(objDate);
    const objParts: Record<string, string> = {};
    for (const objPart of arrParts) {
        if (objPart.type !== "literal") {
            objParts[objPart.type] = objPart.value;
        }
    }
    return `${objParts.year || "0000"}-${objParts.month || "00"}-${objParts.day || "00"} ${objParts.hour || "00"}:${objParts.minute || "00"} IST`;
}

function formatPercent(pValue: number, pHasPrice: boolean): string {
    return pHasPrice ? `${pValue.toFixed(3)}%` : "--";
}

function getGapPercent(pRange: FvgRange, pCurrentPrice: number): number {
    return pCurrentPrice > 0 ? (pRange.gapSize / pCurrentPrice) * 100 : 0;
}

function getDirectionLabel(pDirection: "bullish" | "bearish"): string {
    return pDirection === "bullish" ? "Bullish" : "Bearish";
}

function getRangeText(pRange: FvgRange): string {
    return `${formatMoney(pRange.lower)} – ${formatMoney(pRange.upper)}`;
}

function toDisplayRange(pRange: FvgRange | null): Record<string, unknown> | null {
    if (!pRange) {
        return null;
    }
    return {
        lower: pRange.lower,
        upper: pRange.upper,
        gapSize: pRange.gapSize,
        candleTime: pRange.candleTime,
        rangeText: getRangeText(pRange),
        gapText: formatMoney(pRange.gapSize),
        datetime: formatIstDateTime(pRange.candleTime)
    };
}

function toDisplaySwing(pSwing: SwingPoint | null): Record<string, unknown> | null {
    if (!pSwing) {
        return null;
    }
    return {
        price: pSwing.price,
        priceText: formatMoney(pSwing.price),
        candleTime: pSwing.candleTime,
        datetime: formatIstDateTime(pSwing.candleTime)
    };
}

function buildFvgPayload(pState: FvgDemoState): Record<string, unknown> {
    const vLabel = getFvgTimeframeLabel(pState.timeframe);
    const objBullish = toDisplayRange(pState.snapshot?.bullish || null);
    const objBearish = toDisplayRange(pState.snapshot?.bearish || null);
    const objSwingHigh = toDisplaySwing(pState.swingSnapshot?.swingHigh || null);
    const objSwingLow = toDisplaySwing(pState.swingSnapshot?.swingLow || null);
    const arrMessages: string[] = [];

    if (!pState.autoTraderEnabled) {
        arrMessages.push("Auto Trader OFF — FVG calculation paused.");
    }

    arrMessages.push(objBullish
        ? `Bullish FVG detected at ${objBullish.datetime}. Range: ${objBullish.rangeText}.`
        : `No Bullish FVG found in the last ${FVG_RECENT_CANDLE_LIMIT} completed ${vLabel} candles.`);
    arrMessages.push(objBearish
        ? `Bearish FVG detected at ${objBearish.datetime}. Range: ${objBearish.rangeText}.`
        : `No Bearish FVG found in the last ${FVG_RECENT_CANDLE_LIMIT} completed ${vLabel} candles.`);
    arrMessages.push(objSwingHigh
        ? `Latest Swing High: ${objSwingHigh.priceText} at ${objSwingHigh.datetime}.`
        : `No confirmed Swing High in the last ${FVG_RECENT_CANDLE_LIMIT} completed ${vLabel} candles.`);
    arrMessages.push(objSwingLow
        ? `Latest Swing Low: ${objSwingLow.priceText} at ${objSwingLow.datetime}.`
        : `No confirmed Swing Low in the last ${FVG_RECENT_CANDLE_LIMIT} completed ${vLabel} candles.`);
    arrMessages.push(`Paper Trade: TP ${pState.tpMultiple}X of SL risk · Start Qty ${pState.startQty} · Limit entry @ Ask (BUY) / Bid (SELL).`);
    if (pState.paperTradeNote) {
        arrMessages.push(`Paper Trade: ${pState.paperTradeNote}`);
    }

    return {
        symbol: FVG_SYMBOL,
        timeframe: pState.timeframe,
        timeframeLabel: vLabel,
        autoTraderEnabled: pState.autoTraderEnabled,
        paperTradeTpMultiple: pState.tpMultiple,
        paperTradeStartQty: pState.startQty,
        paperTradeNote: pState.paperTradeNote,
        bullish: objBullish,
        bearish: objBearish,
        swingHigh: objSwingHigh,
        swingLow: objSwingLow,
        messages: arrMessages,
        statusText: pState.autoTraderEnabled ? "Live" : "Paused — Auto Trader OFF",
        scannedAt: pState.snapshot?.scannedAt || 0,
        recentCandleCount: pState.recentCandles.length
    };
}

function toPositiveNumber(pValue: unknown): number {
    const vNumber = Number(pValue);
    return Number.isFinite(vNumber) && vNumber > 0 ? vNumber : 0;
}

async function fetchDeltaTickerQuote(): Promise<FvgTickerQuote> {
    const objLive = await getLiveOptionTicker(FVG_SYMBOL).catch(() => null);
    const vLiveBid = toPositiveNumber(objLive?.bestBid);
    const vLiveAsk = toPositiveNumber(objLive?.bestAsk);
    if (vLiveBid > 0 && vLiveAsk > 0) {
        return {
            markPrice: toPositiveNumber(objLive?.markPrice) || ((vLiveBid + vLiveAsk) / 2),
            bestBid: vLiveBid,
            bestAsk: vLiveAsk
        };
    }

    const objResponse = await fetch(`https://api.india.delta.exchange/v2/tickers/${encodeURIComponent(FVG_SYMBOL)}`, {
        headers: { Accept: "application/json" }
    });
    if (!objResponse.ok) {
        throw new Error(`Delta ticker request failed (${objResponse.status})`);
    }
    const objJson = await objResponse.json() as {
        result?: {
            mark_price?: string | number;
            spot_price?: string | number;
            best_bid?: string | number;
            best_ask?: string | number;
            quotes?: { best_bid?: string | number; best_ask?: string | number };
        };
    };
    const vMark = toPositiveNumber(objJson.result?.mark_price);
    const vSpot = toPositiveNumber(objJson.result?.spot_price);
    const vBestBid = toPositiveNumber(objJson.result?.quotes?.best_bid ?? objJson.result?.best_bid);
    const vBestAsk = toPositiveNumber(objJson.result?.quotes?.best_ask ?? objJson.result?.best_ask);
    return {
        markPrice: vMark > 0 ? vMark : (vSpot > 0 ? vSpot : ((vBestBid + vBestAsk) / 2)),
        bestBid: vBestBid,
        bestAsk: vBestAsk
    };
}

function getFvgLimitPrice(pSide: "BUY" | "SELL", pQuote: FvgTickerQuote): number {
    return pSide === "BUY" ? pQuote.bestAsk : pQuote.bestBid;
}

function getFvgExitPrice(pSide: "BUY" | "SELL", pQuote: FvgTickerQuote): number {
    // Closing a BUY means selling at the best bid; closing a SELL means buying at the best ask.
    return pSide === "BUY" ? pQuote.bestBid : pQuote.bestAsk;
}

function getFvgPaperPnl(pPosition: RollingFuturesLtImportedPositionRecord, pExitPrice: number): number {
    const vLotSize = FVG_BTC_LOT_SIZE;
    const vSignedMove = String(pPosition.side || "").trim().toUpperCase() === "BUY"
        ? (pExitPrice - Number(pPosition.entryPrice || 0))
        : (Number(pPosition.entryPrice || 0) - pExitPrice);
    return Number((vSignedMove * Number(pPosition.qty || 0) * vLotSize).toFixed(2));
}

function getFvgPaperMetadata(pPosition: RollingFuturesLtImportedPositionRecord): Record<string, unknown> {
    return pPosition.metadata && typeof pPosition.metadata === "object" ? pPosition.metadata : {};
}

function isFvgPaperSignalPosition(pPosition: RollingFuturesLtImportedPositionRecord): boolean {
    return String(getFvgPaperMetadata(pPosition).openedReason || "") === "fvg_signal";
}

function getFvgPaperLevel(pPosition: RollingFuturesLtImportedPositionRecord, pField: "slPrice" | "tpPrice"): number {
    return toPositiveNumber(getFvgPaperMetadata(pPosition)[pField]);
}

function getFvgPaperExitReason(
    pPosition: RollingFuturesLtImportedPositionRecord,
    pExitPrice: number,
    pSlPrice: number,
    pTpPrice: number
): "SL" | "TP" | "" {
    const vSide = String(pPosition.side || "").trim().toUpperCase();
    const bHitSl = vSide === "BUY" ? pExitPrice <= pSlPrice : pExitPrice >= pSlPrice;
    const bHitTp = vSide === "BUY" ? pExitPrice >= pTpPrice : pExitPrice <= pTpPrice;
    // Conservative paper assumption: when both levels are touched in the same
    // check, treat the position as stopped out first.
    if (bHitSl) { return "SL"; }
    if (bHitTp) { return "TP"; }
    return "";
}

function buildFvgPaperClosedRecord(
    pPosition: RollingFuturesLtImportedPositionRecord,
    pExitPrice: number,
    pExitReason: "SL" | "TP"
): OptionsScalperPaperClosedPositionRecord {
    const vClosedAtIso = new Date().toISOString();
    const vSide = String(pPosition.side || "").trim().toUpperCase();
    const vCharges = Number(pPosition.charges || 0);
    const vPnl = Number((getFvgPaperPnl(pPosition, pExitPrice) - vCharges).toFixed(4));
    return {
        closeId: crypto.randomUUID(),
        userId: pPosition.userId,
        strategyCode: FVG_STRATEGY_CODE,
        contractName: pPosition.contractName,
        side: vSide,
        qty: Number(pPosition.qty || 0),
        buyPrice: vSide === "BUY" ? Number(pPosition.entryPrice || 0) : pExitPrice,
        sellPrice: vSide === "SELL" ? Number(pPosition.entryPrice || 0) : pExitPrice,
        charges: vCharges,
        pnl: vPnl,
        startAt: String(pPosition.openedAt || "").trim() || vClosedAtIso,
        endAt: vClosedAtIso,
        metadata: {
            ...getFvgPaperMetadata(pPosition),
            exitReason: pExitReason,
            exitPrice: pExitPrice,
            closedAt: vClosedAtIso
        },
        updatedAt: vClosedAtIso
    };
}

function buildRangeLogPayload(pRange: FvgRange, pCurrentPrice: number): Record<string, unknown> {
    return {
        direction: pRange.direction,
        lower: pRange.lower,
        upper: pRange.upper,
        rangeText: getRangeText(pRange),
        gapSize: pRange.gapSize,
        gapPercent: getGapPercent(pRange, pCurrentPrice),
        currentPrice: pCurrentPrice,
        candleTime: pRange.candleTime,
        datetime: formatIstDateTime(pRange.candleTime)
    };
}

async function saveFvgLogEvents(
    pState: FvgDemoState,
    pDetection: FvgDetectionResult,
    pCurrentPrice: number
): Promise<void> {
    const arrRanges: FvgRange[] = [];
    if (pDetection.bullish) { arrRanges.push(pDetection.bullish); }
    if (pDetection.bearish) { arrRanges.push(pDetection.bearish); }

    for (const objRange of arrRanges) {
        const objPrevious = objRange.direction === "bullish" ? pState.snapshot?.bullish : pState.snapshot?.bearish;
        if (objPrevious && getFvgRangeKey(objPrevious) === getFvgRangeKey(objRange)) {
            continue;
        }

        const bHasPrice = pCurrentPrice > 0;
        await saveRollingOptionsEvent({
            userId: pState.userId,
            strategyCode: FVG_STRATEGY_CODE,
            eventType: "fvg_detected",
            severity: objRange.direction === "bullish" ? "success" : "warning",
            title: `${getDirectionLabel(objRange.direction)} FVG`,
            message: `Range: ${getRangeText(objRange)} · Gap: ${formatMoney(objRange.gapSize)} · Gap % of current price: ${formatPercent(getGapPercent(objRange, pCurrentPrice), bHasPrice)} · Current price: ${bHasPrice ? formatMoney(pCurrentPrice) : "--"} · Candle: ${formatIstDateTime(objRange.candleTime)}.`,
            payload: buildRangeLogPayload(objRange, pCurrentPrice)
        });
    }
}

async function saveFvgCrossoverEvent(
    pState: FvgDemoState,
    pCrossover: FvgCrossover,
    pCurrentPrice: number
): Promise<void> {
    const bHasPrice = pCurrentPrice > 0;
    const vLatestPct = getGapPercent(pCrossover.latest, pCurrentPrice);
    const vPreviousPct = getGapPercent(pCrossover.previous, pCurrentPrice);
    const vOverlapPct = bHasPrice ? (pCrossover.overlapSize / pCurrentPrice) * 100 : 0;
    const objOverlap: FvgRange = {
        lower: pCrossover.overlapLower,
        upper: pCrossover.overlapUpper,
        gapSize: pCrossover.overlapSize,
        candleTime: pCrossover.latest.candleTime,
        direction: pCrossover.latest.direction
    };

    await saveRollingOptionsEvent({
        userId: pState.userId,
        strategyCode: FVG_CROSSOVER_STRATEGY_CODE,
        eventType: "fvg_crossover",
        severity: "info",
        title: "FVG Crossover",
        message: `Crossover detected at ${formatIstDateTime(pCrossover.latest.candleTime)}. ${getDirectionLabel(pCrossover.latest.direction)} FVG ${getRangeText(pCrossover.latest)} overlapped previous ${getDirectionLabel(pCrossover.previous.direction)} FVG ${getRangeText(pCrossover.previous)}. Overlap: ${getRangeText(objOverlap)} (${formatMoney(pCrossover.overlapSize)} pts). Gap % of current price ${bHasPrice ? formatMoney(pCurrentPrice) : "--"}: latest ${formatPercent(vLatestPct, bHasPrice)}, previous ${formatPercent(vPreviousPct, bHasPrice)}, overlap ${formatPercent(vOverlapPct, bHasPrice)}.`,
        payload: {
            symbol: FVG_SYMBOL,
            timeframe: pState.timeframe,
            latest: buildRangeLogPayload(pCrossover.latest, pCurrentPrice),
            previous: buildRangeLogPayload(pCrossover.previous, pCurrentPrice),
            overlapLower: pCrossover.overlapLower,
            overlapUpper: pCrossover.overlapUpper,
            overlapSize: pCrossover.overlapSize,
            overlapRangeText: getRangeText(objOverlap),
            overlapPercent: vOverlapPct,
            currentPrice: pCurrentPrice,
            candleTime: pCrossover.latest.candleTime
        }
    });
}

async function saveFvgPaperTradeEvent(
    pUserId: string,
    pTitle: string,
    pMessage: string,
    pPayload: Record<string, unknown>,
    pSeverity: "success" | "warning" = "success"
): Promise<void> {
    await saveRollingOptionsEvent({
        userId: pUserId,
        strategyCode: FVG_STRATEGY_CODE,
        eventType: "fvg_paper_trade",
        severity: pSeverity,
        title: pTitle,
        message: pMessage,
        payload: pPayload
    });
}

/**
 * Marks every open FVG paper position against live side-aware Bid/Ask and moves
 * SL/TP hits into the Futures Closed Positions history. Caller must hold
 * withFvgUserLock().
 */
async function syncFvgDemoPaperPositionsUnlocked(
    pUserId: string,
    pQuote: FvgTickerQuote
): Promise<void> {
    const arrAll = await listRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE);
    const arrPaper = arrAll.filter(isFvgPaperSignalPosition);
    if (!arrPaper.length) {
        return;
    }

    const arrNext: RollingFuturesLtImportedPositionRecord[] = [];
    let bChanged = false;
    for (const objPosition of arrAll) {
        if (!isFvgPaperSignalPosition(objPosition)) {
            arrNext.push(objPosition);
            continue;
        }
        const vSide = String(objPosition.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
        const vExitPrice = getFvgExitPrice(vSide, pQuote);
        const vSlPrice = getFvgPaperLevel(objPosition, "slPrice");
        const vTpPrice = getFvgPaperLevel(objPosition, "tpPrice");

        if (vExitPrice > 0 && vSlPrice > 0 && vTpPrice > 0) {
            const vReason = getFvgPaperExitReason(objPosition, vExitPrice, vSlPrice, vTpPrice);
            if (vReason) {
                const objClosed = buildFvgPaperClosedRecord(objPosition, vExitPrice, vReason);
                await appendOptionsScalperPaperClosedPositions(pUserId, FVG_STRATEGY_CODE, [objClosed]);
                await saveFvgPaperTradeEvent(
                    pUserId,
                    `Paper ${vSide} Closed — ${vReason}`,
                    `${vReason === "SL" ? "Stop loss" : "Target"} hit at ${formatMoney(vExitPrice)}. Entry ${formatMoney(Number(objPosition.entryPrice || 0))} · SL ${formatMoney(vSlPrice)} · TP ${formatMoney(vTpPrice)} · Qty ${objPosition.qty} · PnL ${formatMoney(objClosed.pnl)}.`,
                    {
                        symbol: FVG_SYMBOL,
                        side: vSide,
                        qty: objClosed.qty,
                        entryPrice: objClosed.buyPrice ?? objClosed.sellPrice ?? 0,
                        exitPrice: vExitPrice,
                        slPrice: vSlPrice,
                        tpPrice: vTpPrice,
                        exitReason: vReason,
                        pnl: objClosed.pnl,
                        closeId: objClosed.closeId
                    },
                    vReason === "TP" ? "success" : "warning"
                );
                bChanged = true;
                continue;
            }
        }

        if (vExitPrice > 0) {
            const vPnl = getFvgPaperPnl(objPosition, vExitPrice);
            if (objPosition.markPrice !== vExitPrice || objPosition.pnl !== vPnl) {
                arrNext.push({
                    ...objPosition,
                    markPrice: vExitPrice,
                    pnl: vPnl,
                    updatedAt: new Date().toISOString()
                });
                bChanged = true;
                continue;
            }
        }
        arrNext.push(objPosition);
    }

    if (bChanged) {
        await replaceRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE, arrNext);
    }
}

/**
 * Opens one paper BTCUSD limit trade when a NEW Bullish/Bearish FVG appears and
 * no open position exists. Caller must hold withFvgUserLock(). Returns a note
 * when a signal was skipped (empty string means no pending note).
 */
async function placeFvgDemoPaperTradeUnlocked(
    pState: FvgDemoState,
    pDetection: FvgDetectionResult,
    pSwingDetection: SwingDetectionResult,
    pQuote: FvgTickerQuote
): Promise<string> {
    const arrNewRanges: FvgRange[] = [];
    const objPriorBullish = pState.snapshot?.bullish || null;
    const objPriorBearish = pState.snapshot?.bearish || null;
    if (pDetection.bullish && getFvgRangeKey(objPriorBullish) !== getFvgRangeKey(pDetection.bullish)) {
        arrNewRanges.push(pDetection.bullish);
    }
    if (pDetection.bearish && getFvgRangeKey(objPriorBearish) !== getFvgRangeKey(pDetection.bearish)) {
        arrNewRanges.push(pDetection.bearish);
    }
    if (!arrNewRanges.length) {
        return "";
    }

    const arrAllOpen = await listRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE);
    if (arrAllOpen.some((objRow) => isFuturesContract(objRow.contractName))) {
        return "";
    }

    arrNewRanges.sort((pLeft, pRight) => (
        pRight.candleTime - pLeft.candleTime
        || (pLeft.direction === "bullish" ? -1 : 1)
    ));
    const objSignal = arrNewRanges[0];
    const vSide: "BUY" | "SELL" = objSignal.direction === "bullish" ? "BUY" : "SELL";
    const vLimitPrice = getFvgLimitPrice(vSide, pQuote);
    if (!(vLimitPrice > 0)) {
        return `Skipped ${getDirectionLabel(objSignal.direction)} FVG trade: live Bid/Ask quote unavailable for a limit entry.`;
    }

    const objSwing = vSide === "BUY" ? pSwingDetection.swingLow : pSwingDetection.swingHigh;
    const vSwingLabel = vSide === "BUY" ? "Swing Low" : "Swing High";
    if (!objSwing) {
        return `Skipped ${vSide} paper trade: no confirmed ${vSwingLabel} for SL.`;
    }

    const vRisk = vSide === "BUY"
        ? (vLimitPrice - objSwing.price)
        : (objSwing.price - vLimitPrice);
    if (!(vRisk > 0)) {
        return `Skipped ${vSide} paper trade: ${vSwingLabel} ${formatMoney(objSwing.price)} is not on the valid SL side of the ${formatMoney(vLimitPrice)} limit price.`;
    }

    const vTpPrice = vSide === "BUY"
        ? (vLimitPrice + pState.tpMultiple * vRisk)
        : (vLimitPrice - pState.tpMultiple * vRisk);
    if (!(vTpPrice > 0)) {
        return `Skipped ${vSide} paper trade: computed TP price is invalid.`;
    }

    const vOpenedAtIso = new Date().toISOString();
    const vExitPrice = getFvgExitPrice(vSide, pQuote);
    const vQty = pState.startQty;
    const objPosition: RollingFuturesLtImportedPositionRecord = {
        userId: pState.userId,
        strategyCode: FVG_STRATEGY_CODE,
        importId: crypto.randomUUID(),
        contractName: FVG_SYMBOL,
        side: vSide,
        qty: vQty,
        entryPrice: vLimitPrice,
        markPrice: vExitPrice > 0 ? vExitPrice : vLimitPrice,
        charges: 0,
        pnl: 0,
        margin: 0,
        liquidationPrice: 0,
        metadata: {
            openedReason: "fvg_signal",
            orderType: "limit_order",
            limitPrice: vLimitPrice,
            entryPriceSource: vSide === "BUY" ? "best_ask" : "best_bid",
            bestBid: pQuote.bestBid,
            bestAsk: pQuote.bestAsk,
            slPrice: objSwing.price,
            tpPrice: vTpPrice,
            tpMultiple: pState.tpMultiple,
            riskPerUnit: Number(vRisk.toFixed(4)),
            lotSize: FVG_BTC_LOT_SIZE,
            paperFuture: true,
            fvgDirection: objSignal.direction,
            fvgRangeLower: objSignal.lower,
            fvgRangeUpper: objSignal.upper,
            fvgCandleTime: objSignal.candleTime,
            swingType: vSide === "BUY" ? "swing_low" : "swing_high",
            swingCandleTime: objSwing.candleTime,
            timeframe: pState.timeframe
        },
        openedAt: vOpenedAtIso,
        updatedAt: vOpenedAtIso
    };

    await replaceRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE, [...arrAllOpen, objPosition]);
    await saveFvgPaperTradeEvent(
        pState.userId,
        `Paper ${vSide} Placed`,
        `${getDirectionLabel(objSignal.direction)} FVG at ${formatIstDateTime(objSignal.candleTime)}. Limit ${vSide} @ ${formatMoney(vLimitPrice)} (${vSide === "BUY" ? "Ask" : "Bid"}) · Qty ${vQty} · SL ${vSwingLabel} @ ${formatMoney(objSwing.price)} · TP ${pState.tpMultiple}X @ ${formatMoney(vTpPrice)}.`,
        {
            symbol: FVG_SYMBOL,
            side: vSide,
            qty: vQty,
            limitPrice: vLimitPrice,
            entryPriceSource: vSide === "BUY" ? "best_ask" : "best_bid",
            bestBid: pQuote.bestBid,
            bestAsk: pQuote.bestAsk,
            slPrice: objSwing.price,
            tpPrice: vTpPrice,
            tpMultiple: pState.tpMultiple,
            riskPerUnit: vRisk,
            lotSize: FVG_BTC_LOT_SIZE,
            fvgCandleTime: objSignal.candleTime,
            fvgDirection: objSignal.direction,
            importId: objPosition.importId,
            openedAt: vOpenedAtIso
        }
    );
    return "";
}

export async function getFvgDemoPageState(pReq: Request): Promise<{
    autoTraderEnabled: boolean;
    timeframe: FvgTimeframe;
    payload: Record<string, unknown>;
}> {
    const objState = await readFvgDemoState(pReq);
    return {
        autoTraderEnabled: objState.autoTraderEnabled,
        timeframe: objState.timeframe,
        payload: buildFvgPayload(objState)
    };
}

export async function getFvgDemoSettings(pReq: Request, pRes: Response): Promise<void> {
    try {
        const objState = await readFvgDemoState(pReq);
        pRes.json({
            status: "success",
            data: {
                autoTraderEnabled: objState.autoTraderEnabled,
                timeframe: objState.timeframe,
                timeframeOptions: FVG_TIMEFRAME_OPTIONS,
                paperTradeTpMultiple: objState.tpMultiple,
                paperTradeStartQty: objState.startQty,
                snapshot: objState.snapshot,
                swingSnapshot: objState.swingSnapshot,
                payload: buildFvgPayload(objState)
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to load FVG Demo settings.")
        });
    }
}

export async function saveFvgDemoSettings(pReq: Request, pRes: Response): Promise<void> {
    try {
        const objState = await readFvgDemoState(pReq);
        const vEnabledRaw = pReq.body?.autoTraderEnabled;
        let bEnabled = objState.autoTraderEnabled;
        if (typeof vEnabledRaw === "boolean") {
            bEnabled = vEnabledRaw;
        }
        else if (vEnabledRaw !== undefined && vEnabledRaw !== null) {
            const vText = String(vEnabledRaw).trim().toLowerCase();
            bEnabled = vText === "true" || vText === "1" || vText === "on";
        }

        const vTimeframeRaw = pReq.body?.timeframe;
        const vTimeframe = vTimeframeRaw === undefined || vTimeframeRaw === null || String(vTimeframeRaw).trim() === ""
            ? objState.timeframe
            : normalizeFvgTimeframe(vTimeframeRaw);
        const bTimeframeChanged = vTimeframe !== objState.timeframe;

        const vTpMultiple = pReq.body?.paperTradeTpMultiple === undefined || pReq.body?.paperTradeTpMultiple === null
            ? objState.tpMultiple
            : normalizeFvgTpMultiple(pReq.body.paperTradeTpMultiple);
        const vStartQtyRaw = pReq.body?.startQty;
        const vStartQty = vStartQtyRaw === undefined || vStartQtyRaw === null || String(vStartQtyRaw).trim() === ""
            ? objState.startQty
            : normalizeFvgStartQty(vStartQtyRaw);

        const objUiState: Record<string, unknown> = {
            ...((objState.profile.uiState && typeof objState.profile.uiState === "object" ? objState.profile.uiState : {}) as Record<string, unknown>),
            autoTraderEnabled: bEnabled,
            timeframe: vTimeframe,
            paperTradeTpMultiple: vTpMultiple,
            paperTradeStartQty: vStartQty,
            paperTradeNote: bEnabled ? objState.paperTradeNote : ""
        };
        if (bTimeframeChanged) {
            delete objUiState.lastFvgSnapshot;
            delete objUiState.lastSwingSnapshot;
            delete objUiState.recentCandles;
            delete objUiState.lastLoggedCrossoverKey;
        }

        await saveRollingFuturesLtProfile({
            ...objState.profile,
            uiState: objUiState
        });

        const objNextState: FvgDemoState = {
            ...objState,
            autoTraderEnabled: bEnabled,
            timeframe: vTimeframe,
            tpMultiple: vTpMultiple,
            startQty: vStartQty,
            paperTradeNote: bEnabled ? objState.paperTradeNote : "",
            snapshot: bTimeframeChanged ? null : objState.snapshot,
            swingSnapshot: bTimeframeChanged ? null : objState.swingSnapshot,
            recentCandles: bTimeframeChanged ? [] : objState.recentCandles,
            lastLoggedCrossoverKey: bTimeframeChanged ? "" : objState.lastLoggedCrossoverKey
        };
        pRes.json({
            status: "success",
            data: {
                autoTraderEnabled: bEnabled,
                timeframe: vTimeframe,
                timeframeChanged: bTimeframeChanged,
                paperTradeTpMultiple: vTpMultiple,
                paperTradeStartQty: vStartQty,
                payload: buildFvgPayload(objNextState)
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to save FVG Demo settings.")
        });
    }
}

async function runFvgDemoScanForState(pState: FvgDemoState): Promise<Record<string, unknown>> {
    return withFvgUserLock(pState.userId, async () => {
        const objState = await readFvgDemoStateByUserId(pState.userId);
        if (!objState.autoTraderEnabled) {
            return buildFvgPayload(objState);
        }

        const vSeconds = getFvgTimeframeSeconds(objState.timeframe);
        const vNowSec = Math.floor(Date.now() / 1000);
        const vStartSec = vNowSec - Math.max(vSeconds * (FVG_RECENT_CANDLE_LIMIT + 2), 600);
        const arrFreshCandles = await fetchDeltaCandlesPage(FVG_SYMBOL, objState.timeframe, vStartSec, vNowSec);
        const arrRecentCandles = mergeRecentCandles(objState.recentCandles, arrFreshCandles);
        const objDetection = detectLatestFvgs(arrRecentCandles, objState.timeframe, vNowSec);
        const objSwingDetection: SwingDetectionResult = detectLatestSwings(arrRecentCandles, objState.timeframe, vNowSec);
        const arrPersistedCandles = objDetection.recentCandles.slice(-FVG_RECENT_CANDLE_LIMIT);

        const objSnapshot: FvgSnapshot = {
            bullish: objDetection.bullish,
            bearish: objDetection.bearish,
            scannedAt: vNowSec,
            timeframe: objState.timeframe
        };
        const objSwingSnapshot: SwingSnapshot = {
            timeframe: objState.timeframe,
            swingHigh: objSwingDetection.swingHigh,
            swingLow: objSwingDetection.swingLow,
            updatedAt: vNowSec
        };

        const objQuote: FvgTickerQuote = { markPrice: 0, bestBid: 0, bestAsk: 0 };
        try {
            const objFreshQuote = await fetchDeltaTickerQuote();
            objQuote.markPrice = objFreshQuote.markPrice;
            objQuote.bestBid = objFreshQuote.bestBid;
            objQuote.bestAsk = objFreshQuote.bestAsk;
        }
        catch (_objTickerError) {
            // Keep the FVG scan alive. When Delta's ticker is unavailable,
            // the log records the gap percentage as unavailable instead and
            // paper limit entries are skipped until Bid/Ask returns.
        }
        const vCurrentPrice = objQuote.markPrice;

        await saveFvgLogEvents(objState, objDetection, vCurrentPrice);

        const objCrossover = detectFvgCrossover(objDetection);
        const vCrossoverKey = objCrossover
            ? `${getFvgRangeKey(objCrossover.latest)}|${getFvgRangeKey(objCrossover.previous)}`
            : "";
        if (objCrossover && vCrossoverKey && vCrossoverKey !== objState.lastLoggedCrossoverKey) {
            await saveFvgCrossoverEvent(objState, objCrossover, vCurrentPrice);
        }

        // Close any existing SL/TP hits first, then allow a new FVG signal to
        // open at most one paper position.
        await syncFvgDemoPaperPositionsUnlocked(objState.userId, objQuote);
        const vPaperTradeNote = await placeFvgDemoPaperTradeUnlocked(
            objState,
            objDetection,
            objSwingDetection,
            objQuote
        );

        const objUiState: Record<string, unknown> = {
            ...((objState.profile.uiState && typeof objState.profile.uiState === "object" ? objState.profile.uiState : {}) as Record<string, unknown>),
            autoTraderEnabled: true,
            timeframe: objState.timeframe,
            paperTradeTpMultiple: objState.tpMultiple,
            paperTradeStartQty: objState.startQty,
            paperTradeNote: vPaperTradeNote,
            lastFvgSnapshot: objSnapshot,
            lastSwingSnapshot: objSwingSnapshot,
            recentCandles: arrPersistedCandles,
            lastLoggedCrossoverKey: vCrossoverKey || objState.lastLoggedCrossoverKey
        };
        await saveRollingFuturesLtProfile({
            ...objState.profile,
            uiState: objUiState
        });

        return buildFvgPayload({
            ...objState,
            autoTraderEnabled: true,
            paperTradeNote: vPaperTradeNote,
            snapshot: objSnapshot,
            swingSnapshot: objSwingSnapshot,
            recentCandles: arrPersistedCandles
        });
    });
}

export async function runFvgDemoScanForUser(pUserId: string): Promise<Record<string, unknown>> {
    const objState = await readFvgDemoStateByUserId(pUserId);
    return runFvgDemoScanForState(objState);
}

/** Frequent SL/TP watch for open paper trades between scheduled FVG scans. */
export async function runFvgDemoPaperWatchForUser(pUserId: string): Promise<void> {
    await withFvgUserLock(pUserId, async () => {
        const objState = await readFvgDemoStateByUserId(pUserId);
        if (!objState.autoTraderEnabled) {
            return;
        }
        const objQuote = await fetchDeltaTickerQuote();
        await syncFvgDemoPaperPositionsUnlocked(objState.userId, objQuote);
    });
}

export async function syncFvgDemoBackgroundScans(): Promise<void> {
    if (gFvgBackgroundScanInFlight) {
        return;
    }
    gFvgBackgroundScanInFlight = true;
    try {
        const arrProfiles = await listRollingFuturesLtProfilesByStrategy(FVG_STRATEGY_CODE);
        const vNowSec = Math.floor(Date.now() / 1000);
        for (const objProfile of arrProfiles) {
            const objUiState = (objProfile.uiState && typeof objProfile.uiState === "object" ? objProfile.uiState : {}) as Record<string, unknown>;
            const bEnabled = objUiState.autoTraderEnabled === true || String(objUiState.autoTraderEnabled || "").trim().toLowerCase() === "true";
            if (!bEnabled) {
                continue;
            }
            const vTimeframe = normalizeFvgTimeframe(objUiState.timeframe);
            const objSnapshot = normalizeSnapshot(objUiState.lastFvgSnapshot, vTimeframe);
            const vLastScanSec = Number(objSnapshot?.scannedAt || 0);
            const vIntervalSec = getFvgScanIntervalSeconds(vTimeframe);
            const bScanDue = !(vLastScanSec > 0 && (vNowSec - vLastScanSec) < vIntervalSec);
            try {
                if (bScanDue) {
                    await runFvgDemoScanForUser(objProfile.userId);
                }
                else {
                    await runFvgDemoPaperWatchForUser(objProfile.userId);
                }
            }
            catch (objError) {
                console.error(`[fvg-demo] background scan failed for ${objProfile.userId}:`, getErrorMessage(objError, "Unknown error"));
            }
        }
    }
    finally {
        gFvgBackgroundScanInFlight = false;
    }
}

export async function getFvgDemoLatest(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const objState = await readFvgDemoStateByUserId(vUserId);
        if (!objState.autoTraderEnabled) {
            pRes.json({
                status: "success",
                data: buildFvgPayload(objState)
            });
            return;
        }

        const objPayload = await runFvgDemoScanForState(objState);
        pRes.json({
            status: "success",
            data: objPayload
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to calculate the latest FVG.")
        });
    }
}

function getRequestedLogType(pReq: Request, pFromBody: boolean): FvgLogType {
    return normalizeFvgLogType(pFromBody ? pReq.body?.logType : pReq.query?.logType);
}

export async function getFvgDemoEvents(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vLogType = getRequestedLogType(pReq, false);
        const arrEvents = await listRollingOptionsEventsByStrategy(getAccountId(pReq), getStrategyCodeForLogType(vLogType), 100);
        pRes.json({
            status: "success",
            data: arrEvents
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, `Unable to load ${getLogDisplayName(getRequestedLogType(pReq, false))}.`)
        });
    }
}

export async function deleteFvgDemoEvent(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vLogType = getRequestedLogType(pReq, true);
        const vEventId = String(pReq.body?.eventId || "").trim();
        if (!vEventId) {
            pRes.status(400).json({ status: "warning", message: "Event ID is required." });
            return;
        }
        const bDeleted = await deleteRollingOptionsEventByStrategy(getAccountId(pReq), getStrategyCodeForLogType(vLogType), vEventId);
        if (!bDeleted) {
            pRes.status(404).json({ status: "warning", message: `${getLogDisplayName(vLogType)} entry was not found.` });
            return;
        }
        pRes.json({
            status: "success",
            message: `${getLogDisplayName(vLogType)} entry deleted.`
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, `Unable to delete ${getLogDisplayName(getRequestedLogType(pReq, true))} entry.`)
        });
    }
}

export async function clearFvgDemoEvents(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vLogType = getRequestedLogType(pReq, true);
        const vDeletedCount = await clearRollingOptionsEventsByStrategy(getAccountId(pReq), getStrategyCodeForLogType(vLogType));
        pRes.json({
            status: "success",
            message: `Cleared ${vDeletedCount} ${getLogDisplayName(vLogType)} event${vDeletedCount === 1 ? "" : "s"}.`
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, `Unable to clear ${getLogDisplayName(getRequestedLogType(pReq, true))}.`)
        });
    }
}

function isFuturesContract(pContractName: unknown): boolean {
    const vName = String(pContractName || "").trim().toUpperCase();
    if (!vName) {
        return false;
    }
    return !vName.includes("-C-")
        && !vName.includes("-P-")
        && !vName.startsWith("C-")
        && !vName.startsWith("P-")
        && !vName.endsWith("-C")
        && !vName.endsWith("-P")
        && !vName.includes("CALL")
        && !vName.includes("PUT");
}

function toOpenPositionRow(pRow: RollingFuturesLtImportedPositionRecord): Record<string, unknown> {
    const objMeta = getFvgPaperMetadata(pRow);
    return {
        importId: pRow.importId,
        contractName: pRow.contractName,
        side: pRow.side,
        qty: pRow.qty,
        entryPrice: pRow.entryPrice,
        markPrice: pRow.markPrice,
        ltpPrice: pRow.markPrice,
        slPrice: toPositiveNumber(objMeta.slPrice) || null,
        tpPrice: toPositiveNumber(objMeta.tpPrice) || null,
        tpMultiple: toPositiveNumber(objMeta.tpMultiple) || null,
        limitPrice: toPositiveNumber(objMeta.limitPrice) || null,
        entryPriceSource: String(objMeta.entryPriceSource || "").trim() || null,
        isPaperTrade: isFvgPaperSignalPosition(pRow),
        charges: pRow.charges,
        pnl: pRow.pnl,
        openedAt: pRow.openedAt,
        updatedAt: pRow.updatedAt,
        metadata: objMeta
    };
}

function isWithinClosedDateRange(pRow: { startAt: string; endAt: string }, pFromDate: string, pToDate: string): boolean {
    const vEnd = new Date(pRow.endAt || pRow.startAt).getTime();
    if (!Number.isFinite(vEnd)) {
        return true;
    }
    if (pFromDate) {
        const vFrom = new Date(pFromDate).getTime();
        if (Number.isFinite(vFrom) && vEnd < vFrom) {
            return false;
        }
    }
    if (pToDate) {
        const vTo = new Date(pToDate).getTime();
        if (Number.isFinite(vTo) && vEnd > vTo) {
            return false;
        }
    }
    return true;
}

export async function getFvgDemoOpenPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        const arrRows = (await listRollingFuturesLtImportedPositions(getAccountId(pReq), FVG_STRATEGY_CODE))
            .filter((pRow) => isFuturesContract(pRow.contractName))
            .sort((pLeft, pRight) => String(pRight.openedAt || pRight.updatedAt || "").localeCompare(String(pLeft.openedAt || pLeft.updatedAt || "")))
            .map(toOpenPositionRow);
        pRes.json({ status: "success", data: { positions: arrRows } });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to load FVG Demo futures open positions.")
        });
    }
}

export async function deleteFvgDemoOpenPosition(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vImportId = String(pReq.body?.importId || "").trim();
        if (!vImportId) {
            pRes.status(400).json({ status: "warning", message: "Import position ID is required." });
            return;
        }
        await deleteRollingFuturesLtImportedPosition(getAccountId(pReq), FVG_STRATEGY_CODE, vImportId);
        pRes.json({ status: "success", message: "FVG Demo futures open position removed locally." });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to remove FVG Demo futures open position.")
        });
    }
}

export async function clearFvgDemoOpenPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        await replaceRollingFuturesLtImportedPositions(getAccountId(pReq), FVG_STRATEGY_CODE, []);
        pRes.json({ status: "success", message: "All FVG Demo futures open positions were cleared locally." });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to clear FVG Demo futures open positions.")
        });
    }
}

export async function getFvgDemoClosedPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vFromDate = String(pReq.query?.fromDate || "").trim();
        const vToDate = String(pReq.query?.toDate || "").trim();
        const arrRows = (await listOptionsScalperPaperClosedPositions(getAccountId(pReq), FVG_STRATEGY_CODE))
            .filter((pRow) => isFuturesContract(pRow.contractName))
            .filter((pRow) => isWithinClosedDateRange(pRow, vFromDate, vToDate))
            .map((pRow) => ({
                closeId: pRow.closeId,
                symbol: pRow.contractName,
                side: pRow.side,
                qty: pRow.qty,
                buyPrice: pRow.buyPrice,
                sellPrice: pRow.sellPrice,
                charges: pRow.charges,
                pnl: pRow.pnl,
                startAt: pRow.startAt,
                endAt: pRow.endAt,
                exitReason: String(pRow.metadata?.exitReason || "").trim() || null,
                slPrice: toPositiveNumber(pRow.metadata?.slPrice) || null,
                tpPrice: toPositiveNumber(pRow.metadata?.tpPrice) || null
            }));
        pRes.json({ status: "success", data: { positions: arrRows } });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to load FVG Demo futures closed positions.")
        });
    }
}

export async function deleteFvgDemoClosedPosition(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vCloseId = String(pReq.body?.closeId || "").trim();
        if (!vCloseId) {
            pRes.status(400).json({ status: "warning", message: "Closed position ID is required." });
            return;
        }
        const bDeleted = await deleteOptionsScalperPaperClosedPosition(getAccountId(pReq), FVG_STRATEGY_CODE, vCloseId);
        if (!bDeleted) {
            pRes.status(404).json({ status: "warning", message: "FVG Demo closed position was not found." });
            return;
        }
        pRes.json({ status: "success", message: "FVG Demo futures closed position deleted." });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to delete FVG Demo futures closed position.")
        });
    }
}

export async function clearFvgDemoClosedPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        await clearOptionsScalperPaperClosedPositionsByType(getAccountId(pReq), FVG_STRATEGY_CODE, "futures");
        pRes.json({ status: "success", message: "All FVG Demo futures closed positions were cleared locally." });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to clear FVG Demo futures closed positions.")
        });
    }
}
