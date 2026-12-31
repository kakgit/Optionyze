import type { Request, Response } from "express";
import type { DeltaCandleRow } from "../../services/delta-market-data-client";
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
    fetchSharkFuturesCandles,
    fetchSharkFuturesQuote,
    getSharkMarginAssetUsdtRate,
    type SharkFuturesQuote
} from "../../services/shark-futures-public-client";
import {
    calculateFvgMaxSlPoints,
    deriveFvgMaxSlPercent,
    FVG_DEFAULT_MAX_SL_PERCENT,
    formatFvgMaxSlHint,
    normalizeFvgMaxSlPercent
} from "../../services/fvg-max-sl";
import { normalizeFvgLossStreak } from "../../services/fvg-loss-streak";
import { detectLatestSwings, type SwingDetectionResult, type SwingPoint } from "../../services/swing-detector";
import {
    buildFvgLiveProtectiveTriggers,
    buildFvgLiveTradePlan,
    cancelFvgLivePendingOrder,
    createFvgLiveSharkClient,
    FVG_LIVE_DEFAULT_BUFFER_POINTS,
    FVG_LIVE_LEVERAGE,
    FVG_LIVE_MARGIN_MODE,
    FVG_LIVE_MAX_BUFFER_POINTS,
    FVG_LIVE_MIN_BUFFER_POINTS,
    getNextFvgLiveQtyAfterClose,
    isFvgLiveLimitCrossed,
    normalizeFvgLiveTradeState,
    placeFvgLiveEntryOrder,
    reconcileFvgLiveExchangeState,
    resolveFvgLiveEffectiveSl,
    resolveFvgLiveEffectiveTp,
    syncFvgLiveProtectiveTriggers,
    type FvgLiveSide,
    type FvgLiveStrategyConfig,
    type FvgLiveTradeEvent,
    type FvgLiveTradeState
} from "../../services/fvg-live-order-manager";
import {
    maskSharkApiKey,
    SharkFuturesApiError,
    SharkFuturesClient,
    testSharkFuturesConnection,
    type SharkContractFilters
} from "../../services/shark-futures-client";
import { getDeltaApiProfile, listDeltaApiProfiles } from "../../storage/delta-api-profile-store";
import {
    getDefaultRollingFuturesLtProfile,
    listRollingFuturesLtProfilesByStrategy,
    loadRollingFuturesLtProfile,
    saveRollingFuturesLtProfile,
    type RollingFuturesLtConnectionStatus,
    type RollingFuturesLtProfileRecord
} from "../../storage/rolling-futures-lt-store";
import {
    clearRollingOptionsEventsByStrategy,
    deleteRollingOptionsEventByStrategy,
    listRollingOptionsEventsByStrategy,
    saveRollingOptionsEvent
} from "../../storage/rolling-options-pt-de-event-store";

const FVG_LIVE_STRATEGY_CODE = "fvg-live";
const FVG_LIVE_CROSSOVER_STRATEGY_CODE = "fvg-live-crossover";
const FVG_LIVE_SYMBOL = "BTCUSDT";
// Shark account SharkCross-1 has an INR futures wallet (marginAsset INR); there is
// no USDT wallet (marginAsset USDT returns 2003 Wallet not found). BTCUSDT PnL and
// MIN_NOTIONAL remain quoted in USDT.
const FVG_LIVE_MARGIN_ASSET = "INR";
const FVG_LIVE_TRADE_EVENT_TYPE = "fvg_live_trade";
// Live BTCUSDT lot is 0.001 BTC and Shark MIN_NOTIONAL is 115 USDT (~3 lots at 48.4k),
// so live Start Qty defaults to 3 lots.
const FVG_LIVE_LOT_SIZE_BTC = 0.001;
const FVG_LIVE_DEFAULT_START_QTY = 3;
const FVG_LIVE_MAX_START_QTY = 1000;
const FVG_LIVE_MAX_NEXT_QTY = 1000000000000;
const FVG_LIVE_DEFAULT_MIN_POINTS = 30;
const FVG_LIVE_DEFAULT_MAX_POINTS = 60;
const FVG_LIVE_LIMIT_MAX_POINTS = 1000000;
const FVG_LIVE_DEFAULT_TP_MULTIPLE = 2;
const FVG_LIVE_MIN_TP_MULTIPLE = 1;
const FVG_LIVE_MAX_TP_MULTIPLE = 5;
const FVG_LIVE_DEFAULT_LOSS_AMOUNT = 0;
const FVG_LIVE_MAX_LOSS_AMOUNT = 100000000;
const FVG_LIVE_DEFAULT_RECOVERY_MULTIPLIER = 1.5;
const FVG_LIVE_DEFAULT_MAX_SL_POINTS = 50;

type FvgTpMultiple = 1 | 2 | 3 | 4 | 5;
type FvgTradeSideMode = "same" | "opposite";
type FvgDirectionMode = "both" | "buy" | "sell";
type FvgMultiType = "flat" | "martingale" | "martingale_2step" | "step";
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

interface FvgLiveQuoteSnapshot {
    bestBid: number;
    bestAsk: number;
    midPrice: number;
    lastPrice: number;
}

interface FvgLiveState {
    userId: string;
    autoTraderEnabled: boolean;
    liveOrdersArmed: boolean;
    bufferPoints: number;
    tradeState: FvgLiveTradeState;
    tradeNote: string;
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
    maxSlPriceRef: number;
    lossStreak: number;
    snapshot: FvgSnapshot | null;
    swingSnapshot: SwingSnapshot | null;
    recentCandles: DeltaCandleRow[];
    lastLoggedCrossoverKey: string;
    lastQuote: FvgLiveQuoteSnapshot | null;
    profile: RollingFuturesLtProfileRecord;
}

let gFvgLiveBackgroundScanInFlight = false;
const gFvgLiveScanLocks = new Map<string, Promise<unknown>>();
// Latest observed Shark BTCUSDT futures price used to convert Max SL % to points
// for settings display and order placement. Kept warm by scans/quote checks.
let gFvgLiveMaxSlReferencePrice = 0;

function rememberFvgLiveMaxSlPrice(pQuote: { lastPrice?: number; midPrice?: number } | null | undefined): number {
    const vLast = Number(pQuote?.lastPrice);
    const vMid = Number(pQuote?.midPrice);
    const vPrice = Number.isFinite(vLast) && vLast > 0 ? vLast : (Number.isFinite(vMid) && vMid > 0 ? vMid : 0);
    if (vPrice > 0) {
        gFvgLiveMaxSlReferencePrice = vPrice;
    }
    return gFvgLiveMaxSlReferencePrice;
}

async function getFvgLiveMaxSlReferencePrice(): Promise<number> {
    try {
        return rememberFvgLiveMaxSlPrice(await fetchSharkFuturesQuote(FVG_LIVE_SYMBOL));
    }
    catch (_objError) {
        return gFvgLiveMaxSlReferencePrice;
    }
}

class FvgLiveValidationError extends Error {
    constructor(pMessage: string) {
        super(pMessage);
        this.name = "FvgLiveValidationError";
    }
}

export interface FvgLiveSharkProfileOption {
    profileId: string;
    referenceName: string;
    maskedApiKey: string;
    hasSecret: boolean;
}

export interface FvgLiveWalletSummaryView {
    marginAsset: string;
    walletBalance: string;
    withdrawableBalance: string;
    marginBalance: string;
    lockedBalance: string;
}

function parseBooleanFlag(pValue: unknown, pFallback: boolean): boolean {
    if (typeof pValue === "boolean") { return pValue; }
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") { return pFallback; }
    const vText = String(pValue).trim().toLowerCase();
    if (vText === "true" || vText === "1" || vText === "on" || vText === "yes") { return true; }
    if (vText === "false" || vText === "0" || vText === "off" || vText === "no") { return false; }
    return pFallback;
}

function getErrorMessage(pError: unknown, pFallback: string): string {
    return pError instanceof Error && pError.message ? pError.message : pFallback;
}

