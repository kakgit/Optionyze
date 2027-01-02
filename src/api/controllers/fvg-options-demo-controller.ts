import crypto from "node:crypto";
import type { Request, Response } from "express";
import { fetchDeltaCandlesPage, type DeltaCandleRow } from "../../services/delta-market-data-client";
import { findBestLiveOptionContract, getLiveOptionTicker, type RollingOptionsPtDeLiveOptionContract } from "../../strategies/rolling-options-pt-de/market-data";
import type { RollingOptionsPtDeConfig } from "../../strategies/rolling-options-pt-de/types";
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
import {
    calculateFvgMaxSlPoints,
    deriveFvgMaxSlPercent,
    FVG_DEFAULT_MAX_SL_PERCENT,
    formatFvgMaxSlHint,
    normalizeFvgMaxSlPercent
} from "../../services/fvg-max-sl";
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
    updateOptionsScalperPaperClosedPositionQty,
    type OptionsScalperPaperClosedPositionRecord
} from "../../storage/options-scalper-paper-store";
import {
    clearRollingOptionsEventsByStrategy,
    deleteRollingOptionsEventByStrategy,
    listRollingOptionsEventsByStrategy,
    saveRollingOptionsEvent
} from "../../storage/rolling-options-pt-de-event-store";
import { resolveRollingFuturesExpiryDateByMode } from "./rolling-futures-lt-controller";

// FVG Options Demo — mirrors FVG Demo (futures) template but persists state
// under its own strategy code so settings / logs are independent of FVG Demo.
const FVG_STRATEGY_CODE = "fvg-options-demo";
const FVG_CROSSOVER_STRATEGY_CODE = "fvg-options-demo-crossover";
const FVG_SYMBOL = "BTCUSD";
const FVG_BTC_LOT_SIZE = 0.001;
const FVG_DEFAULT_START_QTY = 1;
const FVG_MAX_START_QTY = 1000;
// Next Qty under Martingale / Step is allowed to grow without the Start Qty cap.
const FVG_MAX_NEXT_QTY = 1000000000000;
const FVG_DEFAULT_MIN_POINTS = 30;
const FVG_MAX_MIN_POINTS = 1000000;
const FVG_DEFAULT_MAX_POINTS = 60;
const FVG_LIMIT_MAX_POINTS = 1000000;
// Delta India futures brokerage: 0.02% maker (limit) / 0.05% taker (market), plus 18% GST.
const FVG_FUTURE_LIMIT_BROKERAGE_PCT = 0.02;
const FVG_FUTURE_MARKET_BROKERAGE_PCT = 0.05;
const FVG_BROKERAGE_GST_MULTIPLIER = 1.18;

const FVG_DEFAULT_TP_MULTIPLE = 2;
const FVG_MIN_TP_MULTIPLE = 1;
const FVG_MAX_TP_MULTIPLE = 5;

const FVG_DEFAULT_LOSS_AMOUNT = 0;
const FVG_MAX_LOSS_AMOUNT = 100000000;

const FVG_DEFAULT_RECOVERY_MULTIPLIER = 1.5;
const FVG_MIN_RECOVERY_MULTIPLIER = 0.1;
const FVG_MAX_RECOVERY_MULTIPLIER = 100;

const FVG_DEFAULT_MAX_SL_POINTS = 50;
const FVG_MIN_MAX_SL_POINTS = 1;
const FVG_MAX_MAX_SL_POINTS = 1000000;

// FVG Options Demo never places or manages paper futures orders — it only
// computes and logs FVG detection / crossover signals. (Futures paper order
// placement stays in the fvg-demo controller.)
const FVG_OPTIONS_DEMO_PLACE_FUTURES_ORDERS = false;

type FvgTpMultiple = 1 | 2 | 3 | 4 | 5;
type FvgTradeSideMode = "same" | "opposite";
type FvgDirectionMode = "both" | "buy" | "sell";
type FvgMultiType = "flat" | "martingale" | "step";

interface FvgTickerQuote {
    markPrice: number;
    bestBid: number;
    bestAsk: number;
}

let gFvgBackgroundScanInFlight = false;
// Latest observed Delta BTCUSDT futures price used to convert Max SL % to points
// for settings display and paper order placement. Kept warm by scans/watch.
let gFvgDemoMaxSlReferencePrice = 0;

function rememberFvgDemoMaxSlPrice(pQuote: { markPrice?: number } | null | undefined): number {
    const vPrice = toPositiveNumber(pQuote?.markPrice);
    if (vPrice > 0) {
        gFvgDemoMaxSlReferencePrice = vPrice;
    }
    return gFvgDemoMaxSlReferencePrice;
}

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
    minFvgPoints: number;
    maxFvgPoints: number;
    tradeSideMode: FvgTradeSideMode;
    directionMode: FvgDirectionMode;
    multiType: FvgMultiType;
    nextQty: number;
    lossAmount: number;
    recoveryMultiplier: number;
    maxSlPoints: number;
    maxSlPercent: number;
    paperTradeNote: string;
    manualOptionAction: string;
    manualOptionLegs: string;
    manualOptionExpiryType: string;
    manualOptionExpiry: string;
    manualOptionNewD: number;
    manualOptionSlPct: number;
    manualOptionTpBrokMultiple: number;
    snapshot: FvgSnapshot | null;
    swingSnapshot: SwingSnapshot | null;
    recentCandles: DeltaCandleRow[];
    lastLoggedCrossoverKey: string;
    profile: RollingFuturesLtProfileRecord;
}

interface FvgPendingLimitOrder {
    orderId: string;
    side: "BUY" | "SELL";
    limitPrice: number;
    limitLevel: "fvg_lower" | "fvg_upper";
    triggerDirection: "cross_below" | "cross_above";
    qty: number;
    slPrice: number;
    slPriceSource: "fvg_low" | "fvg_high";
    fvgSlPrice?: number;
    slCappedByMaxSl?: boolean;
    maxSlPoints?: number;
    tpPrice: number;
    tpMultiple: FvgTpMultiple;
    riskPerUnit: number;
    fvgDirection: "bullish" | "bearish";
    fvgGapSize: number;
    minFvgPoints: number;
    maxFvgPoints: number;
    fvgSignalSide: "BUY" | "SELL";
    tradeSideMode: FvgTradeSideMode;
    sideInverted: boolean;
    fvgRangeLower: number;
    fvgRangeUpper: number;
    fvgCandleTime: number;
    timeframe: FvgTimeframe;
    createdAt: string;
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
    const vRaw = Number(String(pValue == null ? "" : pValue).trim().replace(/x$/i, ""));
    const vRounded = Math.round(vRaw);
    if (!Number.isFinite(vRounded) || vRounded < FVG_MIN_TP_MULTIPLE) {
        return FVG_DEFAULT_TP_MULTIPLE;
    }
    return Math.min(FVG_MAX_TP_MULTIPLE, vRounded) as FvgTpMultiple;
}

function normalizeFvgTradeSideMode(pValue: unknown): FvgTradeSideMode {
    const vText = String(pValue || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    return vText === "opposite" || vText === "opp" || vText === "oppside" ? "opposite" : "same";
}

function normalizeFvgDirectionMode(pValue: unknown): FvgDirectionMode {
    const vText = String(pValue || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    return vText === "buy" || vText === "buyonly" ? "buy"
        : vText === "sell" || vText === "sellonly" ? "sell"
            : "both";
}

function isFvgTradeSideAllowed(pMode: FvgDirectionMode, pSide: "BUY" | "SELL"): boolean {
    return pMode === "both"
        || (pMode === "buy" && pSide === "BUY")
        || (pMode === "sell" && pSide === "SELL");
}

function getFvgDirectionModeLabel(pMode: FvgDirectionMode): string {
    return pMode === "buy" ? "Buy Only" : pMode === "sell" ? "Sell Only" : "Both";
}

function normalizeFvgMultiType(pValue: unknown): FvgMultiType {
    const vText = String(pValue || "").trim().toLowerCase();
    return vText === "martingale" || vText === "step" ? vText : "flat";
}

function normalizeFvgLossAmount(pValue: unknown): number {
    const vAmount = Number(pValue);
    if (!Number.isFinite(vAmount) || vAmount <= 0) {
        return FVG_DEFAULT_LOSS_AMOUNT;
    }
    return Number(Math.min(FVG_MAX_LOSS_AMOUNT, vAmount).toFixed(2));
}

function normalizeFvgRecoveryMultiplier(pValue: unknown): number {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim());
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return FVG_DEFAULT_RECOVERY_MULTIPLIER;
    }
    return Number(Math.min(FVG_MAX_RECOVERY_MULTIPLIER, Math.max(FVG_MIN_RECOVERY_MULTIPLIER, vRaw)).toFixed(2));
}

function normalizeFvgMaxSlPoints(pValue: unknown): number {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim());
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return FVG_DEFAULT_MAX_SL_POINTS;
    }
    return Number(Math.min(FVG_MAX_MAX_SL_POINTS, Math.max(FVG_MIN_MAX_SL_POINTS, vRaw)).toFixed(2));
}

/**
 * Caps the FVG-derived SL to at most Max SL points away from entry
 * (BUY: entry - Max SL, SELL: entry + Max SL). When the FVG SL is already
 * within that distance it is kept unchanged.
 */
function resolveFvgEffectiveSl(
    pSide: "BUY" | "SELL",
    pEntryPrice: number,
    pFvgSlPrice: number,
    pMaxSlPoints: number
): { slPrice: number; maxSlPrice: number; capped: boolean } {
    const vEntry = toPositiveNumber(pEntryPrice);
    const vFvgSl = toPositiveNumber(pFvgSlPrice);
    const vCapPoints = normalizeFvgMaxSlPoints(pMaxSlPoints);
    const vCapSl = pSide === "BUY" ? Number((vEntry - vCapPoints).toFixed(4)) : Number((vEntry + vCapPoints).toFixed(4));
    if (!(vCapSl > 0) || !(vFvgSl > 0)) {
        return { slPrice: vFvgSl, maxSlPrice: vCapSl > 0 ? vCapSl : 0, capped: false };
    }
    const vEffective = pSide === "BUY" ? Math.max(vFvgSl, vCapSl) : Math.min(vFvgSl, vCapSl);
    return {
        slPrice: Number(vEffective.toFixed(4)),
        maxSlPrice: vCapSl,
        capped: vEffective !== vFvgSl
    };
}

/**
 * Price at which the position's NET PnL (after entry + estimated exit brokerage)
 * equals pTargetNetProfit. Used for the Loss Recovery TP target.
 */
function calculateFvgRecoveryTpPrice(
    pSide: "BUY" | "SELL",
    pEntryPrice: number,
    pQty: number,
    pEntryCharges: number,
    pTargetNetProfit: number
): number {
    const vEntry = toPositiveNumber(pEntryPrice);
    const vUnits = Math.max(0, Number(pQty || 0)) * FVG_BTC_LOT_SIZE;
    if (!(vEntry > 0) || !(vUnits > 0) || !(pTargetNetProfit > 0)) {
        return 0;
    }
    const vExitFeeRate = (FVG_FUTURE_MARKET_BROKERAGE_PCT / 100) * FVG_BROKERAGE_GST_MULTIPLIER;
    const vEntryFee = Math.max(0, Number(pEntryCharges || 0));
    const vTp = pSide === "BUY"
        ? (pTargetNetProfit + vEntryFee + vEntry * vUnits) / (vUnits * (1 - vExitFeeRate))
        : (vEntry * vUnits - vEntryFee - pTargetNetProfit) / (vUnits * (1 + vExitFeeRate));
    return vTp > 0 ? Number(vTp.toFixed(4)) : 0;
}

/**
 * Resolves the effective TP level: when Loss Amount > 0, a fee-inclusive
 * Recovery TP (Multiplier × Loss Amount net profit) is compared against the
 * TP Multiple × FVG box height level, and whichever price is hit first wins.
 */
function resolveFvgEffectiveTp(
    pSide: "BUY" | "SELL",
    pEntryPrice: number,
    pQty: number,
    pEntryCharges: number,
    pLossAmount: number,
    pRecoveryMultiplier: number,
    pStandardTpPrice: number
): { tpPrice: number; recoveryTpPrice: number; basis: "recovery" | "multiple" } {
    const vStandard = toPositiveNumber(pStandardTpPrice);
    const vEntry = toPositiveNumber(pEntryPrice);
    const vRecovery = pLossAmount > 0
        ? calculateFvgRecoveryTpPrice(
            pSide,
            vEntry,
            pQty,
            pEntryCharges,
            normalizeFvgRecoveryMultiplier(pRecoveryMultiplier) * normalizeFvgLossAmount(pLossAmount)
        )
        : 0;
    const bRecoveryValid = vRecovery > 0
        && (pSide === "BUY" ? vRecovery > vEntry : vRecovery < vEntry);
    if (!bRecoveryValid) {
        return { tpPrice: vStandard, recoveryTpPrice: 0, basis: "multiple" };
    }
    const vEffective = vStandard > 0
        ? (pSide === "BUY" ? Math.min(vStandard, vRecovery) : Math.max(vStandard, vRecovery))
        : vRecovery;
    return {
        tpPrice: vEffective,
        recoveryTpPrice: vRecovery,
        basis: vEffective === vRecovery ? "recovery" : "multiple"
    };
}

function getNextFvgQtyAfterClose(
    pMultiType: FvgMultiType,
    pStartQty: number,
    pCurrentNextQty: number,
    pNetPnl: number,
    pLossAmountBefore: number,
    pLossAmountAfter: number
): number {
    const vStart = normalizeFvgStartQty(pStartQty);
    let vQty = normalizeFvgNextQty(pCurrentNextQty, vStart);
    if (pMultiType === "flat") {
        vQty = vStart;
    }
    else if (pMultiType === "martingale") {
        if (pNetPnl < 0) {
            vQty = vQty * 2;
        }
        else if (pNetPnl > 0) {
            if (pLossAmountAfter <= 0) {
                vQty = vStart;
            }
            else if (pLossAmountBefore > 0) {
                vQty = vQty * (pLossAmountAfter / pLossAmountBefore);
            }
        }
    }
    else if (pMultiType === "step") {
        if (pNetPnl < 0) {
            vQty = vQty + vStart;
        }
        else if (pNetPnl > 0 && pLossAmountBefore > 0) {
            vQty = vQty * (pLossAmountAfter / pLossAmountBefore);
        }
    }
    return normalizeFvgNextQty(Math.max(vStart, Math.round(vQty)), vStart);
}

