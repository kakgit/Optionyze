import type { Request, Response } from "express";
import { getFvgDemoPageState } from "./fvg-demo-controller";
import { getFvgDemoPageState as getFvgOptionsDemoPageState } from "./fvg-options-demo-controller";
import { getFvgLivePageState } from "./fvg-live-controller";
import { FVG_TIMEFRAME_OPTIONS } from "../../services/fvg-detector";

const gRollingFuturesTelegramEventTypes = [
    "engine_started",
    "engine_stopped",
    "engine_error",
    "strategy_executed",
    "future_opened",
    "future_closed",
    "option_opened",
    "reentry_opened",
    "option_closed",
    "sl_triggered",
    "tp_triggered",
    "kill_switch"
] as const;

export function renderCoveredOptionsPage(req: Request, res: Response): void {
    res.render("covered-options", {
        pageTitle: "Covered Options - Live | Optionyze",
        pageVariant: "live",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper",
        rollingTelegramEventTypes: gRollingFuturesTelegramEventTypes
    });
}

export function renderCryptoScalperPage(req: Request, res: Response): void {
    res.render("crypto-scalper", {
        pageTitle: "Crypto Scalper - Live | Optionyze",
        pageVariant: "live",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper",
        rollingTelegramEventTypes: gRollingFuturesTelegramEventTypes
    });
}

export function renderRenkoOptionsPage(req: Request, res: Response): void {
    res.render("covered-options", {
        pageTitle: "Renko Options - Live | Optionyze",
        pageVariant: "renko",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper",
        rollingTelegramEventTypes: gRollingFuturesTelegramEventTypes
    });
}

export function renderOptionsDemoPage(req: Request, res: Response): void {
    res.render("covered-options", {
        pageTitle: "Options Demo | Optionyze",
        pageVariant: "demo",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper"
    });
}

// Calendar Spread renders its own dedicated view (src/views/calendar-spread.ejs)
// rather than the shared covered-options template, so the Calendar Spread markup
// is fully independent from every other page.
export function renderCalendarSpreadPage(req: Request, res: Response): void {
    res.render("calendar-spread", {
        pageTitle: "Calendar Spread | Optionyze",
        pageVariant: "demo",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper"
    });
}

export function renderOptionHedgedFuturesPage(req: Request, res: Response): void {
    res.render("option-hedged-futures", {
        pageTitle: "Option Hedged Futures | Optionyze",
        pageVariant: "demo",
        currentAccount: req.authAccount,
        defaultUserId: req.authAccount?.accountId || "demo-paper"
    });
}

export async function renderFvgDemoPage(req: Request, res: Response): Promise<void> {
    try {
        const objFvgState = await getFvgDemoPageState(req);
        res.render("fvg-demo", {
            pageTitle: "FVG Demo | Optionyze",
            pageVariant: "demo",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "demo-paper",
            fvgAutoTraderEnabled: objFvgState.autoTraderEnabled,
            fvgTimeframe: objFvgState.timeframe,
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: objFvgState.payload
        });
    }
    catch (_objError) {
        res.render("fvg-demo", {
            pageTitle: "FVG Demo | Optionyze",
            pageVariant: "demo",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "demo-paper",
            fvgAutoTraderEnabled: false,
            fvgTimeframe: "5m",
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: {
                symbol: "BTCUSD",
                timeframe: "5m",
                timeframeLabel: "5M",
                autoTraderEnabled: false,
                paperTradeTpMultiple: 2,
                paperTradeStartQty: 1,
                paperTradeMinFvgPoints: 30,
                paperTradeMaxFvgPoints: 60,
                paperTradeSideMode: "same",
                paperTradeDirection: "both",
                paperTradeMultiType: "flat",
                paperTradeNextQty: 1,
                paperTradeLossAmount: 0,
                paperTradeRecoveryMultiplier: 1.5,
                paperTradeMaxSlPoints: 50,
                bullish: null,
                bearish: null,
                swingHigh: null,
                swingLow: null,
                messages: [
                    "Auto Trader OFF — FVG calculation paused.",
                    "No Bullish FVG found in the last 20 completed 5M candles.",
                    "No Bearish FVG found in the last 20 completed 5M candles.",
                    "No confirmed Swing High in the last 20 completed 5M candles.",
                    "No confirmed Swing Low in the last 20 completed 5M candles."
                ],
                statusText: "Paused — Auto Trader OFF",
                scannedAt: 0
            }
        });
    }
}