function getAccountId(pReq: Request): string {
    return String(pReq.authAccount?.accountId || "").trim();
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

async function withFvgLiveUserLock<T>(pUserId: string, pWork: () => Promise<T>): Promise<T> {
    const vKey = String(pUserId || "").trim();
    const vPrevious = gFvgLiveScanLocks.get(vKey) || Promise.resolve();
    let fnRelease!: () => void;
    const vCurrent = new Promise<void>((pResolve) => {
        fnRelease = pResolve;
    });
    const vTail = vPrevious.then(() => vCurrent, () => vCurrent);
    gFvgLiveScanLocks.set(vKey, vTail);
    await vPrevious.catch(() => undefined);
    try {
        return await pWork();
    }
    finally {
        fnRelease();
        if (gFvgLiveScanLocks.get(vKey) === vTail) {
            gFvgLiveScanLocks.delete(vKey);
        }
    }
}

function normalizeFvgLogType(pValue: unknown): FvgLogType {
    return String(pValue || "").trim().toLowerCase() === "crossover" ? "crossover" : "fvg";
}

function getStrategyCodeForLogType(pLogType: FvgLogType): string {
    return pLogType === "crossover" ? FVG_LIVE_CROSSOVER_STRATEGY_CODE : FVG_LIVE_STRATEGY_CODE;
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
    const vFormationHigh = Number(objValue.formationHigh);
    const vFormationLow = Number(objValue.formationLow);
    return {
        lower: vLower,
        upper: vUpper,
        gapSize: Math.abs(vUpper - vLower),
        candleTime: vCandleTime,
        direction: pDirection,
        ...(Number.isFinite(vFormationHigh) ? { formationHigh: vFormationHigh } : {}),
        ...(Number.isFinite(vFormationLow) ? { formationLow: vFormationLow } : {})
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

function normalizeLastQuote(pValue: unknown): FvgLiveQuoteSnapshot | null {
    if (!pValue || typeof pValue !== "object") {
        return null;
    }
    const objValue = pValue as Record<string, unknown>;
    const vBid = Number(objValue.bestBid);
    const vAsk = Number(objValue.bestAsk);
    if (!Number.isFinite(vBid) || !Number.isFinite(vAsk) || vBid <= 0 || vAsk <= 0) {
        return null;
    }
    const vMid = Number(objValue.midPrice);
    const vLast = Number(objValue.lastPrice);
    return {
        bestBid: vBid,
        bestAsk: vAsk,
        midPrice: Number.isFinite(vMid) && vMid > 0 ? vMid : Number(((vBid + vAsk) / 2).toFixed(4)),
        lastPrice: Number.isFinite(vLast) && vLast > 0 ? vLast : vBid
    };
}

function normalizeFvgTpMultiple(pValue: unknown): FvgTpMultiple {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim().replace(/x$/i, ""));
    const vRounded = Math.round(vRaw);
    if (!Number.isFinite(vRounded) || vRounded < FVG_LIVE_MIN_TP_MULTIPLE) {
        return FVG_LIVE_DEFAULT_TP_MULTIPLE;
    }
    return Math.min(FVG_LIVE_MAX_TP_MULTIPLE, vRounded) as FvgTpMultiple;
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

function getFvgDirectionModeLabel(pMode: FvgDirectionMode): string {
    return pMode === "buy" ? "Buy Only" : pMode === "sell" ? "Sell Only" : "Both";
}

function normalizeFvgMultiType(pValue: unknown): FvgMultiType {
    const vText = String(pValue || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (vText === "martingale2step" || vText === "martingale2") { return "martingale_2step"; }
    return vText === "martingale" || vText === "step" ? vText : "flat";
}

function normalizeFvgLiveBufferPoints(pValue: unknown): number {
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") {
        return FVG_LIVE_DEFAULT_BUFFER_POINTS;
    }
    const vRaw = Math.floor(Number(String(pValue).trim()));
    if (!Number.isFinite(vRaw) || vRaw < FVG_LIVE_MIN_BUFFER_POINTS) {
        return FVG_LIVE_DEFAULT_BUFFER_POINTS;
    }
    return Math.min(FVG_LIVE_MAX_BUFFER_POINTS, vRaw);
}

function isFvgTradeSideAllowed(pMode: FvgDirectionMode, pSide: FvgLiveSide): boolean {
    return pMode === "both" || (pMode === "buy" && pSide === "BUY") || (pMode === "sell" && pSide === "SELL");
}

function normalizeFvgLossAmount(pValue: unknown): number {
    const vAmount = Number(pValue);
    if (!Number.isFinite(vAmount) || vAmount <= 0) {
        return FVG_LIVE_DEFAULT_LOSS_AMOUNT;
    }
    return Number(Math.min(FVG_LIVE_MAX_LOSS_AMOUNT, vAmount).toFixed(2));
}

function normalizeFvgRecoveryMultiplier(pValue: unknown): number {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim());
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return FVG_LIVE_DEFAULT_RECOVERY_MULTIPLIER;
    }
    return Number(Math.min(100, Math.max(0.1, vRaw)).toFixed(2));
}

function normalizeFvgMaxSlPoints(pValue: unknown): number {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim());
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return FVG_LIVE_DEFAULT_MAX_SL_POINTS;
    }
    return Number(Math.min(FVG_LIVE_LIMIT_MAX_POINTS, Math.max(1, vRaw)).toFixed(2));
}

function normalizeFvgStartQty(pValue: unknown): number {
    const vQty = Math.floor(Number(pValue));
    if (!Number.isFinite(vQty) || vQty < 1) {
        return FVG_LIVE_DEFAULT_START_QTY;
    }
    return Math.min(FVG_LIVE_MAX_START_QTY, vQty);
}

function normalizeFvgNextQty(pValue: unknown, pStartQty: number): number {
    const vQty = Math.floor(Number(pValue));
    const vStart = normalizeFvgStartQty(pStartQty);
    if (!Number.isFinite(vQty) || vQty < vStart) {
        return vStart;
    }
    return Math.min(FVG_LIVE_MAX_NEXT_QTY, vQty);
}

function normalizeFvgMinPoints(pValue: unknown): number {
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") {
        return FVG_LIVE_DEFAULT_MIN_POINTS;
    }
    const vPoints = Math.floor(Number(pValue));
    if (!Number.isFinite(vPoints) || vPoints < 0) {
        return FVG_LIVE_DEFAULT_MIN_POINTS;
    }
    return Math.min(FVG_LIVE_LIMIT_MAX_POINTS, vPoints);
}

function normalizeFvgMaxPoints(pValue: unknown): number {
    if (pValue === undefined || pValue === null || String(pValue).trim() === "") {
        return FVG_LIVE_DEFAULT_MAX_POINTS;
    }
    const vPoints = Math.floor(Number(pValue));
    if (!Number.isFinite(vPoints) || vPoints < 0) {
        return FVG_LIVE_DEFAULT_MAX_POINTS;
    }
    return Math.min(FVG_LIVE_LIMIT_MAX_POINTS, vPoints);
}

async function readFvgLiveStateByUserId(pUserId: string): Promise<FvgLiveState> {
    const vUserId = String(pUserId || "").trim();
    const objProfile = await loadRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE) || getDefaultRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE);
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
        ? (vHasStoredPoints ? deriveFvgMaxSlPercent(Number(objUiState.paperTradeMaxSlPoints), gFvgLiveMaxSlReferencePrice) : FVG_DEFAULT_MAX_SL_PERCENT)
        : normalizeFvgMaxSlPercent(vStoredPercent);
    const vMaxSlPoints = gFvgLiveMaxSlReferencePrice > 0
        ? calculateFvgMaxSlPoints(vMaxSlPercent, gFvgLiveMaxSlReferencePrice)
        : vLegacyPoints;
    return {
        userId: vUserId,
        autoTraderEnabled: bEnabled,
        liveOrdersArmed: objUiState.liveOrdersArmed === true || String(objUiState.liveOrdersArmed || "").trim().toLowerCase() === "true",
        bufferPoints: normalizeFvgLiveBufferPoints(objUiState.stopLimitBufferPoints),
        tradeState: normalizeFvgLiveTradeState(objUiState.liveTradeState),
        tradeNote: String(objUiState.paperTradeNote || "").trim(),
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
        maxSlPriceRef: gFvgLiveMaxSlReferencePrice,
        lossStreak: normalizeFvgLossStreak(objUiState.paperTradeLossStreak),
        snapshot: normalizeSnapshot(objUiState.lastFvgSnapshot, vTimeframe),
        swingSnapshot: normalizeSwingSnapshot(objUiState.lastSwingSnapshot, vTimeframe),
        recentCandles: normalizeStoredCandles(objUiState.recentCandles),
        lastLoggedCrossoverKey: String(objUiState.lastLoggedCrossoverKey || "").trim(),
        lastQuote: normalizeLastQuote(objUiState.lastSharkQuote),
        profile: objProfile
    };
}

async function readFvgLiveState(pReq: Request): Promise<FvgLiveState> {
    return readFvgLiveStateByUserId(getAccountId(pReq));
}

async function listSharkApiProfileOptions(pUserId: string): Promise<FvgLiveSharkProfileOption[]> {
    const vUserId = String(pUserId || "").trim();
    if (!vUserId) { return []; }
    const arrProfiles = await listDeltaApiProfiles(vUserId);
    return arrProfiles
        .filter((p) => String(p.exchange || "").trim().toLowerCase() === "shark-exchange")
        .map((p) => ({
            profileId: String(p.profileId),
            referenceName: String(p.referenceName || "Shark Profile"),
            maskedApiKey: maskSharkApiKey(p.apiKey),
            hasSecret: Boolean(p.hasSecret)
        }))
        .sort((a, b) => a.referenceName.localeCompare(b.referenceName));
}

async function assertSharkProfileForUser(pUserId: string, pProfileId: string): Promise<void> {
    const arrOptions = await listSharkApiProfileOptions(pUserId);
    if (!arrOptions.some((o) => o.profileId === pProfileId)) {
        throw new FvgLiveValidationError("Selected API profile was not found for your account or is not a Shark Exchange profile. FVG Live only uses Shark Exchange API keys.");
    }
}

async function getFvgLiveOutboundPublicIp(): Promise<string> {
    const arrUrls = [
        "https://api.ipify.org?format=json",
        "https://checkip.amazonaws.com/"
    ];
    for (const vUrl of arrUrls) {
        try {
            const objResponse = await fetch(vUrl, { method: "GET", signal: AbortSignal.timeout(3000) });
            if (!objResponse.ok) { continue; }
            const vText = String(await objResponse.text() || "").trim();
            if (!vText) { continue; }
            if (vText.startsWith("{")) {
                const vIp = String((JSON.parse(vText) as { ip?: string }).ip || "").trim();
                if (vIp) { return vIp; }
            }
            else {
                return vText.slice(0, 64);
            }
        }
        catch (_objError) {
            // Try next IP echo endpoint.
        }
    }
    return "";
}

function classifyFvgLiveSharkFailure(pError: unknown): { state: RollingFuturesLtConnectionStatus["state"]; message: string } {
    const vRaw = getErrorMessage(pError, "Shark connection check failed.");
    const vLower = vRaw.toLowerCase();
    const vCode = pError instanceof SharkFuturesApiError ? pError.code : "";
    const vHttp = pError instanceof SharkFuturesApiError ? pError.httpStatus : 0;

    if ((pError instanceof SharkFuturesApiError && pError.isRateLimited) || vHttp === 429) {
        return { state: "rate_limited", message: `Shark rate limit hit during connection check: ${vRaw}` };
    }
    if (vHttp === 401 || vHttp === 403
        || vLower.includes("signature")
        || vLower.includes("unauthorized")
        || vLower.includes("forbidden")
        || vLower.includes("api key")
        || vLower.includes("api-key")
        || vLower.includes("whitelist")) {
        return {
            state: "auth_failed",
            message: `Shark authentication failed${vCode ? ` (code ${vCode})` : ""}: ${vRaw} Verify Shark futures API key/secret, Futures read permission, and IP whitelist.`
        };
    }
    if (pError instanceof SharkFuturesApiError && (pError.isTimeout || pError.isNetworkError)) {
        return { state: "warning", message: `Network/timeout reaching Shark futures API: ${vRaw}` };
    }
    return { state: "disconnected", message: `Shark connection check failed${vCode ? ` (code ${vCode})` : ""}: ${vRaw}` };
}

