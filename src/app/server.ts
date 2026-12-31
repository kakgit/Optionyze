import { loadLocalEnv } from "./load-env";
loadLocalEnv();

import express from "express";
import dns from "node:dns";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import WebSocket, { WebSocketServer } from "ws";
import { createApiRouter } from "../api/routes";
import { RunnerManager } from "../runners/runner-manager";
import { getServerId } from "../runtime/server-runtime";
import { releaseWebSocketClient, releaseWebSocketMonitor, trackWebSocketClient, trackWebSocketMonitor } from "../runtime/websocket-registry";
import { ensurePostgresSchema, isPostgresConfigured } from "../storage/postgres";
import { ensureSurvivalPostgresSchema } from "../storage/survival-postgres";
import { getAccountById } from "../storage/accounts-store";
import { getSessionById, getSessionCookieName } from "../storage/sessions-store";
import {
    renderCoveredOptionsPage,
    renderCryptoScalperPage,
    renderRenkoOptionsPage,
    renderOptionsDemoPage,
    renderCalendarSpreadPage,
    renderOptionHedgedFuturesPage,
    renderFvgDemoPage,
    renderFvgLivePage,
    renderFvgOptionsDemoPage,
    renderArbitragePage
} from "../api/controllers/strategyfo-paper-controller";
import { renderManageTradesPage } from "../api/controllers/users-controller";
import { buildOpenPositionsPayload, recoverRollingFuturesLtAutoTraderCycles, syncCoveredOptionsRenkoRuntimeAndMaybeAutoTrade, syncOptionsScalperRenkoRuntimeAndMaybeAutoTrade, syncCalendarSpreadRenkoRuntimeAndMaybeAutoTrade, syncOptionHedgedFuturesRenkoRuntimeAndMaybeAutoTrade } from "../api/controllers/rolling-futures-lt-controller";
import { syncFvgDemoBackgroundScans } from "../api/controllers/fvg-demo-controller";
import { syncFvgDemoBackgroundScans as syncFvgOptionsDemoBackgroundScans } from "../api/controllers/fvg-options-demo-controller";
import { syncFvgLiveBackgroundScans } from "../api/controllers/fvg-live-controller";
import { getArbitrageSnapshot } from "../services/arbitrage-scanner";
import { loadRollingFuturesLtRuntime } from "../storage/rolling-futures-lt-runtime-store";
import { ensureLiveTickerSymbols, getLiveMarketSnapshot } from "../strategies/rolling-options-pt-de/market-data";
import type { RollingOptionsPtDeConfig } from "../strategies/rolling-options-pt-de/types";
import {
    changePassword,
    renderChangePasswordPage,
    renderDashboardPage,
    renderSignInPage,
    sendTelegramSignUpTest,
    renderSignUpPage,
    signInAccount,
    signOutAccount,
    signUpAccount
} from "../api/controllers/auth-controller";
import { renderMngUsersPage } from "../api/controllers/users-controller";
import { renderDeltaExchangeApiPage, renderMyProfilePage, sendTelegramProfileTest, updateMyProfile } from "../api/controllers/account-controller";
import {
    attachSurvivalAdminContext,
    attachAuthContext,
    requireAdminPage,
    requireAuthPage,
    requireFreshPasswordPage,
    requireGuestPage,
    requireSurvivalAdminGuestPage,
    requireSurvivalAdminPage
} from "../api/middleware/auth-middleware";
import { ensureBootstrapAdminAccount } from "../storage/accounts-store";
import { cleanupExpiredSessions } from "../storage/sessions-store";
import { cleanupExpiredSurvivalAdminSessions } from "../storage/survival-admin-store";
import { ensureTelegramWebhookRegistered } from "../api/controllers/rolling-futures-lt-controller";
import {
    renderSurvivalAdminDashboardPage,
    renderSurvivalAdminRunningUsersPage,
    renderSurvivalAdminSignInPage,
    signInSurvivalAdmin,
    signOutSurvivalAdmin
} from "../api/controllers/survival-admin-controller";

dns.setDefaultResultOrder("ipv4first");

