/**
 * FVG Live strategy order manager (Shark Exchange BTCUSDT only).
 *
 * Mirrors the FVG Demo paper-trading rules (entry limit level, FVG SL with Max SL
 * cap, TP = tpMultiple x FVG box height, recovery TP = "whichever hit first",
 * flat/martingale/martingale_2step/step sizing) on real Shark futures orders.
 *
 * Verified Shark BTCUSDT execution facts:
 * - INR futures wallet (marginAsset: "INR"); leverage 150x ISOLATED is already
 *   active on the account. /v1/exchange/update/preference returns 2314
 *   "Cross margin is not enabled", so Step 3 deliberately never calls it.
 * - Entry: LIMIT order with unique refId (placeType ORDER_FORM). Supplying
 *   takeProfitPrice + stopLossPrice makes Shark create native attached
 *   STOP_MARKET TP/SL orders linked to the position after the entry fills.
 *   Standalone STOP_LIMIT protective orders on a position are rejected (3029).
 * - Protective fill buffer (default 10 pts) shifts the attached TP/SL triggers
 *   closer to entry so market-protection fills land near the paper SL/TP levels.
 * - No unfilled timeout: pending entry LIMIT orders stay open until filled or
 *   cancelled by strategy state rules (same as paper mode).
 *
 * Safety:
 * - Never calls cancel-all-orders, bulk cancel-order, or close-all-positions.
 * - Never blind-retries order placement; SharkFuturesClient.placeOrder reconciles
 *   by refId on duplicate/unknown outcome.
 * - Only touches strategy-owned orders/positions identified by our refId prefix
 *   or exact stored clientOrderId / positionId.
 * - Rounds prices to tick 0.1 and quantity to 0.001 step and rejects orders
 *   below minQty / MIN_NOTIONAL (never inflates size).
 */

import crypto from "node:crypto";
import { getDeltaApiProfile } from "../storage/delta-api-profile-store";
import {
    normalizeFvgLossStreak,
    resolveFvgLossStreakAfterClose,
    shouldDoubleOnMartingale2StepLoss
} from "./fvg-loss-streak";
import {
    getSharkContractFilters,
    roundPriceToTick,
    roundQuantityToStep,
    SharkFuturesApiError,
    SharkFuturesClient,
    validateSharkOrderSize,
    type SharkContractFilters,
    type SharkOrderIds
} from "./shark-futures-client";

export const FVG_LIVE_ORDER_REF_PREFIX = "fvglive";
export const FVG_LIVE_DEFAULT_BUFFER_POINTS = 10;
export const FVG_LIVE_MIN_BUFFER_POINTS = 0;
export const FVG_LIVE_MAX_BUFFER_POINTS = 1000;
export const FVG_LIVE_LEVERAGE = 150;
export const FVG_LIVE_MARGIN_MODE = "ISOLATED";
// Shark can remove a position from /v1/positions/OPEN ~1s before its closing
// trade and /v1/positions/CLOSED row are queryable; wait briefly before booking
// P&L so partial entry-fee-only results are never recorded.
export const FVG_LIVE_CLOSE_SETTLE_WAIT_MS = 15000;

export type FvgLiveSide = "BUY" | "SELL";
export type FvgLiveMultiType = "flat" | "martingale" | "martingale_2step" | "step";
export type FvgLiveTpBasis = "recovery" | "multiple";
export type FvgLiveExitReason = "SL" | "TP" | "LIQUIDATED" | "MANUAL" | "UNKNOWN";

export interface FvgLiveTradeEvent {
    title: string;
    message: string;
    severity: "success" | "warning" | "danger" | "info";
    payload: Record<string, unknown>;
}

export interface FvgLivePendingOrder {
    refId: string;
    clientOrderId: string;
    side: FvgLiveSide;
    limitPrice: number;
    quantityBtc: number;
    qtyLots: number;
    slPrice: number;
    fvgSlPrice: number;
    tpPrice: number;
    standardTpPrice: number;
    tpBasis: FvgLiveTpBasis;
    slTrigger: number;
    tpTrigger: number;
    fvgDirection: "bullish" | "bearish";
    fvgCandleTime: number;
    fvgGapSize: number;
    signalKey: string;
    maxSlPercent: number;
    maxSlPoints: number;
    maxSlPriceRef: number;
    createdAt: string;
}

export interface FvgLiveOpenPosition {
    positionId: string;
    refId: string;
    side: FvgLiveSide;
    quantityBtc: number;
    entryPrice: number;
    slPrice: number;
    fvgSlPrice: number;
    tpPrice: number;
    standardTpPrice: number;
    tpBasis: FvgLiveTpBasis;
    slTrigger: number;
    tpTrigger: number;
    slClientOrderId: string;
    tpClientOrderId: string;
    maxSlPercent: number;
    maxSlPoints: number;
    maxSlPriceRef: number;
    openedAt: string;
}

export interface FvgLiveClosedPosition {
    closeId: string;
    positionId: string;
    refId: string;
    side: FvgLiveSide;
    quantityBtc: number;
    entryPrice: number;
    exitPrice: number;
    netPnlUsdt: number;
    exitReason: FvgLiveExitReason;
    openedAt: string;
    closedAt: string;
}

export interface FvgLiveTradeState {
    pendingOrder: FvgLivePendingOrder | null;
    openPosition: FvgLiveOpenPosition | null;
    closedPositions: FvgLiveClosedPosition[];
    lastError: string;
    lastSyncAt: number;
    closePendingSinceMs: number;
}

export interface FvgLiveStrategyConfig {
    userId: string;
    profileId: string;
    symbol: string;
    marginAsset: string;
    bufferPoints: number;
    tpMultiple: number;
    startQty: number;
    nextQty: number;
    lossAmount: number;
    recoveryMultiplier: number;
    maxSlPoints: number;
    maxSlPercent?: number;
    maxSlPriceRef?: number;
    lossStreak?: number;
    multiType: FvgLiveMultiType;
}

export interface FvgLiveTradePlan {
    side: FvgLiveSide;
    limitPrice: number;
    quantityBtc: number;
    qtyLots: number;
    slPrice: number;
    fvgSlPrice: number;
    tpPrice: number;
    standardTpPrice: number;
    tpBasis: FvgLiveTpBasis;
    slTrigger: number;
    tpTrigger: number;
    estimatedEntryFeeUsdt: number;
}

function asRecord(pValue: unknown): Record<string, unknown> | null {
    return pValue && typeof pValue === "object" && !Array.isArray(pValue) ? pValue as Record<string, unknown> : null;
}

function toPositiveNumber(pValue: unknown): number {
    const vNum = Number(pValue);
    return Number.isFinite(vNum) && vNum > 0 ? vNum : 0;
}

function round4(pValue: number): number {
    return Number(pValue.toFixed(4));
}

function round2(pValue: number): number {
    return Number(pValue.toFixed(2));
}

function toText(pValue: unknown): string {
    return String(pValue == null ? "" : pValue).trim();
}

