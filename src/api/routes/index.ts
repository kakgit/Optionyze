import { Router } from "express";
import { getHealth, getWebSocketStatus } from "../controllers/health-controller";
import { getArbitragePricesController, getArbitrageSnapshotController } from "../controllers/arbitrage-controller";
import {
    clearFvgDemoClosedPositions,
    clearFvgDemoEvents,
    clearFvgDemoOpenPositions,
    deleteFvgDemoClosedPosition,
    deleteFvgDemoEvent,
    deleteFvgDemoOpenPosition,
    editFvgDemoClosedPosition,
    editFvgDemoOpenPosition,
    getFvgDemoClosedPositions,
    getFvgDemoEvents,
    getFvgDemoLatest,
    getFvgDemoOpenPositions,
    getFvgDemoPositionSync,
    getFvgDemoSettings,
    saveFvgDemoSettings
} from "../controllers/fvg-demo-controller";
import {
    closeFvgOptionsDemoOpenPosition,
    executeFvgOptionsDemoManualOption,
    saveFvgOptionsDemoManualSettings,
    clearFvgDemoClosedPositions as clearFvgOptionsDemoClosedPositions,
    clearFvgDemoEvents as clearFvgOptionsDemoEvents,
    clearFvgDemoOpenPositions as clearFvgOptionsDemoOpenPositions,
    deleteFvgDemoClosedPosition as deleteFvgOptionsDemoClosedPosition,
    deleteFvgDemoEvent as deleteFvgOptionsDemoEvent,
    deleteFvgDemoOpenPosition as deleteFvgOptionsDemoOpenPosition,
    editFvgDemoClosedPosition as editFvgOptionsDemoClosedPosition,
    editFvgDemoOpenPosition as editFvgOptionsDemoOpenPosition,
    getFvgDemoClosedPositions as getFvgOptionsDemoClosedPositions,
    getFvgDemoEvents as getFvgOptionsDemoEvents,
    getFvgDemoLatest as getFvgOptionsDemoLatest,
    getFvgDemoOpenPositions as getFvgOptionsDemoOpenPositions,
    getFvgDemoPositionSync as getFvgOptionsDemoPositionSync,
    getFvgDemoSettings as getFvgOptionsDemoSettings,
    saveFvgDemoSettings as saveFvgOptionsDemoSettings
} from "../controllers/fvg-options-demo-controller";
import {
    clearFvgLiveEvents,
    deleteFvgLiveEvent,
    getFvgLiveEvents,
    getFvgLiveLatest,
    getFvgLiveQuote,
    getFvgLiveSettings,
    saveFvgLiveSettings,
    testFvgLiveConnection
} from "../controllers/fvg-live-controller";
import {
    createManagedUserController,
    deleteManagedUserController,
    listManagedUsersController,
    listRunnerStates,
    resetManagedUserPasswordController,
    updateManagedUserController
} from "../controllers/users-controller";
import { listSurvivalAdminRunningUsers } from "../controllers/survival-admin-controller";
import {
    calculateRenkoOptionsRecommendedStartQty,
    calculateOptionsScalperRecommendedStartQty,
    calculateStraddleDemoRecommendedStartQty,
    checkRollingFuturesLtDualConnection,
    checkCoveredOptionsConnection,
    checkRenkoOptionsConnection,
    checkOptionsScalperConnection,
    checkStraddleDemoConnection,
    calculateRollingFuturesLtDualRecommendedStartQty,
    clearCoveredOptionsEventsController,
    clearRenkoOptionsEventsController,
    clearOptionsScalperEventsController,
    clearStraddleDemoEventsController,
    clearOptionsScalperClosedPositions,
    clearStraddleDemoClosedPositions,
    deleteOptionsScalperClosedPosition,
    deleteStraddleDemoClosedPosition,
    updateOptionsScalperClosedPosition,
    updateStraddleDemoClosedPosition,
    clearRollingFuturesLtDualEventsController,
    closeCoveredOptionsImportedOpenPosition,
    closeRenkoOptionsImportedOpenPosition,
    closeOptionsScalperImportedOpenPosition,
    closeStraddleDemoImportedOpenPosition,
    deleteRollingFuturesLtDualEventController,
    deleteCoveredOptionsEventController,
    deleteRenkoOptionsEventController,
    deleteOptionsScalperEventController,
    deleteStraddleDemoEventController,
    closeRollingFuturesLtDualImportedOpenPosition,
    deleteCoveredOptionsOpenPosition,
    deleteRenkoOptionsOpenPosition,
    deleteOptionsScalperOpenPosition,
    deleteStraddleDemoOpenPosition,
    deleteRollingFuturesLtDualOpenPosition,
    disableCoveredOptionsAutoTrader,
    disableRenkoOptionsAutoTrader,
    disableOptionsScalperAutoTrader,
    disableStraddleDemoAutoTrader,
    disableRollingFuturesLtDualAutoTrader,
    enableCoveredOptionsAutoTrader,
    enableRenkoOptionsAutoTrader,
    enableOptionsScalperAutoTrader,
    enableStraddleDemoAutoTrader,
    enableRollingFuturesLtDualAutoTrader,
    executeCoveredOptionsKillSwitch,
    executeRenkoOptionsKillSwitch,
    confirmCoveredOptionsLiveAction,
    confirmRenkoOptionsLiveAction,
    executeCoveredOptionsManualFuture,
    executeCoveredOptionsManualOption,
    executeCoveredOptionsStrategy,
    setCoveredOptionsRenkoManualSignal,
    executeRenkoOptionsManualFuture,
    executeRenkoOptionsManualOption,
    executeRenkoOptionsStrategy,
    executeOptionsScalperKillSwitch,
    executeStraddleDemoKillSwitch,
    confirmOptionsScalperLiveAction,
    confirmStraddleDemoLiveAction,
    executeOptionsScalperManualFuture,
    executeOptionsScalperManualOption,
    executeOptionsScalperStrategy,
    executeStraddleDemoManualFuture,
    executeStraddleDemoManualOption,
    executeStraddleDemoStrategy,
    executeRollingFuturesLtDualKillSwitch,
    executeRollingFuturesLtDualManualFuture,
    executeRollingFuturesLtDualManualOption,
    executeRollingFuturesLtDualStrategy,
    forceRollingFuturesLtDualTakeoverHereController,
    enableRollingFuturesLtDualSimulatedPrimaryOutageController,
    getCoveredOptionsAccountSummary,
    getCoveredOptionsClosedPositions,
    getCoveredOptionsConnectionStatus,
    getCoveredOptionsEvents,
    getCoveredOptionsImportableOpenPositions,
    getCoveredOptionsOpenPositions,
    getCoveredOptionsProfile,
    getCoveredOptionsRuntimeStatus,
    getRenkoOptionsAccountSummary,
    getRenkoOptionsClosedPositions,
    getRenkoOptionsConnectionStatus,
    getRenkoOptionsEvents,
    getRenkoOptionsImportableOpenPositions,
    getRenkoOptionsOpenPositions,
    getRenkoOptionsProfile,
    getRenkoOptionsRuntimeStatus,
    getOptionsScalperAccountSummary,
    getStraddleDemoAccountSummary,
    getOptionsScalperIndicator,
    getOptionsScalperClosedPositions,
    getStraddleDemoClosedPositions,
    getOptionsScalperConnectionStatus,
    getStraddleDemoConnectionStatus,
    getOptionsScalperEvents,
    getStraddleDemoEvents,
    getOptionsScalperImportableOpenPositions,
    getStraddleDemoImportableOpenPositions,
    getOptionsScalperOpenPositions,
    getStraddleDemoOpenPositions,
    getOptionsScalperProfile,
    getStraddleDemoProfile,
    getOptionsScalperRuntimeStatus,
    getStraddleDemoRuntimeStatus,
    getOptionsScalperRsiStatus,
    setOptionsScalperRenkoManualSignal,
    calculateCalendarSpreadRecommendedStartQty,
    calculateOptionHedgedFuturesRecommendedStartQty,
    checkCalendarSpreadConnection,
    checkOptionHedgedFuturesConnection,
    clearCalendarSpreadClosedPositions,
    clearOptionHedgedFuturesClosedPositions,
    clearCalendarSpreadFuturesClosedPositions,
    clearOptionHedgedFuturesFuturesClosedPositions,
    clearCalendarSpreadOptionsClosedPositions,
    clearOptionHedgedFuturesOptionsClosedPositions,
    clearCalendarSpreadEventsController,
    clearOptionHedgedFuturesEventsController,
    clearCalendarSpreadOpenPositions,
    clearOptionHedgedFuturesOpenPositions,
    closeCalendarSpreadImportedOpenPosition,
    closeOptionHedgedFuturesImportedOpenPosition,
    confirmCalendarSpreadLiveAction,
    confirmOptionHedgedFuturesLiveAction,
    deleteCalendarSpreadClosedPosition,
    deleteOptionHedgedFuturesClosedPosition,
    deleteCalendarSpreadEventController,
    deleteOptionHedgedFuturesEventController,
    deleteCalendarSpreadOpenPosition,
    deleteOptionHedgedFuturesOpenPosition,
    disableCalendarSpreadAutoTrader,
    disableOptionHedgedFuturesAutoTrader,
    enableCalendarSpreadAutoTrader,
    enableOptionHedgedFuturesAutoTrader,
    executeCalendarSpreadKillSwitch,
    executeOptionHedgedFuturesKillSwitch,
    executeCalendarSpreadManualFuture,
    executeOptionHedgedFuturesManualFuture,
    executeCalendarSpreadManualOption,
    executeOptionHedgedFuturesManualOption,
    executeCalendarSpreadStrategy,
    executeOptionHedgedFuturesStrategy,
    executeCalendarSpreadTermStructureStrangle,
    executeOptionHedgedFuturesTermStructureStrangle,
    getCalendarSpreadAccountSummary,
    getOptionHedgedFuturesAccountSummary,
    getCalendarSpreadClosedPositions,
    getOptionHedgedFuturesClosedPositions,
    getOptionsClosedPositions,
    getOptionHedgedFuturesOptionsClosedPositions,
    getCalendarSpreadConnectionStatus,
    getOptionHedgedFuturesConnectionStatus,
    getCalendarSpreadEvents,
    getOptionHedgedFuturesEvents,
    getCalendarSpreadImportableOpenPositions,
    getOptionHedgedFuturesImportableOpenPositions,
    getCalendarSpreadIndicator,
    getOptionHedgedFuturesIndicator,
    getCalendarSpreadMarketDataStatus,
    getOptionHedgedFuturesMarketDataStatus,
    getCalendarSpreadAtmOption,
    getOptionHedgedFuturesAtmOption,
    getCalendarSpreadTermStructure,
    getOptionHedgedFuturesTermStructure,
    getCalendarSpreadOpenPositions,
    getOptionHedgedFuturesOpenPositions,
    getOptionHedgedFuturesLiveFuturesPositions,
    getCalendarSpreadProfile,
    getOptionHedgedFuturesProfile,
    getCalendarSpreadRsiStatus,
    getOptionHedgedFuturesRsiStatus,
    getCalendarSpreadRuntimeStatus,
    getOptionHedgedFuturesRuntimeStatus,
    rejectCalendarSpreadLiveAction,
    rejectOptionHedgedFuturesLiveAction,
    recalculateCalendarSpreadRecoveryTotalPnl,
    recalculateOptionHedgedFuturesRecoveryTotalPnl,
    reconcileCalendarSpreadOpenPositions,
    reconcileOptionHedgedFuturesOpenPositions,
    reenterCalendarSpreadOpenPosition,
    reenterOptionHedgedFuturesOpenPosition,
    restoreCalendarSpreadClosedPosition,
    restoreOptionHedgedFuturesClosedPosition,
    updateCalendarSpreadOpenPositionQty,
    updateOptionHedgedFuturesOpenPositionQty,
    saveCalendarSpreadOpenPositions,
    saveOptionHedgedFuturesOpenPositions,
    saveCalendarSpreadProfile,
    saveOptionHedgedFuturesProfile,
    setCalendarSpreadRenkoManualSignal,
    setOptionHedgedFuturesRenkoManualSignal,
    updateCalendarSpreadClosedPosition,
    updateOptionHedgedFuturesClosedPosition,
    updateCalendarSpreadRecoveryMetrics,
    updateOptionHedgedFuturesRecoveryMetrics,
    listCoveredOptionsVerifierRunningUsers,
    listRenkoOptionsVerifierRunningUsers,
    getRollingFuturesLtDualAccountSummary,
    getRollingFuturesLtDualClosedPositions,
    getRollingFuturesLtDualConnectionStatus,
    getRollingFuturesLtDualEvents,
    getRollingFuturesLtDualImportableOpenPositions,
    getRollingFuturesLtDualOpenPositions,
    getRollingFuturesLtDualProfile,
    getRollingFuturesLtDualRuntimeStatus,
    listRollingFuturesLtDualRunningUsers,
    disableRollingFuturesLtDualSimulatedPrimaryOutageController,
    switchRollingFuturesLtDualBackToPrimaryController,
    recalculateCoveredOptionsRecoveryTotalPnl,
    recalculateRenkoOptionsRecoveryTotalPnl,
    recalculateOptionsScalperRecoveryTotalPnl,
    recalculateStraddleDemoRecoveryTotalPnl,
    recalculateRollingFuturesLtDualRecoveryTotalPnl,
    updateCoveredOptionsRecoveryMetrics,
    updateRenkoOptionsRecoveryMetrics,
    updateOptionsScalperRecoveryMetrics,
    updateStraddleDemoRecoveryMetrics,
    updateRollingFuturesLtDualRecoveryMetrics,
    reconcileCoveredOptionsOpenPositions,
    rejectCoveredOptionsLiveAction,
    rejectRenkoOptionsLiveAction,
    reconcileRenkoOptionsOpenPositions,
    rejectOptionsScalperLiveAction,
    rejectStraddleDemoLiveAction,
    reconcileOptionsScalperOpenPositions,
    reconcileStraddleDemoOpenPositions,
    reconcileRollingFuturesLtDualOpenPositions,
    saveCoveredOptionsOpenPositions,
    saveCoveredOptionsProfile,
    saveRenkoOptionsOpenPositions,
    saveRenkoOptionsProfile,
    saveOptionsScalperOpenPositions,
    saveOptionsScalperProfile,
    saveStraddleDemoOpenPositions,
    saveStraddleDemoProfile,
    saveRollingFuturesLtDualOpenPositions,
    saveRollingFuturesLtDualProfile,
    clearCoveredOptionsOpenPositions,
    clearRenkoOptionsOpenPositions,
    clearOptionsScalperOpenPositions,
    clearStraddleDemoOpenPositions,
    listAdminPendingCoveredLikeLiveActions,
    confirmAdminPendingCoveredLikeLiveAction,
    rejectAdminPendingCoveredLikeLiveAction,
    swapCoveredOptionsImportedOpenPosition,
    swapRenkoOptionsImportedOpenPosition,
    handleTelegramWebhook,
    handleOptionsDemoTradeWebhook,
    handleCoveredOptionsTradeWebhook,
    listCryptoScalperVerifierRunningUsers,
    getCryptoScalperAccountSummary,
    getCryptoScalperClosedPositions,
    getCryptoScalperConnectionStatus,
    getCryptoScalperEvents,
    getCryptoScalperImportableOpenPositions,
    getCryptoScalperOpenPositions,
    getCryptoScalperProfile,
    getCryptoScalperRuntimeStatus,
    checkCryptoScalperConnection,
    clearCryptoScalperEventsController,
    clearCryptoScalperOpenPositions,
    closeCryptoScalperImportedOpenPosition,
    deleteCryptoScalperEventController,
    deleteCryptoScalperOpenPosition,
    disableCryptoScalperAutoTrader,
    enableCryptoScalperAutoTrader,
    executeCryptoScalperKillSwitch,
    executeCryptoScalperManualFuture,
    executeCryptoScalperManualOption,
    executeCryptoScalperPositionTrigger,
    getCryptoScalperPositionTriggerTicker,
    getCryptoScalperPosTrgDefaults,
    saveCryptoScalperPosTrgDefaults,
    saveCryptoScalperPositionTrigger,
    listCryptoScalperPositionTriggerPending,
    deleteCryptoScalperPositionTriggerPending,
    listCryptoScalperOpenOrders,
    cancelCryptoScalperOpenOrder,
    getCryptoScalperPositionTriggerWatcherStatus,
    executeCryptoScalperStrategy,
    confirmCryptoScalperLiveAction,
    rejectCryptoScalperLiveAction,
    setCryptoScalperRenkoManualSignal,
    updateCryptoScalperRecoveryMetrics,
    recalculateCryptoScalperRecoveryTotalPnl,
    reconcileCryptoScalperOpenPositions,
    saveCryptoScalperOpenPositions,
    saveCryptoScalperProfile,
    saveOptionsDemoPositionTrigger,
    listOptionsDemoPositionTriggerPending,
    deleteOptionsDemoPositionTriggerPending,
    getOptionsDemoPositionTriggerWatcherStatus,
    executeOptionsDemoPositionTrigger
} from "../controllers/rolling-futures-lt-controller";
import {
    createDeltaApiProfileController,
    deleteDeltaApiProfileController,
    listDeltaApiProfilesController,
    testDeltaApiProfileLoginController,
    updateDeltaApiProfileController
} from "../controllers/delta-api-controller";
import { getMyProfileApi } from "../controllers/account-controller";
import { registerMobilePushTokenController } from "../controllers/mobile-push-controller";
import type { RunnerManager } from "../../runners/runner-manager";
import { requireAdminApi, requireAuthApi, requireFreshPasswordApi, requireSurvivalAdminApi } from "../middleware/auth-middleware";

