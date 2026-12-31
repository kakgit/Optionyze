/**
 * Consecutive-loss tracking for the "Martingale - 2 Step" money management mode.
 *
 * In this mode the lot quantity doubles only after every 2nd consecutive loss
 * (streak 2, 4, 6, 8, ...). Any winning close resets the streak to 0.
 * Other modes keep streak at 0 so no stale counter survives a mode switch.
 */

export type FvgLossStreakMultiType = "flat" | "martingale" | "martingale_2step" | "step";

export function normalizeFvgLossStreak(pValue: unknown): number {
    const vRaw = Number(pValue);
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return 0;
    }
    return Math.min(1000, Math.floor(vRaw));
}

export function resolveFvgLossStreakAfterClose(
    pMultiType: FvgLossStreakMultiType,
    pStreakBefore: number,
    pNetPnl: number
): number {
    if (pMultiType !== "martingale_2step") {
        return 0;
    }
    if (pNetPnl < 0) {
        return Math.min(1000, normalizeFvgLossStreak(pStreakBefore) + 1);
    }
    return 0;
}

export function shouldDoubleOnMartingale2StepLoss(pStreakAfterClose: number): boolean {
    return normalizeFvgLossStreak(pStreakAfterClose) > 0
        && normalizeFvgLossStreak(pStreakAfterClose) % 2 === 0;
}