export function normalizeFvgLiveTradeState(pValue: unknown): FvgLiveTradeState {
    const objRaw = asRecord(pValue) || {};
    const vPending = asRecord(objRaw.pendingOrder);
    const vOpen = asRecord(objRaw.openPosition);
    const arrClosed = Array.isArray(objRaw.closedPositions) ? objRaw.closedPositions : [];
    return {
        pendingOrder: vPending && vPending.refId && vPending.clientOrderId && toPositiveNumber(vPending.limitPrice) > 0
            ? {
                refId: toText(vPending.refId),
                clientOrderId: toText(vPending.clientOrderId),
                side: vPending.side === "SELL" ? "SELL" : "BUY",
                limitPrice: toPositiveNumber(vPending.limitPrice),
                quantityBtc: toPositiveNumber(vPending.quantityBtc),
                qtyLots: Math.max(1, Math.floor(Number(vPending.qtyLots) || 1)),
                slPrice: toPositiveNumber(vPending.slPrice),
                fvgSlPrice: toPositiveNumber(vPending.fvgSlPrice),
                tpPrice: toPositiveNumber(vPending.tpPrice),
                standardTpPrice: toPositiveNumber(vPending.standardTpPrice),
                tpBasis: vPending.tpBasis === "multiple" ? "multiple" : "recovery",
                slTrigger: toPositiveNumber(vPending.slTrigger),
                tpTrigger: toPositiveNumber(vPending.tpTrigger),
                fvgDirection: vPending.fvgDirection === "bearish" ? "bearish" : "bullish",
                fvgCandleTime: Number(vPending.fvgCandleTime) || 0,
                fvgGapSize: toPositiveNumber(vPending.fvgGapSize),
                signalKey: toText(vPending.signalKey),
                maxSlPercent: toPositiveNumber(vPending.maxSlPercent),
                maxSlPoints: toPositiveNumber(vPending.maxSlPoints),
                maxSlPriceRef: toPositiveNumber(vPending.maxSlPriceRef),
                createdAt: toText(vPending.createdAt)
            }
            : null,
        openPosition: vOpen && vOpen.positionId && toPositiveNumber(vOpen.entryPrice) > 0
            ? {
                positionId: toText(vOpen.positionId),
                refId: toText(vOpen.refId),
                side: vOpen.side === "SELL" ? "SELL" : "BUY",
                quantityBtc: toPositiveNumber(vOpen.quantityBtc),
                entryPrice: toPositiveNumber(vOpen.entryPrice),
                slPrice: toPositiveNumber(vOpen.slPrice),
                fvgSlPrice: toPositiveNumber(vOpen.fvgSlPrice),
                tpPrice: toPositiveNumber(vOpen.tpPrice),
                standardTpPrice: toPositiveNumber(vOpen.standardTpPrice),
                tpBasis: vOpen.tpBasis === "multiple" ? "multiple" : "recovery",
                slTrigger: toPositiveNumber(vOpen.slTrigger),
                tpTrigger: toPositiveNumber(vOpen.tpTrigger),
                slClientOrderId: toText(vOpen.slClientOrderId),
                tpClientOrderId: toText(vOpen.tpClientOrderId),
                maxSlPercent: toPositiveNumber(vOpen.maxSlPercent),
                maxSlPoints: toPositiveNumber(vOpen.maxSlPoints),
                maxSlPriceRef: toPositiveNumber(vOpen.maxSlPriceRef),
                openedAt: toText(vOpen.openedAt)
            }
            : null,
        closedPositions: arrClosed.slice(-20).map((pRow) => {
            const objRow = asRecord(pRow) || {};
            return {
                closeId: toText(objRow.closeId) || crypto.randomUUID(),
                positionId: toText(objRow.positionId),
                refId: toText(objRow.refId),
                side: objRow.side === "SELL" ? "SELL" : "BUY",
                quantityBtc: toPositiveNumber(objRow.quantityBtc),
                entryPrice: toPositiveNumber(objRow.entryPrice),
                exitPrice: toPositiveNumber(objRow.exitPrice),
                netPnlUsdt: Number.isFinite(Number(objRow.netPnlUsdt)) ? Number(objRow.netPnlUsdt) : 0,
                exitReason: (["SL", "TP", "LIQUIDATED", "MANUAL", "UNKNOWN"].includes(toText(objRow.exitReason))
                    ? toText(objRow.exitReason)
                    : "UNKNOWN") as FvgLiveExitReason,
                openedAt: toText(objRow.openedAt),
                closedAt: toText(objRow.closedAt)
            };
        }),
        lastError: toText(objRaw.lastError),
        lastSyncAt: Number(objRaw.lastSyncAt) || 0,
        closePendingSinceMs: Number(objRaw.closePendingSinceMs) || 0
    };
}

export function getNextFvgLiveQtyAfterClose(
    pMultiType: FvgLiveMultiType,
    pStartQty: number,
    pCurrentNextQty: number,
    pNetPnlUsdt: number,
    pLossAmountBefore: number,
    pLossAmountAfter: number,
    pLossStreakAfterClose = 0
): number {
    const vStart = Math.max(1, Math.floor(pStartQty));
    const vCurrent = Math.max(vStart, Math.floor(pCurrentNextQty));
    let vNext: number;

    if (pMultiType === "flat") {
        vNext = vStart;
    }
    else if (pMultiType === "martingale" || pMultiType === "martingale_2step") {
        if (pNetPnlUsdt < 0) {
            // Martingale - 2 Step doubles only on the 2nd, 4th, 6th... consecutive loss.
            vNext = pMultiType === "martingale_2step" && !shouldDoubleOnMartingale2StepLoss(pLossStreakAfterClose)
                ? vCurrent
                : vCurrent * 2;
        }
        else if (pNetPnlUsdt > 0) {
            if (pLossAmountAfter <= 0) {
                vNext = vStart;
            }
            else if (pLossAmountBefore > 0) {
                vNext = vCurrent * (pLossAmountAfter / pLossAmountBefore);
            }
            else {
                vNext = vCurrent;
            }
        }
        else {
            vNext = vCurrent;
        }
    }
    else {
        // step
        if (pNetPnlUsdt < 0) {
            vNext = vCurrent + vStart;
        }
        else if (pNetPnlUsdt > 0 && pLossAmountBefore > 0) {
            vNext = vCurrent * (pLossAmountAfter / pLossAmountBefore);
        }
        else {
            vNext = vCurrent;
        }
    }

    return Math.min(1000000000000, Math.max(vStart, Math.round(vNext)));
}

export function resolveFvgLiveEffectiveSl(
    pSide: FvgLiveSide,
    pEntryPrice: number,
    pFvgSlPrice: number,
    pMaxSlPoints: number
): number {
    const vEntry = toPositiveNumber(pEntryPrice);
    const vFvgSl = toPositiveNumber(pFvgSlPrice);
    const vCap = toPositiveNumber(pMaxSlPoints);
    if (!(vEntry > 0) || !(vFvgSl > 0) || !(vCap > 0)) {
        return vFvgSl;
    }
    const vCapSl = pSide === "BUY" ? round4(vEntry - vCap) : round4(vEntry + vCap);
    if (!(vCapSl > 0)) {
        return vFvgSl;
    }
    return pSide === "BUY" ? round4(Math.max(vFvgSl, vCapSl)) : round4(Math.min(vFvgSl, vCapSl));
}