function normalizeFvgStartQty(pValue: unknown): number {
    const vQty = Math.floor(Number(pValue));
    if (!Number.isFinite(vQty) || vQty < 1) {
        return FVG_DEFAULT_START_QTY;
    }
    return Math.min(FVG_MAX_START_QTY, vQty);
}

function normalizeFvgNextQty(pValue: unknown, pStartQty: number): number {
    const vQty = Math.floor(Number(pValue));
    const vStart = normalizeFvgStartQty(pStartQty);
    if (!Number.isFinite(vQty) || vQty < vStart) {
        return vStart;
    }
    return Math.min(FVG_MAX_NEXT_QTY, vQty);
}

function normalizeFvgMinPoints(pValue: unknown): number {
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") {
        return FVG_DEFAULT_MIN_POINTS;
    }
    const vPoints = Math.floor(Number(pValue));
    if (!Number.isFinite(vPoints) || vPoints < 0) {
        return FVG_DEFAULT_MIN_POINTS;
    }
    return Math.min(FVG_MAX_MIN_POINTS, vPoints);
}

function normalizeFvgMaxPoints(pValue: unknown): number {
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") {
        return FVG_DEFAULT_MAX_POINTS;
    }
    const vPoints = Math.floor(Number(pValue));
    if (!Number.isFinite(vPoints) || vPoints < 0) {
        return FVG_DEFAULT_MAX_POINTS;
    }
    return Math.min(FVG_LIMIT_MAX_POINTS, vPoints);
}

function parseFvgEditQty(pValue: unknown): number {
    const vQty = Math.floor(Number(pValue));
    if (!Number.isFinite(vQty) || vQty < 1) {
        return 0;
    }
    return Math.min(100000, vQty);
}