export async function renderFvgLivePage(req: Request, res: Response): Promise<void> {
    try {
        const objFvgState = await getFvgLivePageState(req);
        res.render("fvg-live", {
            pageTitle: "FVG Live | Optionyze",
            pageVariant: "live",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "",
            fvgAutoTraderEnabled: objFvgState.autoTraderEnabled,
            fvgTimeframe: objFvgState.timeframe,
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: objFvgState.payload
        });
    }
    catch (_objError) {
        res.render("fvg-live", {
            pageTitle: "FVG Live | Optionyze",
            pageVariant: "live",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "",
            fvgAutoTraderEnabled: false,
            fvgTimeframe: "5m",
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: {
                symbol: "BTCUSDT",
                timeframe: "5m",
                timeframeLabel: "5M",
                autoTraderEnabled: false,
                liveOrdersArmed: false,
                selectedApiProfileId: "",
                connectionState: "not_selected",
                connectionMessage: "",
                sharkApiProfiles: [],
                paperTradeTpMultiple: 2,
                paperTradeStartQty: 3,
                paperTradeMinFvgPoints: 30,
                paperTradeMaxFvgPoints: 60,
                paperTradeSideMode: "same",
                paperTradeDirection: "both",
                paperTradeMultiType: "flat",
                paperTradeNextQty: 3,
                paperTradeLossAmount: 0,
                paperTradeRecoveryMultiplier: 1.5,
                paperTradeMaxSlPoints: 50,
                bullish: null,
                bearish: null,
                swingHigh: null,
                swingLow: null,
                quote: null,
                messages: [
                    "Auto Trader OFF — FVG calculation paused.",
                    "No Bullish FVG found in the last 20 completed 5M candles.",
                    "No Bearish FVG found in the last 20 completed 5M candles.",
                    "No confirmed Swing High in the last 20 completed 5M candles.",
                    "No confirmed Swing Low in the last 20 completed 5M candles."
                ],
                statusText: "Paused — Auto Trader OFF",
                scannedAt: 0
            }
        });
    }
}

export async function renderFvgOptionsDemoPage(req: Request, res: Response): Promise<void> {
    try {
        const objFvgState = await getFvgOptionsDemoPageState(req);
        res.render("fvg-options-demo", {
            pageTitle: "FVG Options Demo | Optionyze",
            pageVariant: "demo",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "demo-paper",
            fvgAutoTraderEnabled: objFvgState.autoTraderEnabled,
            fvgTimeframe: objFvgState.timeframe,
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: objFvgState.payload
        });
    }
    catch (_objError) {
        res.render("fvg-options-demo", {
            pageTitle: "FVG Options Demo | Optionyze",
            pageVariant: "demo",
            currentAccount: req.authAccount,
            defaultUserId: req.authAccount?.accountId || "demo-paper",
            fvgAutoTraderEnabled: false,
            fvgTimeframe: "5m",
            fvgTimeframeOptions: FVG_TIMEFRAME_OPTIONS,
            fvgPayload: {
                symbol: "BTCUSD",
                timeframe: "5m",
                timeframeLabel: "5M",
                autoTraderEnabled: false,
                paperTradeTpMultiple: 2,
                paperTradeStartQty: 1,
                paperTradeMinFvgPoints: 30,
                paperTradeMaxFvgPoints: 60,
                paperTradeSideMode: "same",
                paperTradeDirection: "both",
                paperTradeMultiType: "flat",
                paperTradeNextQty: 1,
                paperTradeLossAmount: 0,
                paperTradeRecoveryMultiplier: 1.5,
                paperTradeMaxSlPoints: 50,
                manualOptionAction: "sell",
                manualOptionLegs: "both",
                manualOptionExpiryType: "6",
                manualOptionExpiry: "",
                manualOptionNewD: 0.33,
                manualOptionSlPct: 20,
                manualOptionTpBrokMultiple: 3,
                bullish: null,
                bearish: null,
                swingHigh: null,
                swingLow: null,
                messages: [
                    "Auto Trader OFF — FVG calculation paused.",
                    "No Bullish FVG found in the last 20 completed 5M candles.",
                    "No Bearish FVG found in the last 20 completed 5M candles.",
                    "No confirmed Swing High in the last 20 completed 5M candles.",
                    "No confirmed Swing Low in the last 20 completed 5M candles."
                ],
                statusText: "Paused — Auto Trader OFF",
                scannedAt: 0
            }
        });
    }
}

export function renderArbitragePage(req: Request, res: Response): void {
    res.render("arbitrage", {
        pageTitle: "Arbitrage | Optionyze",
        currentAccount: req.authAccount
    });
}