function normalizeDemoRenkoSymbol(value: unknown): "BTC" | "ETH" {
    return String(value || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
}

function getDemoRenkoContractName(symbol: "BTC" | "ETH"): string {
    return symbol === "ETH" ? "ETHUSD" : "BTCUSD";
}

function getDemoRenkoLotSize(symbol: "BTC" | "ETH"): number {
    return symbol === "ETH" ? 0.01 : 0.001;
}

// Maps an open-positions WebSocket path to the strategy code it is allowed to
// stream. Returning "" means the path is not an open-positions stream.
function resolveOpenPositionsStreamStrategyCode(pathname: string): "" | "calendar-spread" | "option-hedged-futures" {
    if (pathname === "/ws/calendar-spread/open-positions") {
        return "calendar-spread";
    }
    if (pathname === "/ws/option-hedged-futures/open-positions") {
        return "option-hedged-futures";
    }
    return "";
}

function readCookieValue(headerValue: string | undefined, cookieName: string): string {
    const source = String(headerValue || "");
    if (!source) {
        return "";
    }
    for (const cookiePart of source.split(";")) {
        const [rawName, ...rawValueParts] = cookiePart.split("=");
        if (String(rawName || "").trim() !== cookieName) {
            continue;
        }
        return decodeURIComponent(rawValueParts.join("=").trim());
    }
    return "";
}

async function bootstrap(): Promise<void> {
    const app = express();
    const port = Number(process.env.PORT || 3001);
    const runnerManager = new RunnerManager();

    await ensurePostgresSchema();
    await ensureSurvivalPostgresSchema();
    await ensureBootstrapAdminAccount();
    await cleanupExpiredSessions();
    await cleanupExpiredSurvivalAdminSessions();
    await runnerManager.hydrate();
    await recoverRollingFuturesLtAutoTraderCycles();
    await syncFvgDemoBackgroundScans();
    await syncFvgLiveBackgroundScans();
    await syncFvgOptionsDemoBackgroundScans();
    await ensureTelegramWebhookRegistered();

    setInterval(() => {
        void syncFvgDemoBackgroundScans().catch((objError) => {
            console.error("[fvg-demo] Background scan loop failed:", objError instanceof Error ? objError.message : objError);
        });
        void syncFvgLiveBackgroundScans().catch((objError) => {
            console.error("[fvg-live] Background scan loop failed:", objError instanceof Error ? objError.message : objError);
        });
        void syncFvgOptionsDemoBackgroundScans().catch((objError) => {
            console.error("[fvg-options-demo] Background scan loop failed:", objError instanceof Error ? objError.message : objError);
        });
    }, 15000);

    app.set("view engine", "ejs");
    app.set("views", path.resolve(process.cwd(), "src", "views"));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(express.static(path.resolve(process.cwd(), "public")));
    app.use(attachAuthContext);
    app.use(attachSurvivalAdminContext);

    app.get("/", (_req, res) => {
        res.render("home", {
            storageMode: isPostgresConfigured() ? "PostgreSQL" : "JSON MVP"
        });
    });
    app.get("/signin", requireGuestPage, renderSignInPage);
    app.get("/signup", requireGuestPage, renderSignUpPage);
    app.post("/auth/signin", signInAccount);
    app.post("/auth/signup/test-telegram", sendTelegramSignUpTest);
    app.post("/auth/signup", signUpAccount);
    app.post("/auth/signout", requireAuthPage, async (req, res) => {
        await signOutAccount(req, res);
    });
    app.get("/survival-admin/signin", requireSurvivalAdminGuestPage, renderSurvivalAdminSignInPage);
    app.post("/survival-admin/signin", signInSurvivalAdmin);
    app.post("/survival-admin/signout", requireSurvivalAdminPage, async (req, res) => {
        await signOutSurvivalAdmin(req, res);
    });
    app.get("/survival-admin/dashboard", requireSurvivalAdminPage, renderSurvivalAdminDashboardPage);
    app.get("/survival-admin/running-users", requireSurvivalAdminPage, renderSurvivalAdminRunningUsersPage);
    app.get("/dashboard", requireAuthPage, requireFreshPasswordPage, renderDashboardPage);
    app.get("/covered-options", requireAuthPage, requireFreshPasswordPage, renderCoveredOptionsPage);
    app.get("/crypto-scalper", requireAuthPage, requireFreshPasswordPage, renderCryptoScalperPage);
    app.get("/renko-options", requireAuthPage, requireFreshPasswordPage, renderRenkoOptionsPage);
    app.get("/options-demo", requireAuthPage, requireFreshPasswordPage, renderOptionsDemoPage);
    app.get("/calendar-spread", requireAuthPage, requireFreshPasswordPage, renderCalendarSpreadPage);
    app.get("/option-hedged-futures", requireAuthPage, requireFreshPasswordPage, renderOptionHedgedFuturesPage);
    app.get("/fvg-demo", requireAuthPage, requireFreshPasswordPage, renderFvgDemoPage);
    app.get("/fvg-live", requireAuthPage, requireFreshPasswordPage, renderFvgLivePage);
    app.get("/fvg-options-demo", requireAuthPage, requireFreshPasswordPage, renderFvgOptionsDemoPage);
    app.get("/arbitrage", requireAuthPage, requireFreshPasswordPage, renderArbitragePage);
app.get("/manage-trades", requireAuthPage,
requireFreshPasswordPage, requireAdminPage,
renderManageTradesPage);
    app.get("/mngusers", requireAuthPage, requireFreshPasswordPage, requireAdminPage, renderMngUsersPage);
    app.get("/account/profile", requireAuthPage, renderMyProfilePage);
    app.post("/account/profile", requireAuthPage, async (req, res) => {
        await updateMyProfile(req, res);
    });
    app.post("/account/profile/test-telegram", requireAuthPage, async (req, res) => {
        await sendTelegramProfileTest(req, res);
    });
    app.get("/account/delta-exchange-api", requireAuthPage, requireFreshPasswordPage, renderDeltaExchangeApiPage);
    app.get("/account/change-password", requireAuthPage, renderChangePasswordPage);
    app.post("/auth/change-password", requireAuthPage, async (req, res) => {
        await changePassword(req, res);
    });
    app.use("/api", createApiRouter(runnerManager));

    const server = createServer(app);
    const websocketServer = new WebSocketServer({ noServer: true });

    server.on("upgrade", async (req, socket, head) => {
        try {
            const objUrl = new URL(String(req.url || ""), "http://localhost");
            const vIsStatusSocket = objUrl.pathname === "/ws/status";
            const vIsArbitrageSocket = objUrl.pathname === "/ws/arbitrage/stream";
            if (!vIsStatusSocket && !vIsArbitrageSocket && objUrl.pathname !== "/ws/options-demo/renko" && objUrl.pathname !== "/ws/covered-options/renko" && objUrl.pathname !== "/ws/calendar-spread/renko" && objUrl.pathname !== "/ws/calendar-spread/open-positions" && objUrl.pathname !== "/ws/option-hedged-futures/renko" && objUrl.pathname !== "/ws/option-hedged-futures/open-positions") {
                socket.destroy();
                return;
            }
            const vSessionId = readCookieValue(req.headers.cookie, getSessionCookieName());
            if (!vSessionId) {
                socket.destroy();
                return;
            }
            const objSession = await getSessionById(vSessionId);
            if (!objSession) {
                socket.destroy();
                return;
            }
            const objAccount = await getAccountById(objSession.accountId);
            if (!objAccount || !objAccount.isActive) {
                socket.destroy();
                return;
            }
            websocketServer.handleUpgrade(req, socket, head, (ws) => {
                websocketServer.emit("connection", ws, req, objAccount.accountId);
            });
        }
        catch (objError) {
            console.error("[renko-ws] upgrade failed:", objError);
            socket.destroy();
        }
    });

    websocketServer.on("connection", (ws: WebSocket, req: IncomingMessage, userId: string) => {
        const objUrl = new URL(String(req.url || ""), "http://localhost");
        // The status socket is a heartbeat-only connection used by the header
        // badge. It carries no market data, so it is tracked separately from
        // the strategy data streams.
        if (objUrl.pathname === "/ws/status") {
            trackWebSocketMonitor();
            ws.on("close", () => {
                releaseWebSocketMonitor();
            });
            ws.on("error", () => {
                // "close" always follows "error", so the counter is released
                // there to avoid double-decrementing it.
            });
            return;
        }

        trackWebSocketClient();
        ws.on("close", () => {
            releaseWebSocketClient();
        });
        ws.on("error", () => {
            // The "close" event always follows "error", so the counter is
            // released there to avoid double-decrementing it.
        });

        if (objUrl.pathname === "/ws/arbitrage/stream") {
            let closed = false;
            let timerRef: NodeJS.Timeout | null = null;
            let tickInFlight = false;
            let tickPending = false;
            const vHideItmRaw = String(objUrl.searchParams.get("hideItm") ?? "1").trim().toLowerCase();
            const vHideItm = !(vHideItmRaw === "0" || vHideItmRaw === "false" || vHideItmRaw === "off" || vHideItmRaw === "no");
            const parseBoolParam = (pName: string, pDefault: boolean): boolean => {
                const vRaw = String(objUrl.searchParams.get(pName) ?? (pDefault ? "1" : "0")).trim().toLowerCase();
                if (vRaw === "1" || vRaw === "true" || vRaw === "yes" || vRaw === "on") return true;
                if (vRaw === "0" || vRaw === "false" || vRaw === "no" || vRaw === "off") return false;
                return pDefault;
            };
            const vDaily = parseBoolParam("daily", true);
            const vNextDay = parseBoolParam("nextDay", true);
            const vWeekly = parseBoolParam("weekly", true);
            const vNextWeek = parseBoolParam("nextWeek", true);
            const vFresh = parseBoolParam("fresh", false);

            const sendTick = async (): Promise<void> => {
                if (closed || ws.readyState !== WebSocket.OPEN) {
                    return;
                }
                try {
                    const objSnapshot = await getArbitrageSnapshot({
                        hideItm: vHideItm,
                        daily: vDaily,
                        nextDay: vNextDay,
                        weekly: vWeekly,
                        nextWeek: vNextWeek
                    }, { forceRefresh: vFresh });
                    if (closed || ws.readyState !== WebSocket.OPEN) {
                        return;
                    }
                    ws.send(JSON.stringify({ type: "arbitrage_snapshot", data: objSnapshot }));
                } catch (objError) {
                    if (!closed && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({
                            type: "arbitrage_error",
                            message: objError instanceof Error ? objError.message : "Unable to load arbitrage snapshot."
                        }));
                    }
                }
            };

            const scheduleTick = (): void => {
                if (closed) {
                    return;
                }
                if (tickInFlight) {
                    tickPending = true;
                    return;
                }
                tickInFlight = true;
                void sendTick().finally(() => {
                    tickInFlight = false;
                    if (!closed && tickPending) {
                        tickPending = false;
                        scheduleTick();
                    }
                });
            };

            ws.on("close", () => {
                closed = true;
                if (timerRef) {
                    clearInterval(timerRef);
                    timerRef = null;
                }
            });
            ws.on("error", () => {
                if (timerRef) {
                    clearInterval(timerRef);
                    timerRef = null;
                }
            });

            scheduleTick();
            timerRef = setInterval(scheduleTick, 2000);
            return;
        }

        // Dedicated open-positions push streams. Each path is bound to its own
        // strategy code, so the positions streamed to Calendar Spread come only
        // from the calendar-spread partition and the positions streamed to Option
        // Hedged Futures come only from the option-hedged-futures partition.
        const vOpenPositionsStrategyCode = resolveOpenPositionsStreamStrategyCode(objUrl.pathname);
        if (vOpenPositionsStrategyCode) {
            let closed = false;
            let timerRef: NodeJS.Timeout | null = null;
            let tickInFlight = false;
            let tickPending = false;
            const vStreamPrefix = vOpenPositionsStrategyCode === "calendar-spread" ? "calendar_spread" : "option_hedged_futures";

            const sendTick = async (): Promise<void> => {
                if (closed || ws.readyState !== WebSocket.OPEN) {
                    return;
                }
                try {
                    const objTrackedOpenPositions = await buildOpenPositionsPayload(userId, vOpenPositionsStrategyCode);
                    if (closed || ws.readyState !== WebSocket.OPEN) {
                        return;
                    }
                    ws.send(JSON.stringify({
                        type: `${vStreamPrefix}_open_positions_state`,
                        userId,
                        trackedOpenPositions: objTrackedOpenPositions
                    }));
                }
                catch (objError) {
                    if (!closed && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({
                            type: `${vStreamPrefix}_open_positions_error`,
                            userId,
                            message: objError instanceof Error ? objError.message : "Unable to load demo open positions."
                        }));
                    }
                }
            };

            const scheduleTick = (): void => {
                if (closed) {
                    return;
                }
                if (tickInFlight) {
                    tickPending = true;
                    return;
                }
                tickInFlight = true;
                void sendTick().finally(() => {
                    tickInFlight = false;
                    if (!closed && tickPending) {
                        tickPending = false;
                        scheduleTick();
                    }
                });
            };

            ws.on("close", () => {
                closed = true;
                if (timerRef) {
                    clearInterval(timerRef);
                    timerRef = null;
                }
            });
            ws.on("error", () => {
                if (timerRef) {
                    clearInterval(timerRef);
                    timerRef = null;
                }
            });
            scheduleTick();
            timerRef = setInterval(scheduleTick, 2000);
            return;
        }
        const symbol = normalizeDemoRenkoSymbol(objUrl.searchParams.get("symbol"));
        const contractName = getDemoRenkoContractName(symbol);
        const lotSize = getDemoRenkoLotSize(symbol);
        const bCoveredRenkoSocket = objUrl.pathname === "/ws/covered-options/renko";
        const bCalendarSpreadSocket = objUrl.pathname === "/ws/calendar-spread/renko";
        const bOptionHedgedFuturesSocket = objUrl.pathname === "/ws/option-hedged-futures/renko";
        const vRenkoStrategyCode = bCoveredRenkoSocket
            ? "covered-options"
            : (bCalendarSpreadSocket ? "calendar-spread" : (bOptionHedgedFuturesSocket ? "option-hedged-futures" : "options-scalper"));
        let closed = false;
        let timerRef: NodeJS.Timeout | null = null;
        let tickInFlight = false;
        let tickPending = false;

        ensureLiveTickerSymbols([contractName]);

        const sendTick = async (): Promise<void> => {
            if (closed || ws.readyState !== WebSocket.OPEN) {
                return;
            }
            try {
                const objSnapshot = await getLiveMarketSnapshot({
                    symbol,
                    contractName,
                    lotSize,
                    futureQty: 1,
                    futureOrderType: "market_order",
                    action: "buy",
                    legSide: "ce",
                    expiryMode: "1",
                    expiryDate: "",
                    optionQty: 1,
                    redOptionQtyPct: 100,
                    greenOptionQtyPct: 100,
                    newDelta: 0.53,
                    reDelta: 0.53,
                    deltaTakeProfit: 0.15,
                    deltaStopLoss: 0.85,
                    reEnter: false,
                    addOneLotFuture: false,
                    renkoEnabled: true,
                    renkoStepPoints: 10,
                    renkoPriceSource: "spot_price",
                    loopSeconds: 1
                });
                const objSync = bCoveredRenkoSocket
                    ? await syncCoveredOptionsRenkoRuntimeAndMaybeAutoTrade(userId, {
                        spotPrice: objSnapshot.spotPrice,
                        futuresPrice: objSnapshot.futuresPrice,
                        bestBidPrice: objSnapshot.bestBidPrice,
                        bestAskPrice: objSnapshot.bestAskPrice
                    })
                    : (bCalendarSpreadSocket
                            ? await syncCalendarSpreadRenkoRuntimeAndMaybeAutoTrade(userId, {
                                spotPrice: objSnapshot.spotPrice,
                                futuresPrice: objSnapshot.futuresPrice,
                                bestBidPrice: objSnapshot.bestBidPrice,
                                bestAskPrice: objSnapshot.bestAskPrice
                            })
                            : (bOptionHedgedFuturesSocket
                                    ? await syncOptionHedgedFuturesRenkoRuntimeAndMaybeAutoTrade(userId, {
                                        spotPrice: objSnapshot.spotPrice,
                                        futuresPrice: objSnapshot.futuresPrice,
                                        bestBidPrice: objSnapshot.bestBidPrice,
                                        bestAskPrice: objSnapshot.bestAskPrice
                                    })
                                    : await syncOptionsScalperRenkoRuntimeAndMaybeAutoTrade(userId, {
                                        spotPrice: objSnapshot.spotPrice,
                                        futuresPrice: objSnapshot.futuresPrice,
                                        bestBidPrice: objSnapshot.bestBidPrice,
                                        bestAskPrice: objSnapshot.bestAskPrice
                                    })));
                const objTrackedOpenPositions = await buildOpenPositionsPayload(userId, vRenkoStrategyCode);
                const objLatestRuntime = objSync.runtime || await loadRollingFuturesLtRuntime(userId, vRenkoStrategyCode);
                const objPendingConfirmation = objLatestRuntime?.state
                    && typeof objLatestRuntime.state === "object"
                    && objLatestRuntime.state.pendingCoveredLiveConfirmation
                    && typeof objLatestRuntime.state.pendingCoveredLiveConfirmation === "object"
                    ? objLatestRuntime.state.pendingCoveredLiveConfirmation
                    : null;
                if (closed || ws.readyState !== WebSocket.OPEN) {
                    return;
                }
                ws.send(JSON.stringify({
                    type: "renko_state",
                    userId,
                    symbol,
                    contractName,
                    spotPrice: objSnapshot.spotPrice,
                    futuresPrice: objSnapshot.futuresPrice,
                    bestBidPrice: objSnapshot.bestBidPrice,
                    bestAskPrice: objSnapshot.bestAskPrice,
                    ts: objSnapshot.ts,
                    renko: objSync.renko,
                    renkoHistoryBySymbol: objSync.profile?.uiState?.renkoHistoryBySymbol || null,
                    emaHistoryBySymbol: objSync.profile?.uiState?.emaHistoryBySymbol || null,
                    emaSignal: objSync.emaSignal || "",
                    autoTrade: objSync.autoTrade || null,
                    pendingCoveredLiveConfirmation: objPendingConfirmation,
                    trackedOpenPositions: objTrackedOpenPositions
                }));
            }
            catch (objError) {
                if (!closed && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({
                        type: "renko_error",
                        message: objError instanceof Error ? objError.message : "Unable to load live Renko price."
                    }));
                }
            }
        };

        const queueSendTick = (): void => {
            if (closed || ws.readyState !== WebSocket.OPEN) {
                return;
            }
            if (tickInFlight) {
                tickPending = true;
                return;
            }
            tickInFlight = true;
            void (async () => {
                try {
                    do {
                        tickPending = false;
                        await sendTick();
                    } while (!closed && ws.readyState === WebSocket.OPEN && tickPending);
                }
                finally {
                    tickInFlight = false;
                    if (!closed && ws.readyState === WebSocket.OPEN && tickPending) {
                        queueSendTick();
                    }
                }
            })();
        };

        queueSendTick();
        timerRef = setInterval(() => {
            queueSendTick();
        }, 1000);

        ws.on("close", () => {
            closed = true;
            if (timerRef) {
                clearInterval(timerRef);
            }
        });
        ws.on("error", () => {
            closed = true;
            if (timerRef) {
                clearInterval(timerRef);
            }
        });
    });

    server.listen(port, () => {
        console.log(`Optionyze server listening on port ${port} as ${getServerId()}`);
    });
}

void bootstrap().catch((objError) => {
    console.error("Failed to bootstrap Optionyze", objError);
    process.exitCode = 1;
});