function normalizePendingLimitOrders(pValue: unknown): FvgPendingLimitOrder[] {
    if (!Array.isArray(pValue)) {
        return [];
    }
    return pValue
        .filter((pRow): pRow is Record<string, unknown> => Boolean(pRow) && typeof pRow === "object")
        .filter((pRow) => {
            const vSide = String(pRow.side || "").trim().toUpperCase();
            return (vSide === "BUY" || vSide === "SELL")
                && toPositiveNumber(pRow.limitPrice) > 0
                && toPositiveNumber(pRow.slPrice) > 0
                && toPositiveNumber(pRow.tpPrice) > 0
                && toPositiveNumber(pRow.qty) > 0;
        })
        .map((pRow) => {
            const vSide: "BUY" | "SELL" = String(pRow.side).trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
            const vTradeSideMode = normalizeFvgTradeSideMode(pRow.tradeSideMode);
            const bSideInverted = pRow.sideInverted === true || vTradeSideMode === "opposite";
            const vStoredLevel = String(pRow.limitLevel || "").trim().toLowerCase();
            const vLimitLevel: "fvg_lower" | "fvg_upper" = vStoredLevel === "fvg_lower" || vStoredLevel === "fvg_upper"
                ? vStoredLevel
                : ((vSide === "BUY") !== bSideInverted ? "fvg_lower" : "fvg_upper");
            const vTriggerDirection: "cross_below" | "cross_above" = vLimitLevel === "fvg_lower" ? "cross_below" : "cross_above";
            const vFvgRangeLower = toPositiveNumber(pRow.fvgRangeLower);
            const vFvgRangeUpper = toPositiveNumber(pRow.fvgRangeUpper);
            const vSlPriceSource: "fvg_low" | "fvg_high" = vSide === "BUY" ? "fvg_low" : "fvg_high";
            // Legacy Opp Side orders stored the 3-candle formation extreme as SL;
            // normalize them to the FVG box boundary (FVG Low / FVG High).
            const vLegacyBoxSl = bSideInverted
                ? (vSide === "BUY" ? vFvgRangeLower : vFvgRangeUpper)
                : 0;
            const vFvgSlPrice = toPositiveNumber(pRow.fvgSlPrice)
                || (vLegacyBoxSl > 0 ? vLegacyBoxSl : toPositiveNumber(pRow.slPrice));
            return {
                orderId: String(pRow.orderId || "").trim() || crypto.randomUUID(),
                side: vSide,
                limitPrice: toPositiveNumber(pRow.limitPrice),
                limitLevel: vLimitLevel,
                triggerDirection: vTriggerDirection,
                qty: toPositiveNumber(pRow.qty),
                slPrice: vLegacyBoxSl > 0 ? vLegacyBoxSl : toPositiveNumber(pRow.slPrice),
                slPriceSource: vSlPriceSource,
                fvgSlPrice: vFvgSlPrice,
                slCappedByMaxSl: pRow.slCappedByMaxSl === true,
                maxSlPoints: toPositiveNumber(pRow.maxSlPoints) || undefined,
                tpPrice: toPositiveNumber(pRow.tpPrice),
                tpMultiple: normalizeFvgTpMultiple(pRow.tpMultiple),
                riskPerUnit: toPositiveNumber(pRow.riskPerUnit),
                fvgDirection: String(pRow.fvgDirection || "").trim().toLowerCase() === "bearish" ? "bearish" : "bullish",
                fvgGapSize: toPositiveNumber(pRow.fvgGapSize),
                minFvgPoints: toPositiveNumber(pRow.minFvgPoints),
                maxFvgPoints: toPositiveNumber(pRow.maxFvgPoints),
                fvgSignalSide: String(pRow.fvgSignalSide || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY",
                tradeSideMode: vTradeSideMode,
                sideInverted: bSideInverted,
                fvgRangeLower: vFvgRangeLower,
                fvgRangeUpper: vFvgRangeUpper,
                fvgCandleTime: Number(pRow.fvgCandleTime || 0),
                timeframe: normalizeFvgTimeframe(pRow.timeframe),
                createdAt: String(pRow.createdAt || "").trim() || new Date().toISOString()
            };
        });
}

function getFvgPendingOrders(pProfile: RollingFuturesLtProfileRecord): FvgPendingLimitOrder[] {
    const objUiState = (pProfile.uiState && typeof pProfile.uiState === "object" ? pProfile.uiState : {}) as Record<string, unknown>;
    return normalizePendingLimitOrders(objUiState.pendingFvgLimitOrders);
}

async function saveFvgPendingOrders(
    pProfile: RollingFuturesLtProfileRecord,
    arrOrders: FvgPendingLimitOrder[]
): Promise<RollingFuturesLtProfileRecord> {
    const objUiState: Record<string, unknown> = {
        ...((pProfile.uiState && typeof pProfile.uiState === "object" ? pProfile.uiState : {}) as Record<string, unknown>),
        pendingFvgLimitOrders: arrOrders
    };
    const objNextProfile: RollingFuturesLtProfileRecord = {
        ...pProfile,
        uiState: objUiState
    };
    await saveRollingFuturesLtProfile(objNextProfile);
    return objNextProfile;
}

function isFvgLimitCrossed(
    pSide: "BUY" | "SELL",
    pLimitPrice: number,
    pQuote: FvgTickerQuote,
    pTriggerDirection: "cross_below" | "cross_above"
): boolean {
    if (!(pLimitPrice > 0)) {
        return false;
    }
    const vTriggerPrice = pSide === "BUY" ? pQuote.bestAsk : pQuote.bestBid;
    if (!(vTriggerPrice > 0)) {
        return false;
    }
    return pTriggerDirection === "cross_below"
        ? vTriggerPrice <= pLimitPrice
        : vTriggerPrice >= pLimitPrice;
}

function buildFvgPaperPositionFromOrder(
    pOrder: FvgPendingLimitOrder,
    pQuote: FvgTickerQuote
): RollingFuturesLtImportedPositionRecord {
    const vOpenedAtIso = new Date().toISOString();
    const vExitPrice = getFvgExitPrice(pOrder.side, pQuote);
    const vEntryBrokerage = estimateFvgFuturesBrokerage(pOrder.qty, pOrder.limitPrice, "limit_order");
    return {
        userId: "",
        strategyCode: FVG_STRATEGY_CODE,
        importId: crypto.randomUUID(),
        contractName: FVG_SYMBOL,
        side: pOrder.side,
        qty: pOrder.qty,
        entryPrice: pOrder.limitPrice,
        markPrice: vExitPrice > 0 ? vExitPrice : pOrder.limitPrice,
        charges: vEntryBrokerage,
        pnl: 0,
        margin: 0,
        liquidationPrice: 0,
        metadata: {
            openedReason: "fvg_signal",
            orderType: "limit_order",
            limitPrice: pOrder.limitPrice,
            limitLevel: pOrder.limitLevel,
            triggerDirection: pOrder.triggerDirection,
            entryPriceSource: pOrder.limitLevel === "fvg_lower" ? "fvg_lower_limit" : "fvg_upper_limit",
            bestBid: pQuote.bestBid,
            bestAsk: pQuote.bestAsk,
            slPrice: pOrder.slPrice,
            slPriceSource: pOrder.slPriceSource,
            fvgSlPrice: pOrder.fvgSlPrice ?? pOrder.slPrice,
            slCappedByMaxSl: pOrder.slCappedByMaxSl === true,
            maxSlPoints: pOrder.maxSlPoints,
            tpPrice: pOrder.tpPrice,
            tpMultiple: pOrder.tpMultiple,
            riskPerUnit: pOrder.riskPerUnit,
            lotSize: FVG_BTC_LOT_SIZE,
            entryBrokerage: vEntryBrokerage,
            brokeragePct: FVG_FUTURE_LIMIT_BROKERAGE_PCT,
            gstMultiplier: FVG_BROKERAGE_GST_MULTIPLIER,
            paperFuture: true,
            fvgDirection: pOrder.fvgDirection,
            fvgGapSize: pOrder.fvgGapSize,
            minFvgPoints: pOrder.minFvgPoints,
            maxFvgPoints: pOrder.maxFvgPoints,
            fvgSignalSide: pOrder.fvgSignalSide,
            tradeSideMode: pOrder.tradeSideMode,
            sideInverted: pOrder.sideInverted,
            fvgRangeLower: pOrder.fvgRangeLower,
            fvgRangeUpper: pOrder.fvgRangeUpper,
            fvgCandleTime: pOrder.fvgCandleTime,
            timeframe: pOrder.timeframe,
            pendingOrderId: pOrder.orderId,
            filledAt: vOpenedAtIso
        },
        openedAt: vOpenedAtIso,
        updatedAt: vOpenedAtIso
    };
}

async function saveFvgPaperFillEvent(
    pOrder: FvgPendingLimitOrder,
    pPosition: RollingFuturesLtImportedPositionRecord
): Promise<string> {
    const vLevelLabel = pOrder.limitLevel === "fvg_lower" ? "FVG bottom" : "FVG top";
    const vSlCapNote = pOrder.slCappedByMaxSl
        ? ` (capped by Max SL ${pOrder.maxSlPoints} pts from FVG SL @ ${formatMoney(pOrder.fvgSlPrice ?? pOrder.slPrice)})`
        : "";
    await saveFvgPaperTradeEvent(
        pPosition.userId,
        `Paper ${pOrder.side} Placed`,
        `${getDirectionLabel(pOrder.fvgDirection)} FVG at ${formatIstDateTime(pOrder.fvgCandleTime)} · Gap ${pOrder.fvgGapSize.toFixed(2)} pts${pOrder.sideInverted ? " · Opp Side inverted" : ""}. ${pOrder.side} limit @ ${formatMoney(pOrder.limitPrice)} (${vLevelLabel}) filled as price crossed · Qty ${pOrder.qty} · SL ${pOrder.slPriceSource === "fvg_low" ? "FVG Low" : "FVG High"} @ ${formatMoney(pOrder.slPrice)}${vSlCapNote} · TP ${pOrder.tpMultiple}X box height @ ${formatMoney(pOrder.tpPrice)} · Brokerage ${formatMoney(Number(pPosition.charges || 0))}.`,
        {
            symbol: FVG_SYMBOL,
            side: pOrder.side,
            importId: pPosition.importId,
            pendingOrderId: pOrder.orderId,
            fvgGapSize: pOrder.fvgGapSize,
            minFvgPoints: pOrder.minFvgPoints,
            maxFvgPoints: pOrder.maxFvgPoints,
            fvgSignalSide: pOrder.fvgSignalSide,
            tradeSideMode: pOrder.tradeSideMode,
            sideInverted: pOrder.sideInverted,
            qty: pOrder.qty,
            limitPrice: pOrder.limitPrice,
            limitLevel: pOrder.limitLevel,
            triggerDirection: pOrder.triggerDirection,
            entryPriceSource: pOrder.limitLevel === "fvg_lower" ? "fvg_lower_limit" : "fvg_upper_limit",
            bestBid: Number(pPosition.metadata?.bestBid || 0),
            bestAsk: Number(pPosition.metadata?.bestAsk || 0),
            slPrice: pOrder.slPrice,
            slPriceSource: pOrder.slPriceSource,
            fvgSlPrice: pOrder.fvgSlPrice ?? pOrder.slPrice,
            slCappedByMaxSl: pOrder.slCappedByMaxSl === true,
            maxSlPoints: pOrder.maxSlPoints,
            tpPrice: pOrder.tpPrice,
            tpMultiple: pOrder.tpMultiple,
            tpBasis: "fvg_box_height",
            riskPerUnit: pOrder.riskPerUnit,
            lotSize: FVG_BTC_LOT_SIZE,
            brokerage: Number(pPosition.charges || 0),
            fvgCandleTime: pOrder.fvgCandleTime,
            fvgDirection: pOrder.fvgDirection,
            fvgRangeLower: pOrder.fvgRangeLower,
            fvgRangeUpper: pOrder.fvgRangeUpper,
            openedAt: pPosition.openedAt
        }
    );
    return `Limit ${pOrder.side} filled @ ${formatMoney(pOrder.limitPrice)} (${vLevelLabel} crossed) · SL ${formatMoney(pOrder.slPrice)}${vSlCapNote} · TP ${formatMoney(pOrder.tpPrice)}.`;
}

function normalizeManualOptionAction(pValue: unknown): string {
    const vText = String(pValue || "").trim().toLowerCase();
    return vText === "buy" || vText === "sell" ? vText : "sell";
}

function normalizeManualOptionLegs(pValue: unknown): string {
    const vText = String(pValue || "").trim().toLowerCase();
    return vText === "ce" || vText === "pe" ? vText : "both";
}

function normalizeManualOptionExpiryType(pValue: unknown): string {
    const vText = String(pValue || "").trim();
    return ["1", "2", "4", "5", "6", "7"].includes(vText) ? vText : "6";
}

function normalizeManualOptionNewD(pValue: unknown): number {
    const vValue = Number(pValue);
    if (!Number.isFinite(vValue) || vValue <= 0) {
        return 0.33;
    }
    return Number(Math.min(2, Math.max(0, vValue)).toFixed(2));
}

function normalizeManualOptionSlPct(pValue: unknown): number {
    const vValue = Number(pValue);
    if (!Number.isFinite(vValue) || vValue < 0) {
        return 20;
    }
    return Number(Math.min(100, vValue).toFixed(2));
}

function normalizeManualOptionTpBrokMultiple(pValue: unknown): number {
    const vValue = Number(pValue);
    if (!Number.isFinite(vValue) || vValue < 0) {
        return 3;
    }
    return Number(Math.min(1000, vValue).toFixed(2));
}

async function readFvgDemoStateByUserId(pUserId: string): Promise<FvgDemoState> {
    const vUserId = String(pUserId || "").trim() || "demo-paper";
    const objProfile = await loadRollingFuturesLtProfile(vUserId, FVG_STRATEGY_CODE) || getDefaultRollingFuturesLtProfile(vUserId, FVG_STRATEGY_CODE);
    const objUiState = (objProfile.uiState && typeof objProfile.uiState === "object" ? objProfile.uiState : {}) as Record<string, unknown>;
    const vEnabledRaw = objUiState.autoTraderEnabled;
    const bEnabled = vEnabledRaw === true || String(vEnabledRaw || "").trim().toLowerCase() === "true";
    const vTimeframe = normalizeFvgTimeframe(objUiState.timeframe);
    const vStartQty = normalizeFvgStartQty(objUiState.paperTradeStartQty);
    const vLegacyPoints = normalizeFvgMaxSlPoints(objUiState.paperTradeMaxSlPoints);
    const vStoredPercent = objUiState.paperTradeMaxSlPercent;
    const vHasStoredPoints = objUiState.paperTradeMaxSlPoints !== undefined
        && objUiState.paperTradeMaxSlPoints !== null
        && String(objUiState.paperTradeMaxSlPoints).trim() !== "";
    const vMaxSlPercent = vStoredPercent === undefined || vStoredPercent === null || String(vStoredPercent).trim() === ""
        ? (vHasStoredPoints ? deriveFvgMaxSlPercent(Number(objUiState.paperTradeMaxSlPoints), gFvgDemoMaxSlReferencePrice) : FVG_DEFAULT_MAX_SL_PERCENT)
        : normalizeFvgMaxSlPercent(vStoredPercent);
    const vMaxSlPoints = gFvgDemoMaxSlReferencePrice > 0
        ? calculateFvgMaxSlPoints(vMaxSlPercent, gFvgDemoMaxSlReferencePrice)
        : vLegacyPoints;
    return {
        userId: vUserId,
        autoTraderEnabled: bEnabled,
        timeframe: vTimeframe,
        tpMultiple: normalizeFvgTpMultiple(objUiState.paperTradeTpMultiple),
        startQty: vStartQty,
        minFvgPoints: normalizeFvgMinPoints(objUiState.paperTradeMinFvgPoints),
        maxFvgPoints: normalizeFvgMaxPoints(objUiState.paperTradeMaxFvgPoints),
        tradeSideMode: normalizeFvgTradeSideMode(objUiState.paperTradeSideMode),
        directionMode: normalizeFvgDirectionMode(objUiState.paperTradeDirection),
        multiType: normalizeFvgMultiType(objUiState.paperTradeMultiType),
        nextQty: normalizeFvgNextQty(objUiState.paperTradeNextQty, vStartQty),
        lossAmount: normalizeFvgLossAmount(objUiState.paperTradeLossAmount),
        recoveryMultiplier: normalizeFvgRecoveryMultiplier(objUiState.paperTradeRecoveryMultiplier),
        maxSlPercent: vMaxSlPercent,
        maxSlPoints: vMaxSlPoints,
        paperTradeNote: String(objUiState.paperTradeNote || "").trim(),
        snapshot: normalizeSnapshot(objUiState.lastFvgSnapshot, vTimeframe),
        swingSnapshot: normalizeSwingSnapshot(objUiState.lastSwingSnapshot, vTimeframe),
        recentCandles: normalizeStoredCandles(objUiState.recentCandles),
        lastLoggedCrossoverKey: String(objUiState.lastLoggedCrossoverKey || "").trim(),
        manualOptionAction: normalizeManualOptionAction(objUiState.manualOptionAction),
        manualOptionLegs: normalizeManualOptionLegs(objUiState.manualOptionLegs),
        manualOptionExpiryType: normalizeManualOptionExpiryType(objUiState.manualOptionExpiryType),
        manualOptionExpiry: String(objUiState.manualOptionExpiry || "").trim(),
        manualOptionNewD: normalizeManualOptionNewD(objUiState.manualOptionNewD),
        manualOptionSlPct: normalizeManualOptionSlPct(objUiState.manualOptionSlPct),
        manualOptionTpBrokMultiple: normalizeManualOptionTpBrokMultiple(
            objUiState.manualOptionTpBrokMultiple !== undefined
                ? objUiState.manualOptionTpBrokMultiple
                : objUiState.manualOptionTpPct
        ),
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
    arrMessages.push(`Paper Trade: TP ${pState.tpMultiple}X FVG box height · SL at FVG Low (BUY) / FVG High (SELL), capped at Max SL ${pState.maxSlPercent}% (≈ ${pState.maxSlPoints} pts at current futures price) from entry · Start Qty ${pState.startQty} · FVG Min Points ${pState.minFvgPoints} · FVG Max Points ${pState.maxFvgPoints} · Trade Side ${pState.tradeSideMode === "opposite" ? "Opp Side (BUY @ Bearish FVG top, SELL @ Bullish FVG bottom)" : "Same Side (BUY @ FVG bottom, SELL @ FVG top)"} · Direction ${getFvgDirectionModeLabel(pState.directionMode)} · Multi Type ${pState.multiType === "flat" ? "Flat" : pState.multiType === "martingale" ? "Martingale" : "Step"} · Next Qty ${pState.nextQty} · Loss Amount ${formatMoney(pState.lossAmount)} · Futures Recovery TP ${pState.recoveryMultiplier}X Loss Amount (net profit, whichever TP level is hit first) · Options close-all: when Loss Amount > 0 at ${pState.recoveryMultiplier}X Loss Amount, otherwise at ${pState.manualOptionTpBrokMultiple}X Total Brokerage · Opens only when price crosses the limit.`);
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
        paperTradeMinFvgPoints: pState.minFvgPoints,
        paperTradeMaxFvgPoints: pState.maxFvgPoints,
        paperTradeSideMode: pState.tradeSideMode,
        paperTradeDirection: pState.directionMode,
        paperTradeMultiType: pState.multiType,
        paperTradeNextQty: pState.nextQty,
        paperTradeLossAmount: pState.lossAmount,
        paperTradeRecoveryMultiplier: pState.recoveryMultiplier,
        paperTradeMaxSlPercent: pState.maxSlPercent,
        paperTradeMaxSlPoints: pState.maxSlPoints,
        maxSlHint: formatFvgMaxSlHint(pState.maxSlPercent, gFvgDemoMaxSlReferencePrice),
        maxSlPriceRef: gFvgDemoMaxSlReferencePrice,
        paperTradeNote: pState.paperTradeNote,
        manualOptionAction: pState.manualOptionAction,
        manualOptionLegs: pState.manualOptionLegs,
        manualOptionExpiryType: pState.manualOptionExpiryType,
        manualOptionExpiry: pState.manualOptionExpiry,
        manualOptionNewD: pState.manualOptionNewD,
        manualOptionSlPct: pState.manualOptionSlPct,
        manualOptionTpBrokMultiple: pState.manualOptionTpBrokMultiple,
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
        return rememberFvgDemoQuote({
            markPrice: toPositiveNumber(objLive?.markPrice) || ((vLiveBid + vLiveAsk) / 2),
            bestBid: vLiveBid,
            bestAsk: vLiveAsk
        });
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
    return rememberFvgDemoQuote({
        markPrice: vMark > 0 ? vMark : (vSpot > 0 ? vSpot : ((vBestBid + vBestAsk) / 2)),
        bestBid: vBestBid,
        bestAsk: vBestAsk
    });
}

function rememberFvgDemoQuote(pQuote: FvgTickerQuote): FvgTickerQuote {
    rememberFvgDemoMaxSlPrice(pQuote);
    return pQuote;
}

function getFvgExitPrice(pSide: "BUY" | "SELL", pQuote: FvgTickerQuote): number {
    // Closing a BUY means selling at the best bid; closing a SELL means buying at the best ask.
    return pSide === "BUY" ? pQuote.bestBid : pQuote.bestAsk;
}

function estimateFvgFuturesBrokerage(
    pQty: number,
    pPrice: number,
    pOrderType: "limit_order" | "market_order"
): number {
    const vQty = Math.max(0, Number(pQty || 0));
    const vPrice = Math.max(0, Number(pPrice || 0));
    if (!(vQty > 0) || !(vPrice > 0)) {
        return 0;
    }
    const vFeePct = pOrderType === "limit_order"
        ? FVG_FUTURE_LIMIT_BROKERAGE_PCT
        : FVG_FUTURE_MARKET_BROKERAGE_PCT;
    const vNotional = vQty * FVG_BTC_LOT_SIZE * vPrice;
    return Number((((vNotional * vFeePct) / 100) * FVG_BROKERAGE_GST_MULTIPLIER).toFixed(4));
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
    pExitReason: "SL" | "TP" | "recovery"
): OptionsScalperPaperClosedPositionRecord {
    const vClosedAtIso = new Date().toISOString();
    const vSide = String(pPosition.side || "").trim().toUpperCase();
    const vEntryCharges = Number(pPosition.charges || 0);
    const vCloseCharge = estimateFvgFuturesBrokerage(Number(pPosition.qty || 0), pExitPrice, "market_order");
    const vCharges = Number((vEntryCharges + vCloseCharge).toFixed(4));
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
            exitBrokerage: vCloseCharge,
            totalBrokerage: vCharges,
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
 * Marks every open FVG paper position against live side-aware Bid/Ask, moves
 * SL/TP hits into the Futures Closed Positions history, and fills any pending
 * FVG limit orders whose level has been crossed. Caller must hold
 * withFvgUserLock().
 */
async function syncFvgDemoPaperPositionsUnlocked(
    pUserId: string,
    pQuote: FvgTickerQuote,
    pMaxSlPointsOverride?: number
): Promise<{ note: string; pendingOrders: FvgPendingLimitOrder[]; lossAmount: number; nextQty: number }> {
    const objProfile = await loadRollingFuturesLtProfile(pUserId, FVG_STRATEGY_CODE)
        || getDefaultRollingFuturesLtProfile(pUserId, FVG_STRATEGY_CODE);
    const objProfileUiState = (objProfile.uiState && typeof objProfile.uiState === "object" ? objProfile.uiState : {}) as Record<string, unknown>;
    const vStartQty = normalizeFvgStartQty(objProfileUiState.paperTradeStartQty);
    const vDirectionMode = normalizeFvgDirectionMode(objProfileUiState.paperTradeDirection);
    const vMultiType = normalizeFvgMultiType(objProfileUiState.paperTradeMultiType);
    const vRecoveryMultiplier = normalizeFvgRecoveryMultiplier(objProfileUiState.paperTradeRecoveryMultiplier);
    const vMaxSlPoints = pMaxSlPointsOverride && pMaxSlPointsOverride > 0
        ? pMaxSlPointsOverride
        : normalizeFvgMaxSlPoints(objProfileUiState.paperTradeMaxSlPoints);
    let vLossAmount = normalizeFvgLossAmount(objProfileUiState.paperTradeLossAmount);
    let vNextQty = normalizeFvgNextQty(objProfileUiState.paperTradeNextQty, vStartQty);

    // FVG Options Demo never places or manages paper futures orders (fills,
    // pending-limit fills, or SL/TP closes). Return current money state unchanged.
    if (!FVG_OPTIONS_DEMO_PLACE_FUTURES_ORDERS) {
        return { note: "", pendingOrders: [], lossAmount: vLossAmount, nextQty: vNextQty };
    }

    const arrAll = await listRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE);
    const arrNext: RollingFuturesLtImportedPositionRecord[] = [];
    let bChanged = false;
    let bPositionsChanged = false;
    let bMoneyStateChanged = false;

    for (const objPositionRaw of arrAll) {
        if (!isFvgPaperSignalPosition(objPositionRaw)) {
            arrNext.push(objPositionRaw);
            continue;
        }
        let objPosition = objPositionRaw;
        const vSide = String(objPosition.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
        // Normalize older Opp Side positions that stored the 3-candle formation
        // extreme as SL to the FVG box boundary (FVG Low / FVG High).
        let objMeta = getFvgPaperMetadata(objPosition);
        if (objMeta.sideInverted === true && objMeta.slPriceSource) {
            const vBoxSl = vSide === "BUY"
                ? toPositiveNumber(objMeta.fvgRangeLower)
                : toPositiveNumber(objMeta.fvgRangeUpper);
            if (vBoxSl > 0 && vBoxSl !== getFvgPaperLevel(objPosition, "slPrice")) {
                objMeta = { ...objMeta, slPrice: vBoxSl };
                objPosition = {
                    ...objPosition,
                    metadata: objMeta,
                    updatedAt: new Date().toISOString()
                };
                bPositionsChanged = true;
            }
        }
        const vExitPrice = getFvgExitPrice(vSide, pQuote);
        const vFvgSlPrice = toPositiveNumber(objMeta.fvgSlPrice) || getFvgPaperLevel(objPosition, "slPrice");
        const objSl = resolveFvgEffectiveSl(
            vSide,
            toPositiveNumber(objPosition.entryPrice),
            vFvgSlPrice,
            vMaxSlPoints
        );
        const vSlPrice = objSl.slPrice;
        const vStandardTpPrice = getFvgPaperLevel(objPosition, "tpPrice");
        const objTp = resolveFvgEffectiveTp(
            vSide,
            toPositiveNumber(objPosition.entryPrice),
            Number(objPosition.qty || 0),
            Number(objPosition.charges || 0),
            vLossAmount,
            vRecoveryMultiplier,
            vStandardTpPrice
        );
        const vTpPrice = objTp.tpPrice;

        if (vExitPrice > 0 && vSlPrice > 0 && vTpPrice > 0) {
            const vReason = getFvgPaperExitReason(objPosition, vExitPrice, vSlPrice, vTpPrice);
            if (vReason) {
                const objClosed = buildFvgPaperClosedRecord(objPosition, vExitPrice, vReason);
                objClosed.metadata = {
                    ...(objClosed.metadata && typeof objClosed.metadata === "object" ? objClosed.metadata : {}),
                    slPrice: vSlPrice,
                    fvgSlPrice: vFvgSlPrice,
                    maxSlPoints: vMaxSlPoints,
                    slCappedByMaxSl: objSl.capped
                };
                await appendOptionsScalperPaperClosedPositions(pUserId, FVG_STRATEGY_CODE, [objClosed]);
                // Loss Amount tracks cumulative net losses (including brokerage):
                // a losing close adds |net PnL|, a winning close deducts net PnL,
                // floored at 0.
                const vNetPnl = Number(objClosed.pnl || 0);
                const vLossAmountBefore = vLossAmount;
                const vNextLossAmount = vNetPnl < 0
                    ? normalizeFvgLossAmount(vLossAmount + Math.abs(vNetPnl))
                    : vNetPnl > 0
                        ? normalizeFvgLossAmount(vLossAmount - vNetPnl)
                        : vLossAmount;
                const vUpdatedNextQty = getNextFvgQtyAfterClose(
                    vMultiType,
                    vStartQty,
                    vNextQty,
                    vNetPnl,
                    vLossAmountBefore,
                    vNextLossAmount
                );
                if (vNextLossAmount !== vLossAmount || vUpdatedNextQty !== vNextQty) {
                    vLossAmount = vNextLossAmount;
                    vNextQty = vUpdatedNextQty;
                    bMoneyStateChanged = true;
                }
                await saveFvgPaperTradeEvent(
                    pUserId,
                    `Paper ${vSide} Closed — ${vReason}`,
                    `${vReason === "SL" ? "Stop loss" : "Target"} hit at ${formatMoney(vExitPrice)}. Entry ${formatMoney(Number(objPosition.entryPrice || 0))} · SL ${formatMoney(vSlPrice)}${objSl.capped ? ` (capped by Max SL ${vMaxSlPoints} pts from FVG SL @ ${formatMoney(vFvgSlPrice)})` : ""} · TP ${formatMoney(vTpPrice)}${objTp.recoveryTpPrice > 0 ? ` (Recovery ${vRecoveryMultiplier}X Loss Amount @ ${formatMoney(objTp.recoveryTpPrice)} · Standard TP ${formatMoney(vStandardTpPrice)} · ${objTp.basis === "recovery" ? "Recovery level hit first" : "TP Multiple level hit first"})` : ""} · Qty ${objPosition.qty} · Brokerage ${formatMoney(objClosed.charges)} · PnL ${formatMoney(objClosed.pnl)} · Loss Amount ${formatMoney(vLossAmount)} · Next Qty ${vNextQty}.`,
                    {
                        symbol: FVG_SYMBOL,
                        side: vSide,
                        qty: objClosed.qty,
                        entryPrice: objClosed.buyPrice ?? objClosed.sellPrice ?? 0,
                        exitPrice: vExitPrice,
                        slPrice: vSlPrice,
                        fvgSlPrice: vFvgSlPrice,
                        maxSlPoints: vMaxSlPoints,
                        slCappedByMaxSl: objSl.capped,
                        tpPrice: vTpPrice,
                        tpBasis: objTp.basis,
                        recoveryTpPrice: objTp.recoveryTpPrice,
                        standardTpPrice: vStandardTpPrice,
                        recoveryMultiplier: vRecoveryMultiplier,
                        exitReason: vReason,
                        brokerage: objClosed.charges,
                        pnl: objClosed.pnl,
                        lossAmount: vLossAmount,
                        multiType: vMultiType,
                        nextQty: vNextQty,
                        closeId: objClosed.closeId
                    },
                    vReason === "TP" ? "success" : "warning"
                );
                bChanged = true;
                bPositionsChanged = true;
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
                bPositionsChanged = true;
                continue;
            }
        }
        arrNext.push(objPosition);
    }

    const arrPending = getFvgPendingOrders(objProfile);
    const arrStillPending: FvgPendingLimitOrder[] = [];
    const arrFillNotes: string[] = [];

    if (arrNext.some((objRow) => isFuturesContract(objRow.contractName))) {
        // At most one open futures trade: keep any pending orders cancelled while
        // another futures position is open.
        if (arrPending.length) {
            bChanged = true;
        }
    }
    else {
        for (const objOrder of arrPending) {
            if (!isFvgTradeSideAllowed(vDirectionMode, objOrder.side)) {
                // Direction changed after this order was queued: cancel the
                // disallowed side instead of letting it fill.
                bChanged = true;
                continue;
            }
            if (!isFvgLimitCrossed(objOrder.side, objOrder.limitPrice, pQuote, objOrder.triggerDirection)) {
                arrStillPending.push(objOrder);
                continue;
            }
            const objPosition = buildFvgPaperPositionFromOrder(objOrder, pQuote);
            objPosition.userId = pUserId;
            arrNext.push(objPosition);
            arrFillNotes.push(await saveFvgPaperFillEvent(objOrder, objPosition));
            bChanged = true;
            bPositionsChanged = true;
            break;
        }
    }

    if (bPositionsChanged) {
        await replaceRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE, arrNext);
    }
    let objUpdatedProfile = objProfile;
    if (bChanged) {
        objUpdatedProfile = await saveFvgPendingOrders(objProfile, arrStillPending);
    }
    if (bMoneyStateChanged) {
        const objLatestProfile = await loadRollingFuturesLtProfile(pUserId, FVG_STRATEGY_CODE) || objUpdatedProfile;
        objUpdatedProfile = await saveRollingFuturesLtProfile({
            ...objLatestProfile,
            uiState: {
                ...((objLatestProfile.uiState && typeof objLatestProfile.uiState === "object" ? objLatestProfile.uiState : {}) as Record<string, unknown>),
                paperTradeLossAmount: vLossAmount,
                paperTradeNextQty: vNextQty
            }
        });
    }

    return {
        note: arrFillNotes.join(" "),
        pendingOrders: arrStillPending,
        lossAmount: vLossAmount,
        nextQty: vNextQty
    };
}

/**
 * Registers a pending paper BTCUSD limit order at the FVG bottom (BUY) or top
 * (SELL) when a NEW Bullish/Bearish FVG appears. The trade opens only when live
 * price crosses that limit level; TP uses TP Multiple × FVG box height, SL uses
 * the FVG Low/High boundary, and order quantity follows Next Qty.
 * Caller must hold withFvgUserLock().
 */
async function queueFvgDemoLimitOrderUnlocked(
    pState: FvgDemoState,
    pDetection: FvgDetectionResult,
    pQuote: FvgTickerQuote,
    arrExistingPending: FvgPendingLimitOrder[]
): Promise<{ note: string; pendingOrders: FvgPendingLimitOrder[] }> {
    // FVG Options Demo never queues paper futures limit orders.
    if (!FVG_OPTIONS_DEMO_PLACE_FUTURES_ORDERS) {
        return { note: "", pendingOrders: [] };
    }
    const arrPending = [...arrExistingPending];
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
        return { note: "", pendingOrders: arrPending };
    }

    const arrAllOpen = await listRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE);
    if (arrAllOpen.some((objRow) => isFuturesContract(objRow.contractName))) {
        return { note: "", pendingOrders: [] };
    }

    const arrQualifiedRanges = arrNewRanges.filter((pRange) => {
        const vGap = toPositiveNumber(pRange.gapSize);
        return vGap >= pState.minFvgPoints && vGap <= pState.maxFvgPoints;
    });
    if (!arrQualifiedRanges.length) {
        const objSkippedRange = arrNewRanges[0];
        const vSkippedGap = toPositiveNumber(objSkippedRange.gapSize);
        const vReason = vSkippedGap < pState.minFvgPoints
            ? `gap ${objSkippedRange.gapSize.toFixed(2)} pts is below FVG Min Points ${pState.minFvgPoints}`
            : `gap ${objSkippedRange.gapSize.toFixed(2)} pts exceeds FVG Max Points ${pState.maxFvgPoints}`;
        return {
            note: `Skipped ${getDirectionLabel(objSkippedRange.direction)} FVG trade: ${vReason}.`,
            pendingOrders: arrPending
        };
    }

    arrQualifiedRanges.sort((pLeft, pRight) => (
        pRight.candleTime - pLeft.candleTime
        || (pLeft.direction === "bullish" ? -1 : 1)
    ));
    const objSignal = arrQualifiedRanges[0];
    const vSignalSide: "BUY" | "SELL" = objSignal.direction === "bullish" ? "BUY" : "SELL";
    const bSideInverted = pState.tradeSideMode === "opposite";
    const vSide: "BUY" | "SELL" = bSideInverted
        ? (vSignalSide === "BUY" ? "SELL" : "BUY")
        : vSignalSide;
    if (!isFvgTradeSideAllowed(pState.directionMode, vSide)) {
        return {
            note: `Skipped ${getDirectionLabel(objSignal.direction)} FVG trade: Direction is ${getFvgDirectionModeLabel(pState.directionMode)} (would open ${vSide}).`,
            pendingOrders: arrPending
        };
    }
    // Same Side: BUY @ FVG bottom (lower), SELL @ FVG top (upper).
    // Opp Side:  BUY (Bearish FVG) @ FVG top (upper),
    //            SELL (Bullish FVG) @ FVG bottom (lower).
    const bCrossBelow = (vSide === "BUY") !== bSideInverted;
    const vLimitLevel: "fvg_lower" | "fvg_upper" = bCrossBelow ? "fvg_lower" : "fvg_upper";
    const vTriggerDirection: "cross_below" | "cross_above" = bCrossBelow ? "cross_below" : "cross_above";
    const vLevelLabel = vLimitLevel === "fvg_lower" ? "FVG bottom" : "FVG top";
    const vLimitPrice = vLimitLevel === "fvg_lower" ? toPositiveNumber(objSignal.lower) : toPositiveNumber(objSignal.upper);
    if (!(vLimitPrice > 0)) {
        return {
            note: `Skipped ${getDirectionLabel(objSignal.direction)} FVG trade: ${vLevelLabel} limit price unavailable.`,
            pendingOrders: arrPending
        };
    }

    // SL is the FVG's protective boundary relative to the limit entry:
    // - Opp Side BUY @ FVG top (upper)    -> SL = FVG Low (lower boundary).
    // - Opp Side SELL @ FVG bottom (lower)-> SL = FVG High (upper boundary).
    // - Same Side BUY @ FVG bottom        -> SL = FVG Low (formation low, below box).
    // - Same Side SELL @ FVG top          -> SL = FVG High (formation high, above box).
    const vSlPriceSource: "fvg_low" | "fvg_high" = vSide === "BUY" ? "fvg_low" : "fvg_high";
    const vSlLabel = vSide === "BUY" ? "FVG Low" : "FVG High";
    let vSlPrice = vSide === "BUY"
        ? (vLimitLevel === "fvg_upper"
            ? toPositiveNumber(objSignal.lower)
            : toPositiveNumber(objSignal.formationLow ?? objSignal.lower))
        : (vLimitLevel === "fvg_lower"
            ? toPositiveNumber(objSignal.upper)
            : toPositiveNumber(objSignal.formationHigh ?? objSignal.upper));
    if (!(vSlPrice > 0)) {
        return {
            note: `Skipped ${vSide} paper trade: ${vSlLabel} unavailable for SL.`,
            pendingOrders: arrPending
        };
    }
    const vFvgSlPrice = vSlPrice;
    const objResolvedSl = resolveFvgEffectiveSl(vSide, vLimitPrice, vFvgSlPrice, pState.maxSlPoints);
    const vSlCapNote = objResolvedSl.capped
        ? ` (capped by Max SL ${pState.maxSlPoints} pts from ${vSlLabel} @ ${formatMoney(vFvgSlPrice)})`
        : "";
    vSlPrice = objResolvedSl.slPrice;

    const vSlRisk = vSide === "BUY"
        ? (vLimitPrice - vSlPrice)
        : (vSlPrice - vLimitPrice);
    if (!(vSlRisk > 0)) {
        return {
            note: `Skipped ${vSide} paper trade: ${vSlLabel} ${formatMoney(vSlPrice)} is not on the valid SL side of the ${formatMoney(vLimitPrice)} FVG limit price.`,
            pendingOrders: arrPending
        };
    }

    const vBoxHeight = toPositiveNumber(objSignal.gapSize);
    const vTpDistance = pState.tpMultiple * vBoxHeight;
    const vTpPrice = vSide === "BUY"
        ? (vLimitPrice + vTpDistance)
        : (vLimitPrice - vTpDistance);
    if (!(vTpPrice > 0)) {
        return {
            note: `Skipped ${vSide} paper trade: computed TP price is invalid.`,
            pendingOrders: arrPending
        };
    }

    const objOrder: FvgPendingLimitOrder = {
        orderId: crypto.randomUUID(),
        side: vSide,
        limitPrice: vLimitPrice,
        limitLevel: vLimitLevel,
        triggerDirection: vTriggerDirection,
        qty: normalizeFvgNextQty(pState.nextQty, pState.startQty),
        slPrice: vSlPrice,
        slPriceSource: vSlPriceSource,
        fvgSlPrice: vFvgSlPrice,
        slCappedByMaxSl: objResolvedSl.capped,
        maxSlPoints: pState.maxSlPoints,
        tpPrice: vTpPrice,
        tpMultiple: pState.tpMultiple,
        riskPerUnit: Number(vSlRisk.toFixed(4)),
        fvgDirection: objSignal.direction,
        fvgGapSize: objSignal.gapSize,
        minFvgPoints: pState.minFvgPoints,
        maxFvgPoints: pState.maxFvgPoints,
        fvgSignalSide: vSignalSide,
        tradeSideMode: pState.tradeSideMode,
        sideInverted: vSide !== vSignalSide,
        fvgRangeLower: objSignal.lower,
        fvgRangeUpper: objSignal.upper,
        fvgCandleTime: objSignal.candleTime,
        timeframe: pState.timeframe,
        createdAt: new Date().toISOString()
    };

    const objPendingTp = resolveFvgEffectiveTp(
        vSide,
        vLimitPrice,
        objOrder.qty,
        estimateFvgFuturesBrokerage(objOrder.qty, vLimitPrice, "limit_order"),
        pState.lossAmount,
        pState.recoveryMultiplier,
        vTpPrice
    );
    const vRecoveryTpNote = objPendingTp.recoveryTpPrice > 0
        ? ` · Recovery TP ${pState.recoveryMultiplier}X Loss Amount (${formatMoney(pState.lossAmount)}) @ ${formatMoney(objPendingTp.recoveryTpPrice)} (${objPendingTp.basis === "recovery" ? "recovery level hit first" : "TP Multiple level hit first"})`
        : "";

    if (isFvgLimitCrossed(vSide, vLimitPrice, pQuote, vTriggerDirection)) {
        const arrCurrentOpen = await listRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE);
        if (arrCurrentOpen.some((objRow) => isFuturesContract(objRow.contractName))) {
            return { note: "", pendingOrders: arrPending };
        }
        const objPosition = buildFvgPaperPositionFromOrder(objOrder, pQuote);
        objPosition.userId = pState.userId;
        await replaceRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE, [...arrCurrentOpen, objPosition]);
        const vFillNote = await saveFvgPaperFillEvent(objOrder, objPosition);
        return { note: vFillNote, pendingOrders: arrPending };
    }

    const bDuplicate = arrPending.some((pOrder) => (
        pOrder.side === objOrder.side
        && pOrder.limitPrice === objOrder.limitPrice
        && pOrder.fvgCandleTime === objOrder.fvgCandleTime
    ));
    if (!bDuplicate) {
        arrPending.push(objOrder);
    }
    await saveFvgPaperTradeEvent(
        pState.userId,
        `Paper ${vSide} Limit Pending`,
        `${getDirectionLabel(objSignal.direction)} FVG at ${formatIstDateTime(objSignal.candleTime)} · Gap ${objSignal.gapSize.toFixed(2)} pts${vSide !== vSignalSide ? " · Opp Side inverted" : ""}. Pending ${vSide} limit @ ${formatMoney(vLimitPrice)} (${vLevelLabel}) · Qty ${objOrder.qty} · SL ${vSlLabel} @ ${formatMoney(vSlPrice)}${vSlCapNote} · TP ${pState.tpMultiple}X box height (${formatMoney(vBoxHeight)} pts) @ ${formatMoney(vTpPrice)}${vRecoveryTpNote}. Opens only when price crosses ${formatMoney(vLimitPrice)}.`,
        {
            symbol: FVG_SYMBOL,
            side: vSide,
            fvgGapSize: objSignal.gapSize,
            minFvgPoints: pState.minFvgPoints,
            maxFvgPoints: pState.maxFvgPoints,
            fvgSignalSide: vSignalSide,
            tradeSideMode: pState.tradeSideMode,
            sideInverted: vSide !== vSignalSide,
            qty: objOrder.qty,
            limitPrice: vLimitPrice,
            limitLevel: vLimitLevel,
            triggerDirection: vTriggerDirection,
            bestBid: pQuote.bestBid,
            bestAsk: pQuote.bestAsk,
            slPrice: vSlPrice,
            slPriceSource: vSlPriceSource,
            fvgSlPrice: vFvgSlPrice,
            slCappedByMaxSl: objResolvedSl.capped,
            maxSlPoints: pState.maxSlPoints,
            tpPrice: vTpPrice,
            effectiveTpPrice: objPendingTp.tpPrice,
            recoveryTpPrice: objPendingTp.recoveryTpPrice,
            recoveryMultiplier: pState.recoveryMultiplier,
            lossAmountAtSignal: pState.lossAmount,
            tpMultiple: pState.tpMultiple,
            tpBasis: "fvg_box_height",
            riskPerUnit: vSlRisk,
            lotSize: FVG_BTC_LOT_SIZE,
            fvgCandleTime: objSignal.candleTime,
            fvgDirection: objSignal.direction,
            fvgRangeLower: objSignal.lower,
            fvgRangeUpper: objSignal.upper,
            pendingOrderId: objOrder.orderId
        }
    );
    return {
        note: `Pending ${vSide} limit @ ${formatMoney(vLimitPrice)} (${vLevelLabel}) · Qty ${objOrder.qty} · SL ${vSlLabel} @ ${formatMoney(vSlPrice)}${vSlCapNote} · TP ${pState.tpMultiple}X box height @ ${formatMoney(vTpPrice)}${vRecoveryTpNote}. Opens only when price crosses.`,
        pendingOrders: arrPending.slice(-5)
    };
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

