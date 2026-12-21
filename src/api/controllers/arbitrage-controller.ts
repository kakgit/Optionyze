import type { Request, Response } from "express";
import { getArbitrageSnapshot } from "../../services/arbitrage-scanner";
import { getDeltaFuturesPrices } from "../../services/delta-options-client";

function parseBoolean(pValue: unknown, pFallback: boolean): boolean {
    const v = String(pValue ?? "").trim().toLowerCase();
    if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
    if (v === "0" || v === "false" || v === "no" || v === "off") return false;
    return pFallback;
}

export async function getArbitrageSnapshotController(req: Request, res: Response): Promise<void> {
    try {
        const vHideItm = parseBoolean(req.query.hideItm, true);
        const vDaily = parseBoolean(req.query.daily, true);
        const vNextDay = parseBoolean(req.query.nextDay, true);
        const vWeekly = parseBoolean(req.query.weekly, true);
        const vNextWeek = parseBoolean(req.query.nextWeek, true);
        const vFresh = parseBoolean(req.query.fresh, false);
        const objSnapshot = await getArbitrageSnapshot({
            hideItm: vHideItm,
            daily: vDaily,
            nextDay: vNextDay,
            weekly: vWeekly,
            nextWeek: vNextWeek
        }, { forceRefresh: vFresh });
        res.json({
            status: "success",
            data: objSnapshot
        });
    } catch (objError) {
        const vMessage = objError instanceof Error ? objError.message : "Unable to load arbitrage snapshot.";
        res.status(500).json({
            status: "error",
            message: vMessage
        });
    }
}

export async function getArbitragePricesController(_req: Request, res: Response): Promise<void> {
    try {
        const objPrices = await getDeltaFuturesPrices();
        res.json({
            status: "success",
            data: {
                btcUsd: objPrices.btcUsd,
                ethUsd: objPrices.ethUsd,
                generatedAt: new Date().toISOString()
            }
        });
    } catch (objError) {
        const vMessage = objError instanceof Error ? objError.message : "Unable to load prices.";
        res.status(500).json({ status: "error", message: vMessage });
    }
}