export function createApiRouter(pRunnerManager: RunnerManager): Router {
    const objRouter = Router();

    objRouter.get("/health", getHealth);
    objRouter.get("/system/websocket-status", requireAuthApi, (req, res) => {
        getWebSocketStatus(req, res);
    });
    objRouter.post("/telegram/webhook", async (req, res) => {
        await handleTelegramWebhook(req, res);
    });
    objRouter.post("/options-demo/webhook", async (req, res) => {
        await handleOptionsDemoTradeWebhook(req, res);
    });
    objRouter.post("/covered-options/webhook", async (req, res) => {
        await handleCoveredOptionsTradeWebhook(req, res);
    });
    objRouter.get("/runners", requireAdminApi, async (req, res) => {
        await listRunnerStates(req, res, pRunnerManager);
    });
    objRouter.get("/admin/accounts", requireAdminApi, async (req, res) => {
        await listManagedUsersController(req, res);
    });
    objRouter.post("/admin/accounts", requireAdminApi, async (req, res) => {
        await createManagedUserController(req, res);
    });
    objRouter.put("/admin/accounts/:accountId", requireAdminApi, async (req, res) => {
        await updateManagedUserController(req, res);
    });
    objRouter.post("/admin/accounts/:accountId/reset-password", requireAdminApi, async (req, res) => {
        await resetManagedUserPasswordController(req, res);
    });
    objRouter.delete("/admin/accounts/:accountId", requireAdminApi, async (req, res) => {
        await deleteManagedUserController(req, res);
    });
    objRouter.get("/admin/live-actions/pending", requireAdminApi, async (req, res) => {
        await listAdminPendingCoveredLikeLiveActions(req, res);
    });
    objRouter.post("/admin/live-actions/confirm", requireAdminApi, async (req, res) => {
        await confirmAdminPendingCoveredLikeLiveAction(req, res);
    });
    objRouter.post("/admin/live-actions/reject", requireAdminApi, async (req, res) => {
        await rejectAdminPendingCoveredLikeLiveAction(req, res);
    });

    objRouter.post("/account/mobile-push-tokens", requireAuthApi, async (req, res) => {
        await registerMobilePushTokenController(req, res);
    });

    objRouter.get("/account/profile", requireAuthApi, async (req, res) => {
        getMyProfileApi(req, res);
    });

    objRouter.get("/arbitrage/snapshot", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getArbitrageSnapshotController(req, res);
    });
    objRouter.get("/arbitrage/prices", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getArbitragePricesController(req, res);
    });

    objRouter.get("/fvg-demo/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoSettings(req, res);
    });
    objRouter.post("/fvg-demo/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveFvgDemoSettings(req, res);
    });
    objRouter.get("/fvg-demo/latest-fvgs", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoLatest(req, res);
    });
    objRouter.get("/fvg-demo/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoEvents(req, res);
    });
    objRouter.post("/fvg-demo/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgDemoEvent(req, res);
    });
    objRouter.post("/fvg-demo/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgDemoEvents(req, res);
    });
    objRouter.get("/fvg-demo/position-sync", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoPositionSync(req, res);
    });
    objRouter.get("/fvg-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoOpenPositions(req, res);
    });
    objRouter.post("/fvg-demo/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgDemoOpenPosition(req, res);
    });
    objRouter.post("/fvg-demo/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgDemoOpenPositions(req, res);
    });
    objRouter.post("/fvg-demo/open-positions/edit", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await editFvgDemoOpenPosition(req, res);
    });
    objRouter.get("/fvg-demo/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgDemoClosedPositions(req, res);
    });
    objRouter.post("/fvg-demo/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgDemoClosedPosition(req, res);
    });
    objRouter.post("/fvg-demo/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgDemoClosedPositions(req, res);
    });
    objRouter.post("/fvg-demo/closed-positions/edit", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await editFvgDemoClosedPosition(req, res);
    });

    objRouter.get("/fvg-options-demo/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoSettings(req, res);
    });
    objRouter.post("/fvg-options-demo/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveFvgOptionsDemoSettings(req, res);
    });
    objRouter.post("/fvg-options-demo/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeFvgOptionsDemoManualOption(req, res);
    });
    objRouter.post("/fvg-options-demo/manual-settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveFvgOptionsDemoManualSettings(req, res);
    });
    objRouter.get("/fvg-options-demo/latest-fvgs", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoLatest(req, res);
    });
    objRouter.get("/fvg-options-demo/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoEvents(req, res);
    });
    objRouter.post("/fvg-options-demo/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgOptionsDemoEvent(req, res);
    });
    objRouter.post("/fvg-options-demo/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgOptionsDemoEvents(req, res);
    });
    objRouter.get("/fvg-options-demo/position-sync", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoPositionSync(req, res);
    });
    objRouter.get("/fvg-options-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoOpenPositions(req, res);
    });
    objRouter.post("/fvg-options-demo/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgOptionsDemoOpenPosition(req, res);
    });
    objRouter.post("/fvg-options-demo/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgOptionsDemoOpenPositions(req, res);
    });
    objRouter.post("/fvg-options-demo/open-positions/edit", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await editFvgOptionsDemoOpenPosition(req, res);
    });
    objRouter.post("/fvg-options-demo/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeFvgOptionsDemoOpenPosition(req, res);
    });
    objRouter.get("/fvg-options-demo/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgOptionsDemoClosedPositions(req, res);
    });
    objRouter.post("/fvg-options-demo/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgOptionsDemoClosedPosition(req, res);
    });
    objRouter.post("/fvg-options-demo/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgOptionsDemoClosedPositions(req, res);
    });
    objRouter.post("/fvg-options-demo/closed-positions/edit", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await editFvgOptionsDemoClosedPosition(req, res);
    });

    objRouter.get("/fvg-live/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgLiveSettings(req, res);
    });
    objRouter.post("/fvg-live/settings", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveFvgLiveSettings(req, res);
    });
    objRouter.post("/fvg-live/connection/test", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await testFvgLiveConnection(req, res);
    });
    objRouter.get("/fvg-live/latest-fvgs", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgLiveLatest(req, res);
    });
    objRouter.get("/fvg-live/quote", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgLiveQuote(req, res);
    });
    objRouter.get("/fvg-live/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getFvgLiveEvents(req, res);
    });
    objRouter.post("/fvg-live/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteFvgLiveEvent(req, res);
    });
    objRouter.post("/fvg-live/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearFvgLiveEvents(req, res);
    });

    objRouter.get("/account/delta-api-profiles", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listDeltaApiProfilesController(req, res);
    });
    objRouter.post("/account/delta-api-profiles", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await createDeltaApiProfileController(req, res);
    });
    objRouter.put("/account/delta-api-profiles/:profileId", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateDeltaApiProfileController(req, res);
    });
    objRouter.delete("/account/delta-api-profiles/:profileId", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteDeltaApiProfileController(req, res);
    });
    objRouter.post("/account/delta-api-profiles/:profileId/test-login", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await testDeltaApiProfileLoginController(req, res);
    });

    objRouter.get("/covered-options/admin/running-users", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listCoveredOptionsVerifierRunningUsers(req, res);
    });
    objRouter.get("/renko-options/admin/running-users", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listRenkoOptionsVerifierRunningUsers(req, res);
    });
    objRouter.get("/survival-admin/running-users", requireSurvivalAdminApi, async (req, res) => {
        await listSurvivalAdminRunningUsers(req, res);
    });
    objRouter.post("/survival-admin/running-users/:accountId/switch-primary", requireSurvivalAdminApi, async (req, res) => {
        await switchRollingFuturesLtDualBackToPrimaryController(req, res);
    });
    objRouter.post("/survival-admin/running-users/:accountId/force-takeover-here", requireSurvivalAdminApi, async (req, res) => {
        await forceRollingFuturesLtDualTakeoverHereController(req, res);
    });
    objRouter.get("/covered-options/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsProfile(req, res);
    });
    objRouter.post("/covered-options/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCoveredOptionsProfile(req, res);
    });
    objRouter.get("/covered-options/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsConnectionStatus(req, res);
    });
    objRouter.get("/covered-options/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsRuntimeStatus(req, res);
    });
    objRouter.post("/covered-options/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkCoveredOptionsConnection(req, res);
    });
    objRouter.post("/covered-options/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableCoveredOptionsAutoTrader(req, res);
    });
    objRouter.post("/covered-options/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableCoveredOptionsAutoTrader(req, res);
    });
    objRouter.get("/covered-options/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsAccountSummary(req, res);
    });
    objRouter.post("/covered-options/renko/manual-signal", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await setCoveredOptionsRenkoManualSignal(req, res);
    });
    objRouter.post("/covered-options/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCoveredOptionsManualFuture(req, res);
    });
    objRouter.post("/covered-options/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCoveredOptionsManualOption(req, res);
    });
    objRouter.post("/covered-options/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCoveredOptionsStrategy(req, res);
    });
    objRouter.post("/covered-options/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmCoveredOptionsLiveAction(req, res);
    });
    objRouter.post("/covered-options/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectCoveredOptionsLiveAction(req, res);
    });
    objRouter.get("/covered-options/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsImportableOpenPositions(req, res);
    });
    objRouter.get("/covered-options/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsOpenPositions(req, res);
    });
    objRouter.post("/covered-options/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCoveredOptionsOpenPositions(req, res);
    });
    objRouter.post("/covered-options/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCoveredOptionsOpenPosition(req, res);
    });
    objRouter.post("/covered-options/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCoveredOptionsOpenPositions(req, res);
    });
    objRouter.post("/covered-options/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileCoveredOptionsOpenPositions(req, res);
    });
    objRouter.post("/covered-options/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeCoveredOptionsImportedOpenPosition(req, res);
    });
    objRouter.post("/covered-options/open-positions/swap", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await swapCoveredOptionsImportedOpenPosition(req, res);
    });
    objRouter.post("/covered-options/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCoveredOptionsKillSwitch(req, res);
    });
    objRouter.post("/covered-options/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateCoveredOptionsRecoveryMetrics(req, res);
    });
    objRouter.post("/covered-options/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateCoveredOptionsRecoveryTotalPnl(req, res);
    });
    objRouter.get("/covered-options/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsClosedPositions(req, res);
    });
    objRouter.get("/covered-options/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCoveredOptionsEvents(req, res);
    });
    objRouter.post("/covered-options/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCoveredOptionsEventController(req, res);
    });
    objRouter.post("/covered-options/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCoveredOptionsEventsController(req, res);
    });

    objRouter.get("/crypto-scalper/admin/running-users", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listCryptoScalperVerifierRunningUsers(req, res);
    });
    objRouter.get("/crypto-scalper/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperProfile(req, res);
    });
    objRouter.post("/crypto-scalper/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCryptoScalperProfile(req, res);
    });
    objRouter.get("/crypto-scalper/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperConnectionStatus(req, res);
    });
    objRouter.get("/crypto-scalper/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperRuntimeStatus(req, res);
    });
    objRouter.post("/crypto-scalper/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkCryptoScalperConnection(req, res);
    });
    objRouter.post("/crypto-scalper/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableCryptoScalperAutoTrader(req, res);
    });
    objRouter.post("/crypto-scalper/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableCryptoScalperAutoTrader(req, res);
    });
    objRouter.get("/crypto-scalper/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperAccountSummary(req, res);
    });
    objRouter.post("/crypto-scalper/renko/manual-signal", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await setCryptoScalperRenkoManualSignal(req, res);
    });
    objRouter.post("/crypto-scalper/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCryptoScalperManualFuture(req, res);
    });
    objRouter.post("/crypto-scalper/position-triggers/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCryptoScalperPositionTrigger(req, res);
    });
    objRouter.post("/crypto-scalper/position-triggers/save", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCryptoScalperPositionTrigger(req, res);
    });
    objRouter.get("/crypto-scalper/position-triggers/pending", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listCryptoScalperPositionTriggerPending(req, res);
    });
    objRouter.get("/crypto-scalper/position-triggers/open-orders", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listCryptoScalperOpenOrders(req, res);
    });
    objRouter.get("/crypto-scalper/position-triggers/watcher-status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperPositionTriggerWatcherStatus(req, res);
    });
    objRouter.post("/crypto-scalper/position-triggers/open-orders/cancel", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await cancelCryptoScalperOpenOrder(req, res);
    });
    objRouter.delete("/crypto-scalper/position-triggers/pending/:id", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCryptoScalperPositionTriggerPending(req, res);
    });
    objRouter.get("/crypto-scalper/position-triggers/ticker", requireAuthApi, async (req, res) => {
        await getCryptoScalperPositionTriggerTicker(req, res);
    });
    objRouter.get("/crypto-scalper/position-triggers/defaults", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperPosTrgDefaults(req, res);
    });
    objRouter.post("/crypto-scalper/position-triggers/defaults", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCryptoScalperPosTrgDefaults(req, res);
    });
    objRouter.post("/crypto-scalper/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCryptoScalperManualOption(req, res);
    });
    objRouter.post("/crypto-scalper/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCryptoScalperStrategy(req, res);
    });
    objRouter.post("/crypto-scalper/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmCryptoScalperLiveAction(req, res);
    });
    objRouter.post("/crypto-scalper/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectCryptoScalperLiveAction(req, res);
    });
    objRouter.get("/crypto-scalper/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperImportableOpenPositions(req, res);
    });
    objRouter.get("/crypto-scalper/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperOpenPositions(req, res);
    });
    objRouter.post("/crypto-scalper/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCryptoScalperOpenPositions(req, res);
    });
    objRouter.post("/crypto-scalper/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCryptoScalperOpenPosition(req, res);
    });
    objRouter.post("/crypto-scalper/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCryptoScalperOpenPositions(req, res);
    });
    objRouter.post("/crypto-scalper/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileCryptoScalperOpenPositions(req, res);
    });
    objRouter.post("/crypto-scalper/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeCryptoScalperImportedOpenPosition(req, res);
    });
    objRouter.get("/crypto-scalper/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperClosedPositions(req, res);
    });
    objRouter.get("/crypto-scalper/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCryptoScalperEvents(req, res);
    });
    objRouter.post("/crypto-scalper/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCryptoScalperEventController(req, res);
    });
    objRouter.post("/crypto-scalper/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCryptoScalperEventsController(req, res);
    });
    objRouter.post("/crypto-scalper/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCryptoScalperKillSwitch(req, res);
    });
    objRouter.post("/crypto-scalper/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateCryptoScalperRecoveryMetrics(req, res);
    });
    objRouter.post("/crypto-scalper/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateCryptoScalperRecoveryTotalPnl(req, res);
    });


    objRouter.get("/renko-options/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsProfile(req, res);
    });
    objRouter.post("/renko-options/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveRenkoOptionsProfile(req, res);
    });
    objRouter.get("/renko-options/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsConnectionStatus(req, res);
    });
    objRouter.get("/renko-options/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsRuntimeStatus(req, res);
    });
    objRouter.post("/renko-options/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkRenkoOptionsConnection(req, res);
    });
    objRouter.post("/renko-options/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableRenkoOptionsAutoTrader(req, res);
    });
    objRouter.post("/renko-options/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableRenkoOptionsAutoTrader(req, res);
    });
    objRouter.get("/renko-options/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsAccountSummary(req, res);
    });
    objRouter.post("/renko-options/start-qty/calculate", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await calculateRenkoOptionsRecommendedStartQty(req, res);
    });
    objRouter.post("/renko-options/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeRenkoOptionsManualFuture(req, res);
    });
    objRouter.post("/renko-options/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeRenkoOptionsManualOption(req, res);
    });
    objRouter.post("/renko-options/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeRenkoOptionsStrategy(req, res);
    });
    objRouter.post("/renko-options/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmRenkoOptionsLiveAction(req, res);
    });
    objRouter.post("/renko-options/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectRenkoOptionsLiveAction(req, res);
    });
    objRouter.get("/renko-options/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsImportableOpenPositions(req, res);
    });
    objRouter.get("/renko-options/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsOpenPositions(req, res);
    });
    objRouter.post("/renko-options/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveRenkoOptionsOpenPositions(req, res);
    });
    objRouter.post("/renko-options/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteRenkoOptionsOpenPosition(req, res);
    });
    objRouter.post("/renko-options/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearRenkoOptionsOpenPositions(req, res);
    });
    objRouter.post("/renko-options/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileRenkoOptionsOpenPositions(req, res);
    });
    objRouter.post("/renko-options/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeRenkoOptionsImportedOpenPosition(req, res);
    });
    objRouter.post("/renko-options/open-positions/swap", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await swapRenkoOptionsImportedOpenPosition(req, res);
    });
    objRouter.post("/renko-options/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeRenkoOptionsKillSwitch(req, res);
    });
    objRouter.post("/renko-options/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateRenkoOptionsRecoveryMetrics(req, res);
    });
    objRouter.post("/renko-options/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateRenkoOptionsRecoveryTotalPnl(req, res);
    });
    objRouter.get("/renko-options/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsClosedPositions(req, res);
    });
    objRouter.get("/renko-options/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getRenkoOptionsEvents(req, res);
    });
    objRouter.post("/renko-options/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteRenkoOptionsEventController(req, res);
    });
    objRouter.post("/renko-options/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearRenkoOptionsEventsController(req, res);
    });

    objRouter.get("/options-demo/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperProfile(req, res);
    });
    objRouter.post("/options-demo/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveOptionsScalperProfile(req, res);
    });
    objRouter.get("/options-demo/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperConnectionStatus(req, res);
    });
    objRouter.get("/options-demo/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperRuntimeStatus(req, res);
    });
    objRouter.post("/options-demo/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkOptionsScalperConnection(req, res);
    });
    objRouter.post("/options-demo/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableOptionsScalperAutoTrader(req, res);
    });
    objRouter.post("/options-demo/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableOptionsScalperAutoTrader(req, res);
    });
    objRouter.get("/options-demo/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperAccountSummary(req, res);
    });
    objRouter.get("/options-demo/indicator", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperIndicator(req, res);
    });
    objRouter.get("/options-demo/rsi", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperRsiStatus(req, res);
    });
    objRouter.post("/options-demo/renko/manual-signal", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await setOptionsScalperRenkoManualSignal(req, res);
    });
    objRouter.post("/options-demo/start-qty/calculate", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await calculateOptionsScalperRecommendedStartQty(req, res);
    });
    objRouter.post("/options-demo/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionsScalperManualFuture(req, res);
    });
    objRouter.post("/options-demo/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionsScalperManualOption(req, res);
    });
    objRouter.post("/options-demo/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionsScalperStrategy(req, res);
    });
    objRouter.post("/options-demo/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmOptionsScalperLiveAction(req, res);
    });
    objRouter.post("/options-demo/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectOptionsScalperLiveAction(req, res);
    });
    objRouter.get("/options-demo/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperImportableOpenPositions(req, res);
    });
    objRouter.get("/options-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperOpenPositions(req, res);
    });
    objRouter.post("/options-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveOptionsScalperOpenPositions(req, res);
    });
    objRouter.post("/options-demo/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionsScalperOpenPosition(req, res);
    });
    objRouter.post("/options-demo/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionsScalperOpenPositions(req, res);
    });
    objRouter.post("/options-demo/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileOptionsScalperOpenPositions(req, res);
    });
    objRouter.post("/options-demo/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeOptionsScalperImportedOpenPosition(req, res);
    });
    objRouter.post("/options-demo/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionsScalperKillSwitch(req, res);
    });
    objRouter.post("/options-demo/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateOptionsScalperRecoveryMetrics(req, res);
    });
    objRouter.post("/options-demo/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateOptionsScalperRecoveryTotalPnl(req, res);
    });
    objRouter.get("/options-demo/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperClosedPositions(req, res);
    });
    objRouter.post("/options-demo/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionsScalperClosedPositions(req, res);
    });
    objRouter.post("/options-demo/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionsScalperClosedPosition(req, res);
    });
    objRouter.post("/options-demo/closed-positions/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateOptionsScalperClosedPosition(req, res);
    });
    objRouter.post("/options-demo/position-triggers/save", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveOptionsDemoPositionTrigger(req, res);
    });
    objRouter.get("/options-demo/position-triggers/pending", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await listOptionsDemoPositionTriggerPending(req, res);
    });
    objRouter.delete("/options-demo/position-triggers/pending/:id", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionsDemoPositionTriggerPending(req, res);
    });
    objRouter.get("/options-demo/position-triggers/watcher-status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsDemoPositionTriggerWatcherStatus(req, res);
    });
    objRouter.get("/options-demo/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsScalperEvents(req, res);
    });
    objRouter.post("/options-demo/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionsScalperEventController(req, res);
    });
    objRouter.post("/options-demo/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionsScalperEventsController(req, res);
    });


    // -----------------------------------------------------------------------
    // Calendar Spread — own API namespace, bound to the "calendar-spread"
    // strategy code so it never reads or writes Options Demo state.
    // -----------------------------------------------------------------------
    objRouter.get("/calendar-spread/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadProfile(req, res);
    });
    objRouter.post("/calendar-spread/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCalendarSpreadProfile(req, res);
    });
    objRouter.get("/calendar-spread/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadConnectionStatus(req, res);
    });
    objRouter.get("/calendar-spread/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadRuntimeStatus(req, res);
    });
    objRouter.post("/calendar-spread/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkCalendarSpreadConnection(req, res);
    });
    objRouter.post("/calendar-spread/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableCalendarSpreadAutoTrader(req, res);
    });
    objRouter.post("/calendar-spread/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableCalendarSpreadAutoTrader(req, res);
    });
    objRouter.get("/calendar-spread/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadAccountSummary(req, res);
    });
    objRouter.get("/calendar-spread/indicator", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadIndicator(req, res);
    });
    objRouter.get("/calendar-spread/atm-option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadAtmOption(req, res);
    });
    objRouter.get("/calendar-spread/term-structure", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadTermStructure(req, res);
    });
    objRouter.post("/calendar-spread/term-structure/execute-strangle", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCalendarSpreadTermStructureStrangle(req, res);
    });
    objRouter.get("/calendar-spread/rsi", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadRsiStatus(req, res);
    });
    objRouter.post("/calendar-spread/renko/manual-signal", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await setCalendarSpreadRenkoManualSignal(req, res);
    });
    objRouter.post("/calendar-spread/start-qty/calculate", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await calculateCalendarSpreadRecommendedStartQty(req, res);
    });
    objRouter.post("/calendar-spread/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCalendarSpreadManualFuture(req, res);
    });
    objRouter.post("/calendar-spread/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCalendarSpreadManualOption(req, res);
    });
    objRouter.post("/calendar-spread/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCalendarSpreadStrategy(req, res);
    });
    objRouter.post("/calendar-spread/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmCalendarSpreadLiveAction(req, res);
    });
    objRouter.post("/calendar-spread/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectCalendarSpreadLiveAction(req, res);
    });

    objRouter.get("/calendar-spread/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadImportableOpenPositions(req, res);
    });
    objRouter.get("/calendar-spread/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadOpenPositions(req, res);
    });
    objRouter.post("/calendar-spread/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveCalendarSpreadOpenPositions(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCalendarSpreadOpenPosition(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCalendarSpreadOpenPositions(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileCalendarSpreadOpenPositions(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/reenter", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reenterCalendarSpreadOpenPosition(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/update-qty", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateCalendarSpreadOpenPositionQty(req, res);
    });
    objRouter.post("/calendar-spread/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeCalendarSpreadImportedOpenPosition(req, res);
    });
    objRouter.post("/calendar-spread/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeCalendarSpreadKillSwitch(req, res);
    });
    objRouter.get("/calendar-spread/market-data-status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadMarketDataStatus(req, res);
    });
    objRouter.post("/calendar-spread/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateCalendarSpreadRecoveryMetrics(req, res);
    });
    objRouter.post("/calendar-spread/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateCalendarSpreadRecoveryTotalPnl(req, res);
    });
    objRouter.get("/calendar-spread/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadClosedPositions(req, res);
    });
    objRouter.post("/calendar-spread/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCalendarSpreadClosedPositions(req, res);
    });
    objRouter.post("/calendar-spread/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCalendarSpreadClosedPosition(req, res);
    });
    objRouter.post("/calendar-spread/closed-positions/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateCalendarSpreadClosedPosition(req, res);
    });
    objRouter.post("/calendar-spread/closed-positions/restore", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await restoreCalendarSpreadClosedPosition(req, res);
    });
    objRouter.get("/calendar-spread/options-closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionsClosedPositions(req, res);
    });
    objRouter.post("/calendar-spread/options-closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCalendarSpreadOptionsClosedPositions(req, res);
    });
    objRouter.post("/calendar-spread/futures-closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCalendarSpreadFuturesClosedPositions(req, res);
    });
    objRouter.get("/calendar-spread/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getCalendarSpreadEvents(req, res);
    });
    objRouter.post("/calendar-spread/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteCalendarSpreadEventController(req, res);
    });
    objRouter.post("/calendar-spread/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearCalendarSpreadEventsController(req, res);
    });

    // -----------------------------------------------------------------------
    // Option Hedged Futures routes — dedicated handlers bound to the isolated
    // "option-hedged-futures" strategy code, so this page never reads or writes
    // Calendar Spread state and vice versa.
    // -----------------------------------------------------------------------
    objRouter.get("/option-hedged-futures/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesProfile(req, res);
    });
    objRouter.post("/option-hedged-futures/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveOptionHedgedFuturesProfile(req, res);
    });
    objRouter.get("/option-hedged-futures/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesConnectionStatus(req, res);
    });
    objRouter.get("/option-hedged-futures/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesRuntimeStatus(req, res);
    });
    objRouter.post("/option-hedged-futures/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkOptionHedgedFuturesConnection(req, res);
    });
    objRouter.post("/option-hedged-futures/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableOptionHedgedFuturesAutoTrader(req, res);
    });
    objRouter.post("/option-hedged-futures/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableOptionHedgedFuturesAutoTrader(req, res);
    });
    objRouter.get("/option-hedged-futures/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesAccountSummary(req, res);
    });
    objRouter.get("/option-hedged-futures/indicator", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesIndicator(req, res);
    });
    objRouter.get("/option-hedged-futures/atm-option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesAtmOption(req, res);
    });
    objRouter.get("/option-hedged-futures/term-structure", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesTermStructure(req, res);
    });
    objRouter.post("/option-hedged-futures/term-structure/execute-strangle", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionHedgedFuturesTermStructureStrangle(req, res);
    });
    objRouter.get("/option-hedged-futures/rsi", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesRsiStatus(req, res);
    });
    objRouter.post("/option-hedged-futures/renko/manual-signal", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await setOptionHedgedFuturesRenkoManualSignal(req, res);
    });
    objRouter.post("/option-hedged-futures/start-qty/calculate", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await calculateOptionHedgedFuturesRecommendedStartQty(req, res);
    });
    objRouter.post("/option-hedged-futures/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionHedgedFuturesManualFuture(req, res);
    });
    objRouter.post("/option-hedged-futures/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionHedgedFuturesManualOption(req, res);
    });
    objRouter.post("/option-hedged-futures/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionHedgedFuturesStrategy(req, res);
    });
    objRouter.post("/option-hedged-futures/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmOptionHedgedFuturesLiveAction(req, res);
    });
    objRouter.post("/option-hedged-futures/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectOptionHedgedFuturesLiveAction(req, res);
    });

    objRouter.get("/option-hedged-futures/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesImportableOpenPositions(req, res);
    });
    objRouter.get("/option-hedged-futures/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesOpenPositions(req, res);
    });
    objRouter.get("/option-hedged-futures/futures-live-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesLiveFuturesPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveOptionHedgedFuturesOpenPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionHedgedFuturesOpenPosition(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionHedgedFuturesOpenPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileOptionHedgedFuturesOpenPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/reenter", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reenterOptionHedgedFuturesOpenPosition(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/update-qty", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateOptionHedgedFuturesOpenPositionQty(req, res);
    });
    objRouter.post("/option-hedged-futures/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeOptionHedgedFuturesImportedOpenPosition(req, res);
    });
    objRouter.post("/option-hedged-futures/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeOptionHedgedFuturesKillSwitch(req, res);
    });
    objRouter.get("/option-hedged-futures/market-data-status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesMarketDataStatus(req, res);
    });
    objRouter.post("/option-hedged-futures/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateOptionHedgedFuturesRecoveryMetrics(req, res);
    });
    objRouter.post("/option-hedged-futures/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateOptionHedgedFuturesRecoveryTotalPnl(req, res);
    });
    objRouter.get("/option-hedged-futures/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesClosedPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionHedgedFuturesClosedPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionHedgedFuturesClosedPosition(req, res);
    });
    objRouter.post("/option-hedged-futures/closed-positions/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateOptionHedgedFuturesClosedPosition(req, res);
    });
    objRouter.post("/option-hedged-futures/closed-positions/restore", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await restoreOptionHedgedFuturesClosedPosition(req, res);
    });
    objRouter.get("/option-hedged-futures/options-closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesOptionsClosedPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/options-closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionHedgedFuturesOptionsClosedPositions(req, res);
    });
    objRouter.post("/option-hedged-futures/futures-closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionHedgedFuturesFuturesClosedPositions(req, res);
    });
    objRouter.get("/option-hedged-futures/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getOptionHedgedFuturesEvents(req, res);
    });
    objRouter.post("/option-hedged-futures/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteOptionHedgedFuturesEventController(req, res);
    });
    objRouter.post("/option-hedged-futures/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearOptionHedgedFuturesEventsController(req, res);
    });

    objRouter.get("/straddle-demo/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoProfile(req, res);
    });
    objRouter.post("/straddle-demo/profile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveStraddleDemoProfile(req, res);
    });
    objRouter.get("/straddle-demo/connection/status", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoConnectionStatus(req, res);
    });
    objRouter.get("/straddle-demo/runtime", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoRuntimeStatus(req, res);
    });
    objRouter.post("/straddle-demo/connection/check", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await checkStraddleDemoConnection(req, res);
    });
    objRouter.post("/straddle-demo/auto-trader/start", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await enableStraddleDemoAutoTrader(req, res);
    });
    objRouter.post("/straddle-demo/auto-trader/stop", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await disableStraddleDemoAutoTrader(req, res);
    });
    objRouter.get("/straddle-demo/account-summary", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoAccountSummary(req, res);
    });
    objRouter.post("/straddle-demo/start-qty/calculate", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await calculateStraddleDemoRecommendedStartQty(req, res);
    });
    objRouter.post("/straddle-demo/manual/future", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeStraddleDemoManualFuture(req, res);
    });
    objRouter.post("/straddle-demo/manual/option", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeStraddleDemoManualOption(req, res);
    });
    objRouter.post("/straddle-demo/strategy/execute", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeStraddleDemoStrategy(req, res);
    });
    objRouter.post("/straddle-demo/live-action/confirm", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await confirmStraddleDemoLiveAction(req, res);
    });
    objRouter.post("/straddle-demo/live-action/reject", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await rejectStraddleDemoLiveAction(req, res);
    });
    objRouter.get("/straddle-demo/open-positions/importable", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoImportableOpenPositions(req, res);
    });
    objRouter.get("/straddle-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoOpenPositions(req, res);
    });
    objRouter.post("/straddle-demo/open-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await saveStraddleDemoOpenPositions(req, res);
    });
    objRouter.post("/straddle-demo/open-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteStraddleDemoOpenPosition(req, res);
    });
    objRouter.post("/straddle-demo/open-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearStraddleDemoOpenPositions(req, res);
    });
    objRouter.post("/straddle-demo/open-positions/reconcile", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await reconcileStraddleDemoOpenPositions(req, res);
    });
    objRouter.post("/straddle-demo/open-positions/close", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await closeStraddleDemoImportedOpenPosition(req, res);
    });
    objRouter.post("/straddle-demo/kill-switch", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await executeStraddleDemoKillSwitch(req, res);
    });
    objRouter.post("/straddle-demo/metrics/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateStraddleDemoRecoveryMetrics(req, res);
    });
    objRouter.post("/straddle-demo/metrics/recalculate-total-pnl", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await recalculateStraddleDemoRecoveryTotalPnl(req, res);
    });
    objRouter.get("/straddle-demo/closed-positions", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoClosedPositions(req, res);
    });
    objRouter.post("/straddle-demo/closed-positions/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearStraddleDemoClosedPositions(req, res);
    });
    objRouter.post("/straddle-demo/closed-positions/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteStraddleDemoClosedPosition(req, res);
    });
    objRouter.post("/straddle-demo/closed-positions/update", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await updateStraddleDemoClosedPosition(req, res);
    });
    objRouter.get("/straddle-demo/events", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await getStraddleDemoEvents(req, res);
    });
    objRouter.post("/straddle-demo/events/delete", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await deleteStraddleDemoEventController(req, res);
    });
    objRouter.post("/straddle-demo/events/clear", requireAuthApi, requireFreshPasswordApi, async (req, res) => {
        await clearStraddleDemoEventsController(req, res);
    });

    return objRouter;
}