// Read-only wallet check. Never acquires withFvgLiveUserLock itself so callers
// may invoke it inside or outside the per-user settings lock without deadlocking.
async function performFvgLiveSharkConnectionCheck(
    pUserId: string,
    pProfileIdOverride?: string
): Promise<{
    profile: RollingFuturesLtProfileRecord;
    walletSummary: FvgLiveWalletSummaryView | null;
}> {
    const vUserId = String(pUserId || "").trim();
    const objProfile = await loadRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE)
        || getDefaultRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE);
    const vProfileId = String(pProfileIdOverride !== undefined ? pProfileIdOverride : objProfile.selectedApiProfileId || "").trim();
    const vNow = new Date().toISOString();

    if (!vProfileId) {
        const objStatus: RollingFuturesLtConnectionStatus = {
            ...objProfile.connectionStatus,
            state: "not_selected",
            message: "Select a Shark Exchange API profile to connect.",
            lastCheckedAt: vNow
        };
        const objSaved = await saveRollingFuturesLtProfile({
            ...objProfile,
            selectedApiProfileId: "",
            connectionStatus: objStatus
        });
        return { profile: objSaved, walletSummary: null };
    }

    const objApiProfile = await getDeltaApiProfile(vUserId, vProfileId);
    if (!objApiProfile || String(objApiProfile.exchange || "").trim().toLowerCase() !== "shark-exchange") {
        const objStatus: RollingFuturesLtConnectionStatus = {
            ...objProfile.connectionStatus,
            state: "warning",
            message: "Selected profile is not a Shark Exchange profile. FVG Live only supports Shark Exchange API keys.",
            lastCheckedAt: vNow,
            consecutiveFailures: Number(objProfile.connectionStatus?.consecutiveFailures || 0) + 1
        };
        const objSaved = await saveRollingFuturesLtProfile({
            ...objProfile,
            selectedApiProfileId: "",
            uiState: { ...objProfile.uiState, liveOrdersArmed: false },
            connectionStatus: objStatus
        });
        return { profile: objSaved, walletSummary: null };
    }

    try {
        const objWallet = await testSharkFuturesConnection({
            apiKey: objApiProfile.apiKey,
            apiSecret: objApiProfile.apiSecret
        });
        const vOutboundIp = await getFvgLiveOutboundPublicIp();
        const vUsdtRate = await getSharkMarginAssetUsdtRate(objWallet.marginAsset);
        const vUsdtEquivalent = vUsdtRate > 0
            ? ` (~${(Number(objWallet.walletBalance) * vUsdtRate).toFixed(3)} USDT eq)`
            : "";
        const vConnectedMessage = `Connected to Shark ${objApiProfile.referenceName} · ${objWallet.marginAsset} wallet ${objWallet.walletBalance}${vUsdtEquivalent} (available ${objWallet.withdrawableBalance})`;
        const objStatus: RollingFuturesLtConnectionStatus = {
            ...objProfile.connectionStatus,
            state: "connected",
            message: vConnectedMessage,
            outboundIp: vOutboundIp,
            lastCheckedAt: vNow,
            lastSuccessAt: vNow,
            consecutiveFailures: 0
        };
        const objSaved = await saveRollingFuturesLtProfile({
            ...objProfile,
            selectedApiProfileId: vProfileId,
            connectionStatus: objStatus
        });
        return {
            profile: objSaved,
            walletSummary: {
                marginAsset: objWallet.marginAsset,
                walletBalance: objWallet.walletBalance,
                withdrawableBalance: objWallet.withdrawableBalance,
                marginBalance: objWallet.marginBalance,
                lockedBalance: objWallet.lockedBalance
            }
        };
    }
    catch (objError) {
        const objFailure = classifyFvgLiveSharkFailure(objError);
        const vOutboundIp = objFailure.state === "auth_failed" ? await getFvgLiveOutboundPublicIp() : objProfile.connectionStatus?.outboundIp || "";
        const objStatus: RollingFuturesLtConnectionStatus = {
            ...objProfile.connectionStatus,
            state: objFailure.state,
            message: objFailure.message,
            outboundIp: vOutboundIp,
            lastCheckedAt: vNow,
            consecutiveFailures: Number(objProfile.connectionStatus?.consecutiveFailures || 0) + 1
        };
        const objSaved = await saveRollingFuturesLtProfile({
            ...objProfile,
            selectedApiProfileId: vProfileId,
            connectionStatus: objStatus
        });
        return { profile: objSaved, walletSummary: null };
    }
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

function toQuotePayload(pQuote: FvgLiveQuoteSnapshot | SharkFuturesQuote | null): Record<string, unknown> | null {
    if (!pQuote) {
        return null;
    }
    return {
        symbol: FVG_LIVE_SYMBOL,
        bestBid: pQuote.bestBid,
        bestAsk: pQuote.bestAsk,
        midPrice: pQuote.midPrice,
        lastPrice: pQuote.lastPrice
    };
}