const FVG_OPTIONS_DEMO_SYMBOL = "BTC";

interface FvgOptionsDemoPlaceInput {
    action: "buy" | "sell";
    symbol: string;
    legSide: "ce" | "pe";
    expiryMode: string;
    expiryDate: string;
    targetDelta: number;
    slPct: number;
    qty: number;
    openedReason: string;
}

async function placeFvgOptionsDemoPaperOptionCore(
    pUserId: string,
    pInput: FvgOptionsDemoPlaceInput
): Promise<{ contract: RollingOptionsPtDeLiveOptionContract; position: RollingFuturesLtImportedPositionRecord; slPrice: number; tpPrice: number }> {
    const vSymbol = pInput.symbol;
    const vLegSide = pInput.legSide;
    const vExpiryMode = pInput.expiryMode;
    const vExpiryDate = pInput.expiryDate;
    const vAction = pInput.action;
    const vTargetDelta = pInput.targetDelta;
    const vQty = pInput.qty;
    const vSlPct = pInput.slPct;

    const objConfig: RollingOptionsPtDeConfig = {
        symbol: vSymbol,
        contractName: vSymbol === "ETH" ? "ETHUSD" : "BTCUSD",
        lotSize: 0.001,
        futureQty: 1,
        futureOrderType: "market_order",
        action: vAction,
        legSide: vLegSide,
        expiryMode: (["1", "2", "4", "5", "6", "7"].includes(vExpiryMode) ? vExpiryMode : "6") as "1" | "2" | "4" | "5" | "6" | "7",
        expiryDate: vExpiryDate,
        optionQty: vQty,
        redOptionQtyPct: 100,
        greenOptionQtyPct: 100,
        newDelta: vTargetDelta,
        reDelta: vTargetDelta,
        deltaTakeProfit: 0.25,
        deltaStopLoss: 0.65,
        reEnter: false,
        addOneLotFuture: false,
        renkoEnabled: false,
        renkoStepPoints: 10,
        renkoPriceSource: "spot_price",
        loopSeconds: 8
    };

    const objContract = await findBestLiveOptionContract(objConfig, vLegSide === "pe" ? "PE" : "CE", vTargetDelta);
    if (!objContract) {
        throw new Error(`No live ${vLegSide.toUpperCase()} contract was found for ${vSymbol} near target delta ${vTargetDelta.toFixed(2)} on expiry ${vExpiryDate}.`);
    }

    const vMatchedDelta = typeof objContract.delta === "number" && Number.isFinite(objContract.delta)
        ? Number(objContract.delta).toFixed(3)
        : "--";

    const vPremium = toPositiveNumber(objContract.markPrice);
    const vEntryBrokerage = estimateFvgFuturesBrokerage(vQty, vPremium, "limit_order");
    let vSlPrice = 0;
    const vTpPrice = 0;
    if (vPremium > 0 && vSlPct > 0) {
        vSlPrice = vAction === "buy" ? vPremium * (1 - vSlPct / 100) : vPremium * (1 + vSlPct / 100);
    }

    await saveFvgPaperTradeEvent(
        pUserId,
        `Paper ${vAction.toUpperCase()} ${vLegSide.toUpperCase()} Option`,
        `${vAction.toUpperCase()} ${vLegSide.toUpperCase()} ${vSymbol} option matched ${objContract.contractSymbol} · Strike ${formatMoney(objContract.strike)} · Mark ${formatMoney(objContract.markPrice)} · Target Delta ${vTargetDelta.toFixed(2)} (matched ${vMatchedDelta}) · SL ${vSlPrice > 0 ? formatMoney(vSlPrice) : "--"} (${vSlPct}%) · TP aggregate brokerage multiple · Expiry ${vExpiryDate} · Qty ${vQty}.`,
        {
            symbol: vSymbol,
            action: vAction,
            legSide: vLegSide,
            contractSymbol: objContract.contractSymbol,
            strike: objContract.strike,
            markPrice: objContract.markPrice,
            targetDelta: vTargetDelta,
            matchedDelta: objContract.delta,
            expiryDate: vExpiryDate,
            expiryMode: vExpiryMode,
            qty: vQty
        },
        "success"
    );

    const objOpenPosition: RollingFuturesLtImportedPositionRecord = {
        userId: pUserId,
        strategyCode: FVG_STRATEGY_CODE,
        importId: crypto.randomUUID(),
        contractName: objContract.contractSymbol,
        side: vAction === "buy" ? "BUY" : "SELL",
        qty: vQty,
        entryPrice: objContract.markPrice,
        markPrice: objContract.markPrice,
        charges: vEntryBrokerage,
        pnl: 0,
        margin: 0,
        liquidationPrice: 0,
        metadata: {
            openedReason: pInput.openedReason,
            orderType: "market_order",
            optionSide: vLegSide === "pe" ? "PE" : "CE",
            legSide: vLegSide,
            strike: objContract.strike,
            markPrice: objContract.markPrice,
            delta: objContract.delta,
            expiryDate: objContract.expiryDate,
            slPct: vSlPct,
            slPrice: Number(vSlPrice.toFixed(4)),
            tpPrice: vTpPrice,
            lotSize: FVG_BTC_LOT_SIZE,
            entryBrokerage: vEntryBrokerage
        },
        openedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
    const arrExistingOptions = await listRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE);
    await replaceRollingFuturesLtImportedPositions(pUserId, FVG_STRATEGY_CODE, [...arrExistingOptions, objOpenPosition]);

    return { contract: objContract, position: objOpenPosition, slPrice: vSlPrice, tpPrice: vTpPrice };
}