export function calculateFvgLiveRecoveryTpPrice(pArgs: {
    side: FvgLiveSide;
    entryPrice: number;
    quantityBtc: number;
    entryFeeUsdt: number;
    targetNetProfitUsdt: number;
    exitFeeRate: number;
}): number {
    const vEntry = toPositiveNumber(pArgs.entryPrice);
    const vUnits = toPositiveNumber(pArgs.quantityBtc);
    const vTarget = toPositiveNumber(pArgs.targetNetProfitUsdt);
    const vFeeRate = Number.isFinite(pArgs.exitFeeRate) && pArgs.exitFeeRate >= 0 ? pArgs.exitFeeRate : 0.0006;
    const vEntryFee = Math.max(0, Number(pArgs.entryFeeUsdt) || 0);
    if (!(vEntry > 0) || !(vUnits > 0) || !(vTarget > 0)) {
        return 0;
    }
    const vPrice = pArgs.side === "BUY"
        ? (vTarget + vEntryFee + vEntry * vUnits) / (vUnits * (1 - vFeeRate))
        : (vEntry * vUnits - vEntryFee - vTarget) / (vUnits * (1 + vFeeRate));
    return vPrice > 0 ? round4(vPrice) : 0;
}

export function resolveFvgLiveEffectiveTp(pArgs: {
    side: FvgLiveSide;
    entryPrice: number;
    quantityBtc: number;
    entryFeeUsdt: number;
    lossAmount: number;
    recoveryMultiplier: number;
    standardTpPrice: number;
    exitFeeRate: number;
}): { tpPrice: number; recoveryTpPrice: number; basis: FvgLiveTpBasis } {
    const vStandard = toPositiveNumber(pArgs.standardTpPrice);
    const vEntry = toPositiveNumber(pArgs.entryPrice);
    const vLoss = Math.max(0, Number(pArgs.lossAmount) || 0);
    const vTarget = vLoss > 0 ? vLoss * Math.max(0.1, Number(pArgs.recoveryMultiplier) || 1.5) : 0;
    const vRecovery = vTarget > 0
        ? calculateFvgLiveRecoveryTpPrice({
            side: pArgs.side,
            entryPrice: vEntry,
            quantityBtc: pArgs.quantityBtc,
            entryFeeUsdt: pArgs.entryFeeUsdt,
            targetNetProfitUsdt: vTarget,
            exitFeeRate: pArgs.exitFeeRate
        })
        : 0;
    const bRecoveryValid = vRecovery > 0 && (pArgs.side === "BUY" ? vRecovery > vEntry : vRecovery < vEntry);
    if (!bRecoveryValid) {
        return { tpPrice: vStandard, recoveryTpPrice: 0, basis: "multiple" };
    }
    const vEffective = vStandard > 0
        ? (pArgs.side === "BUY" ? Math.min(vStandard, vRecovery) : Math.max(vStandard, vRecovery))
        : vRecovery;
    return {
        tpPrice: vEffective,
        recoveryTpPrice: vRecovery,
        basis: vEffective === vRecovery ? "recovery" : "multiple"
    };
}

export function isFvgLiveLimitCrossed(pArgs: {
    side: FvgLiveSide;
    limitPrice: number;
    triggerDirection: "cross_below" | "cross_above";
    bestBid: number;
    bestAsk: number;
}): boolean {
    const vLimit = toPositiveNumber(pArgs.limitPrice);
    const vTrigger = pArgs.side === "BUY" ? toPositiveNumber(pArgs.bestAsk) : toPositiveNumber(pArgs.bestBid);
    if (!(vLimit > 0) || !(vTrigger > 0)) {
        return false;
    }
    return pArgs.triggerDirection === "cross_below" ? vTrigger <= vLimit : vTrigger >= vLimit;
}

// Shark creates native STOP_MARKET TP/SL orders from takeProfitPrice/stopLossPrice.
// Apply the configured buffer points as a conservative fill margin by moving the
// triggers closer to entry (with tick rounding) so a market fill lands near the
// paper SL/TP level. Never move a trigger onto or past the entry price.
export function buildFvgLiveProtectiveTriggers(pArgs: {
    side: FvgLiveSide;
    limitPrice: number;
    slPrice: number;
    tpPrice: number;
    bufferPoints: number;
    tickSize: number;
}): { slTrigger: number; tpTrigger: number } {
    const vEntry = toPositiveNumber(pArgs.limitPrice);
    const vSl = toPositiveNumber(pArgs.slPrice);
    const vTp = toPositiveNumber(pArgs.tpPrice);
    const vBuffer = Math.min(FVG_LIVE_MAX_BUFFER_POINTS, Math.max(FVG_LIVE_MIN_BUFFER_POINTS, Math.floor(Number(pArgs.bufferPoints) || 0)));
    const vTick = pArgs.tickSize > 0 ? pArgs.tickSize : 0.1;

    if (vBuffer <= 0) {
        return {
            slTrigger: roundPriceToTick(vSl, vTick, "nearest"),
            tpTrigger: roundPriceToTick(vTp, vTick, "nearest")
        };
    }

    if (pArgs.side === "BUY") {
        const vSlCandidate = roundPriceToTick(Math.min(vSl + vBuffer, vEntry - vTick), vTick, "nearest");
        const vTpCandidate = roundPriceToTick(Math.max(vTp - vBuffer, vEntry + vTick), vTick, "nearest");
        return {
            slTrigger: vSlCandidate > 0 && vSlCandidate < vEntry ? vSlCandidate : roundPriceToTick(vSl, vTick, "nearest"),
            tpTrigger: vTpCandidate > vEntry ? vTpCandidate : roundPriceToTick(vTp, vTick, "nearest")
        };
    }

    const vSlCandidate = roundPriceToTick(Math.max(vSl - vBuffer, vEntry + vTick), vTick, "nearest");
    const vTpCandidate = roundPriceToTick(Math.min(vTp + vBuffer, vEntry - vTick), vTick, "nearest");
    return {
        slTrigger: vSlCandidate > vEntry ? vSlCandidate : roundPriceToTick(vSl, vTick, "nearest"),
        tpTrigger: vTpCandidate > 0 && vTpCandidate < vEntry ? vTpCandidate : roundPriceToTick(vTp, vTick, "nearest")
    };
}