function buildFvgLivePayload(
    pState: FvgLiveState,
    pQuote?: FvgLiveQuoteSnapshot | SharkFuturesQuote | null,
    pTradeNote?: string
): Record<string, unknown> {
    const vLabel = getFvgTimeframeLabel(pState.timeframe);
    const objBullish = toDisplayRange(pState.snapshot?.bullish || null);
    const objBearish = toDisplayRange(pState.snapshot?.bearish || null);
    const objSwingHigh = toDisplaySwing(pState.swingSnapshot?.swingHigh || null);
    const objSwingLow = toDisplaySwing(pState.swingSnapshot?.swingLow || null);
    const objQuote = pQuote !== undefined ? pQuote : pState.lastQuote;
    const vTradeNote = pTradeNote !== undefined ? String(pTradeNote).trim() : pState.tradeNote;
    const objTrade = normalizeFvgLiveTradeState(pState.tradeState);
    const vConnectionState = pState.profile.connectionStatus?.state || "not_selected";
    const bConnected = vConnectionState === "connected" && Boolean(String(pState.profile.selectedApiProfileId || "").trim());
    const arrMessages: string[] = [];

    if (!pState.autoTraderEnabled) {
        arrMessages.push("Auto Trader OFF — FVG calculation and live order cycles paused.");
    }
    if (pState.liveOrdersArmed) {
        arrMessages.push(bConnected
            ? `Live Orders Armed is ON — Shark ${FVG_LIVE_SYMBOL} strategy orders enabled (${FVG_LIVE_LEVERAGE}x ${FVG_LIVE_MARGIN_MODE}, ${FVG_LIVE_MARGIN_ASSET} margin wallet, ${pState.bufferPoints} pts Stop-Limit Buffer, no unfilled-order timeout).`
            : "Live Orders Armed is ON but Shark is not connected — no strategy orders are placed until a connected Shark profile is selected.");
    }
    else {
        arrMessages.push("Live Orders Armed is OFF — signal scans only; no live strategy orders are placed.");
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

    if (objTrade.pendingOrder) {
        arrMessages.push(`Pending Live ${objTrade.pendingOrder.side} LIMIT @ ${formatMoney(objTrade.pendingOrder.limitPrice)} · Qty ${objTrade.pendingOrder.qtyLots} lots (${objTrade.pendingOrder.quantityBtc} BTC) · Attached SL ${objTrade.pendingOrder.slTrigger} / TP ${objTrade.pendingOrder.tpTrigger} (${objTrade.pendingOrder.tpBasis}) · refId ${objTrade.pendingOrder.refId}. Stays open until filled or cancelled by strategy rules.`);
    }
    if (objTrade.openPosition) {
        arrMessages.push(`Open Live ${objTrade.openPosition.side} ${objTrade.openPosition.quantityBtc} BTC @ ${formatMoney(objTrade.openPosition.entryPrice)} · Attached SL ${objTrade.openPosition.slTrigger} / TP ${objTrade.openPosition.tpTrigger} · Position ID ${objTrade.openPosition.positionId}.`);
    }
    if (vTradeNote) {
        arrMessages.push(vTradeNote);
    }
    if (objTrade.lastError) {
        arrMessages.push(`Live order warning: ${objTrade.lastError}`);
    }

    arrMessages.push(`Live rules on Shark ${FVG_LIVE_SYMBOL}: TP ${pState.tpMultiple}X FVG box height · SL at FVG Low (BUY) / FVG High (SELL), capped at Max SL ${pState.maxSlPercent}% (≈ ${pState.maxSlPoints} pts at current futures price) from entry · Stop-Limit Buffer ${pState.bufferPoints} pts · Start Qty ${pState.startQty} lots (1 lot = ${FVG_LIVE_LOT_SIZE_BTC} BTC; Shark min notional ~115 USDT) · FVG Min ${pState.minFvgPoints} / Max ${pState.maxFvgPoints} pts · Trade Side ${pState.tradeSideMode === "opposite" ? "Opp Side" : "Same Side"} · Direction ${getFvgDirectionModeLabel(pState.directionMode)} · Multi Type ${pState.multiType === "flat" ? "Flat" : pState.multiType === "martingale" ? "Martingale" : pState.multiType === "martingale_2step" ? `Martingale - 2 Step (loss streak ${pState.lossStreak}, doubles on even streak)` : "Step"} · Next Qty ${pState.nextQty} · Loss Amount ${formatMoney(pState.lossAmount)} USDT · Recovery ${pState.recoveryMultiplier}X · Pending LIMITs have no expiry.`);

    const vStatusText = !pState.autoTraderEnabled
        ? "Paused — Auto Trader OFF"
        : (pState.liveOrdersArmed
            ? (bConnected ? "Live · Orders Armed" : "Live · Orders Blocked (Not Connected)")
            : "Live · Signals Only");

    return {
        exchange: "Shark Exchange",
        symbol: FVG_LIVE_SYMBOL,
        marginAsset: FVG_LIVE_MARGIN_ASSET,
        leverage: FVG_LIVE_LEVERAGE,
        marginMode: FVG_LIVE_MARGIN_MODE,
        stopLimitBufferPoints: pState.bufferPoints,
        unfilledOrderTimeout: "none",
        timeframe: pState.timeframe,
        timeframeLabel: vLabel,
        autoTraderEnabled: pState.autoTraderEnabled,
        liveOrdersArmed: pState.liveOrdersArmed,
        selectedApiProfileId: String(pState.profile.selectedApiProfileId || "").trim(),
        connectionState: vConnectionState,
        connectionMessage: pState.profile.connectionStatus?.message || "",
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
        paperTradeLossStreak: pState.lossStreak,
        maxSlHint: (() => {
            const objQuotePayload = toQuotePayload(objQuote);
            const vPrice = Number(objQuotePayload?.lastPrice || objQuotePayload?.midPrice) || gFvgLiveMaxSlReferencePrice;
            return formatFvgMaxSlHint(pState.maxSlPercent, vPrice);
        })(),
        maxSlPriceRef: gFvgLiveMaxSlReferencePrice,
        bullish: objBullish,
        bearish: objBearish,
        swingHigh: objSwingHigh,
        swingLow: objSwingLow,
        quote: toQuotePayload(objQuote),
        tradeState: objTrade,
        tradeNote: vTradeNote,
        messages: arrMessages,
        statusText: vStatusText,
        scannedAt: pState.snapshot?.scannedAt || 0,
        recentCandleCount: pState.recentCandles.length
    };
}

function buildRangeLogPayload(pRange: FvgRange, pCurrentPrice: number, pQuote: FvgLiveQuoteSnapshot | null, pTimeframe: FvgTimeframe): Record<string, unknown> {
    return {
        symbol: FVG_LIVE_SYMBOL,
        exchange: "shark-exchange",
        timeframe: pTimeframe,
        direction: pRange.direction,
        lower: pRange.lower,
        upper: pRange.upper,
        rangeText: getRangeText(pRange),
        gapSize: pRange.gapSize,
        gapPercent: getGapPercent(pRange, pCurrentPrice),
        currentPrice: pCurrentPrice,
        bestBid: pQuote?.bestBid || 0,
        bestAsk: pQuote?.bestAsk || 0,
        candleTime: pRange.candleTime,
        datetime: formatIstDateTime(pRange.candleTime)
    };
}

async function saveFvgLiveLogEvents(
    pState: FvgLiveState,
    pDetection: FvgDetectionResult,
    pQuote: FvgLiveQuoteSnapshot | null
): Promise<void> {
    const arrRanges: FvgRange[] = [];
    if (pDetection.bullish) { arrRanges.push(pDetection.bullish); }
    if (pDetection.bearish) { arrRanges.push(pDetection.bearish); }
    const vCurrentPrice = pQuote ? (pQuote.midPrice || pQuote.lastPrice) : 0;
    const bHasPrice = vCurrentPrice > 0;

    for (const objRange of arrRanges) {
        const objPrevious = objRange.direction === "bullish" ? pState.snapshot?.bullish : pState.snapshot?.bearish;
        if (objPrevious && getFvgRangeKey(objPrevious) === getFvgRangeKey(objRange)) {
            continue;
        }

        await saveRollingOptionsEvent({
            userId: pState.userId,
            strategyCode: FVG_LIVE_STRATEGY_CODE,
            eventType: "fvg_detected",
            severity: objRange.direction === "bullish" ? "success" : "warning",
            title: `${getDirectionLabel(objRange.direction)} FVG`,
            message: `Range: ${getRangeText(objRange)} · Gap: ${formatMoney(objRange.gapSize)} · Gap % of current price: ${formatPercent(getGapPercent(objRange, vCurrentPrice), bHasPrice)} · Shark ${FVG_LIVE_SYMBOL} mid: ${bHasPrice ? formatMoney(vCurrentPrice) : "--"} · Candle: ${formatIstDateTime(objRange.candleTime)}.`,
            payload: buildRangeLogPayload(objRange, vCurrentPrice, pQuote, pState.timeframe)
        });
    }
}

async function saveFvgLiveCrossoverEvent(
    pState: FvgLiveState,
    pCrossover: FvgCrossover,
    pQuote: FvgLiveQuoteSnapshot | null
): Promise<void> {
    const vCurrentPrice = pQuote ? (pQuote.midPrice || pQuote.lastPrice) : 0;
    const bHasPrice = vCurrentPrice > 0;
    const vLatestPct = getGapPercent(pCrossover.latest, vCurrentPrice);
    const vPreviousPct = getGapPercent(pCrossover.previous, vCurrentPrice);
    const vOverlapPct = bHasPrice ? (pCrossover.overlapSize / vCurrentPrice) * 100 : 0;
    const objOverlap: FvgRange = {
        lower: pCrossover.overlapLower,
        upper: pCrossover.overlapUpper,
        gapSize: pCrossover.overlapSize,
        candleTime: pCrossover.latest.candleTime,
        direction: pCrossover.latest.direction
    };

    await saveRollingOptionsEvent({
        userId: pState.userId,
        strategyCode: FVG_LIVE_CROSSOVER_STRATEGY_CODE,
        eventType: "fvg_crossover",
        severity: "info",
        title: "FVG Crossover",
        message: `Crossover detected at ${formatIstDateTime(pCrossover.latest.candleTime)}. ${getDirectionLabel(pCrossover.latest.direction)} FVG ${getRangeText(pCrossover.latest)} overlapped previous ${getDirectionLabel(pCrossover.previous.direction)} FVG ${getRangeText(pCrossover.previous)}. Overlap: ${getRangeText(objOverlap)} (${formatMoney(pCrossover.overlapSize)} pts). Gap % of current price ${bHasPrice ? formatMoney(vCurrentPrice) : "--"}: latest ${formatPercent(vLatestPct, bHasPrice)}, previous ${formatPercent(vPreviousPct, bHasPrice)}, overlap ${formatPercent(vOverlapPct, bHasPrice)}.`,
        payload: {
            symbol: FVG_LIVE_SYMBOL,
            exchange: "shark-exchange",
            timeframe: pState.timeframe,
            latest: buildRangeLogPayload(pCrossover.latest, vCurrentPrice, pQuote, pState.timeframe),
            previous: buildRangeLogPayload(pCrossover.previous, vCurrentPrice, pQuote, pState.timeframe),
            overlapLower: pCrossover.overlapLower,
            overlapUpper: pCrossover.overlapUpper,
            overlapSize: pCrossover.overlapSize,
            overlapRangeText: getRangeText(objOverlap),
            overlapPercent: vOverlapPct,
            currentPrice: vCurrentPrice,
            candleTime: pCrossover.latest.candleTime
        }
    });
}

async function buildSettingsData(pState: FvgLiveState, pWalletSummary?: FvgLiveWalletSummaryView | null): Promise<Record<string, unknown>> {
    const arrSharkProfiles = await listSharkApiProfileOptions(pState.userId);
    return {
        autoTraderEnabled: pState.autoTraderEnabled,
        liveOrdersArmed: pState.liveOrdersArmed,
        stopLimitBufferPoints: pState.bufferPoints,
        leverage: FVG_LIVE_LEVERAGE,
        marginMode: FVG_LIVE_MARGIN_MODE,
        unfilledOrderTimeout: "none",
        selectedApiProfileId: String(pState.profile.selectedApiProfileId || "").trim(),
        connectionStatus: pState.profile.connectionStatus,
        sharkApiProfiles: arrSharkProfiles,
        ...(pWalletSummary !== undefined ? { walletSummary: pWalletSummary } : {}),
        timeframe: pState.timeframe,
        timeframeOptions: FVG_TIMEFRAME_OPTIONS,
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
        paperTradeLossStreak: pState.lossStreak
    };
}

export async function getFvgLivePageState(pReq: Request): Promise<{
    autoTraderEnabled: boolean;
    liveOrdersArmed: boolean;
    timeframe: FvgTimeframe;
    sharkApiProfiles: FvgLiveSharkProfileOption[];
    payload: Record<string, unknown>;
}> {
    const objState = await readFvgLiveState(pReq);
    const arrSharkProfiles = await listSharkApiProfileOptions(objState.userId);
    return {
        autoTraderEnabled: objState.autoTraderEnabled,
        liveOrdersArmed: objState.liveOrdersArmed,
        timeframe: objState.timeframe,
        sharkApiProfiles: arrSharkProfiles,
        payload: {
            ...buildFvgLivePayload(objState),
            sharkApiProfiles: arrSharkProfiles
        }
    };
}

export async function getFvgLiveSettings(pReq: Request, pRes: Response): Promise<void> {
    try {
        const objState = await readFvgLiveState(pReq);
        pRes.json({
            status: "success",
            data: {
                ...(await buildSettingsData(objState)),
                snapshot: objState.snapshot,
                swingSnapshot: objState.swingSnapshot,
                payload: buildFvgLivePayload(objState)
            }
        });
    }
    catch (objError) {
        pRes.status(500).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to load FVG Live settings.")
        });
    }
}