async function resolveFvgOptionPaperExitPrice(pPosition: RollingFuturesLtImportedPositionRecord): Promise<number> {
    const vSide = String(pPosition.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
    let vExit = 0;
    try {
        const objTicker = await getLiveOptionTicker(String(pPosition.contractName || "").trim());
        vExit = vSide === "SELL" ? toPositiveNumber(objTicker?.bestAsk) : toPositiveNumber(objTicker?.bestBid);
    }
    catch (_objError) {
        vExit = 0;
    }
    if (!(vExit > 0)) {
        vExit = toPositiveNumber(pPosition.markPrice) || toPositiveNumber(pPosition.entryPrice);
    }
    return vExit;
}

function getFvgOptionNetPnl(pPosition: RollingFuturesLtImportedPositionRecord, pExitPrice: number): number {
    const vEntryCharges = Number(pPosition.charges || 0);
    const vCloseCharge = estimateFvgFuturesBrokerage(Number(pPosition.qty || 0), pExitPrice, "market_order");
    const vCharges = Number((vEntryCharges + vCloseCharge).toFixed(4));
    return Number((getFvgPaperPnl(pPosition, pExitPrice) - vCharges).toFixed(4));
}

async function isFvgOptionsDemoLosing(pState: FvgDemoState): Promise<boolean> {
    if (pState.lossAmount > 0) {
        return true;
    }
    const arrOptions = (await listRollingFuturesLtImportedPositions(pState.userId, FVG_STRATEGY_CODE))
        .filter((pRow) => isOptionContract(pRow.contractName));
    for (const objPosition of arrOptions) {
        const vExit = await resolveFvgOptionPaperExitPrice(objPosition);
        if (vExit > 0 && getFvgOptionNetPnl(objPosition, vExit) < 0) {
            return true;
        }
    }
    return false;
}

function resolveFvgOptionsDemoNextQty(pState: FvgDemoState, pLosing: boolean): number {
    const vStart = pState.startQty;
    if (pState.multiType === "flat" || !pLosing) {
        return vStart;
    }
    if (pState.multiType === "step") {
        return normalizeFvgNextQty(pState.nextQty + vStart, vStart);
    }
    if (pState.multiType === "martingale") {
        return normalizeFvgNextQty(pState.nextQty * 2, vStart);
    }
    return vStart;
}

async function persistFvgOptionsDemoNextQty(pState: FvgDemoState, pNextQty: number): Promise<void> {
    const objFresh = await loadRollingFuturesLtProfile(pState.userId, FVG_STRATEGY_CODE)
        || getDefaultRollingFuturesLtProfile(pState.userId, FVG_STRATEGY_CODE);
    await saveRollingFuturesLtProfile({
        ...objFresh,
        uiState: {
            ...((objFresh.uiState && typeof objFresh.uiState === "object" ? objFresh.uiState : {}) as Record<string, unknown>),
            paperTradeNextQty: pNextQty
        }
    });
}

async function runFvgOptionsDemoAutoTrade(pState: FvgDemoState, pDetection: FvgDetectionResult): Promise<void> {
    if (!pState.autoTraderEnabled) {
        return;
    }
    const vAction = pState.manualOptionAction;
    if (vAction !== "buy" && vAction !== "sell") {
        return;
    }
    const vLegs = pState.manualOptionLegs;

    const arrNew: FvgRange[] = [];
    if (pDetection.bullish && getFvgRangeKey(pState.snapshot?.bullish || null) !== getFvgRangeKey(pDetection.bullish)) {
        arrNew.push(pDetection.bullish);
    }
    if (pDetection.bearish && getFvgRangeKey(pState.snapshot?.bearish || null) !== getFvgRangeKey(pDetection.bearish)) {
        arrNew.push(pDetection.bearish);
    }
    const arrQualified = arrNew.filter((pRange) => toPositiveNumber(pRange.gapSize) >= pState.minFvgPoints);
    if (!arrQualified.length) {
        return;
    }
    arrQualified.sort((pLeft, pRight) => pRight.candleTime - pLeft.candleTime);
    const objSignal = arrQualified[0];

    const bBullish = objSignal.direction === "bullish";
    let vLeg: "ce" | "pe" = vAction === "buy" ? (bBullish ? "ce" : "pe") : (bBullish ? "pe" : "ce");
    if (pState.tradeSideMode === "opposite") {
        vLeg = vLeg === "ce" ? "pe" : "ce";
    }
    if (vLegs === "ce" && vLeg !== "ce") {
        return;
    }
    if (vLegs === "pe" && vLeg !== "pe") {
        return;
    }

    const vExpiryDate = resolveRollingFuturesExpiryDateByMode(pState.manualOptionExpiryType);
    const bLosing = await isFvgOptionsDemoLosing(pState);
    const vPlaceQty = resolveFvgOptionsDemoNextQty(pState, bLosing);
    if (vPlaceQty !== pState.nextQty) {
        await persistFvgOptionsDemoNextQty(pState, vPlaceQty);
    }
    try {
        await placeFvgOptionsDemoPaperOptionCore(pState.userId, {
            action: vAction as "buy" | "sell",
            symbol: FVG_OPTIONS_DEMO_SYMBOL,
            legSide: vLeg as "ce" | "pe",
            expiryMode: pState.manualOptionExpiryType,
            expiryDate: vExpiryDate,
            targetDelta: pState.manualOptionNewD,
            slPct: pState.manualOptionSlPct,
            qty: vPlaceQty,
            openedReason: "fvg_auto_option_signal"
        });
    }
    catch (objError) {
        await saveFvgPaperTradeEvent(
            pState.userId,
            "Paper Option Signal Skipped",
            `FVG ${getDirectionLabel(objSignal.direction)} signal could not place an option: ${getErrorMessage(objError, "unknown error")}`,
            { direction: objSignal.direction, gapSize: objSignal.gapSize },
            "warning"
        );
    }
}

export async function executeFvgOptionsDemoManualOption(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const vAction = String(pReq.body?.action || "").trim().toLowerCase();
        const vSymbol = String(pReq.body?.symbol || FVG_OPTIONS_DEMO_SYMBOL).trim().toUpperCase();
        const vLegSide = String(pReq.body?.legSide || "").trim().toLowerCase();
        const vExpiryMode = String(pReq.body?.expiryMode || "6").trim();
        const vExpiryDate = String(pReq.body?.expiryDate || "").trim();
        const vTargetDelta = Math.max(0, Number(pReq.body?.targetDelta || 0));
        const vQty = Math.max(1, Math.floor(Number(pReq.body?.qty || 1)));
        const vSlPct = normalizeManualOptionSlPct(pReq.body?.slPct ?? pReq.body?.manualOptionSlPct);

        if (vAction !== "buy" && vAction !== "sell") {
            pRes.status(400).json({ status: "warning", message: "Select Buy or Sell before placing a paper option order." });
            return;
        }
        if (vLegSide !== "ce" && vLegSide !== "pe") {
            pRes.status(400).json({ status: "warning", message: "Select CE or PE before placing a paper option order." });
            return;
        }
        if (!(vTargetDelta > 0)) {
            pRes.status(400).json({ status: "warning", message: "Enter a valid New D before placing a paper option order." });
            return;
        }
        if (!vExpiryDate) {
            pRes.status(400).json({ status: "warning", message: "Select an expiry date before placing a paper option order." });
            return;
        }

        const objResult = await placeFvgOptionsDemoPaperOptionCore(vUserId, {
            action: vAction as "buy" | "sell",
            symbol: vSymbol,
            legSide: vLegSide as "ce" | "pe",
            expiryMode: vExpiryMode,
            expiryDate: vExpiryDate,
            targetDelta: vTargetDelta,
            slPct: vSlPct,
            qty: vQty,
            openedReason: "manual_option_open"
        });

        pRes.json({
            status: "success",
            message: `${vAction.toUpperCase()} ${vLegSide.toUpperCase()} paper option opened ${objResult.contract.contractSymbol}.`,
            data: {
                action: vAction,
                legSide: vLegSide,
                contract: objResult.contract,
                qty: vQty,
                targetDelta: vTargetDelta
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to place the paper option order.")
        });
    }
}

export async function saveFvgOptionsDemoManualSettings(pReq: Request, pRes: Response): Promise<void> {
    try {
        const objState = await readFvgDemoState(pReq);
        const objFreshProfile = await loadRollingFuturesLtProfile(objState.userId, FVG_STRATEGY_CODE) || objState.profile;
        const objUiState = (objFreshProfile.uiState && typeof objFreshProfile.uiState === "object" ? objFreshProfile.uiState : {}) as Record<string, unknown>;
        const objPatch: Record<string, unknown> = { ...objUiState };

        if (pReq.body?.manualOptionAction !== undefined) {
            objPatch.manualOptionAction = normalizeManualOptionAction(pReq.body.manualOptionAction);
        }
        if (pReq.body?.manualOptionLegs !== undefined) {
            objPatch.manualOptionLegs = normalizeManualOptionLegs(pReq.body.manualOptionLegs);
        }
        if (pReq.body?.manualOptionExpiryType !== undefined) {
            objPatch.manualOptionExpiryType = normalizeManualOptionExpiryType(pReq.body.manualOptionExpiryType);
        }
        if (pReq.body?.manualOptionExpiry !== undefined) {
            objPatch.manualOptionExpiry = String(pReq.body.manualOptionExpiry || "").trim();
        }
        if (pReq.body?.manualOptionNewD !== undefined) {
            objPatch.manualOptionNewD = normalizeManualOptionNewD(pReq.body.manualOptionNewD);
        }
        if (pReq.body?.manualOptionSlPct !== undefined) {
            objPatch.manualOptionSlPct = normalizeManualOptionSlPct(pReq.body.manualOptionSlPct);
        }
        const vTpBrokRaw = pReq.body?.manualOptionTpBrokMultiple ?? pReq.body?.manualOptionTpPct;
        if (vTpBrokRaw !== undefined) {
            objPatch.manualOptionTpBrokMultiple = normalizeManualOptionTpBrokMultiple(vTpBrokRaw);
            delete objPatch.manualOptionTpPct;
        }

        await saveRollingFuturesLtProfile({
            ...objFreshProfile,
            uiState: objPatch
        });

        pRes.json({
            status: "success",
            message: "Manual option settings saved.",
            data: {
                manualOptionAction: objPatch.manualOptionAction,
                manualOptionLegs: objPatch.manualOptionLegs,
                manualOptionExpiryType: objPatch.manualOptionExpiryType,
                manualOptionExpiry: objPatch.manualOptionExpiry,
                manualOptionNewD: objPatch.manualOptionNewD,
                manualOptionSlPct: objPatch.manualOptionSlPct,
                manualOptionTpBrokMultiple: objPatch.manualOptionTpBrokMultiple
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to save manual option settings.")
        });
    }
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
                paperTradeMinFvgPoints: objState.minFvgPoints,
                paperTradeMaxFvgPoints: objState.maxFvgPoints,
                paperTradeSideMode: objState.tradeSideMode,
                paperTradeDirection: objState.directionMode,
                paperTradeMultiType: objState.multiType,
                paperTradeNextQty: objState.nextQty,
                paperTradeLossAmount: objState.lossAmount,
                paperTradeRecoveryMultiplier: objState.recoveryMultiplier,
                paperTradeMaxSlPercent: objState.maxSlPercent,
                paperTradeMaxSlPoints: objState.maxSlPoints,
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

        const vTpRaw = pReq.body?.paperTradeTpMultiple;
        const vTpMultiple = vTpRaw === undefined || vTpRaw === null || String(vTpRaw).trim() === ""
            ? objState.tpMultiple
            : normalizeFvgTpMultiple(vTpRaw);
        const vStartQtyRaw = pReq.body?.startQty;
        const vStartQty = vStartQtyRaw === undefined || vStartQtyRaw === null || String(vStartQtyRaw).trim() === ""
            ? objState.startQty
            : normalizeFvgStartQty(vStartQtyRaw);
        const vMinPointsRaw = pReq.body?.minFvgPoints !== undefined
            ? pReq.body.minFvgPoints
            : pReq.body?.paperTradeMinFvgPoints;
        const vMinPoints = normalizeFvgMinPoints(vMinPointsRaw === undefined || vMinPointsRaw === null
            ? objState.minFvgPoints
            : vMinPointsRaw);
        const vMaxPointsRaw = pReq.body?.maxFvgPoints !== undefined
            ? pReq.body.maxFvgPoints
            : pReq.body?.paperTradeMaxFvgPoints;
        const vMaxPoints = normalizeFvgMaxPoints(vMaxPointsRaw === undefined || vMaxPointsRaw === null
            ? objState.maxFvgPoints
            : vMaxPointsRaw);
        const vTradeSideMode = pReq.body?.paperTradeSideMode === undefined || pReq.body?.paperTradeSideMode === null
            ? objState.tradeSideMode
            : normalizeFvgTradeSideMode(pReq.body.paperTradeSideMode);
        const vDirectionMode = pReq.body?.paperTradeDirection === undefined || pReq.body?.paperTradeDirection === null
            ? objState.directionMode
            : normalizeFvgDirectionMode(pReq.body.paperTradeDirection);
        const vMultiType = pReq.body?.paperTradeMultiType === undefined || pReq.body?.paperTradeMultiType === null
            ? objState.multiType
            : normalizeFvgMultiType(pReq.body.paperTradeMultiType);
        const objFreshProfile = await loadRollingFuturesLtProfile(objState.userId, FVG_STRATEGY_CODE) || objState.profile;
        const objFreshUiState = (objFreshProfile.uiState && typeof objFreshProfile.uiState === "object" ? objFreshProfile.uiState : {}) as Record<string, unknown>;
        const vNextQtyRaw = pReq.body?.paperTradeNextQty;
        const vNextQty = vMultiType === "flat"
            ? vStartQty
            : vNextQtyRaw === undefined || vNextQtyRaw === null || String(vNextQtyRaw).trim() === ""
                ? normalizeFvgNextQty(objFreshUiState.paperTradeNextQty, vStartQty)
                : normalizeFvgNextQty(vNextQtyRaw, vStartQty);
        const vLossAmountRaw = pReq.body?.paperTradeLossAmount;
        const vLossAmount = vLossAmountRaw === undefined || vLossAmountRaw === null
            ? normalizeFvgLossAmount(objFreshUiState.paperTradeLossAmount)
            : normalizeFvgLossAmount(vLossAmountRaw);
        const vRecoveryMultiplierRaw = pReq.body?.paperTradeRecoveryMultiplier;
        const vRecoveryMultiplier = vRecoveryMultiplierRaw === undefined || vRecoveryMultiplierRaw === null || String(vRecoveryMultiplierRaw).trim() === ""
            ? normalizeFvgRecoveryMultiplier(objFreshUiState.paperTradeRecoveryMultiplier)
            : normalizeFvgRecoveryMultiplier(vRecoveryMultiplierRaw);
        const vMaxSlPercentRaw = pReq.body?.paperTradeMaxSlPercent;
        const vMaxSlPercent = vMaxSlPercentRaw === undefined || vMaxSlPercentRaw === null || String(vMaxSlPercentRaw).trim() === ""
            ? (objFreshUiState.paperTradeMaxSlPercent !== undefined
                ? normalizeFvgMaxSlPercent(objFreshUiState.paperTradeMaxSlPercent)
                : objState.maxSlPercent)
            : normalizeFvgMaxSlPercent(vMaxSlPercentRaw);
        let vMaxSlPrice = gFvgDemoMaxSlReferencePrice;
        try {
            vMaxSlPrice = rememberFvgDemoMaxSlPrice(await fetchDeltaTickerQuote());
        }
        catch (_objQuoteError) {
            // Keep the last known futures price when Delta's ticker is momentarily unavailable.
        }
        const vMaxSlPointsRaw = pReq.body?.paperTradeMaxSlPoints;
        const vMaxSlPoints = vMaxSlPrice > 0
            ? calculateFvgMaxSlPoints(vMaxSlPercent, vMaxSlPrice)
            : (vMaxSlPointsRaw === undefined || vMaxSlPointsRaw === null || String(vMaxSlPointsRaw).trim() === ""
                ? normalizeFvgMaxSlPoints(objFreshUiState.paperTradeMaxSlPoints)
                : normalizeFvgMaxSlPoints(vMaxSlPointsRaw));
        const arrPendingUpdated = normalizePendingLimitOrders(objFreshUiState.pendingFvgLimitOrders)
            .filter((pOrder) => isFvgTradeSideAllowed(vDirectionMode, pOrder.side))
            .map((pOrder) => {
                const vOrderFvgSl = toPositiveNumber(pOrder.fvgSlPrice) || pOrder.slPrice;
                const objOrderSl = resolveFvgEffectiveSl(pOrder.side, pOrder.limitPrice, vOrderFvgSl, vMaxSlPoints);
                return {
                    ...pOrder,
                    slPrice: objOrderSl.slPrice,
                    fvgSlPrice: vOrderFvgSl,
                    slCappedByMaxSl: objOrderSl.capped,
                    maxSlPoints: vMaxSlPoints,
                    riskPerUnit: objOrderSl.slPrice > 0
                        ? Number((pOrder.side === "BUY" ? pOrder.limitPrice - objOrderSl.slPrice : objOrderSl.slPrice - pOrder.limitPrice).toFixed(4))
                        : pOrder.riskPerUnit
                };
            });
        const objUiState: Record<string, unknown> = {
            ...((objFreshProfile.uiState && typeof objFreshProfile.uiState === "object" ? objFreshProfile.uiState : {}) as Record<string, unknown>),
            autoTraderEnabled: bEnabled,
            timeframe: vTimeframe,
            paperTradeTpMultiple: vTpMultiple,
            paperTradeStartQty: vStartQty,
            paperTradeMinFvgPoints: vMinPoints,
            paperTradeMaxFvgPoints: vMaxPoints,
            paperTradeSideMode: vTradeSideMode,
            paperTradeDirection: vDirectionMode,
            paperTradeMultiType: vMultiType,
            paperTradeNextQty: vNextQty,
            paperTradeLossAmount: vLossAmount,
            paperTradeRecoveryMultiplier: vRecoveryMultiplier,
            paperTradeMaxSlPercent: vMaxSlPercent,
            paperTradeMaxSlPoints: vMaxSlPoints,
            pendingFvgLimitOrders: arrPendingUpdated,
            paperTradeNote: bEnabled ? objState.paperTradeNote : ""
        };
        if (bTimeframeChanged) {
            delete objUiState.lastFvgSnapshot;
            delete objUiState.lastSwingSnapshot;
            delete objUiState.recentCandles;
            delete objUiState.lastLoggedCrossoverKey;
        }

        await saveRollingFuturesLtProfile({
            ...objFreshProfile,
            uiState: objUiState
        });

        const objNextState: FvgDemoState = {
            ...objState,
            autoTraderEnabled: bEnabled,
            timeframe: vTimeframe,
            tpMultiple: vTpMultiple,
            startQty: vStartQty,
            minFvgPoints: vMinPoints,
            maxFvgPoints: vMaxPoints,
            tradeSideMode: vTradeSideMode,
            directionMode: vDirectionMode,
            multiType: vMultiType,
            nextQty: vNextQty,
            lossAmount: vLossAmount,
            recoveryMultiplier: vRecoveryMultiplier,
            maxSlPercent: vMaxSlPercent,
            maxSlPoints: vMaxSlPoints,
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
                paperTradeMinFvgPoints: vMinPoints,
                paperTradeMaxFvgPoints: vMaxPoints,
                paperTradeSideMode: vTradeSideMode,
                paperTradeDirection: vDirectionMode,
                paperTradeMultiType: vMultiType,
                paperTradeNextQty: vNextQty,
                paperTradeLossAmount: vLossAmount,
                paperTradeRecoveryMultiplier: vRecoveryMultiplier,
                paperTradeMaxSlPercent: vMaxSlPercent,
                paperTradeMaxSlPoints: vMaxSlPoints,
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
        rememberFvgDemoMaxSlPrice(objQuote);
        const vOrderMaxSlPoints = vCurrentPrice > 0
            ? calculateFvgMaxSlPoints(objState.maxSlPercent, vCurrentPrice)
            : objState.maxSlPoints;

        await saveFvgLogEvents(objState, objDetection, vCurrentPrice);

        const objCrossover = detectFvgCrossover(objDetection);
        const vCrossoverKey = objCrossover
            ? `${getFvgRangeKey(objCrossover.latest)}|${getFvgRangeKey(objCrossover.previous)}`
            : "";
        if (objCrossover && vCrossoverKey && vCrossoverKey !== objState.lastLoggedCrossoverKey) {
            await saveFvgCrossoverEvent(objState, objCrossover, vCurrentPrice);
        }

        await runFvgOptionsDemoAutoTrade(objState, objDetection);

        // Close any existing SL/TP hits and fill crossed pending limit orders
        // first, then queue a new FVG limit order when no open trade exists.
        const objSync = await syncFvgDemoPaperPositionsUnlocked(objState.userId, objQuote, vOrderMaxSlPoints);
        const objOptSync = await syncFvgOptionsDemoPaperPositionsUnlocked(objState);
        const objQueued = await queueFvgDemoLimitOrderUnlocked(
            {
                ...objState,
                lossAmount: objSync.lossAmount,
                maxSlPoints: vOrderMaxSlPoints
            },
            objDetection,
            objQuote,
            objSync.pendingOrders
        );
        const vPaperTradeNote = [objSync.note, objQueued.note, objOptSync.note].filter(Boolean).join(" ");

        const objUiState: Record<string, unknown> = {
            ...((objState.profile.uiState && typeof objState.profile.uiState === "object" ? objState.profile.uiState : {}) as Record<string, unknown>),
            autoTraderEnabled: true,
            timeframe: objState.timeframe,
            paperTradeTpMultiple: objState.tpMultiple,
            paperTradeStartQty: objState.startQty,
            paperTradeMinFvgPoints: objState.minFvgPoints,
            paperTradeMaxFvgPoints: objState.maxFvgPoints,
            paperTradeSideMode: objState.tradeSideMode,
            paperTradeDirection: objState.directionMode,
            paperTradeMultiType: objState.multiType,
            paperTradeNextQty: objOptSync.nextQtyReset ? objOptSync.nextQty : objSync.nextQty,
            paperTradeLossAmount: objOptSync.lossAmount,
            paperTradeRecoveryMultiplier: objState.recoveryMultiplier,
            paperTradeMaxSlPercent: objState.maxSlPercent,
            paperTradeMaxSlPoints: vOrderMaxSlPoints,
            pendingFvgLimitOrders: objQueued.pendingOrders,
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
            maxSlPoints: vOrderMaxSlPoints,
            nextQty: objSync.nextQty,
            lossAmount: objOptSync.lossAmount,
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

interface FvgOptionsDemoPaperSyncResult {
    lossAmount: number;
    nextQty: number;
    nextQtyReset: boolean;
    note: string;
}

async function syncFvgOptionsDemoPaperPositionsUnlocked(pState: FvgDemoState): Promise<FvgOptionsDemoPaperSyncResult> {
    const vUserId = pState.userId;
    const arrOpen = await listRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE);
    const arrOptions = arrOpen.filter((pRow) => isOptionContract(pRow.contractName));
    if (!arrOptions.length) {
        return { lossAmount: pState.lossAmount, nextQty: pState.nextQty, nextQtyReset: false, note: "" };
    }

    let vLossAmount = pState.lossAmount;
    const vMultiplier = pState.recoveryMultiplier > 0 ? pState.recoveryMultiplier : 1.5;
    const arrNotes: string[] = [];

    const arrLive: Array<{ position: RollingFuturesLtImportedPositionRecord; side: "BUY" | "SELL"; exitPrice: number }> = await Promise.all(
        arrOptions.map(async (pRow) => {
            const vSide: "BUY" | "SELL" = String(pRow.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
            let vExit = 0;
            try {
                const objTicker = await getLiveOptionTicker(String(pRow.contractName || "").trim());
                vExit = vSide === "SELL" ? toPositiveNumber(objTicker?.bestAsk) : toPositiveNumber(objTicker?.bestBid);
            }
            catch (_objError) {
                vExit = 0;
            }
            if (!(vExit > 0)) {
                vExit = toPositiveNumber(pRow.markPrice) || toPositiveNumber(pRow.entryPrice);
            }
            return { position: pRow, side: vSide, exitPrice: vExit };
        })
    );

    // Phase 1 — close individual SL hits and accumulate their net loss into Loss Amount.
    const arrSlClosed: OptionsScalperPaperClosedPositionRecord[] = [];
    const arrRemaining: typeof arrLive = [];
    for (const objLive of arrLive) {
        const vSlPrice = getFvgPaperLevel(objLive.position, "slPrice");
        const bHitSl = vSlPrice > 0 && objLive.exitPrice > 0
            && (objLive.side === "BUY" ? objLive.exitPrice <= vSlPrice : objLive.exitPrice >= vSlPrice);
        if (!bHitSl) {
            arrRemaining.push(objLive);
            continue;
        }
        const objClosed = buildFvgPaperClosedRecord(objLive.position, objLive.exitPrice, "SL");
        arrSlClosed.push(objClosed);
        const vNetPnl = Number(objClosed.pnl || 0);
        vLossAmount = vNetPnl < 0
            ? normalizeFvgLossAmount(vLossAmount + Math.abs(vNetPnl))
            : vNetPnl > 0 ? normalizeFvgLossAmount(vLossAmount - vNetPnl) : vLossAmount;
        arrNotes.push(`${objLive.side} ${String(objLive.position.contractName || "").trim()} SL hit @ ${formatMoney(objLive.exitPrice)} · PnL ${formatMoney(objClosed.pnl)} · Loss Amount ${formatMoney(vLossAmount)}.`);
        await saveFvgPaperTradeEvent(
            vUserId,
            `Paper ${objLive.side} Option SL Closed`,
            `Stop loss hit at ${formatMoney(objLive.exitPrice)} for ${objLive.position.contractName}. Entry ${formatMoney(Number(objLive.position.entryPrice || 0))} · SL ${formatMoney(vSlPrice)} · Qty ${objLive.position.qty} · Brokerage ${formatMoney(objClosed.charges)} · PnL ${formatMoney(objClosed.pnl)} · Loss Amount ${formatMoney(vLossAmount)}.`,
            { contractName: objLive.position.contractName, side: objLive.side, entryPrice: Number(objLive.position.entryPrice || 0), exitPrice: objLive.exitPrice, slPrice: vSlPrice, qty: objClosed.qty, charges: objClosed.charges, pnl: objClosed.pnl, lossAmount: vLossAmount, exitReason: "SL" },
            "warning"
        );
    }

    // Phase 2 — close every remaining open option when aggregate net PnL clears
    // the active target: Loss Amount × Loss Recovery X while there is a loss to
    // recover, otherwise Total Brokerage × TP On X times of Brok. Either win
    // resets Loss Amount to 0 and Next Qty to Start Qty.
    let bClosedAll = false;
    let vNextQty = pState.nextQty;
    const arrTakeProfitClosed: OptionsScalperPaperClosedPositionRecord[] = [];
    if (arrRemaining.length && arrRemaining.every((objLive) => objLive.exitPrice > 0)) {
        let vTotalPnl = 0;
        let vTotalBrokerage = 0;
        for (const objLive of arrRemaining) {
            const objClosed = buildFvgPaperClosedRecord(objLive.position, objLive.exitPrice, "recovery");
            arrTakeProfitClosed.push(objClosed);
            vTotalPnl += Number(objClosed.pnl || 0);
            vTotalBrokerage += Number(objClosed.charges || 0);
        }
        const bRecovery = vLossAmount > 0 && vTotalPnl > vLossAmount * vMultiplier;
        const bBrokerageTp = vLossAmount <= 0 && vTotalPnl > vTotalBrokerage * pState.manualOptionTpBrokMultiple;
        if (bRecovery || bBrokerageTp) {
            bClosedAll = true;
            const vExitReason = bRecovery ? "recovery" : "TP";
            for (const objClosed of arrTakeProfitClosed) {
                objClosed.metadata = {
                    ...(objClosed.metadata && typeof objClosed.metadata === "object" ? objClosed.metadata : {}),
                    exitReason: vExitReason
                };
            }
            const vTargetText = bRecovery
                ? `Loss Amount ${formatMoney(vLossAmount)} × ${vMultiplier} (Loss Recovery X)`
                : `Total Brokerage ${formatMoney(vTotalBrokerage)} × ${pState.manualOptionTpBrokMultiple} (TP On X times of Brok)`;
            arrNotes.push(`${bRecovery ? "Recovery" : "Take profit"} achieved: Total PnL ${formatMoney(vTotalPnl)} > ${vTargetText}. Closing all open options, resetting Loss Amount to 0 and Next Qty to ${pState.startQty}.`);
            await saveFvgPaperTradeEvent(
                vUserId,
                bRecovery ? "Paper Options Recovery Closed" : "Paper Options Brokerage TP Closed",
                `Total PnL ${formatMoney(vTotalPnl)} exceeded ${vTargetText}. Closed all open options, reset Loss Amount to 0 and Next Qty to ${pState.startQty}.`,
                {
                    totalPnl: Number(vTotalPnl.toFixed(4)),
                    totalBrokerage: Number(vTotalBrokerage.toFixed(4)),
                    lossAmountBefore: vLossAmount,
                    recoveryMultiplier: vMultiplier,
                    tpBrokMultiple: pState.manualOptionTpBrokMultiple,
                    exitReason: vExitReason,
                    closedCount: arrTakeProfitClosed.length,
                    nextQty: pState.startQty
                },
                "success"
            );
            vLossAmount = 0;
            vNextQty = pState.startQty;
        }
        else {
            arrTakeProfitClosed.length = 0;
        }
    }

    const arrAllClosed = [...arrSlClosed, ...arrTakeProfitClosed];
    if (arrAllClosed.length) {
        await appendOptionsScalperPaperClosedPositions(vUserId, FVG_STRATEGY_CODE, arrAllClosed);
    }

    let arrNextOpen: RollingFuturesLtImportedPositionRecord[];
    if (bClosedAll) {
        arrNextOpen = arrOpen.filter((pRow) => !isOptionContract(pRow.contractName));
    }
    else {
        const arrRemainingIds = new Set(arrRemaining.map((objLive) => String(objLive.position.importId)));
        arrNextOpen = arrOpen.filter((pRow) => !isOptionContract(pRow.contractName) || arrRemainingIds.has(String(pRow.importId)));
    }
    if (arrNextOpen.length !== arrOpen.length) {
        await replaceRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE, arrNextOpen);
    }

    return { lossAmount: vLossAmount, nextQty: vNextQty, nextQtyReset: bClosedAll, note: arrNotes.join(" ") };
}

/** Frequent SL/TP watch for open paper trades between scheduled FVG scans. */
export async function runFvgDemoPaperWatchForUser(pUserId: string): Promise<void> {
    await withFvgUserLock(pUserId, async () => {
        const objState = await readFvgDemoStateByUserId(pUserId);
        if (!objState.autoTraderEnabled) {
            return;
        }
        const objQuote = await fetchDeltaTickerQuote();
        const vWatchMaxSlPoints = objQuote.markPrice > 0
            ? calculateFvgMaxSlPoints(objState.maxSlPercent, objQuote.markPrice)
            : objState.maxSlPoints;
        const objSync = await syncFvgDemoPaperPositionsUnlocked(objState.userId, objQuote, vWatchMaxSlPoints);
        const objOptSync = await syncFvgOptionsDemoPaperPositionsUnlocked(objState);
        const vWatchNote = [objSync.note, objOptSync.note].filter(Boolean).join(" ");
        if (vWatchNote || objOptSync.lossAmount !== objState.lossAmount) {
            const objFresh = await loadRollingFuturesLtProfile(objState.userId, FVG_STRATEGY_CODE)
                || getDefaultRollingFuturesLtProfile(objState.userId, FVG_STRATEGY_CODE);
            await saveRollingFuturesLtProfile({
                ...objFresh,
                uiState: {
                    ...((objFresh.uiState && typeof objFresh.uiState === "object" ? objFresh.uiState : {}) as Record<string, unknown>),
                    paperTradeLossAmount: objOptSync.lossAmount,
                    paperTradeNextQty: objOptSync.nextQty,
                    paperTradeNote: vWatchNote
                }
            });
        }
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

function isOptionContract(pContractName: unknown): boolean {
    const vName = String(pContractName || "").trim().toUpperCase();
    if (!vName) {
        return false;
    }
    return !isFuturesContract(vName);
}

function toOpenPositionRow(
    pRow: RollingFuturesLtImportedPositionRecord,
    pUiState?: Record<string, unknown>
): Record<string, unknown> {
    const objMeta = getFvgPaperMetadata(pRow);
    const vSide = String(pRow.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
    const vStandardTp = toPositiveNumber(objMeta.tpPrice);
    const vFvgSl = toPositiveNumber(objMeta.fvgSlPrice) || toPositiveNumber(objMeta.slPrice);
    const objEffectiveSl = pUiState
        ? resolveFvgEffectiveSl(
            vSide,
            toPositiveNumber(pRow.entryPrice),
            vFvgSl,
            normalizeFvgMaxSlPoints(pUiState.paperTradeMaxSlPoints)
        )
        : null;
    const objEffectiveTp = pUiState
        ? resolveFvgEffectiveTp(
            vSide,
            toPositiveNumber(pRow.entryPrice),
            Number(pRow.qty || 0),
            Number(pRow.charges || 0),
            normalizeFvgLossAmount(pUiState.paperTradeLossAmount),
            normalizeFvgRecoveryMultiplier(pUiState.paperTradeRecoveryMultiplier),
            vStandardTp
        )
        : null;
    return {
        importId: pRow.importId,
        contractName: pRow.contractName,
        side: pRow.side,
        qty: pRow.qty,
        entryPrice: pRow.entryPrice,
        markPrice: pRow.markPrice,
        ltpPrice: pRow.markPrice,
        slPrice: (objEffectiveSl ? objEffectiveSl.slPrice : toPositiveNumber(objMeta.slPrice)) || null,
        fvgSlPrice: vFvgSl || null,
        slCappedByMaxSl: objEffectiveSl ? objEffectiveSl.capped : objMeta.slCappedByMaxSl === true,
        tpPrice: (objEffectiveTp ? objEffectiveTp.tpPrice : vStandardTp) || null,
        tpBasis: objEffectiveTp ? objEffectiveTp.basis : null,
        recoveryTpPrice: (objEffectiveTp && objEffectiveTp.recoveryTpPrice > 0) ? objEffectiveTp.recoveryTpPrice : null,
        tpMultiple: toPositiveNumber(objMeta.tpMultiple) || null,
        limitPrice: toPositiveNumber(objMeta.limitPrice) || null,
        entryPriceSource: String(objMeta.entryPriceSource || "").trim() || null,
        isPaperTrade: isFvgPaperSignalPosition(pRow),
        charges: pRow.charges,
        brokerage: pRow.charges,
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

/** Lightweight change signal so the browser refreshes open/closed tables as soon as paper trades open or close. */
export async function getFvgDemoPositionSync(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const [arrOpen, arrClosed] = await Promise.all([
            listRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE),
            listOptionsScalperPaperClosedPositions(vUserId, FVG_STRATEGY_CODE)
        ]);
        const arrOpenOptions = arrOpen.filter((pRow) => isOptionContract(pRow.contractName));
        const arrClosedOptions = arrClosed.filter((pRow) => isOptionContract(pRow.contractName));
        const vOpenSignature = arrOpenOptions
            .map((pRow) => `${pRow.importId}:${pRow.updatedAt || ""}`)
            .join("|");
        const vClosedSignature = arrClosedOptions
            .map((pRow) => `${pRow.closeId}:${pRow.endAt || ""}:${pRow.updatedAt || ""}`)
            .join("|");
        pRes.json({ status: "success", data: { openSignature: vOpenSignature, closedSignature: vClosedSignature } });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to check FVG Demo position changes.")
        });
    }
}

export async function getFvgDemoOpenPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const arrRows = (await listRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE))
            .filter((pRow) => isOptionContract(pRow.contractName))
            .sort((pLeft, pRight) => String(pRight.openedAt || pRight.updatedAt || "").localeCompare(String(pLeft.openedAt || pLeft.updatedAt || "")))
            .map((pRow) => toOpenPositionRow(pRow));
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

export async function editFvgDemoOpenPosition(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const vImportId = String(pReq.body?.importId || "").trim();
        const vQty = parseFvgEditQty(pReq.body?.qty);
        if (!vImportId) {
            pRes.status(400).json({ status: "warning", message: "Open position ID is required." });
            return;
        }
        if (!(vQty > 0)) {
            pRes.status(400).json({ status: "warning", message: "Qty must be greater than 0." });
            return;
        }
        const arrAll = await listRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE);
        if (!arrAll.some((pRow) => String(pRow.importId || "").trim() === vImportId)) {
            pRes.status(404).json({ status: "warning", message: "FVG Demo futures open position was not found." });
            return;
        }
        const vUpdatedAt = new Date().toISOString();
        const arrNext = arrAll.map((pRow) => {
            if (String(pRow.importId || "").trim() !== vImportId) {
                return pRow;
            }
            const objMeta = getFvgPaperMetadata(pRow);
            const vOrderType: "limit_order" | "market_order" = String(objMeta.orderType || "") === "market_order"
                ? "market_order"
                : "limit_order";
            const vEntryBrokerage = estimateFvgFuturesBrokerage(vQty, Number(pRow.entryPrice || 0), vOrderType);
            const vMarkPrice = Number(pRow.markPrice || pRow.entryPrice || 0);
            return {
                ...pRow,
                qty: vQty,
                charges: vEntryBrokerage,
                pnl: getFvgPaperPnl({ ...pRow, qty: vQty }, vMarkPrice),
                updatedAt: vUpdatedAt,
                metadata: {
                    ...objMeta,
                    entryBrokerage: vEntryBrokerage,
                    editedQty: true
                }
            };
        });
        await replaceRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE, arrNext);
        const objUpdated = arrNext.find((pRow) => String(pRow.importId || "").trim() === vImportId);
        const objProfile = await loadRollingFuturesLtProfile(vUserId, FVG_STRATEGY_CODE);
        const objUiState = (objProfile?.uiState && typeof objProfile.uiState === "object" ? objProfile.uiState : {}) as Record<string, unknown>;
        pRes.json({
            status: "success",
            message: "Futures open position qty updated; brokerage and P&L recalculated.",
            data: { position: toOpenPositionRow(objUpdated as RollingFuturesLtImportedPositionRecord, objUiState) }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to update FVG Demo futures open position qty.")
        });
    }
}

function toClosedPositionRow(pRow: OptionsScalperPaperClosedPositionRecord): Record<string, unknown> {
    return {
        closeId: pRow.closeId,
        symbol: pRow.contractName,
        side: pRow.side,
        qty: pRow.qty,
        buyPrice: pRow.buyPrice,
        sellPrice: pRow.sellPrice,
        charges: pRow.charges,
        brokerage: pRow.charges,
        pnl: pRow.pnl,
        startAt: pRow.startAt,
        endAt: pRow.endAt,
        exitReason: String(pRow.metadata?.exitReason || "").trim() || null,
        slPrice: toPositiveNumber(pRow.metadata?.slPrice) || null,
        tpPrice: toPositiveNumber(pRow.metadata?.tpPrice) || null
    };
}

export async function closeFvgOptionsDemoOpenPosition(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const vImportId = String(pReq.body?.importId || "").trim();
        if (!vImportId) {
            pRes.status(400).json({ status: "warning", message: "Open position ID is required." });
            return;
        }

        const arrOpen = await listRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE);
        const objPosition = arrOpen.find((pRow) => String(pRow.importId || "").trim() === vImportId);
        if (!objPosition || !isOptionContract(objPosition.contractName)) {
            pRes.status(404).json({ status: "warning", message: "Option open position was not found." });
            return;
        }

        const vSide = String(objPosition.side || "").trim().toUpperCase();
        const vQty = Number(objPosition.qty || 0);
        const vEntry = Number(objPosition.entryPrice || 0);
        const vLotSize = Number(objPosition.metadata?.lotSize || FVG_BTC_LOT_SIZE);
        const objMeta = getFvgPaperMetadata(objPosition);
        const vEntryBrokerage = Number(objMeta.entryBrokerage || objPosition.charges || 0);

        // Use the latest Bid/Ask: BUY closes by selling at the Bid, SELL closes by buying at the Ask.
        let vExit = 0;
        try {
            const objTicker = await getLiveOptionTicker(objPosition.contractName);
            vExit = vSide === "SELL" ? toPositiveNumber(objTicker?.bestAsk) : toPositiveNumber(objTicker?.bestBid);
        }
        catch (_objTickerError) {
            vExit = 0;
        }
        if (!(vExit > 0)) {
            vExit = toPositiveNumber(objPosition.markPrice) || vEntry;
        }
        if (!(vQty > 0) || !(vEntry > 0) || !(vExit > 0)) {
            pRes.status(400).json({ status: "warning", message: "Unable to determine a valid exit price to close the option position." });
            return;
        }

        const vExitBrokerage = estimateFvgFuturesBrokerage(vQty, vExit, "market_order");
        const vCharges = Number((Number(vEntryBrokerage) + vExitBrokerage).toFixed(4));
        const vSignedMove = vSide === "SELL" ? (vEntry - vExit) : (vExit - vEntry);
        const vPnl = Number(((vSignedMove * vQty * vLotSize) - vCharges).toFixed(4));

        const vNow = new Date().toISOString();
        const objClosed: OptionsScalperPaperClosedPositionRecord = {
            closeId: crypto.randomUUID(),
            userId: vUserId,
            strategyCode: FVG_STRATEGY_CODE,
            contractName: objPosition.contractName,
            side: vSide,
            qty: vQty,
            buyPrice: vSide === "BUY" ? vEntry : vExit,
            sellPrice: vSide === "BUY" ? vExit : vEntry,
            charges: vCharges,
            pnl: vPnl,
            startAt: objPosition.openedAt || vNow,
            endAt: vNow,
            metadata: {
                ...objMeta,
                exitPrice: vExit,
                exitReason: "manual_close",
                entryBrokerage: vEntryBrokerage,
                exitBrokerage: vExitBrokerage
            },
            updatedAt: vNow
        };

        await appendOptionsScalperPaperClosedPositions(vUserId, FVG_STRATEGY_CODE, [objClosed]);
        const arrRemaining = arrOpen.filter((pRow) => String(pRow.importId || "").trim() !== vImportId);
        await replaceRollingFuturesLtImportedPositions(vUserId, FVG_STRATEGY_CODE, arrRemaining);

        await saveFvgPaperTradeEvent(
            vUserId,
            `Paper ${vSide} Option Closed`,
            `${vSide} ${objPosition.contractName} closed manually · Entry ${formatMoney(vEntry)} · Exit ${formatMoney(vExit)} · Qty ${vQty} · Brokerage ${formatMoney(vCharges)} · PnL ${formatMoney(vPnl)}.`,
            {
                contractName: objPosition.contractName,
                side: vSide,
                qty: vQty,
                entryPrice: vEntry,
                exitPrice: vExit,
                charges: vCharges,
                pnl: vPnl,
                exitReason: "manual_close"
            },
            "success"
        );

        pRes.json({
            status: "success",
            message: `${vSide} option position closed.`,
            data: {
                closed: toClosedPositionRow(objClosed),
                exitPrice: vExit,
                pnl: vPnl,
                charges: vCharges
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({ status: "danger", message: getErrorMessage(objError, "Unable to close the option position.") });
    }
}

export async function getFvgDemoClosedPositions(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vFromDate = String(pReq.query?.fromDate || "").trim();
        const vToDate = String(pReq.query?.toDate || "").trim();
        const arrRows = (await listOptionsScalperPaperClosedPositions(getAccountId(pReq), FVG_STRATEGY_CODE))
            .filter((pRow) => isOptionContract(pRow.contractName))
            .filter((pRow) => isWithinClosedDateRange(pRow, vFromDate, vToDate))
            .map(toClosedPositionRow);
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
        await clearOptionsScalperPaperClosedPositionsByType(getAccountId(pReq), FVG_STRATEGY_CODE, "options");
        pRes.json({ status: "success", message: "All FVG Demo futures closed positions were cleared locally." });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to clear FVG Demo futures closed positions.")
        });
    }
}