export function generateFvgLiveRefId(pUserId: string): string {
    const vUserPart = String(pUserId || "").replace(/[^a-zA-Z0-9]/g, "").slice(-6).toLowerCase() || "u";
    return `${FVG_LIVE_ORDER_REF_PREFIX}-${vUserPart}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
}

export function isFvgLiveRefId(pRefId: unknown): boolean {
    return toText(pRefId).startsWith(`${FVG_LIVE_ORDER_REF_PREFIX}-`);
}

export async function createFvgLiveSharkClient(
    pUserId: string,
    pProfileId: string
): Promise<{ client: SharkFuturesClient; filters: SharkContractFilters; referenceName: string }> {
    const objApiProfile = await getDeltaApiProfile(pUserId, pProfileId);
    if (!objApiProfile || String(objApiProfile.exchange || "").trim().toLowerCase() !== "shark-exchange") {
        throw new Error("Selected profile is not a Shark Exchange profile. FVG Live only uses Shark Exchange API keys.");
    }
    if (!objApiProfile.apiKey || !objApiProfile.apiSecret) {
        throw new Error("Selected Shark Exchange API profile is missing its API key or secret.");
    }
    const client = new SharkFuturesClient({
        apiKey: objApiProfile.apiKey,
        apiSecret: objApiProfile.apiSecret
    });
    const filters = await getSharkContractFilters("BTCUSDT");
    return { client, filters, referenceName: String(objApiProfile.referenceName || "Shark Profile") };
}

export function buildFvgLiveTradePlan(pArgs: {
    config: FvgLiveStrategyConfig;
    filters: SharkContractFilters;
    side: FvgLiveSide;
    limitPrice: number;
    qtyLots: number;
    fvgSlPrice: number;
    fvgGapSize: number;
}): { plan: FvgLiveTradePlan | null; note: string } {
    const vTick = pArgs.filters.tickSize > 0 ? pArgs.filters.tickSize : 0.1;
    const vStep = pArgs.filters.qtyStep > 0 ? pArgs.filters.qtyStep : 0.001;
    const vLimitPrice = roundPriceToTick(pArgs.limitPrice, vTick, "nearest");
    const vQtyLots = Math.max(1, Math.floor(Number(pArgs.qtyLots) || 1));
    const vQuantityBtc = roundQuantityToStep(vQtyLots * vStep, vStep, "nearest");
    if (!(vLimitPrice > 0) || !(vQuantityBtc > 0)) {
        return { plan: null, note: "Skipped live trade: invalid entry price or quantity." };
    }

    const objSize = validateSharkOrderSize({
        quantityBtc: vQuantityBtc,
        referencePrice: vLimitPrice,
        minQty: Math.max(pArgs.filters.minQtyLimit, pArgs.filters.minQtyMarket),
        minNotional: pArgs.filters.minNotional,
        qtyStep: vStep
    });
    if (!objSize.ok) {
        return {
            plan: null,
            note: `Skipped live ${pArgs.side} order: ${objSize.reason} (entry ${vLimitPrice}, qty ${vQtyLots} lots = ${vQuantityBtc} BTC). Shark limits are respected; size was not inflated.`
        };
    }

    const vSlPrice = roundPriceToTick(resolveFvgLiveEffectiveSl(pArgs.side, vLimitPrice, pArgs.fvgSlPrice, pArgs.config.maxSlPoints), vTick, "nearest");
    const vSlRisk = pArgs.side === "BUY" ? vLimitPrice - vSlPrice : vSlPrice - vLimitPrice;
    if (!(vSlRisk > 0)) {
        return { plan: null, note: `Skipped live ${pArgs.side} order: effective SL ${vSlPrice} is not on the protective side of entry ${vLimitPrice}.` };
    }
    const vBoxHeight = toPositiveNumber(pArgs.fvgGapSize);
    const vTpDistance = Math.max(1, Number(pArgs.config.tpMultiple) || 2) * vBoxHeight;
    const vStandardTp = pArgs.side === "BUY" ? round4(vLimitPrice + vTpDistance) : round4(vLimitPrice - vTpDistance);
    if (!(vStandardTp > 0) || (pArgs.side === "BUY" ? vStandardTp <= vLimitPrice : vStandardTp >= vLimitPrice)) {
        return { plan: null, note: `Skipped live ${pArgs.side} order: invalid standard TP ${vStandardTp}.` };
    }

    const vExitFeeRate = pArgs.filters.takerFeeRate > 0 ? pArgs.filters.takerFeeRate : 0.0006;
    const vEntryFeeEstimate = round4(vQuantityBtc * vLimitPrice * (pArgs.filters.makerFeeRate > 0 ? pArgs.filters.makerFeeRate : 0.0002));
    const objTp = resolveFvgLiveEffectiveTp({
        side: pArgs.side,
        entryPrice: vLimitPrice,
        quantityBtc: vQuantityBtc,
        entryFeeUsdt: vEntryFeeEstimate,
        lossAmount: pArgs.config.lossAmount,
        recoveryMultiplier: pArgs.config.recoveryMultiplier,
        standardTpPrice: vStandardTp,
        exitFeeRate: vExitFeeRate
    });
    const objTriggers = buildFvgLiveProtectiveTriggers({
        side: pArgs.side,
        limitPrice: vLimitPrice,
        slPrice: vSlPrice,
        tpPrice: objTp.tpPrice,
        bufferPoints: pArgs.config.bufferPoints,
        tickSize: vTick
    });
    if (!(objTriggers.slTrigger > 0) || !(objTriggers.tpTrigger > 0)
        || (pArgs.side === "BUY"
            ? !(objTriggers.slTrigger < vLimitPrice && objTriggers.tpTrigger > vLimitPrice)
            : !(objTriggers.slTrigger > vLimitPrice && objTriggers.tpTrigger < vLimitPrice))) {
        return { plan: null, note: `Skipped live ${pArgs.side} order: protective TP/SL triggers invalid (${objTriggers.slTrigger} / ${objTriggers.tpTrigger}).` };
    }

    return {
        plan: {
            side: pArgs.side,
            limitPrice: vLimitPrice,
            quantityBtc: vQuantityBtc,
            qtyLots: vQtyLots,
            slPrice: vSlPrice,
            fvgSlPrice: toPositiveNumber(pArgs.fvgSlPrice),
            tpPrice: roundPriceToTick(objTp.tpPrice, vTick, "nearest"),
            standardTpPrice: roundPriceToTick(vStandardTp, vTick, "nearest"),
            tpBasis: objTp.basis,
            slTrigger: objTriggers.slTrigger,
            tpTrigger: objTriggers.tpTrigger,
            estimatedEntryFeeUsdt: vEntryFeeEstimate
        },
        note: ""
    };
}

export async function placeFvgLiveEntryOrder(pArgs: {
    client: SharkFuturesClient;
    config: FvgLiveStrategyConfig;
    plan: FvgLiveTradePlan;
    signal: {
        fvgDirection: "bullish" | "bearish";
        fvgCandleTime: number;
        fvgGapSize: number;
        signalKey: string;
    };
}): Promise<{ order: FvgLivePendingOrder | null; ids: SharkOrderIds | null; error: string }> {
    const vRefId = generateFvgLiveRefId(pArgs.config.userId);
    const objPlan = pArgs.plan;
    try {
        const objIds = await pArgs.client.placeOrder({
            symbol: pArgs.config.symbol,
            side: objPlan.side,
            type: "LIMIT",
            placeType: "ORDER_FORM",
            quantity: objPlan.quantityBtc,
            price: objPlan.limitPrice,
            reduceOnly: false,
            marginAsset: pArgs.config.marginAsset,
            takeProfitPrice: objPlan.tpTrigger,
            stopLossPrice: objPlan.slTrigger,
            refId: vRefId
        });
        const vClientOrderId = String(objIds.clientOrderId || "").trim();
        if (!vClientOrderId) {
            return { order: null, ids: objIds, error: "Shark did not return a clientOrderId for the placed order; reconcile manually before retrying." };
        }
        return {
            order: {
                refId: String(objIds.refId || vRefId),
                clientOrderId: vClientOrderId,
                side: objPlan.side,
                limitPrice: objPlan.limitPrice,
                quantityBtc: objPlan.quantityBtc,
                qtyLots: objPlan.qtyLots,
                slPrice: objPlan.slPrice,
                fvgSlPrice: objPlan.fvgSlPrice,
                tpPrice: objPlan.tpPrice,
                standardTpPrice: objPlan.standardTpPrice,
                tpBasis: objPlan.tpBasis,
                slTrigger: objPlan.slTrigger,
                tpTrigger: objPlan.tpTrigger,
                fvgDirection: pArgs.signal.fvgDirection,
                fvgCandleTime: pArgs.signal.fvgCandleTime,
                fvgGapSize: pArgs.signal.fvgGapSize,
                signalKey: pArgs.signal.signalKey,
                maxSlPercent: toPositiveNumber(pArgs.config.maxSlPercent),
                maxSlPoints: toPositiveNumber(pArgs.config.maxSlPoints),
                maxSlPriceRef: toPositiveNumber(pArgs.config.maxSlPriceRef),
                createdAt: new Date().toISOString()
            },
            ids: objIds,
            error: ""
        };
    }
    catch (objError) {
        const vMessage = objError instanceof SharkFuturesApiError
            ? objError.message
            : (objError instanceof Error ? objError.message : String(objError));
        return { order: null, ids: null, error: vMessage };
    }
}

export async function cancelFvgLivePendingOrder(pArgs: {
    client: SharkFuturesClient;
    pending: FvgLivePendingOrder;
}): Promise<{ canceled: boolean; error: string }> {
    try {
        await pArgs.client.cancelOrder(pArgs.pending.clientOrderId);
        return { canceled: true, error: "" };
    }
    catch (objError) {
        const vMessage = objError instanceof Error ? objError.message : String(objError);
        return { canceled: false, error: vMessage };
    }
}

interface FvgLiveReconcileResult {
    tradeState: FvgLiveTradeState;
    lossAmount: number;
    nextQty: number;
    lossStreak: number;
    events: FvgLiveTradeEvent[];
    notes: string[];
    protectiveOrdersPresent: boolean;
}

function getRowStatus(pRow: Record<string, unknown>): string {
    return toText(pRow.status || pRow.orderStatus || "").toUpperCase();
}

function getRowSubType(pRow: Record<string, unknown>): string {
    return toText(pRow.subType || "").toUpperCase();
}

function getRowRefId(pRow: Record<string, unknown>): string {
    return toText(pRow.refId || "");
}

function getRowClientOrderId(pRow: Record<string, unknown>): string {
    return toText(pRow.clientOrderId || "");
}

function getRowPositionId(pRow: Record<string, unknown>): string {
    return toText(pRow.positionId || "");
}

function getRowQty(pRow: Record<string, unknown>): number {
    return toPositiveNumber(pRow.quantity ?? pRow.orderAmount ?? pRow.positionSize);
}

function getRowPrice(pRow: Record<string, unknown>): number {
    return toPositiveNumber(pRow.price ?? pRow.limitPrice ?? pRow.entryPrice ?? pRow.stopPrice);
}

function getRowNumber(pRow: Record<string, unknown>, pKeys: string[]): number {
    for (const vKey of pKeys) {
        const vRaw = pRow[vKey];
        if (vRaw !== undefined && vRaw !== null && vRaw !== "") {
            const vNum = Number(vRaw);
            if (Number.isFinite(vNum)) { return vNum; }
        }
    }
    return 0;
}

function getRowTime(pRow: Record<string, unknown>): string {
    return toText(pRow.time || pRow.createdAt || pRow.updatedAt || pRow.createdTime || pRow.closedAt || "");
}

function classifyExitReason(pArgs: {
    closedRow: Record<string, unknown> | null;
    historyRows: Record<string, unknown>[];
    pending: FvgLivePendingOrder | null;
    position: FvgLiveOpenPosition | null;
}): FvgLiveExitReason {
    const vStatus = pArgs.closedRow ? toText(pArgs.closedRow.positionStatus || pArgs.closedRow.status).toUpperCase() : "";
    if (vStatus === "LIQUIDATED") { return "LIQUIDATED"; }
    const vRef = pArgs.position?.refId || pArgs.pending?.refId || "";
    const vClosedAtMs = Date.parse(getRowTime(pArgs.closedRow || {}));
    const arrProtectiveFills = pArgs.historyRows.filter((r) => {
        if (!vRef || getRowRefId(r) !== vRef
            || (getRowSubType(r) !== "TAKE_PROFIT" && getRowSubType(r) !== "STOP_LOSS")) {
            return false;
        }
        const vStatus = getRowStatus(r);
        if (["FILLED", "CLOSED", "EXECUTED", "COMPLETED"].includes(vStatus)) { return true; }
        const vFilled = getRowNumber(r, ["filledAmount"]);
        const vTotal = getRowNumber(r, ["orderAmount", "quantity"]);
        return vFilled > 0 && vTotal > 0 && vFilled >= vTotal - 1e-9;
    });
    if (arrProtectiveFills.length) {
        const vNewest = arrProtectiveFills.sort((a, b) => Date.parse(getRowTime(b)) - Date.parse(getRowTime(a)))[0];
        const vFillMs = Date.parse(getRowTime(vNewest));
        if (!Number.isFinite(vClosedAtMs) || !Number.isFinite(vFillMs) || Math.abs(vFillMs - vClosedAtMs) <= 15000) {
            return getRowSubType(vNewest) === "TAKE_PROFIT" ? "TP" : "SL";
        }
    }
    if (pArgs.closedRow && ["LIQUIDATED"].includes(vStatus)) { return "LIQUIDATED"; }
    return "MANUAL";
}

function getAttachedProtectiveOrders(
    pOpenOrders: Record<string, unknown>[],
    pRefId: string
): { slOrder: Record<string, unknown> | null; tpOrder: Record<string, unknown> | null } {
    const arrMatching = pOpenOrders.filter((r) => isFvgLiveRefId(getRowRefId(r))
        && (!pRefId || getRowRefId(r) === pRefId)
        && (getRowSubType(r) === "TAKE_PROFIT" || getRowSubType(r) === "STOP_LOSS"));
    return {
        slOrder: arrMatching.find((r) => getRowSubType(r) === "STOP_LOSS") || null,
        tpOrder: arrMatching.find((r) => getRowSubType(r) === "TAKE_PROFIT") || null
    };
}

function getProtectiveTrigger(pOrder: Record<string, unknown> | null): number {
    return pOrder ? getRowNumber(pOrder, ["stopPrice", "price"]) : 0;
}

// Attached STOP_MARKET TP/SL orders on Shark accept stopPrice edits via
// PATCH /v1/order/edit-order (verified on BTCUSDT). Only exact strategy-owned
// clientOrderIds are touched; no bulk cancel/close endpoints are ever used.
export async function syncFvgLiveProtectiveTriggers(pArgs: {
    client: SharkFuturesClient;
    tickSize: number;
    position: FvgLiveOpenPosition;
    slTrigger: number;
    tpTrigger: number;
}): Promise<string[]> {
    const arrNotes: string[] = [];
    const vTick = pArgs.tickSize > 0 ? pArgs.tickSize : 0.1;
    const objPos = pArgs.position;
    if (!objPos.slClientOrderId && !objPos.tpClientOrderId) { return arrNotes; }

    const vDesiredSl = roundPriceToTick(pArgs.slTrigger, vTick, "nearest");
    const vDesiredTp = roundPriceToTick(pArgs.tpTrigger, vTick, "nearest");
    const bSlValid = objPos.side === "BUY" ? vDesiredSl > 0 && vDesiredSl < objPos.entryPrice : vDesiredSl > objPos.entryPrice;
    const bTpValid = objPos.side === "BUY" ? vDesiredTp > objPos.entryPrice : vDesiredTp > 0 && vDesiredTp < objPos.entryPrice;

    if (objPos.slClientOrderId && bSlValid && Math.abs(vDesiredSl - objPos.slTrigger) >= vTick / 2) {
        try {
            await pArgs.client.editOrder({ clientOrderId: objPos.slClientOrderId, stopPrice: vDesiredSl });
            objPos.slTrigger = vDesiredSl;
            arrNotes.push(`Updated attached SL trigger @ ${vDesiredSl} (clientOrderId ${objPos.slClientOrderId}).`);
        }
        catch (objError) {
            arrNotes.push(`Unable to update attached SL trigger: ${objError instanceof Error ? objError.message : String(objError)}`);
        }
    }
    if (objPos.tpClientOrderId && bTpValid && Math.abs(vDesiredTp - objPos.tpTrigger) >= vTick / 2) {
        try {
            await pArgs.client.editOrder({ clientOrderId: objPos.tpClientOrderId, stopPrice: vDesiredTp });
            objPos.tpTrigger = vDesiredTp;
            arrNotes.push(`Updated attached TP trigger @ ${vDesiredTp} (clientOrderId ${objPos.tpClientOrderId}).`);
        }
        catch (objError) {
            arrNotes.push(`Unable to update attached TP trigger: ${objError instanceof Error ? objError.message : String(objError)}`);
        }
    }
    return arrNotes;
}

// Reconciles strategy-owned entry orders, open positions, and closed PnL against
// Shark. Exact net PnL (including fees) comes from trade-history rows grouped by
// positionId: sum(realizedProfit - fee) in USDT.
export async function reconcileFvgLiveExchangeState(pArgs: {
    client: SharkFuturesClient;
    config: FvgLiveStrategyConfig;
    tradeState: FvgLiveTradeState;
    lossAmount: number;
    nextQty: number;
    lossStreak: number;
}): Promise<FvgLiveReconcileResult> {
    const objClient = pArgs.client;
    const vSymbol = pArgs.config.symbol;
    const vState = normalizeFvgLiveTradeState(pArgs.tradeState);
    const arrEvents: FvgLiveTradeEvent[] = [];
    const arrNotes: string[] = [];

    const [arrOpenOrders, arrOpenPositions, arrClosedPositions, arrHistory, arrTrades] = await Promise.all([
        objClient.getOpenOrders(vSymbol),
        objClient.getPositions("OPEN", vSymbol),
        objClient.getPositions("CLOSED", vSymbol),
        objClient.getOrderHistory({ symbol: vSymbol, pageSize: 100 }).catch(() => [] as Record<string, unknown>[]),
        objClient.getTradeHistory({ symbol: vSymbol, pageSize: 100 }).catch(() => [] as Record<string, unknown>[])
    ]);

    const arrAllOrders = [...arrOpenOrders, ...arrHistory];
    const vPendingRef = vState.pendingOrder?.refId || "";
    const vPendingClientId = vState.pendingOrder?.clientOrderId || "";
    const objPendingOpen = vState.pendingOrder
        ? arrOpenOrders.find((r) =>
            (vPendingClientId && getRowClientOrderId(r) === vPendingClientId)
            || (vPendingRef && getRowRefId(r) === vPendingRef && getRowSubType(r) === "PRIMARY" && toText(r.type).toUpperCase() === "LIMIT")
        ) || null
        : null;

    // Identify strategy-owned protective TP/SL orders in open-orders by refId.
    const arrOwnedProtective = arrOpenOrders.filter((r) => isFvgLiveRefId(getRowRefId(r))
        && (getRowSubType(r) === "TAKE_PROFIT" || getRowSubType(r) === "STOP_LOSS"));
    const vOwnedRef = vState.openPosition?.refId
        || vState.pendingOrder?.refId
        || (arrOwnedProtective.length ? getRowRefId(arrOwnedProtective[0]) : "");

    let objOpenPosition = vState.openPosition
        ? arrOpenPositions.find((r) => getRowPositionId(r) === vState.openPosition!.positionId) || null
        : null;

    // Recovery when the position was opened but our stored state was lost:
    // only adopt if exactly one BTCUSDT open position exists and our refId-tagged
    // protective orders are live on the exchange.
    if (!objOpenPosition && !vState.openPosition && arrOwnedProtective.length && arrOpenPositions.length === 1 && isFvgLiveRefId(vOwnedRef)) {
        objOpenPosition = arrOpenPositions[0];
        const vPendingFromOrders = arrAllOrders.find((r) => getRowRefId(r) === vOwnedRef && getRowSubType(r) === "PRIMARY" && toText(r.type).toUpperCase() === "LIMIT") || null;
        const vEntryPrice = getRowNumber(objOpenPosition, ["entryPrice", "avgEntryPrice"]);
        const vSide: FvgLiveSide = toText(objOpenPosition.positionType || objOpenPosition.side).toUpperCase() === "SHORT" ? "SELL" : "BUY";
        const vQty = getRowQty(objOpenPosition);
        const vPending = vState.pendingOrder;
        const objAttached = getAttachedProtectiveOrders(arrOpenOrders, vOwnedRef);
        vState.openPosition = {
            positionId: getRowPositionId(objOpenPosition),
            refId: vOwnedRef,
            side: vSide,
            quantityBtc: vQty,
            entryPrice: vEntryPrice,
            slPrice: vPending?.slPrice || 0,
            fvgSlPrice: vPending?.fvgSlPrice || 0,
            tpPrice: vPending?.tpPrice || 0,
            standardTpPrice: vPending?.standardTpPrice || 0,
            tpBasis: vPending?.tpBasis || "multiple",
            slTrigger: getProtectiveTrigger(objAttached.slOrder),
            tpTrigger: getProtectiveTrigger(objAttached.tpOrder),
            slClientOrderId: getRowClientOrderId(objAttached.slOrder || {}),
            tpClientOrderId: getRowClientOrderId(objAttached.tpOrder || {}),
            maxSlPercent: vPending?.maxSlPercent || 0,
            maxSlPoints: vPending?.maxSlPoints || 0,
            maxSlPriceRef: vPending?.maxSlPriceRef || 0,
            openedAt: getRowTime(vPendingFromOrders || objOpenPosition)
        };
        arrEvents.push({
            title: "Live Position Recovered",
            message: `Recovered Shark BTCUSDT ${vSide} position ${vState.openPosition.positionId} via strategy refId ${vOwnedRef}.`,
            severity: "info",
            payload: { positionId: vState.openPosition.positionId, refId: vOwnedRef }
        });
    }

    let vLossAmount = pArgs.lossAmount;
    let vNextQty = pArgs.nextQty;
    let vLossStreak = normalizeFvgLossStreak(pArgs.config.lossStreak);
    const arrClosed = [...vState.closedPositions];

    // Detect close of our previously open position and compute exact net PnL.
    // Shark may publish the OPEN removal before its closing trade / CLOSED row;
    // hold the close until settlement data is complete (or the wait expires).
    if (vState.openPosition && !objOpenPosition) {
        const vPositionId = vState.openPosition.positionId;
        const objClosed = arrClosedPositions.find((r) => getRowPositionId(r) === vPositionId) || null;
        const arrPositionTrades = arrTrades.filter((r) => getRowPositionId(r) === vPositionId);
        const vExitSide = vState.openPosition.side === "BUY" ? "SELL" : "BUY";
        const bEntryTradePresent = arrPositionTrades.some((r) => toText(r.side).toUpperCase() === vState.openPosition!.side);
        const bExitTradePresent = arrPositionTrades.some((r) => toText(r.side).toUpperCase() === vExitSide);
        const bSettled = Boolean(objClosed) && bEntryTradePresent && bExitTradePresent;
        const vNow = Date.now();
        if (!vState.closePendingSinceMs) {
            vState.closePendingSinceMs = vNow;
        }
        const vWaitedMs = vNow - vState.closePendingSinceMs;

        if (!bSettled && vWaitedMs < FVG_LIVE_CLOSE_SETTLE_WAIT_MS) {
            arrNotes.push(`Awaiting Shark settlement for closed position ${vPositionId} (${(vWaitedMs / 1000).toFixed(1)}s); exact P&L will be booked once trade history is complete.`);
        }
        else {
            const vTradeGross = arrPositionTrades.reduce((vSum, r) => vSum + getRowNumber(r, ["realizedProfit"]), 0);
            const vTradeFees = arrPositionTrades.reduce((vSum, r) => vSum + getRowNumber(r, ["fee"]), 0);
            const vClosedGross = getRowNumber(objClosed || {}, ["realizedProfit"]);
            const bGrossMismatch = bSettled && Boolean(objClosed) && Math.abs(vTradeGross - vClosedGross) > 1e-4;
            const vNetPnlUsdt = bGrossMismatch
                ? round4(vClosedGross - vTradeFees)
                : (arrPositionTrades.length ? round4(vTradeGross - vTradeFees) : round4(vClosedGross));
            if (bGrossMismatch) {
                arrNotes.push(`Shark gross P&L mismatch for ${vPositionId} (trades ${vTradeGross.toFixed(4)} vs CLOSED ${vClosedGross.toFixed(4)}); used CLOSED gross minus trade fees.`);
            }
            const vExitPrice = arrPositionTrades.length
                ? getRowNumber(arrPositionTrades.find((r) => toText(r.side).toUpperCase() === vExitSide) || arrPositionTrades[0], ["price"])
                : getRowNumber(objClosed || {}, ["exitPrice", "markPrice"]);
            const vClosedAt = getRowTime(objClosed || arrPositionTrades[arrPositionTrades.length - 1] || {});
            const vReason = classifyExitReason({ closedRow: objClosed, historyRows: arrHistory, pending: vState.pendingOrder, position: vState.openPosition });

            const vLossBefore = vLossAmount;
            if (vNetPnlUsdt < 0) {
                vLossAmount = Math.min(100000000, round2(vLossBefore + Math.abs(vNetPnlUsdt)));
            }
            else if (vNetPnlUsdt > 0) {
                vLossAmount = Math.max(0, round2(vLossBefore - vNetPnlUsdt));
            }
            vLossStreak = resolveFvgLossStreakAfterClose(pArgs.config.multiType, vLossStreak, vNetPnlUsdt);
            vNextQty = getNextFvgLiveQtyAfterClose(
                pArgs.config.multiType,
                pArgs.config.startQty,
                vNextQty,
                vNetPnlUsdt,
                vLossBefore,
                vLossAmount,
                vLossStreak
            );

            arrClosed.push({
                closeId: crypto.randomUUID(),
                positionId: vPositionId,
                refId: vState.openPosition.refId,
                side: vState.openPosition.side,
                quantityBtc: vState.openPosition.quantityBtc,
                entryPrice: vState.openPosition.entryPrice,
                exitPrice: vExitPrice,
                netPnlUsdt: vNetPnlUsdt,
                exitReason: vReason,
                openedAt: vState.openPosition.openedAt,
                closedAt: vClosedAt || new Date().toISOString()
            });
            const arrTrimmed = arrClosed.slice(-20);
            arrEvents.push({
                title: `Live ${vState.openPosition.side} Closed — ${vReason}`,
                message: `Shark ${vSymbol} ${vState.openPosition.side} ${vState.openPosition.quantityBtc} BTC closed · Net P&L ${vNetPnlUsdt.toFixed(4)} USDT · Exit ${vExitPrice || "--"} · Loss Amount ${vLossAmount.toFixed(2)} USDT · Next Qty ${vNextQty} lots (${pArgs.config.multiType}${pArgs.config.multiType === "martingale_2step" ? `, loss streak ${vLossStreak}` : ""}).`,
                severity: vNetPnlUsdt >= 0 ? "success" : "warning",
                payload: {
                    symbol: vSymbol,
                    exchange: "shark-exchange",
                    positionId: vPositionId,
                    refId: vState.openPosition.refId,
                    side: vState.openPosition.side,
                    quantityBtc: vState.openPosition.quantityBtc,
                    entryPrice: vState.openPosition.entryPrice,
                    exitPrice: vExitPrice,
                    exitReason: vReason,
                    netPnlUsdt: vNetPnlUsdt,
                    lossAmount: vLossAmount,
                    nextQty: vNextQty,
                    lossStreak: vLossStreak,
                    multiType: pArgs.config.multiType
                }
            });
            if (!bSettled) {
                arrNotes.push(`Shark settlement incomplete for position ${vPositionId}; booked available P&L ${vNetPnlUsdt.toFixed(4)} USDT.`);
            }
            vState.closedPositions = arrTrimmed;
            vState.openPosition = null;
            vState.closePendingSinceMs = 0;
        }
    }
    else if (!vState.openPosition) {
        vState.closePendingSinceMs = 0;
    }

    // Reconcile pending entry order (skip while a close settlement is in flight).
    if (vState.pendingOrder && !objPendingOpen && !vState.closePendingSinceMs) {
        const objTerminal = arrHistory.find((r) =>
            (vPendingClientId && getRowClientOrderId(r) === vPendingClientId)
            || (vPendingRef && getRowRefId(r) === vPendingRef && getRowSubType(r) === "PRIMARY")
        ) || null;
        const vTerminalStatus = objTerminal ? getRowStatus(objTerminal) : "";
        if (!vState.openPosition) {
            if (["FILLED", "CLOSED", "EXECUTED"].includes(vTerminalStatus)) {
                arrNotes.push(`Pending entry ${vState.pendingOrder.clientOrderId} filled but no open position was found; a close may already have completed.`);
            }
            else if (vTerminalStatus) {
                arrEvents.push({
                    title: `Live ${vState.pendingOrder.side} Order ${vTerminalStatus}`,
                    message: `Shark entry order ${vState.pendingOrder.clientOrderId} @ ${vState.pendingOrder.limitPrice} is ${vTerminalStatus}.`,
                    severity: "info",
                    payload: {
                        clientOrderId: vState.pendingOrder.clientOrderId,
                        refId: vState.pendingOrder.refId,
                        status: vTerminalStatus
                    }
                });
            }
            else {
                arrNotes.push(`Pending entry ${vState.pendingOrder.clientOrderId} is not in open orders; awaiting reconciliation.`);
            }
            vState.pendingOrder = null;
        }
        else {
            // Entry filled into the current position.
            arrEvents.push({
                title: `Live ${vState.openPosition.side} Position Opened`,
                message: `Shark ${vSymbol} ${vState.openPosition.side} ${vState.openPosition.quantityBtc} BTC @ ${vState.openPosition.entryPrice} · SL ${vState.openPosition.slTrigger} · TP ${vState.openPosition.tpTrigger} (${vState.openPosition.tpBasis}).`,
                severity: vState.openPosition.side === "BUY" ? "success" : "warning",
                payload: {
                    symbol: vSymbol,
                    exchange: "shark-exchange",
                    clientOrderId: vState.pendingOrder.clientOrderId,
                    refId: vState.pendingOrder.refId,
                    positionId: vState.openPosition.positionId,
                    side: vState.openPosition.side,
                    quantityBtc: vState.openPosition.quantityBtc,
                    entryPrice: vState.openPosition.entryPrice,
                    slPrice: vState.openPosition.slPrice,
                    tpPrice: vState.openPosition.tpPrice,
                    slTrigger: vState.openPosition.slTrigger,
                    tpTrigger: vState.openPosition.tpTrigger
                }
            });
            vState.openPosition.refId = vState.openPosition.refId || vState.pendingOrder.refId;
            vState.openPosition.slPrice = vState.openPosition.slPrice || vState.pendingOrder.slPrice;
            vState.openPosition.fvgSlPrice = vState.openPosition.fvgSlPrice || vState.pendingOrder.fvgSlPrice || vState.pendingOrder.slPrice;
            vState.openPosition.tpPrice = vState.openPosition.tpPrice || vState.pendingOrder.tpPrice;
            vState.openPosition.standardTpPrice = vState.openPosition.standardTpPrice || vState.pendingOrder.standardTpPrice || vState.pendingOrder.tpPrice;
            vState.openPosition.tpBasis = vState.openPosition.tpBasis || vState.pendingOrder.tpBasis;
            vState.openPosition.maxSlPercent = vState.openPosition.maxSlPercent || vState.pendingOrder.maxSlPercent;
            vState.openPosition.maxSlPoints = vState.openPosition.maxSlPoints || vState.pendingOrder.maxSlPoints;
            vState.openPosition.maxSlPriceRef = vState.openPosition.maxSlPriceRef || vState.pendingOrder.maxSlPriceRef;
            vState.pendingOrder = null;
        }
    }

    if (objOpenPosition) {
        const objAttached = getAttachedProtectiveOrders(arrOpenOrders, vState.openPosition?.refId || vOwnedRef);
        vState.openPosition = {
            positionId: getRowPositionId(objOpenPosition),
            refId: vState.openPosition?.refId || vOwnedRef,
            side: toText(objOpenPosition.positionType || objOpenPosition.side).toUpperCase() === "SHORT" ? "SELL" : "BUY",
            quantityBtc: getRowQty(objOpenPosition),
            entryPrice: getRowNumber(objOpenPosition, ["entryPrice", "avgEntryPrice"]),
            slPrice: vState.openPosition?.slPrice || 0,
            fvgSlPrice: vState.openPosition?.fvgSlPrice || 0,
            tpPrice: vState.openPosition?.tpPrice || 0,
            standardTpPrice: vState.openPosition?.standardTpPrice || 0,
            tpBasis: vState.openPosition?.tpBasis || "multiple",
            slTrigger: getProtectiveTrigger(objAttached.slOrder) || vState.openPosition?.slTrigger || 0,
            tpTrigger: getProtectiveTrigger(objAttached.tpOrder) || vState.openPosition?.tpTrigger || 0,
            slClientOrderId: getRowClientOrderId(objAttached.slOrder || {}) || vState.openPosition?.slClientOrderId || "",
            tpClientOrderId: getRowClientOrderId(objAttached.tpOrder || {}) || vState.openPosition?.tpClientOrderId || "",
            maxSlPercent: vState.openPosition?.maxSlPercent || 0,
            maxSlPoints: vState.openPosition?.maxSlPoints || 0,
            maxSlPriceRef: vState.openPosition?.maxSlPriceRef || 0,
            openedAt: vState.openPosition?.openedAt || getRowTime(objOpenPosition)
        };
    }

    const vOwnedRefForProtection = vState.openPosition?.refId || vState.pendingOrder?.refId || vOwnedRef;
    const arrMatchingProtection = arrOpenOrders.filter((r) =>
        isFvgLiveRefId(getRowRefId(r))
        && (!vOwnedRefForProtection || getRowRefId(r) === vOwnedRefForProtection)
        && (getRowSubType(r) === "TAKE_PROFIT" || getRowSubType(r) === "STOP_LOSS")
    );
    const bProtectiveOrdersPresent = !objOpenPosition || arrMatchingProtection.length > 0;
    if (objOpenPosition && !bProtectiveOrdersPresent) {
        const vMsg = `Warning: no Shark attached TP/SL orders found for position ${getRowPositionId(objOpenPosition)} (refId ${vOwnedRefForProtection}). Position is still protected by Shark's native TP/SL at fill; check Shark UI.`;
        arrNotes.push(vMsg);
        vState.lastError = vMsg;
    }
    else if (!objOpenPosition && !vState.pendingOrder) {
        vState.lastError = "";
    }

    vState.lastSyncAt = Date.now();
    return {
        tradeState: vState,
        lossAmount: vLossAmount,
        nextQty: vNextQty,
        lossStreak: vLossStreak,
        events: arrEvents,
        notes: arrNotes,
        protectiveOrdersPresent: bProtectiveOrdersPresent
    };
}