export async function saveFvgLiveSettings(pReq: Request, pRes: Response): Promise<void> {
    const vUserId = getAccountId(pReq);
    if (!vUserId) {
        pRes.status(401).json({ status: "warning", message: "Please sign in to continue." });
        return;
    }

    try {
        const objData = await withFvgLiveUserLock(vUserId, async () => {
            const objState = await readFvgLiveStateByUserId(vUserId);
            const bEnabled = parseBooleanFlag(pReq.body?.autoTraderEnabled, objState.autoTraderEnabled);

            const vTimeframeRaw = pReq.body?.timeframe;
            const vTimeframe = vTimeframeRaw === undefined || vTimeframeRaw === null || String(vTimeframeRaw).trim() === ""
                ? objState.timeframe
                : normalizeFvgTimeframe(vTimeframeRaw);
            const bTimeframeChanged = vTimeframe !== objState.timeframe;

            const vTpRaw = pReq.body?.paperTradeTpMultiple;
            const vTpMultiple = vTpRaw === undefined || vTpRaw === null || String(vTpRaw).trim() === ""
                ? objState.tpMultiple
                : normalizeFvgTpMultiple(vTpRaw);
            const vStartQtyRaw = pReq.body?.startQty !== undefined ? pReq.body.startQty : pReq.body?.paperTradeStartQty;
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

            const objFreshProfile = await loadRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE) || objState.profile;
            const objFreshUiState = (objFreshProfile.uiState && typeof objFreshProfile.uiState === "object" ? objFreshProfile.uiState : {}) as Record<string, unknown>;
            const vNextQtyRaw = pReq.body?.paperTradeNextQty;
            const vNextQty = vMultiType === "flat"
                ? vStartQty
                : vNextQtyRaw === undefined || vNextQtyRaw === null || String(vNextQtyRaw).trim() === ""
                    ? normalizeFvgNextQty(objFreshUiState.paperTradeNextQty, vStartQty)
                    : normalizeFvgNextQty(vNextQtyRaw, vStartQty);
            const vLossAmountRaw = pReq.body?.paperTradeLossAmount;
            const vLossAmount = vLossAmountRaw === undefined || vLossAmountRaw === null || String(vLossAmountRaw).trim() === ""
                ? normalizeFvgLossAmount(objFreshUiState.paperTradeLossAmount)
                : normalizeFvgLossAmount(vLossAmountRaw);
            const vRecoveryMultiplierRaw = pReq.body?.paperTradeRecoveryMultiplier;
            const vRecoveryMultiplier = vRecoveryMultiplierRaw === undefined || vRecoveryMultiplierRaw === null || String(vRecoveryMultiplierRaw).trim() === ""
                ? normalizeFvgRecoveryMultiplier(objFreshUiState.paperTradeRecoveryMultiplier)
                : normalizeFvgRecoveryMultiplier(vRecoveryMultiplierRaw);
            const vMaxSlPercentRaw = pReq.body?.paperTradeMaxSlPercent;
            const vHasPercentRaw = vMaxSlPercentRaw !== undefined && vMaxSlPercentRaw !== null && String(vMaxSlPercentRaw).trim() !== "";
            const vMaxSlPercent = vHasPercentRaw
                ? normalizeFvgMaxSlPercent(vMaxSlPercentRaw)
                : (objFreshUiState.paperTradeMaxSlPercent !== undefined
                    ? normalizeFvgMaxSlPercent(objFreshUiState.paperTradeMaxSlPercent)
                    : objState.maxSlPercent);
            const vMaxSlPrice = await getFvgLiveMaxSlReferencePrice();
            const vMaxSlPointsRaw = pReq.body?.paperTradeMaxSlPoints;
            const vMaxSlPoints = vMaxSlPrice > 0
                ? calculateFvgMaxSlPoints(vMaxSlPercent, vMaxSlPrice)
                : (vMaxSlPointsRaw === undefined || vMaxSlPointsRaw === null || String(vMaxSlPointsRaw).trim() === ""
                    ? normalizeFvgMaxSlPoints(objFreshUiState.paperTradeMaxSlPoints)
                    : normalizeFvgMaxSlPoints(vMaxSlPointsRaw));
            const vBufferRaw = pReq.body?.stopLimitBufferPoints !== undefined
                ? pReq.body.stopLimitBufferPoints
                : pReq.body?.bufferPoints;
            const vBufferPoints = vBufferRaw === undefined || vBufferRaw === null || String(vBufferRaw).trim() === ""
                ? normalizeFvgLiveBufferPoints(objFreshUiState.stopLimitBufferPoints)
                : normalizeFvgLiveBufferPoints(vBufferRaw);
            const bNextQtyManuallyEdited = vNextQtyRaw !== undefined && vNextQtyRaw !== null && String(vNextQtyRaw).trim() !== ""
                && normalizeFvgNextQty(vNextQtyRaw, vStartQty) !== normalizeFvgNextQty(objFreshUiState.paperTradeNextQty, vStartQty);
            const vLossStreakRaw = pReq.body?.paperTradeLossStreak;
            const vHasLossStreakRaw = vLossStreakRaw !== undefined && vLossStreakRaw !== null && String(vLossStreakRaw).trim() !== "";
            const vLossStreak = (vMultiType !== "martingale_2step" || vMultiType !== objState.multiType || bNextQtyManuallyEdited)
                ? 0
                : (vHasLossStreakRaw
                    ? normalizeFvgLossStreak(vLossStreakRaw)
                    : normalizeFvgLossStreak(objFreshUiState.paperTradeLossStreak));

            // Shark API profile + Live Orders Armed (Shark profiles only).
            const bHasProfileField = Boolean(pReq.body) && Object.prototype.hasOwnProperty.call(pReq.body, "selectedApiProfileId");
            const vCurrentProfileId = String(objFreshProfile.selectedApiProfileId || "").trim();
            const vSelectedProfileId = bHasProfileField
                ? String(pReq.body.selectedApiProfileId || "").trim()
                : vCurrentProfileId;
            const bProfileChanged = vSelectedProfileId !== vCurrentProfileId;

            if (vSelectedProfileId && (bHasProfileField || pReq.body?.liveOrdersArmed !== undefined)) {
                await assertSharkProfileForUser(vUserId, vSelectedProfileId);
            }

            // Switching or clearing the profile always disarms Live Orders Armed.
            let bLiveOrdersArmed = bProfileChanged
                ? false
                : parseBooleanFlag(pReq.body?.liveOrdersArmed, objState.liveOrdersArmed);
            if (bLiveOrdersArmed && !vSelectedProfileId) {
                bLiveOrdersArmed = false;
                throw new FvgLiveValidationError("Select a Shark Exchange API profile before turning Live Orders Armed ON.");
            }

            const vNowIso = new Date().toISOString();
            let objNextConnectionStatus: RollingFuturesLtConnectionStatus = objFreshProfile.connectionStatus;
            if (bProfileChanged) {
                objNextConnectionStatus = vSelectedProfileId
                    ? {
                        ...objFreshProfile.connectionStatus,
                        state: "checking",
                        message: "Checking Shark futures connection...",
                        lastCheckedAt: vNowIso
                    }
                    : {
                        ...objFreshProfile.connectionStatus,
                        state: "not_selected",
                        message: "Select a Shark Exchange API profile to connect.",
                        lastCheckedAt: vNowIso,
                        consecutiveFailures: 0
                    };
            }

            const objUiState: Record<string, unknown> = {
                ...objFreshUiState,
                autoTraderEnabled: bEnabled,
                liveOrdersArmed: bLiveOrdersArmed,
                stopLimitBufferPoints: vBufferPoints,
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
                paperTradeLossStreak: vLossStreak
            };
            if (bTimeframeChanged) {
                delete objUiState.lastFvgSnapshot;
                delete objUiState.lastSwingSnapshot;
                delete objUiState.recentCandles;
                delete objUiState.lastLoggedCrossoverKey;
            }

            await saveRollingFuturesLtProfile({
                ...objFreshProfile,
                selectedApiProfileId: vSelectedProfileId,
                connectionStatus: objNextConnectionStatus,
                uiState: objUiState
            });

            let objWalletSummary: FvgLiveWalletSummaryView | null = null;
            if (bProfileChanged && vSelectedProfileId) {
                // Selecting a new profile immediately runs a read-only wallet check.
                const objChecked = await performFvgLiveSharkConnectionCheck(vUserId, vSelectedProfileId);
                objWalletSummary = objChecked.walletSummary;
            }

            const objNextState = await readFvgLiveStateByUserId(vUserId);
            return {
                ...(await buildSettingsData(objNextState, objWalletSummary)),
                timeframeChanged: bTimeframeChanged,
                payload: buildFvgLivePayload(objNextState)
            };
        });

        pRes.json({
            status: "success",
            data: objData
        });
    }
    catch (objError) {
        const bValidation = objError instanceof FvgLiveValidationError;
        pRes.status(bValidation ? 400 : 500).json({
            status: bValidation ? "warning" : "danger",
            message: getErrorMessage(objError, "Unable to save FVG Live settings.")
        });
    }
}

