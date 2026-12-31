/**
 * Percentage-based Max SL conversion shared by FVG Live and FVG Demo.
 *
 * The user configures Max SL as a percentage of the live BTC futures price
 * (e.g. 0.1%, 0.5%, 1%, 2%). Points are rounded to 0 decimals (nearest
 * integer) and capped to the same upper bound as the legacy points setting.
 *
 * Example at 48,656: 0.1% -> 49 pts, 0.5% -> 243 pts, 1% -> 487 pts,
 * 2% -> 973 pts.
 */

export const FVG_DEFAULT_MAX_SL_PERCENT = 0.1;
export const FVG_MIN_MAX_SL_PERCENT = 0.01;
export const FVG_MAX_MAX_SL_PERCENT = 10;
export const FVG_MAX_SL_POINTS_CAP = 1000000;

export function normalizeFvgMaxSlPercent(pValue: unknown): number {
    const vRaw = Number(String(pValue == null ? "" : pValue).trim());
    if (!Number.isFinite(vRaw) || vRaw <= 0) {
        return FVG_DEFAULT_MAX_SL_PERCENT;
    }
    return Number(Math.min(FVG_MAX_MAX_SL_PERCENT, Math.max(FVG_MIN_MAX_SL_PERCENT, vRaw)).toFixed(3));
}

export function calculateFvgMaxSlPoints(pPercent: number, pFuturesPrice: number): number {
    const vPercent = normalizeFvgMaxSlPercent(pPercent);
    const vPrice = Number(pFuturesPrice);
    if (!Number.isFinite(vPrice) || vPrice <= 0) {
        return 0;
    }
    const vPoints = Math.round((vPercent / 100) * vPrice);
    return Math.min(FVG_MAX_SL_POINTS_CAP, Math.max(1, vPoints));
}

export function deriveFvgMaxSlPercent(pPoints: number, pFuturesPrice: number): number {
    const vPoints = Number(pPoints);
    const vPrice = Number(pFuturesPrice);
    if (!Number.isFinite(vPoints) || vPoints <= 0 || !Number.isFinite(vPrice) || vPrice <= 0) {
        return FVG_DEFAULT_MAX_SL_PERCENT;
    }
    return normalizeFvgMaxSlPercent(Number(((vPoints / vPrice) * 100).toFixed(3)));
}

export function formatFvgMaxSlHint(pPercent: number, pFuturesPrice: number): string {
    const vPercentText = String(normalizeFvgMaxSlPercent(pPercent));
    const vPoints = calculateFvgMaxSlPoints(pPercent, pFuturesPrice);
    const vPrice = Number(pFuturesPrice);
    if (!vPoints || !Number.isFinite(vPrice) || vPrice <= 0) {
        return `${vPercentText}% · awaiting futures price`;
    }
    const vPriceText = vPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `≈ ${vPoints} pts @ ${vPriceText}`;
}