export async function editFvgDemoClosedPosition(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const vCloseId = String(pReq.body?.closeId || "").trim();
        const vQty = parseFvgEditQty(pReq.body?.qty);
        if (!vCloseId) {
            pRes.status(400).json({ status: "warning", message: "Closed position ID is required." });
            return;
        }
        if (!(vQty > 0)) {
            pRes.status(400).json({ status: "warning", message: "Qty must be greater than 0." });
            return;
        }
        const objExisting = (await listOptionsScalperPaperClosedPositions(vUserId, FVG_STRATEGY_CODE))
            .find((pRow) => String(pRow.closeId || "").trim() === vCloseId);
        if (!objExisting) {
            pRes.status(404).json({ status: "warning", message: "FVG Demo closed position was not found." });
            return;
        }
        const vSide = String(objExisting.side || "").trim().toUpperCase() === "SELL" ? "SELL" : "BUY";
        const vBuyPrice = Number(objExisting.buyPrice || 0);
        const vSellPrice = Number(objExisting.sellPrice || 0);
        const vEntryPrice = vSide === "BUY" ? vBuyPrice : vSellPrice;
        const vExitPrice = toPositiveNumber(objExisting.metadata?.exitPrice) || (vSide === "BUY" ? vSellPrice : vBuyPrice);
        const vEntryBrokerage = estimateFvgFuturesBrokerage(vQty, vEntryPrice, "limit_order");
        const vExitBrokerage = estimateFvgFuturesBrokerage(vQty, vExitPrice, "market_order");
        const vCharges = Number((vEntryBrokerage + vExitBrokerage).toFixed(4));
        const vGrossPnl = Number(((vSellPrice - vBuyPrice) * vQty * FVG_BTC_LOT_SIZE).toFixed(4));
        const vPnl = Number((vGrossPnl - vCharges).toFixed(4));
        const objUpdated = await updateOptionsScalperPaperClosedPositionQty(
            vUserId,
            FVG_STRATEGY_CODE,
            vCloseId,
            vQty,
            vCharges,
            vPnl
        );
        if (!objUpdated) {
            pRes.status(404).json({ status: "warning", message: "FVG Demo closed position was not found." });
            return;
        }
        pRes.json({
            status: "success",
            message: "Futures closed position qty updated; brokerage and P&L recalculated.",
            data: { position: toClosedPositionRow(objUpdated) }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to update FVG Demo futures closed position qty.")
        });
    }
}