export async function testFvgLiveConnection(pReq: Request, pRes: Response): Promise<void> {
    const vUserId = getAccountId(pReq);
    if (!vUserId) {
        pRes.status(401).json({ status: "warning", message: "Please sign in to continue." });
        return;
    }

    try {
        const objResult = await withFvgLiveUserLock(vUserId, async () => {
            const objFreshProfile = await loadRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE)
                || getDefaultRollingFuturesLtProfile(vUserId, FVG_LIVE_STRATEGY_CODE);
            const bHasProfileInBody = Boolean(pReq.body) && Object.prototype.hasOwnProperty.call(pReq.body, "profileId");
            const vRequestedProfileId = bHasProfileInBody
                ? String(pReq.body.profileId || "").trim()
                : String(objFreshProfile.selectedApiProfileId || "").trim();
            const vCurrentProfileId = String(objFreshProfile.selectedApiProfileId || "").trim();

            if (vRequestedProfileId) {
                await assertSharkProfileForUser(vUserId, vRequestedProfileId);
            }

            if (vRequestedProfileId !== vCurrentProfileId) {
                await saveRollingFuturesLtProfile({
                    ...objFreshProfile,
                    selectedApiProfileId: vRequestedProfileId,
                    uiState: { ...(objFreshProfile.uiState || {}), liveOrdersArmed: false }
                });
            }

            const objChecked = await performFvgLiveSharkConnectionCheck(vUserId, vRequestedProfileId);
            const objNextState = await readFvgLiveStateByUserId(vUserId);
            return {
                bConnected: objChecked.profile.connectionStatus.state === "connected",
                message: objChecked.profile.connectionStatus.message,
                walletSummary: objChecked.walletSummary,
                data: {
                    ...(await buildSettingsData(objNextState, objChecked.walletSummary)),
                    payload: buildFvgLivePayload(objNextState)
                }
            };
        });

        pRes.json({
            status: objResult.bConnected ? "success" : "warning",
            message: objResult.message,
            data: objResult.data
        });
    }
    catch (objError) {
        const bValidation = objError instanceof FvgLiveValidationError;
        pRes.status(bValidation ? 400 : 500).json({
            status: bValidation ? "warning" : "danger",
            message: getErrorMessage(objError, "Unable to test Shark futures connection.")
        });
    }
}

interface FvgLiveSyncResult {
    tradeState: FvgLiveTradeState;
    lossAmount: number;
    nextQty: number;
    lossStreak: number;
    note: string;
    client: SharkFuturesClient | null;
    filters: SharkContractFilters | null;
}

function toFvgLiveStrategyConfig(
    pState: FvgLiveState,
    pOverrides?: { lossAmount?: number; nextQty?: number; maxSlPoints?: number; maxSlPercent?: number; maxSlPriceRef?: number; lossStreak?: number }
): FvgLiveStrategyConfig {
    return {
        userId: pState.userId,
        profileId: String(pState.profile.selectedApiProfileId || "").trim(),
        symbol: FVG_LIVE_SYMBOL,
        marginAsset: FVG_LIVE_MARGIN_ASSET,
        bufferPoints: pState.bufferPoints,
        tpMultiple: pState.tpMultiple,
        startQty: pState.startQty,
        nextQty: pOverrides?.nextQty !== undefined ? pOverrides.nextQty : pState.nextQty,
        lossAmount: pOverrides?.lossAmount !== undefined ? pOverrides.lossAmount : pState.lossAmount,
        recoveryMultiplier: pState.recoveryMultiplier,
        maxSlPoints: pOverrides?.maxSlPoints !== undefined ? pOverrides.maxSlPoints : pState.maxSlPoints,
        maxSlPercent: pOverrides?.maxSlPercent !== undefined ? pOverrides.maxSlPercent : pState.maxSlPercent,
        maxSlPriceRef: pOverrides?.maxSlPriceRef !== undefined ? pOverrides.maxSlPriceRef : gFvgLiveMaxSlReferencePrice,
        lossStreak: pOverrides?.lossStreak !== undefined ? pOverrides.lossStreak : pState.lossStreak,
        multiType: pState.multiType
    };
}

function isFvgLiveExecutionReady(pState: FvgLiveState): boolean {
    return pState.liveOrdersArmed
        && Boolean(String(pState.profile.selectedApiProfileId || "").trim())
        && pState.profile.connectionStatus?.state === "connected";
}

async function saveFvgLiveTradeEvents(pState: FvgLiveState, arrEvents: FvgLiveTradeEvent[]): Promise<void> {
    for (const objEvent of arrEvents) {
        await saveRollingOptionsEvent({
            userId: pState.userId,
            strategyCode: FVG_LIVE_STRATEGY_CODE,
            eventType: FVG_LIVE_TRADE_EVENT_TYPE,
            severity: objEvent.severity === "danger" ? "error" : objEvent.severity,
            title: objEvent.title,
            message: objEvent.message,
            payload: objEvent.payload
        });
    }
}

async function persistFvgLiveTradeUpdates(pArgs: {
    userId: string;
    tradeState: FvgLiveTradeState;
    lossAmount: number;
    nextQty: number;
    lossStreak: number;
    note?: string;
    connectionStatus?: RollingFuturesLtConnectionStatus;
}): Promise<void> {
    const objFresh = await loadRollingFuturesLtProfile(pArgs.userId, FVG_LIVE_STRATEGY_CODE)
        || getDefaultRollingFuturesLtProfile(pArgs.userId, FVG_LIVE_STRATEGY_CODE);
    const objUiState = (objFresh.uiState && typeof objFresh.uiState === "object" ? objFresh.uiState : {}) as Record<string, unknown>;
    await saveRollingFuturesLtProfile({
        ...objFresh,
        ...(pArgs.connectionStatus ? { connectionStatus: pArgs.connectionStatus } : {}),
        uiState: {
            ...objUiState,
            liveTradeState: pArgs.tradeState,
            paperTradeLossAmount: pArgs.lossAmount,
            paperTradeNextQty: pArgs.nextQty,
            paperTradeLossStreak: normalizeFvgLossStreak(pArgs.lossStreak),
            ...(pArgs.note !== undefined ? { paperTradeNote: pArgs.note } : {})
        }
    });
}

// Reconciles Shark state, syncs dynamic attached TP/SL triggers, and cancels only
// our own pending entry order when blocked by the open-position gate or direction
// mode. Caller must hold withFvgLiveUserLock().
async function syncFvgLiveOrdersUnlocked(pState: FvgLiveState): Promise<FvgLiveSyncResult> {
    let objTrade = normalizeFvgLiveTradeState(pState.tradeState);
    const objBase: FvgLiveSyncResult = {
        tradeState: objTrade,
        lossAmount: pState.lossAmount,
        nextQty: pState.nextQty,
        lossStreak: pState.lossStreak,
        note: "",
        client: null,
        filters: null
    };
    if (!pState.autoTraderEnabled || !isFvgLiveExecutionReady(pState)) {
        return objBase;
    }

    let objClient: SharkFuturesClient;
    let objFilters: SharkContractFilters;
    try {
        const objCreated = await createFvgLiveSharkClient(pState.userId, String(pState.profile.selectedApiProfileId || "").trim());
        objClient = objCreated.client;
        objFilters = objCreated.filters;
    }
    catch (objError) {
        objTrade.lastError = getErrorMessage(objError, "Unable to initialize Shark client.");
        return { ...objBase, tradeState: objTrade, note: objTrade.lastError };
    }

    const arrNotes: string[] = [];
    try {
        const objConfig = toFvgLiveStrategyConfig(pState);
        const objReconciled = await reconcileFvgLiveExchangeState({
            client: objClient,
            config: objConfig,
            tradeState: objTrade,
            lossAmount: pState.lossAmount,
            nextQty: pState.nextQty,
            lossStreak: pState.lossStreak
        });
        objTrade = objReconciled.tradeState;
        let vLossAmount = objReconciled.lossAmount;
        let vNextQty = objReconciled.nextQty;
        let vLossStreak = objReconciled.lossStreak;
        arrNotes.push(...objReconciled.notes);
        await saveFvgLiveTradeEvents(pState, objReconciled.events);

        // Single-position gate + direction-mode change: cancel only our exact
        // pending entry order via its clientOrderId (never bulk cancel).
        if (objTrade.pendingOrder) {
            const bOpenGate = Boolean(objTrade.openPosition);
            const bDirectionBlocked = !isFvgTradeSideAllowed(pState.directionMode, objTrade.pendingOrder.side);
            if (bOpenGate || bDirectionBlocked) {
                const objCancel = await cancelFvgLivePendingOrder({ client: objClient, pending: objTrade.pendingOrder });
                if (objCancel.canceled) {
                    arrNotes.push(`Cancelled live pending ${objTrade.pendingOrder.side} LIMIT ${objTrade.pendingOrder.clientOrderId} (${bOpenGate ? "open position gate" : `Direction is ${getFvgDirectionModeLabel(pState.directionMode)}`}).`);
                    objTrade.pendingOrder = null;
                }
                else {
                    objTrade.lastError = `Could not cancel live pending order ${objTrade.pendingOrder.clientOrderId}: ${objCancel.error}`;
                    arrNotes.push(objTrade.lastError);
                }
            }
        }

        // Re-resolve SL (Max SL cap) and TP (recovery vs multiple) on every poll
        // and edit only our exact attached STOP_MARKET clientOrderIds when needed.
        if (objTrade.openPosition && objTrade.closePendingSinceMs) {
            arrNotes.push(`Awaiting Shark trade-history settlement for position ${objTrade.openPosition.positionId}; protective trigger edits paused.`);
        }
        else if (objTrade.openPosition) {
            const objPos = objTrade.openPosition;
            const vMakerFeeRate = objFilters.makerFeeRate > 0 ? objFilters.makerFeeRate : 0.0002;
            const vTakerFeeRate = objFilters.takerFeeRate > 0 ? objFilters.takerFeeRate : 0.0006;
            const vTick = objFilters.tickSize > 0 ? objFilters.tickSize : 0.1;
            const vEntryFeeUsdt = Number((objPos.quantityBtc * objPos.entryPrice * vMakerFeeRate).toFixed(4));
            const vFvgSl = objPos.fvgSlPrice || objPos.slPrice;
            const vFrozenMaxSlPoints = objPos.maxSlPoints > 0 ? objPos.maxSlPoints : pState.maxSlPoints;
            const vEffectiveSl = resolveFvgLiveEffectiveSl(objPos.side, objPos.entryPrice, vFvgSl, vFrozenMaxSlPoints);
            const vStandardTp = objPos.standardTpPrice || objPos.tpPrice;
            const objTp = resolveFvgLiveEffectiveTp({
                side: objPos.side,
                entryPrice: objPos.entryPrice,
                quantityBtc: objPos.quantityBtc,
                entryFeeUsdt: vEntryFeeUsdt,
                lossAmount: vLossAmount,
                recoveryMultiplier: pState.recoveryMultiplier,
                standardTpPrice: vStandardTp,
                exitFeeRate: vTakerFeeRate
            });
            const objTriggers = buildFvgLiveProtectiveTriggers({
                side: objPos.side,
                limitPrice: objPos.entryPrice,
                slPrice: vEffectiveSl,
                tpPrice: objTp.tpPrice,
                bufferPoints: pState.bufferPoints,
                tickSize: vTick
            });
            objPos.slPrice = Number(vEffectiveSl.toFixed(4));
            objPos.fvgSlPrice = Number(vFvgSl.toFixed(4));
            objPos.standardTpPrice = Number(vStandardTp.toFixed(4));
            objPos.tpPrice = Number(objTp.tpPrice.toFixed(4));
            objPos.tpBasis = objTp.basis;
            arrNotes.push(...await syncFvgLiveProtectiveTriggers({
                client: objClient,
                tickSize: vTick,
                position: objPos,
                slTrigger: objTriggers.slTrigger,
                tpTrigger: objTriggers.tpTrigger
            }));
        }

        const vNote = arrNotes.join(" ");
        await persistFvgLiveTradeUpdates({
            userId: pState.userId,
            tradeState: objTrade,
            lossAmount: vLossAmount,
            nextQty: vNextQty,
            lossStreak: vLossStreak,
            note: vNote
        });
        return {
            tradeState: objTrade,
            lossAmount: vLossAmount,
            nextQty: vNextQty,
            lossStreak: vLossStreak,
            note: vNote,
            client: objClient,
            filters: objFilters
        };
    }
    catch (objError) {
        const vMessage = getErrorMessage(objError, "Shark live order sync failed.");
        objTrade.lastError = vMessage;
        const objFailure = classifyFvgLiveSharkFailure(objError);
        const objFresh = await loadRollingFuturesLtProfile(pState.userId, FVG_LIVE_STRATEGY_CODE) || pState.profile;
        const objStatus: RollingFuturesLtConnectionStatus = {
            ...(objFresh.connectionStatus || {}),
            state: objFailure.state,
            message: objFailure.message,
            lastCheckedAt: new Date().toISOString(),
            consecutiveFailures: Number(objFresh.connectionStatus?.consecutiveFailures || 0) + 1
        };
        await persistFvgLiveTradeUpdates({
            userId: pState.userId,
            tradeState: objTrade,
            lossAmount: pState.lossAmount,
            nextQty: pState.nextQty,
            lossStreak: pState.lossStreak,
            note: vMessage,
            connectionStatus: objStatus
        });
        return { ...objBase, tradeState: objTrade, lossStreak: pState.lossStreak, note: vMessage, client: objClient, filters: objFilters };
    }
}

// Mirrors FVG Demo's new-signal entry rules on real Shark BTCUSDT LIMIT orders:
// newest qualified new FVG, Opp Side inversion, direction mode, FVG bottom/top
// entry, FVG Low/High SL (capped by Max SL), TP Multiple / recovery TP, Next Qty.
// Caller must hold withFvgLiveUserLock().
async function queueFvgLiveLimitOrderUnlocked(
    pState: FvgLiveState,
    pDetection: FvgDetectionResult,
    pQuote: FvgLiveQuoteSnapshot | null,
    pSync: FvgLiveSyncResult
): Promise<string> {
    if (!pState.autoTraderEnabled || !isFvgLiveExecutionReady(pState) || !pSync.client || !pSync.filters || !pQuote) {
        return "";
    }
    if (pSync.tradeState.openPosition || pSync.tradeState.pendingOrder) {
        return "";
    }

    const arrNewRanges: FvgRange[] = [];
    if (pDetection.bullish && getFvgRangeKey(pState.snapshot?.bullish || null) !== getFvgRangeKey(pDetection.bullish)) {
        arrNewRanges.push(pDetection.bullish);
    }
    if (pDetection.bearish && getFvgRangeKey(pState.snapshot?.bearish || null) !== getFvgRangeKey(pDetection.bearish)) {
        arrNewRanges.push(pDetection.bearish);
    }
    if (!arrNewRanges.length) {
        return "";
    }

    const arrQualified = arrNewRanges.filter((pRange) => pRange.gapSize >= pState.minFvgPoints && pRange.gapSize <= pState.maxFvgPoints);
    if (!arrQualified.length) {
        const objSkipped = arrNewRanges[0];
        const vReason = objSkipped.gapSize < pState.minFvgPoints
            ? `gap ${objSkipped.gapSize.toFixed(2)} pts is below FVG Min Points ${pState.minFvgPoints}`
            : `gap ${objSkipped.gapSize.toFixed(2)} pts exceeds FVG Max Points ${pState.maxFvgPoints}`;
        return `Skipped live ${getDirectionLabel(objSkipped.direction)} FVG trade: ${vReason}.`;
    }
    arrQualified.sort((pLeft, pRight) => pRight.candleTime - pLeft.candleTime || (pLeft.direction === "bullish" ? -1 : 1));
    const objSignal = arrQualified[0];

    const vSignalSide: FvgLiveSide = objSignal.direction === "bullish" ? "BUY" : "SELL";
    const bSideInverted = pState.tradeSideMode === "opposite";
    const vSide: FvgLiveSide = bSideInverted ? (vSignalSide === "BUY" ? "SELL" : "BUY") : vSignalSide;
    if (!isFvgTradeSideAllowed(pState.directionMode, vSide)) {
        return `Skipped live ${getDirectionLabel(objSignal.direction)} FVG trade: Direction is ${getFvgDirectionModeLabel(pState.directionMode)} (would open ${vSide}).`;
    }
    const bCrossBelow = (vSide === "BUY") !== bSideInverted;
    const vLimitLevel = bCrossBelow ? "fvg_lower" : "fvg_upper";
    const vTriggerDirection = bCrossBelow ? "cross_below" : "cross_above";
    const vLevelLabel = vLimitLevel === "fvg_lower" ? "FVG bottom" : "FVG top";
    const vLimitPrice = vLimitLevel === "fvg_lower" ? objSignal.lower : objSignal.upper;
    if (!(vLimitPrice > 0)) {
        return `Skipped live ${vSide} trade: ${vLevelLabel} limit price unavailable.`;
    }

    const vSlLabel = vSide === "BUY" ? "FVG Low" : "FVG High";
    const vFvgSlPrice = vSide === "BUY"
        ? (vLimitLevel === "fvg_upper" ? objSignal.lower : (objSignal.formationLow ?? objSignal.lower))
        : (vLimitLevel === "fvg_lower" ? objSignal.upper : (objSignal.formationHigh ?? objSignal.upper));
    if (!(vFvgSlPrice > 0)) {
        return `Skipped live ${vSide} trade: ${vSlLabel} unavailable for SL.`;
    }

    const vConfig = toFvgLiveStrategyConfig(pState, {
        lossAmount: pSync.lossAmount,
        nextQty: pSync.nextQty,
        lossStreak: pSync.lossStreak
    });
    const { plan, note: vPlanSkipNote } = buildFvgLiveTradePlan({
        config: vConfig,
        filters: pSync.filters,
        side: vSide,
        limitPrice: vLimitPrice,
        qtyLots: pSync.nextQty,
        fvgSlPrice: vFvgSlPrice,
        fvgGapSize: objSignal.gapSize
    });
    if (!plan) {
        return vPlanSkipNote;
    }

    const bAlreadyCrossed = isFvgLiveLimitCrossed({
        side: vSide,
        limitPrice: plan.limitPrice,
        triggerDirection: vTriggerDirection,
        bestBid: pQuote.bestBid,
        bestAsk: pQuote.bestAsk
    });
    const objPlaced = await placeFvgLiveEntryOrder({
        client: pSync.client,
        config: vConfig,
        plan,
        signal: {
            fvgDirection: objSignal.direction,
            fvgCandleTime: objSignal.candleTime,
            fvgGapSize: objSignal.gapSize,
            signalKey: getFvgRangeKey(objSignal)
        }
    });

    const objTrade = pSync.tradeState;
    if (!objPlaced.order) {
        const vError = objPlaced.error || "Shark rejected the live entry order.";
        objTrade.lastError = vError;
        await saveFvgLiveTradeEvents(pState, [{
            title: `Live ${vSide} Order Rejected`,
            message: `Shark ${FVG_LIVE_SYMBOL} ${vSide} LIMIT @ ${plan.limitPrice} · Qty ${plan.qtyLots} lots (${plan.quantityBtc} BTC): ${vError}`,
            severity: "warning",
            payload: {
                symbol: FVG_LIVE_SYMBOL,
                exchange: "shark-exchange",
                side: vSide,
                limitPrice: plan.limitPrice,
                qtyLots: plan.qtyLots,
                fvgDirection: objSignal.direction,
                fvgCandleTime: objSignal.candleTime,
                error: vError
            }
        }]);
        await persistFvgLiveTradeUpdates({
            userId: pState.userId,
            tradeState: objTrade,
            lossAmount: pSync.lossAmount,
            nextQty: pSync.nextQty,
            lossStreak: pSync.lossStreak,
            note: vError
        });
        return `Live ${vSide} LIMIT rejected by Shark (${plan.limitPrice}, ${plan.qtyLots} lots): ${vError}`;
    }

    objTrade.pendingOrder = objPlaced.order;
    objTrade.lastError = "";
    const vSummary = `Placed live ${vSide} LIMIT @ ${formatMoney(plan.limitPrice)} (${vLevelLabel}) · Qty ${plan.qtyLots} lots (${plan.quantityBtc} BTC) · SL ${vSlLabel} @ ${formatMoney(plan.slPrice)} (attached trigger ${plan.slTrigger}; Max SL ${pState.maxSlPercent}% ≈ ${vConfig.maxSlPoints} pts @ ${formatMoney(vConfig.maxSlPriceRef || 0)}) · TP ${plan.tpBasis === "recovery" ? "Recovery" : `${pState.tpMultiple}X box`} @ ${formatMoney(plan.tpPrice)} (attached trigger ${plan.tpTrigger}) · ${pState.bufferPoints} pts buffer · refId ${objPlaced.order.refId}${bAlreadyCrossed ? " · price already crossed, Shark may fill immediately" : " · no unfilled timeout"}.`;
    await saveFvgLiveTradeEvents(pState, [{
        title: `Live ${vSide} Limit Pending`,
        message: `${getDirectionLabel(objSignal.direction)} FVG at ${formatIstDateTime(objSignal.candleTime)} · Gap ${objSignal.gapSize.toFixed(2)} pts${bSideInverted ? " · Opp Side inverted" : ""}. ${vSummary}`,
        severity: "info",
        payload: {
            symbol: FVG_LIVE_SYMBOL,
            exchange: "shark-exchange",
            side: vSide,
            fvgDirection: objSignal.direction,
            fvgCandleTime: objSignal.candleTime,
            fvgGapSize: objSignal.gapSize,
            fvgSignalSide: vSignalSide,
            tradeSideMode: pState.tradeSideMode,
            sideInverted: bSideInverted,
            qtyLots: plan.qtyLots,
            quantityBtc: plan.quantityBtc,
            limitPrice: plan.limitPrice,
            limitLevel: vLimitLevel,
            triggerDirection: vTriggerDirection,
            bestBid: pQuote.bestBid,
            bestAsk: pQuote.bestAsk,
            slPrice: plan.slPrice,
            fvgSlPrice: vFvgSlPrice,
            maxSlPercent: pState.maxSlPercent,
            maxSlPoints: vConfig.maxSlPoints,
            maxSlPriceRef: vConfig.maxSlPriceRef || 0,
            tpPrice: plan.tpPrice,
            standardTpPrice: plan.standardTpPrice,
            tpBasis: plan.tpBasis,
            slTrigger: plan.slTrigger,
            tpTrigger: plan.tpTrigger,
            bufferPoints: pState.bufferPoints,
            tpMultiple: pState.tpMultiple,
            lossAmountAtSignal: pSync.lossAmount,
            recoveryMultiplier: pState.recoveryMultiplier,
            refId: objPlaced.order.refId,
            clientOrderId: objPlaced.order.clientOrderId
        }
    }]);
    await persistFvgLiveTradeUpdates({
        userId: pState.userId,
        tradeState: objTrade,
        lossAmount: pSync.lossAmount,
        nextQty: pSync.nextQty,
        lossStreak: pSync.lossStreak,
        note: vSummary
    });
    return vSummary;
}

async function runFvgLiveScanForUserId(pUserId: string): Promise<Record<string, unknown>> {
    return withFvgLiveUserLock(pUserId, async () => {
        const objState = await readFvgLiveStateByUserId(pUserId);
        if (!objState.autoTraderEnabled) {
            return buildFvgLivePayload(objState);
        }

        const vNowSec = Math.floor(Date.now() / 1000);
        const arrFreshCandles = await fetchSharkFuturesCandles(FVG_LIVE_SYMBOL, objState.timeframe);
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

        let objQuote: FvgLiveQuoteSnapshot | null = null;
        try {
            objQuote = await fetchSharkFuturesQuote(FVG_LIVE_SYMBOL);
            rememberFvgLiveMaxSlPrice(objQuote);
        }
        catch (_objQuoteError) {
            objQuote = objState.lastQuote;
        }
        const vMaxSlPrice = objQuote
            ? (Number(objQuote.lastPrice) > 0 ? Number(objQuote.lastPrice) : Number(objQuote.midPrice))
            : gFvgLiveMaxSlReferencePrice;
        const vOrderMaxSlPoints = vMaxSlPrice > 0
            ? calculateFvgMaxSlPoints(objState.maxSlPercent, vMaxSlPrice)
            : 0;

        await saveFvgLiveLogEvents(objState, objDetection, objQuote);

        const objCrossover = detectFvgCrossover(objDetection);
        const vCrossoverKey = objCrossover
            ? `${getFvgRangeKey(objCrossover.latest)}|${getFvgRangeKey(objCrossover.previous)}`
            : "";
        if (objCrossover && vCrossoverKey && vCrossoverKey !== objState.lastLoggedCrossoverKey) {
            await saveFvgLiveCrossoverEvent(objState, objCrossover, objQuote);
        }

        // Reconcile Shark live state and place a new FVG LIMIT only when armed,
        // connected, and no live position/pending order exists.
        const objSync = await syncFvgLiveOrdersUnlocked(objState);
        const vQuoteUnavailableNote = !objQuote
            ? `Skipped live order: Shark BTCUSDT futures quote unavailable to convert Max SL ${objState.maxSlPercent}% into SL points.`
            : "";
        const objQueued = vQuoteUnavailableNote || await queueFvgLiveLimitOrderUnlocked(
            {
                ...objState,
                tradeState: objSync.tradeState,
                lossAmount: objSync.lossAmount,
                nextQty: objSync.nextQty,
                lossStreak: objSync.lossStreak,
                maxSlPoints: vOrderMaxSlPoints > 0 ? vOrderMaxSlPoints : objState.maxSlPoints,
                maxSlPercent: objState.maxSlPercent,
                maxSlPriceRef: vMaxSlPrice
            },
            objDetection,
            objQuote,
            objSync
        );
        const vTradeNote = [objSync.note, objQueued].filter(Boolean).join(" ");

        // Re-read the profile so a settings/Auto Trader change made while the scan
        // was fetching candles is never clobbered by this scan's snapshot write.
        const objFreshProfile = await loadRollingFuturesLtProfile(pUserId, FVG_LIVE_STRATEGY_CODE) || objState.profile;
        const objFreshUiState = (objFreshProfile.uiState && typeof objFreshProfile.uiState === "object" ? objFreshProfile.uiState : {}) as Record<string, unknown>;
        const objUiState: Record<string, unknown> = {
            ...objFreshUiState,
            liveTradeState: objSync.tradeState,
            paperTradeLossAmount: objSync.lossAmount,
            paperTradeNextQty: objSync.nextQty,
            paperTradeLossStreak: objSync.lossStreak,
            paperTradeNote: vTradeNote,
            lastFvgSnapshot: objSnapshot,
            lastSwingSnapshot: objSwingSnapshot,
            recentCandles: arrPersistedCandles,
            lastLoggedCrossoverKey: vCrossoverKey || objState.lastLoggedCrossoverKey,
            ...(objQuote ? { lastSharkQuote: objQuote } : {})
        };
        await saveRollingFuturesLtProfile({
            ...objFreshProfile,
            uiState: objUiState
        });

        const objFinalState = await readFvgLiveStateByUserId(pUserId);
        return buildFvgLivePayload(objFinalState, objQuote, vTradeNote);
    });
}

export async function runFvgLiveScanForUser(pUserId: string): Promise<Record<string, unknown>> {
    return runFvgLiveScanForUserId(String(pUserId || "").trim());
}

/** Frequent Shark reconciliation + attached TP/SL watch between scheduled FVG scans. */
export async function runFvgLiveOrderWatchForUser(pUserId: string): Promise<void> {
    await withFvgLiveUserLock(String(pUserId || "").trim(), async () => {
        const objState = await readFvgLiveStateByUserId(pUserId);
        if (!objState.autoTraderEnabled || !isFvgLiveExecutionReady(objState)) {
            return;
        }
        await syncFvgLiveOrdersUnlocked(objState);
    });
}

export async function syncFvgLiveBackgroundScans(): Promise<void> {
    if (gFvgLiveBackgroundScanInFlight) {
        return;
    }
    gFvgLiveBackgroundScanInFlight = true;
    try {
        const arrProfiles = await listRollingFuturesLtProfilesByStrategy(FVG_LIVE_STRATEGY_CODE);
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
                    await runFvgLiveScanForUser(objProfile.userId);
                }
                else {
                    await runFvgLiveOrderWatchForUser(objProfile.userId);
                }
            }
            catch (objError) {
                console.error(`[fvg-live] background scan failed for ${objProfile.userId}:`, getErrorMessage(objError, "Unknown error"));
            }
        }
    }
    finally {
        gFvgLiveBackgroundScanInFlight = false;
    }
}

export async function getFvgLiveLatest(pReq: Request, pRes: Response): Promise<void> {
    try {
        const vUserId = getAccountId(pReq);
        const objState = await readFvgLiveStateByUserId(vUserId);
        if (!objState.autoTraderEnabled) {
            pRes.json({
                status: "success",
                data: buildFvgLivePayload(objState)
            });
            return;
        }

        const objPayload = await runFvgLiveScanForUserId(vUserId);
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

export async function getFvgLiveQuote(pReq: Request, pRes: Response): Promise<void> {
    try {
        const objQuote = await fetchSharkFuturesQuote(FVG_LIVE_SYMBOL);
        rememberFvgLiveMaxSlPrice(objQuote);
        pRes.json({
            status: "success",
            data: toQuotePayload(objQuote)
        });
    }
    catch (objError) {
        pRes.status(502).json({
            status: "danger",
            message: getErrorMessage(objError, "Unable to load Shark BTCUSDT quote.")
        });
    }
}

function getRequestedLogType(pReq: Request, pFromBody: boolean): FvgLogType {
    return normalizeFvgLogType(pFromBody ? pReq.body?.logType : pReq.query?.logType);
}

export async function getFvgLiveEvents(pReq: Request, pRes: Response): Promise<void> {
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

export async function deleteFvgLiveEvent(pReq: Request, pRes: Response): Promise<void> {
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

export async function clearFvgLiveEvents(pReq: Request, pRes: Response): Promise<void> {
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
