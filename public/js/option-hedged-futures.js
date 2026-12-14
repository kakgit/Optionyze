(function () {
    // Option Hedged Futures client script ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â an independent copy of the Options Demo
    // script. The page variant is pinned here (instead of being read from a
    // shared body dataset) and every endpoint/WebSocket/localStorage reference
    // points at the Option Hedged Futures namespace, so editing this file can never
    // change the behaviour of any other page.
    const rawMode = String(document.body?.dataset?.rollingFuturesLive || "").trim().toLowerCase();
    const pageVariant = "demo";
    const isDemoVariant = true;
    const isStranglePage = false;
    const isStrangleDemoPage = false;
    // This script is only ever served by the Option Hedged Futures page, so the flag is
    // pinned to true. It keeps the Option Hedged Futures branches below explicit and
    // makes it obvious that they are page-local.
    const isCalendarSpreadPage = true;
    const isPaperDemoVariant = true;
    const isRenkoPage = false;
    const isFuturesScalperPage = false;
    const endpointBaseOverride = String(document.body?.dataset?.rollingFuturesEndpointBase || "/api/option-hedged-futures").trim();
    const strategyLabel = String(document.body?.dataset?.rollingFuturesStrategyLabel || "").trim() || "Option Hedged Futures";
    const manualTraderLabel = String(document.body?.dataset?.manualTraderLabel || "").trim() || "Manual Trader";
    const mode = rawMode === "short" || rawMode === "covered" ? rawMode : "long";
    const isCoveredMode = mode === "covered";
    const supportsRenkoFeed = isDemoVariant || isRenkoPage || isCoveredMode;
    const isStrangleLikePage = isStranglePage || isStrangleDemoPage || isRenkoPage;
    const initialExecStrategyEnabled = String(document.body?.dataset?.execStrategyEnabled || "").trim().toLowerCase() === "true";
    const prefix = mode === "short"
        ? "rollingShortFutures"
        : (mode === "covered" ? "rollingDualFutures" : "rollingLongFutures");
    const idPrefix = mode === "short"
        ? "RollingShortFutures"
        : (mode === "covered" ? "RollingDualFutures" : "RollingLongFutures");
    const endpointBase = endpointBaseOverride || "/api/option-hedged-futures";
    const modeLabel = mode === "short"
        ? "Short Mode"
        : (mode === "covered" ? "Covered Options" : "Long Mode");
    const isDualLikeMode = mode === "covered";
    const supportsTelegramAlerts = isCoveredMode && !isPaperDemoVariant;
    const openPositionsEmptyText = "No Option Hedged Futures positions are currently shown.";
    const closedPositionsEmptyText = "No Option Hedged Futures trade history found for the selected date range.";
    const eventLogEmptyText = "No Option Hedged Futures activity has been logged yet.";
    const importableEmptyText = "No importable Option Hedged Futures option positions are available.";
    const deltaUiTimezoneOffsetMinutes = 5.5 * 60;
    const currentAccountId = String(document.body?.dataset?.currentAccountId || "").trim();
    const currentAccountIsAdmin = String(document.body?.dataset?.currentAccountAdmin || "").trim().toLowerCase() === "true";
    const currentAccountIsVerifier = String(document.body?.dataset?.currentAccountVerifier || "").trim().toLowerCase() === "true";
    const currentAccountFullName = String(document.body?.dataset?.currentAccountFullName || "").trim();
    const currentAccountEmail = String(document.body?.dataset?.currentAccountEmail || "").trim();
    const currentAccountTelegramChatId = String(document.body?.dataset?.currentAccountTelegramChatId || "").trim();
    const requiresExplicitTargetSelection = isCoveredMode && currentAccountIsVerifier && !isPaperDemoVariant;
    const symbolConfig = {
        BTC: { contractName: "BTCUSD", lotSize: 0.001 },
        ETH: { contractName: "ETHUSD", lotSize: 0.01 }
    };

    const ids = {
        apiProfile: document.getElementById(`ddl${idPrefix}ApiProfile`),
        checkConnectionButton: document.getElementById(`btn${idPrefix}CheckConnection`),
        connectionStatus: document.getElementById(`${prefix}ConnectionStatus`),
        connectionStateValue: document.getElementById(`${prefix}ConnectionStateValue`),
        lastCheckedValue: document.getElementById(`${prefix}LastCheckedValue`),
        whitelistIpValue: document.getElementById(`${prefix}WhitelistIpValue`),
        copyWhitelistIpButton: document.getElementById(`btn${idPrefix}CopyWhitelistIp`),
        adminTargetUser: document.getElementById("ddlRollingDualAdminTargetUser"),
        adminTargetMeta: document.getElementById("rollingDualAdminTargetMeta"),
        oneLotValue: document.getElementById(`${prefix}OneLotValue`),
        totalBalanceValue: document.getElementById(`${prefix}TotalBalanceValue`),
        blockedMarginValue: document.getElementById(`${prefix}BlockedMarginValue`),
        availableBalanceValue: document.getElementById(`${prefix}AvailableBalanceValue`),
        healthValue: document.getElementById(`${prefix}HealthValue`),
        profileLabel: document.getElementById(`${prefix}ProfileLabel`),
        openCount: document.getElementById(`${prefix}OpenCount`),
        engineStatus: document.getElementById(`${prefix}EngineStatus`),
        openRenkoSignal: document.getElementById(`${prefix}OpenRenkoSignal`),
        autoTraderButton: document.getElementById("btnRollingFuturesDemoAutoTrader"),
        // Option Hedged Futures Futures controls (page-local only).
        futQty: document.getElementById("txtCalendarSpreadFutQty"),
        futQtyMultiType: document.getElementById("ddlCalendarSpreadQtyMultiType"),
        futLoss2Recover: document.getElementById("txtCalendarSpreadLoss2Recover"),
        futNextQty: document.getElementById("txtCalendarSpreadNextQty"),
        buyFutButton: document.getElementById("btnCalendarSpreadBuyFut"),
        sellFutButton: document.getElementById("btnCalendarSpreadSellFut"),
        // Option Hedged Futures Hedge controls (page-local only, persisted like other controls).
        hedgeType: document.getElementById("ddlCalendarSpreadHedgeType"),
        hedgeSideSame: document.getElementById("radCalendarSpreadHedgeSideSame"),
        hedgeSideOpp: document.getElementById("radCalendarSpreadHedgeSideOpp"),
        hedgeEntryPct: document.getElementById("txtCalendarSpreadHedgePctEntry"),
        hedgeExitPct: document.getElementById("txtCalendarSpreadHedgePctExit"),
        hedgeQtyDelta: document.getElementById("chkCalendarSpreadHedgeQtyDelta"),
        hedgeCloseFutureOnSl: document.getElementById("chkCalendarSpreadHedgeCloseFutureOnSl"),
        hedgeLossRecoveryPct: document.getElementById("txtCalendarSpreadHedgeLossRecovery"),
        futuresPositionsBody: document.getElementById("calendarSpreadFuturesOpenPositionsBody"),
        futuresClearButton: document.getElementById("btnCalendarSpreadFuturesClear"),
        futuresRefreshButton: document.getElementById("btnCalendarSpreadFuturesRefresh"),
        pageStatus: document.getElementById(`${prefix}PageStatus`),
        importStatus: document.getElementById(`${prefix}ImportStatus`),
        resetDefaultsButton: document.getElementById("btnRollingFuturesResetDefaults"),
        showSavedProfileButton: document.getElementById("btnRollingFuturesShowSavedProfile"),
        startQty: document.getElementById("txtRollingFuturesStartQty"),
        calculateStartQtyButton: document.getElementById("btnRollingFuturesCalcStartQty"),
        symbol: document.getElementById("ddlRollingFuturesSymbol"),
        lotSize: document.getElementById("txtRollingFuturesLotSize"),
        futureOrderType: document.getElementById("ddlRollingFuturesOrderType"),
        futuresTradeSide: document.getElementById("ddlRollingFuturesTradeSide"),
        futuresLimitPrice: document.getElementById("txtRollingFuturesFutLimitPrice"),
        futuresLadderStepPoints: document.getElementById("txtRollingFuturesLadderStepPoints"),
        futuresLadderGridOffsetPoints: document.getElementById("txtRollingFuturesLadderGridOffsetPoints"),
        futuresLadderOrderOffsetPoints: document.getElementById("txtRollingFuturesLadderOrderOffsetPoints"),
        futuresLadderCancelOffsetPoints: document.getElementById("txtRollingFuturesLadderCancelOffsetPoints"),
        futuresLadderStopLossPoints: document.getElementById("txtRollingFuturesLadderStopLossPoints"),
        futuresLadderTakeProfitPoints: document.getElementById("txtRollingFuturesLadderTakeProfitPoints"),
        futuresLadderTrailingEnabled: document.getElementById("chkRollingFuturesLadderTrailingEnabled"),
        futuresLadderTrailingStopPoints: document.getElementById("txtRollingFuturesLadderTrailingStopPoints"),
        futuresLadderTrailingActivatePoints: document.getElementById("txtRollingFuturesLadderTrailingActivatePoints"),
        sellFutureButton: document.getElementById("btnRollingFuturesSellFuture"),
        buyFutureButton: document.getElementById("btnRollingFuturesBuyFuture"),
        sellPeButton: document.getElementById("btnRollingFuturesSellPe"),
        sellCeButton: document.getElementById("btnRollingFuturesSellCe"),
        buyCeButton: document.getElementById("btnRollingFuturesBuyCe"),
        buyPeButton: document.getElementById("btnRollingFuturesBuyPe"),
        execStrategyButton: document.getElementById("btnRollingFuturesExecAllLegs"),
        // Removed Row-2 (option-hedged-futures cleanup): no second row on this page.
        sellPeButton2: null,
        sellCeButton2: null,
        buyCeButton2: null,
        buyPeButton2: null,
        bsFutQty: document.getElementById("txtRollingFuturesBsQty"),
        minusDelta: document.getElementById("txtRollingFuturesMinusDelta"),
        plusDelta: document.getElementById("txtRollingFuturesPlusDelta"),
        action1: document.getElementById("ddlRollingFuturesAction1"),
        legs1: document.getElementById("ddlRollingFuturesLegs1"),
        onlyDeltaNeutral: document.getElementById("chkRollingFuturesOnlyDeltaNeutral"),
        rangeDeltaNeutral: document.getElementById("chkRollingFuturesRangeDeltaNeutral"),
        gammaAwareNeutral: document.getElementById("chkRollingFuturesGammaAwareNeutral"),
        deltaNeutralTotalDelta: document.getElementById("spnRollingFuturesDeltaNeutralTotalDelta"),
        deltaNeutralRange: document.getElementById("spnRollingFuturesDeltaNeutralRange"),
        deltaNeutralBalance: document.getElementById("spnRollingFuturesDeltaNeutralBalance"),
        deltaBadgesGroup: document.getElementById("rollingFuturesDeltaBadgesGroup"),
        neutralBadgesRow: document.getElementById(`${prefix}NeutralBadges`),
        optionExpiryMode: document.getElementById("ddlRollingFuturesExpiryType1"),
        optionExpiryDate: document.getElementById("txtRollingFuturesExpiry1"),
        qty1: document.getElementById("txtRollingFuturesQty1"),
        newD1: document.getElementById("txtRollingFuturesNewD1"),
        reD1: document.getElementById("txtRollingFuturesReD1"),
        tpD1: document.getElementById("txtRollingFuturesTpD1"),
        slD1: document.getElementById("txtRollingFuturesSlD1"),
        oppLegPct1: document.getElementById("txtRollingFuturesOppLegPct1"),
        reEnter1: document.getElementById("chkRollingFuturesReEnter1"),
        reEntryMethodNewD1: document.getElementById("radRollingFuturesReEntryNewD1"),
        reEntryMethodOppLeg1: document.getElementById("radRollingFuturesReEntryOppLeg1"),
        // Removed Row-2 (option-hedged-futures cleanup).
        action2: null,
        legs2: null,
        optionExpiryMode2: null,
        optionExpiryDate2: null,
        qty2: null,
        newD2: null,
        reD2: null,
        tpD2: null,
        slD2: null,
        reEnter2: null,
        closeNetProfitBrokerage: document.getElementById("chkRollingFuturesCloseNetProfitBrokerage"),
        brokerageMultiplier: document.getElementById("txtRollingFuturesBrokerageMultiplier"),
        brok2Rec: document.getElementById("txtRollingFuturesBrok2Rec"),
        yet2Recover: document.getElementById("txtRollingFuturesYet2Recover"),
        netPl: document.getElementById("divRollingFuturesNetPl"),
        maxLoss: document.getElementById("divRollingFuturesMaxLoss"),
        reEnterBrok: document.getElementById("chkRollingFuturesReEnterBrok"),
        closeBlockedMargin: document.getElementById("chkRollingFuturesCloseBlockedMargin"),
        autoTraderOffOnProfitClose: document.getElementById("chkRollingFuturesAutoTraderOffOnProfitClose"),
        blockedMarginPct: document.getElementById("txtRollingFuturesBlockedMarginPct"),
        closePosPnlAboveBrokerage: document.getElementById("chkRollingFuturesClosePosPnlAboveBrokerage"),
        closePosPnlAboveBrokerageX: document.getElementById("txtRollingFuturesClosePosPnlAboveBrokerageX"),
        reEnterBlock: document.getElementById("chkRollingFuturesReEnterBlock"),
        // Removed blocks (option-hedged-futures cleanup): element no longer exists.
        buyHedgeSellPremiumGate: null,
        buyHedgeSellPremiumPct: null,
        strangleDeltaDiffReplaceEnabled: document.getElementById("chkRollingFuturesStrangleDeltaDiffReplaceEnabled"),
        strangleDeltaDiffReplacePct: document.getElementById("txtRollingFuturesStrangleDeltaDiffReplacePct"),
        buyHedgeOppositeLegOnGate: document.getElementById("chkRollingFuturesBuyHedgeOppositeLegOnGate"),
        strangleReopenAtNewD: document.getElementById("chkRollingFuturesStrangleReopenAtNewD"),
        sameSideLegIncrementEnabled: document.getElementById("chkRollingFuturesSameSideLegIncrementEnabled"),
        allowDuplicateContracts: document.getElementById("chkRollingFuturesAllowDuplicateContracts"),
        placeOppositeTrades: document.getElementById("chkRollingFuturesPlaceOppositeTrades"),
        alternatingLegRestrictionEnabled: document.getElementById("chkRollingFuturesAlternatingLegRestrictionEnabled"),
        openIfLastPnlNegative: document.getElementById("chkRollingFuturesOpenIfLastPnlNegative"),
    // Removed blocks (option-hedged-futures cleanup): always off / unlinked.
    autoRolloverT2BuyEnabled: null,
    autoReenterOnLossEnabled: null,
    lossReenterThreshold: null,
        renkoFeedEnabled: document.getElementById("chkRollingFuturesRenkoFeedEnabled"),
        renkoFeedPts: document.getElementById("txtRollingFuturesRenkoFeedPts"),
        renkoFeedManualPrice: document.getElementById("txtRollingFuturesRenkoFeedManualPrice"),
        renkoFeedTimeframe: document.getElementById("ddlRollingFuturesRenkoFeedTimeframe"),
        renkoFeedPriceSrc: document.getElementById("ddlRollingFuturesRenkoFeedPriceSrc"),
        renkoFeedStatus: document.getElementById("rollingRenkoFeedStatus"),
        renkoFromPrice: document.getElementById("rollingRenkoFromPrice"),
        renkoAnchorPrice: document.getElementById("rollingRenkoAnchorPrice"),
        renkoUpdateButton: document.getElementById("btnRollingRenkoUpdate"),
        renkoManualRedButton: document.getElementById("btnRollingRenkoManualRed"),
        renkoManualGreenButton: document.getElementById("btnRollingRenkoManualGreen"),
        renkoEnabled: document.getElementById("chkRollingFuturesRenkoEnabled"),
        renkoBoxSize: document.getElementById("txtRollingFuturesRenkoBoxSize"),
        renkoBaseValue: document.getElementById("txtRollingFuturesRenkoBaseValue"),
        renkoEmaEnabled: document.getElementById("chkRollingFuturesRenkoEmaEnabled"),
        renkoEmaLength: document.getElementById("txtRollingFuturesRenkoEmaLength"),
        renkoSpotPrice: document.getElementById("rollingRenkoSpotPrice"),
        renkoEmaValue: document.getElementById("rollingRenkoEmaValue"),
        renkoCurrentBoxColor: document.getElementById("rollingRenkoCurrentBoxColor"),
        renkoFeedMeta: document.getElementById("rollingRenkoFeedMeta"),
        renkoHistoryLog: document.getElementById("rollingRenkoHistoryLog"),
        renkoRefreshButton: document.getElementById("btnRollingRenkoRefresh"),
        renkoClearButton: document.getElementById("btnRollingRenkoClear"),
        emaFeedStatus: document.getElementById("rollingEmaFeedStatus"),
        emaCurrentValue: document.getElementById("rollingEmaCurrentValue"),
        emaSignalState: document.getElementById("rollingEmaSignalState"),
        emaFeedMeta: document.getElementById("rollingEmaFeedMeta"),
        emaHistoryLog: document.getElementById("rollingEmaHistoryLog"),
        emaRefreshButton: document.getElementById("btnRollingEmaRefresh"),
        emaClearButton: document.getElementById("btnRollingEmaClear"),
        autoConfirmLiveActions: document.getElementById("chkRollingFuturesAutoConfirmLiveActions"),
        indicatorCard: document.getElementById("cardRollingFuturesDeltaDirec"),
        indicatorOverall: document.getElementById("rollingFuturesIndicatorOverall"),
        indicatorPcr: document.getElementById("rollingFuturesIndicatorPcr"),
        indicatorSupport: document.getElementById("rollingFuturesIndicatorSupport"),
        indicatorResistance: document.getElementById("rollingFuturesIndicatorResistance"),
        indicatorOrderBook: document.getElementById("rollingFuturesIndicatorOrderBook"),
        indicatorFlow: document.getElementById("rollingFuturesIndicatorFlow"),
        indicatorTrend: document.getElementById("rollingFuturesIndicatorTrend"),
        indicatorStrength: document.getElementById("rollingFuturesIndicatorStrength"),
        indicatorStrengthBar: document.getElementById("rollingFuturesIndicatorStrengthBar"),
        indicatorHistoryBar: document.getElementById("rollingFuturesIndicatorHistoryBar"),
        indicatorMeta: document.getElementById("rollingFuturesIndicatorMeta"),
        indicatorConfidence: document.getElementById("rollingFuturesIndicatorConfidence"),
        indicatorHeadline: document.getElementById("rollingFuturesIndicatorHeadline"),
        indicatorRefreshInput: document.getElementById("txtRollingFuturesIndicatorRefreshMins"),
        indicatorRefreshButton: document.getElementById("btnRollingFuturesIndicatorRefresh"),
        indicatorBody: document.getElementById("tBodyRollingFuturesDeltas"),
        recalculateTotalPnlButton: document.getElementById(`btn${idPrefix}RecalculateTotalPnl`),
        importButton: document.getElementById(`btn${idPrefix}ImportPositions`),
        clearOpenPositionsButton: document.getElementById(`btn${idPrefix}ClearOpenPositions`),
        refreshOpenPositionsButton: document.getElementById(`btn${idPrefix}RefreshOpenPositions`),
        killSwitchButton: document.getElementById(`btn${idPrefix}KillSwitch`),
        openPositionsBody: document.getElementById(`${prefix}OpenPositionsBody`),
        openPositionsBodyCoinswitch: document.getElementById(`${prefix}OpenPositionsBodyCoinswitch`),
        openPositionsBodyDelta: document.getElementById(`${prefix}OpenPositionsBodyDelta`),
        openCountCoinswitch: document.getElementById(`${prefix}OpenCountCoinswitch`),
        openCountDelta: document.getElementById(`${prefix}OpenCountDelta`),
        openPrevPageButton: document.getElementById(`btn${idPrefix}OpenPrevPage`),
        openNextPageButton: document.getElementById(`btn${idPrefix}OpenNextPage`),
        openPageInfo: document.getElementById(`${prefix}OpenPositionsPageInfo`),
        openPageNumbers: document.getElementById(`${prefix}OpenPageNumbers`),
        profitCloseTimer: document.getElementById(`${prefix}ProfitCloseTimer`),
        profitCloseTimerInput: document.getElementById("txtRollingDualFuturesProfitCloseTimerSecs"),
        hedgeGateSummary: document.getElementById("rollingDualFuturesHedgeGateSummary"),
        closedFromDate: document.getElementById(`txt${idPrefix}ClosedFromDate`),
        closedToDate: document.getElementById(`txt${idPrefix}ClosedToDate`),
        clearClosedFiltersButton: document.getElementById(`btn${idPrefix}ClearClosedFilters`),
        updateRecoveryTotalsCheckbox: document.getElementById(`chk${idPrefix}UpdateRecoveryTotals`),
        clearClosedPositionsButton: document.getElementById(`btn${idPrefix}ClearClosedPositions`),
        refreshClosedPositionsButton: document.getElementById(`btn${idPrefix}RefreshClosedPositions`),
        closedPositionsBody: document.getElementById(`${prefix}ClosedPositionsBody`),
        closedPrevPageButton: document.getElementById(`btn${idPrefix}ClosedPrevPage`),
        closedNextPageButton: document.getElementById(`btn${idPrefix}ClosedNextPage`),
        closedPageInfo: document.getElementById(`${prefix}ClosedPositionsPageInfo`),
        closedPageNumbers: document.getElementById(`${prefix}ClosedPageNumbers`),
        closedAltFromDate: document.getElementById("txtRollingDualFuturesClosedAltFromDate"),
        closedAltToDate: document.getElementById("txtRollingDualFuturesClosedAltToDate"),
        closedAltClearFiltersButton: document.getElementById("btnRollingDualFuturesClosedAltClearFilters"),
        closedAltRefreshButton: document.getElementById("btnRollingDualFuturesClosedAltRefresh"),
        closedAltClearButton: document.getElementById("btnRollingDualFuturesClosedAltClear"),
        closedAltPositionsBody: document.getElementById("rollingDualFuturesClosedAltClosedPositionsBody"),
        closedAltPrevPageButton: document.getElementById("btnRollingDualFuturesClosedAltPrevPage"),
        closedAltNextPageButton: document.getElementById("btnRollingDualFuturesClosedAltNextPage"),
        closedAltPageInfo: document.getElementById("rollingDualFuturesClosedAltClosedPositionsPageInfo"),
        closedAltPageNumbers: document.getElementById("rollingDualFuturesClosedAltClosedPageNumbers"),
        // Options Closed Positions section
        optionsClosedFromDate: document.getElementById("txtRollingDualFuturesOptionsClosedAltFromDate"),
        optionsClosedToDate: document.getElementById("txtRollingDualFuturesOptionsClosedAltToDate"),
        optionsClosedClearFiltersButton: document.getElementById("btnRollingDualFuturesOptionsClosedAltClearFilters"),
        optionsClosedRefreshButton: document.getElementById("btnRollingDualFuturesOptionsClosedAltRefresh"),
        optionsClosedClearButton: document.getElementById("btnRollingDualFuturesOptionsClosedAltClear"),
        optionsClosedPositionsBody: document.getElementById("rollingDualFuturesOptionsClosedAltClosedPositionsBody"),
        optionsClosedPrevPageButton: document.getElementById("btnRollingDualFuturesOptionsClosedAltPrevPage"),
        optionsClosedNextPageButton: document.getElementById("btnRollingDualFuturesOptionsClosedAltNextPage"),
        optionsClosedPageInfo: document.getElementById("rollingDualFuturesOptionsClosedAltClosedPositionsPageInfo"),
        optionsClosedPageNumbers: document.getElementById("rollingDualFuturesOptionsClosedAltClosedPageNumbers"),
        refreshEventsButton: document.getElementById(`btn${idPrefix}RefreshEvents`),
        clearEventsButton: document.getElementById(`btn${idPrefix}ClearEvents`),
        eventLog: document.getElementById(`${prefix}EventLog`),
        confirmationEmpty: document.getElementById(`${prefix}ConfirmationEmpty`),
        confirmationPanel: document.getElementById(`${prefix}ConfirmationPanel`),
        confirmationTitle: document.getElementById(`${prefix}ConfirmationTitle`),
        confirmationTime: document.getElementById(`${prefix}ConfirmationTime`),
        confirmationMessage: document.getElementById(`${prefix}ConfirmationMessage`),
        confirmationSound: document.getElementById("chkRollingFuturesConfirmationSound"),
        confirmActionButton: document.getElementById(`btn${idPrefix}ConfirmAction`),
        rejectActionButton: document.getElementById(`btn${idPrefix}RejectAction`),
        telegramNotice: document.getElementById("rollingDualFuturesTelegramNotice"),
        telegramEventCheckboxes: Array.from(document.querySelectorAll(".rolling-demo-telegram-event")),
        importOverlay: document.getElementById(`${prefix}ImportOverlay`),
        importModal: document.getElementById(`${prefix}ImportModal`),
        importList: document.getElementById(`${prefix}ImportList`),
        closeImportModalButton: document.getElementById(`btn${idPrefix}CloseImportModal`),
        applyImportedPositionsButton: document.getElementById(`btn${idPrefix}ApplyImportedPositions`),
        closedEditOverlay: document.getElementById(`${prefix}ClosedEditOverlay`),
        openEditOverlay: document.getElementById(`${prefix}OpenEditOverlay`),
        openEditModal: document.getElementById(`${prefix}OpenEditModal`),
        openEditSymbol: document.getElementById(`${prefix}OpenEditSymbol`),
        openEditStatus: document.getElementById(`${prefix}OpenEditStatus`),
        openEditQty: document.getElementById(`txt${idPrefix}OpenEditQty`),
        openEditEntry: document.getElementById(`txt${idPrefix}OpenEditEntry`),
        openEditTpPct: document.getElementById(`txt${idPrefix}OpenEditTpPct`),
        openEditSlPct: document.getElementById(`txt${idPrefix}OpenEditSlPct`),
        openEditTpWrap: document.getElementById(`${prefix}OpenEditTpWrap`),
        openEditSlWrap: document.getElementById(`${prefix}OpenEditSlWrap`),
        closeOpenEditModalButton: document.getElementById(`btn${idPrefix}CloseOpenEditModal`),
        saveOpenEditButton: document.getElementById(`btn${idPrefix}SaveOpenEdit`),
        // Removed block (option-hedged-futures cleanup): rows keep independent qty.
        linkRowQtyToMultiplier: null,
        closedEditModal: document.getElementById(`${prefix}ClosedEditModal`),
        closedEditSymbol: document.getElementById(`${prefix}ClosedEditSymbol`),
        closedEditStatus: document.getElementById(`${prefix}ClosedEditStatus`),
        closedEditQty: document.getElementById(`txt${idPrefix}ClosedEditQty`),
        closeClosedEditModalButton: document.getElementById(`btn${idPrefix}CloseClosedEditModal`),
        saveClosedEditButton: document.getElementById(`btn${idPrefix}SaveClosedEdit`),
        savedProfilePanel: document.getElementById("rollingFuturesSavedProfilePanel"),
        savedProfileBody: document.getElementById("rollingFuturesSavedProfileBody"),
    };

    let selectedApiProfileId = "";
    let connectionState = "not_selected";
    let displayedPositions = [];
    let previousOpenPositionCount = 0;
    let previousFuturesRows = []; 0;
    let openPositionSideEffectsRefreshTimer = null;
    let openPositionsPage = 1;
    let importablePositions = [];
    let closedPositions = [];
    let closedPositionsPage = 1;
    let closedAltPositions = [];
    let closedAltPositionsPage = 1;
    let optionsClosedPositions = [];
    let optionsClosedPositionsPage = 1;
    let editingClosedPositionCloseId = "";
    let editingOpenPositionImportId = "";
    let connectionPollTimer = null;
    let confirmationPollTimer = null;
    let isApplyingState = false;
    let saveTimer = null;
    let previousOpenPositionLtps = new Map();
    // Tracks the last time the /ws/option-hedged-futures/open-positions WebSocket
    // delivered a positions state payload. Used to detect a stale socket and
    // fall back to a REST poll so open positions keep updating.
    let lastWebSocketOpenPositionsUpdateAt = 0;
    let openPositionsStalenessMonitorTimer = null;
    let runtimeStatus = "idle";
    let autoTraderEnabled = false;
    let manualFutureOrderInFlight = false;
    let manualOptionOrderInFlight = false;
    let execStrategyInFlight = false;
    let confirmationInFlight = false;
    let execStrategyEnabled = isDualLikeMode ? initialExecStrategyEnabled : true;
    let closedFiltersRefreshTimer = null;
    let indicatorRefreshTimer = null;
    let profitCloseCountdownTimer = null;
    let profitCloseAutoExitInFlight = false;
    let lastClosedPositionsRefreshAt = "";
    let adminRunningUsers = [];
    let targetUserId = requiresExplicitTargetSelection ? "" : currentAccountId;
    let currentTargetAccount = requiresExplicitTargetSelection
        ? {
            accountId: "",
            fullName: "",
            email: "",
            telegramChatId: "",
            execStrategy: false
        }
        : {
            accountId: currentAccountId,
            fullName: currentAccountFullName,
            email: currentAccountEmail,
            telegramChatId: currentAccountTelegramChatId,
            execStrategy: initialExecStrategyEnabled
        };
    let lastNeutralStatus = null;
    let lastRecoveryMetrics = null;
    const maxLossStorageKey = `optionyze.option-hedged-futures.max-loss.${currentAccountId}`;
    let maxLossValue = readStoredMaxLoss();
    let pendingLiveConfirmation = null;
    let profitClosePending = null;
    let localProfitClosePending = null;
    let lastOpenPositionsPayload = null;
    let openPositionsRenderLocked = false;
    let openPositionsRenderQueued = false;
    let pendingOpenPositionsPayload = null;
    let lastOpenPositionsRenderSignature = "";
    let confirmationAudioContext = null;
    let queuedConfirmationSoundActionId = "";
    let lastConfirmationSoundActionId = "";
    const confirmationSoundStorageKey = "optionyze.option-hedged-futures.confirmation-sound";
    let confirmationSoundEnabled = readConfirmationSoundPreference();
    let lastAccountSummary = null;
    let renkoReferencePrice = Number.NaN;
    let renkoLastColor = "neutral";
    let renkoLastLivePrice = Number.NaN;
    let renkoAutoTradeInFlight = false;
    let renkoFeedManualPriceResetToken = "0";
    let renkoFeedRuntimeBySymbol = {
        BTC: null,
        ETH: null
    };
    let renkoFeedLatestSnapshotBySymbol = {
        BTC: null,
        ETH: null
    };
    let renkoFeedSocket = null;
    let renkoFeedSocketReconnectTimer = null;
    let renkoFeedSocketSymbol = "";
    let strangleDemoOpenPositionsSocket = null;
    let strangleDemoOpenPositionsSocketReconnectTimer = null;
    // Option Hedged Futures open-positions push stream (its own WebSocket).
    let calendarSpreadOpenPositionsSocket = null;
    let calendarSpreadOpenPositionsSocketReconnectTimer = null;
    let renkoBaseValuesBySymbol = { BTC: "", ETH: "" };
    let renkoEmaValuesBySymbol = { BTC: "", ETH: "" };
    let emaStateBySymbol = {
        BTC: "waiting",
        ETH: "waiting"
    };
    let emaSampleBucketBySymbol = {
        BTC: "",
        ETH: ""
    };
    let emaPendingPriceBySymbol = {
        BTC: 0,
        ETH: 0
    };
    let emaAutoTradeInFlight = false;
    let emaHistoryBySymbol = {
        BTC: [],
        ETH: []
    };
    let renkoStateBySymbol = {
        BTC: { referencePrice: "", lastColor: "neutral" },
        ETH: { referencePrice: "", lastColor: "neutral" }
    };
    const defaultProfitCloseConfirmationSeconds = 120;
    let renkoHistoryBySymbol = { BTC: [], ETH: [] };
    let currentRenkoBaseSymbol = "BTC";
    const openPositionsPageSize = 10;
    const closedPositionsPageSize = 10;
    const coveredMultiplierMarginPerUnit = 1.5;

    function clampProfitCloseConfirmationSecondsValue(value) {
        const vRaw = Math.floor(Number(value || 0));
        if (!Number.isFinite(vRaw) || vRaw < 1) {
            return defaultProfitCloseConfirmationSeconds;
        }
        return Math.min(7200, vRaw);
    }

    function getProfitCloseConfirmationSeconds() {
        if (!(ids.profitCloseTimerInput instanceof HTMLInputElement)) {
            return defaultProfitCloseConfirmationSeconds;
        }
        return clampProfitCloseConfirmationSecondsValue(ids.profitCloseTimerInput.value);
    }

    function getProfitCloseConfirmationMs() {
        return getProfitCloseConfirmationSeconds() * 1000;
    }

    function getCoveredMultiplierMin() {
        return (isDemoVariant || isStrangleLikePage || isCoveredMode) ? 1 : 2;
    }

    function clampCoveredMultiplierValue(value) {
        const vRaw = Math.floor(Number(value || 0));
        const vMinimum = getCoveredMultiplierMin();
        if (!Number.isFinite(vRaw) || vRaw < vMinimum) {
            return vMinimum;
        }
        return Math.min(1000, vRaw);
    }

    function getCoveredMultiplierDraftValue() {
        const vRaw = Math.floor(Number(ids.startQty?.value || 0));
        if (Number.isFinite(vRaw) && vRaw >= 1) {
            return Math.min(1000, vRaw);
        }
        return getCoveredMultiplierMin();
    }

    function getCoveredMultiplierValue() {
        if (!(ids.startQty instanceof HTMLInputElement)) {
            return getCoveredMultiplierMin();
        }
        return clampCoveredMultiplierValue(ids.startQty.value);
    }

    function getCoveredRequiredBlockedMargin(multiplierValue) {
        return Number((clampCoveredMultiplierValue(multiplierValue) * coveredMultiplierMarginPerUnit).toFixed(2));
    }

    function clampRenkoBoxSizeValue(value) {
        const vRaw = Math.floor(Number(value || 0));
        if (!Number.isFinite(vRaw) || vRaw < 1) {
            return 100;
        }
        return Math.min(1000000, vRaw);
    }

    function getRenkoBoxSizeValue() {
        if (!(ids.renkoBoxSize instanceof HTMLInputElement)) {
            return 100;
        }
        return clampRenkoBoxSizeValue(ids.renkoBoxSize.value);
    }

    function clampRenkoEmaLengthValue(value) {
        const vRaw = Math.floor(Number(value || 0));
        if (!Number.isFinite(vRaw) || vRaw < 1) {
            return 20;
        }
        return Math.min(1000, vRaw);
    }

    function getRenkoEmaLengthValue() {
        if (!(ids.renkoEmaLength instanceof HTMLInputElement)) {
            return 20;
        }
        return clampRenkoEmaLengthValue(ids.renkoEmaLength.value);
    }

    function normalizeRenkoBaseValue(value) {
        const vRaw = Number(value);
        if (!Number.isFinite(vRaw) || !(vRaw > 0)) {
            return "";
        }
        return String(Number(vRaw.toFixed(2)));
    }

    function normalizeRenkoBaseValues(value) {
        const source = value && typeof value === "object" ? value : {};
        return {
            BTC: normalizeRenkoBaseValue(source.BTC),
            ETH: normalizeRenkoBaseValue(source.ETH)
        };
    }

    function normalizeRenkoEmaValues(value) {
        const source = value && typeof value === "object" ? value : {};
        return {
            BTC: normalizeRenkoBaseValue(source.BTC),
            ETH: normalizeRenkoBaseValue(source.ETH)
        };
    }

    function normalizeRenkoColorValue(value) {
        const normalized = String(value || "").trim().toLowerCase();
        return normalized === "green" || normalized === "red" ? normalized : "neutral";
    }

    function normalizeRenkoStateValues(value) {
        const source = value && typeof value === "object" ? value : {};
        function normalizeEntry(entry) {
            const sourceEntry = entry && typeof entry === "object" ? entry : {};
            return {
                referencePrice: normalizeRenkoBaseValue(sourceEntry.referencePrice),
                lastColor: normalizeRenkoColorValue(sourceEntry.lastColor)
            };
        }
        return {
            BTC: normalizeEntry(source.BTC),
            ETH: normalizeEntry(source.ETH)
        };
    }

    function normalizeRenkoHistoryValues(value) {
        const source = value && typeof value === "object" ? value : {};
        function normalizeEntries(entries) {
            return (Array.isArray(entries) ? entries : []).map(function (entry) {
                const sourceEntry = entry && typeof entry === "object" ? entry : {};
                const color = normalizeRenkoColorValue(sourceEntry.color);
                const changedAt = String(sourceEntry.changedAt || "").trim();
                const referencePrice = normalizeRenkoBaseValue(sourceEntry.referencePrice);
                return color === "neutral" || !changedAt
                    ? null
                    : {
                        color: color,
                        changedAt: changedAt,
                        referencePrice: referencePrice
                    };
            }).filter(Boolean).slice(0, 20);
        }
        return {
            BTC: normalizeEntries(source.BTC),
            ETH: normalizeEntries(source.ETH)
        };
    }

    function normalizeEmaHistoryValues(value) {
        const source = value && typeof value === "object" ? value : {};
        function normalizeEntries(entries) {
            return (Array.isArray(entries) ? entries : []).map(function (entry) {
                const sourceEntry = entry && typeof entry === "object" ? entry : {};
                const state = String(sourceEntry.state || "").trim().toLowerCase() === "below" ? "below" : "above";
                const changedAt = String(sourceEntry.changedAt || "").trim();
                if (!changedAt) {
                    return null;
                }
                return {
                    state: state,
                    changedAt: changedAt,
                    price: normalizeRenkoBaseValue(sourceEntry.price),
                    emaValue: normalizeRenkoBaseValue(sourceEntry.emaValue),
                    length: String(clampRenkoEmaLengthValue(sourceEntry.length || 20))
                };
            }).filter(Boolean).slice(0, 20);
        }
        return {
            BTC: normalizeEntries(source.BTC),
            ETH: normalizeEntries(source.ETH)
        };
    }

    function normalizeDemoRenkoRuntimeValue(value) {
        const source = value && typeof value === "object" ? value : {};
        const lastColor = String(source.lastColor || "").trim().toUpperCase();
        return {
            anchor: normalizeRenkoBaseValue(source.anchor),
            lastDir: Number(source.lastDir) === 1 ? 1 : (Number(source.lastDir) === -1 ? -1 : 0),
            lastColor: lastColor === "G" || lastColor === "R" ? lastColor : "",
            lastPrice: normalizeRenkoBaseValue(source.lastPrice),
            fromPrice: normalizeRenkoBaseValue(source.fromPrice),
            pointSize: Math.max(1, Math.floor(Number(source.pointSize || 10) || 10)),
            priceSource: String(source.priceSource || "spot_price").trim().toLowerCase(),
            timeframe: String(source.timeframe || "5m").trim().toLowerCase(),
            historyKey: String(source.historyKey || "").trim(),
            historySyncedAt: String(source.historySyncedAt || "").trim(),
            historyCandleCount: Math.max(0, Math.floor(Number(source.historyCandleCount || 0))),
            manualPriceResetToken: String(source.manualPriceResetToken || "0").trim() || "0"
        };
    }

    function getDefaultDemoRenkoRuntimeValue() {
        return normalizeDemoRenkoRuntimeValue(null);
    }

    function getDemoRenkoRuntimeForSymbol(symbol) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        if (!renkoFeedRuntimeBySymbol[normalizedSymbol]) {
            renkoFeedRuntimeBySymbol[normalizedSymbol] = getDefaultDemoRenkoRuntimeValue();
        }
        return renkoFeedRuntimeBySymbol[normalizedSymbol];
    }

    function setDemoRenkoRuntimeForSymbol(symbol, value) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        renkoFeedRuntimeBySymbol[normalizedSymbol] = normalizeDemoRenkoRuntimeValue(value);
    }

    function getDemoRenkoHistoryKey(symbol, uiState, manualResetToken) {
        return [
            String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC",
            String(uiState?.renkoFeedTimeframe || "5m").trim().toLowerCase(),
            String(uiState?.renkoFeedPriceSrc || "spot_price").trim().toLowerCase(),
            String(Math.max(1, Math.floor(Number(uiState?.renkoFeedPts || uiState?.renkoStepPoints || 10) || 10))),
            normalizeRenkoBaseValue(uiState?.renkoFeedManualPrice || uiState?.renkoBaseValue || ""),
            String(manualResetToken || "0").trim() || "0"
        ].join("|");
    }

    function getRenkoFeedSocketPrice(snapshot, priceSource) {
        const source = String(priceSource || "spot_price").trim().toLowerCase();
        const fallback = Number(snapshot?.spotPrice ?? snapshot?.futuresPrice ?? snapshot?.bestBidPrice ?? snapshot?.bestAskPrice);
        const spot = Number(snapshot?.spotPrice);
        const futures = Number(snapshot?.futuresPrice);
        const bestBid = Number(snapshot?.bestBidPrice);
        const bestAsk = Number(snapshot?.bestAskPrice);
        if (source === "mark_price") {
            return Number.isFinite(futures) && futures > 0 ? futures : fallback;
        }
        if (source === "best_bid") {
            return Number.isFinite(bestBid) && bestBid > 0 ? bestBid : fallback;
        }
        if (source === "best_ask") {
            return Number.isFinite(bestAsk) && bestAsk > 0 ? bestAsk : fallback;
        }
        return Number.isFinite(spot) && spot > 0 ? spot : fallback;
    }

    function isDemoRenkoFeedMode() {
        return isDemoVariant && supportsRenkoFeed;
    }

    function usesDeltaRenkoStyleFeedControls() {
        return supportsRenkoFeed && (isDemoVariant || (isCoveredMode && !isStrangleLikePage));
    }

    function usesOptionsDemoManualTraderSettings() {
        return isCoveredMode && (isDemoVariant || (!isStrangleLikePage && !isRenkoPage));
    }

    function isCoveredLivePageMode() {
        return isCoveredMode && !isDemoVariant && !isStrangleLikePage && !isRenkoPage;
    }

    function isDemoEmaCrossoverMode() {
        return isDemoRenkoFeedMode();
    }

    function getCurrentSelectedSymbol() {
        return String(ids.symbol?.value || "BTC").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
    }

    function syncRenkoBaseValueForSymbol(symbol) {
        if (!(ids.renkoBaseValue instanceof HTMLInputElement)) {
            return;
        }
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        ids.renkoBaseValue.value = String(renkoBaseValuesBySymbol[normalizedSymbol] || "");
        currentRenkoBaseSymbol = normalizedSymbol;
        setRenkoEmaDisplay(getRenkoEmaValueForSymbol(normalizedSymbol), getRenkoEmaEnabled());
        renderRenkoHistory();
    }

    function captureRenkoBaseValueForCurrentSymbol() {
        if (!(ids.renkoBaseValue instanceof HTMLInputElement)) {
            return;
        }
        const normalizedSymbol = String(currentRenkoBaseSymbol || getCurrentSelectedSymbol()).trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        const normalizedValue = normalizeRenkoBaseValue(ids.renkoBaseValue.value);
        ids.renkoBaseValue.value = normalizedValue;
        renkoBaseValuesBySymbol[normalizedSymbol] = normalizedValue;
    }

    function getRenkoBaseValue() {
        captureRenkoBaseValueForCurrentSymbol();
        const normalizedSymbol = getCurrentSelectedSymbol();
        return Number(renkoBaseValuesBySymbol[normalizedSymbol] || 0);
    }

    function getRenkoStateForSymbol(symbol) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        if (!renkoStateBySymbol[normalizedSymbol]) {
            renkoStateBySymbol[normalizedSymbol] = { referencePrice: "", lastColor: "neutral" };
        }
        return renkoStateBySymbol[normalizedSymbol];
    }

    function getRenkoEmaValueForSymbol(symbol) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        return Number(renkoEmaValuesBySymbol[normalizedSymbol] || 0);
    }

    function setRenkoEmaValueForSymbol(symbol, value) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        renkoEmaValuesBySymbol[normalizedSymbol] = normalizeRenkoBaseValue(value);
    }

    function setRenkoStateForSymbol(symbol, referencePrice, lastColor) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        const nextReferencePrice = normalizeRenkoBaseValue(referencePrice);
        const nextLastColor = normalizeRenkoColorValue(lastColor);
        renkoStateBySymbol[normalizedSymbol] = {
            referencePrice: nextReferencePrice,
            lastColor: nextLastColor
        };
        if (normalizedSymbol === getCurrentSelectedSymbol()) {
            renkoReferencePrice = Number(nextReferencePrice || 0);
            if (!Number.isFinite(renkoReferencePrice) || !(renkoReferencePrice > 0)) {
                renkoReferencePrice = Number.NaN;
            }
            renkoLastColor = nextLastColor;
        }
    }

    function renderRenkoHistory() {
        if (!ids.renkoHistoryLog) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        const history = Array.isArray(renkoHistoryBySymbol[currentSymbol]) ? renkoHistoryBySymbol[currentSymbol] : [];
        if (!history.length) {
            ids.renkoHistoryLog.innerHTML = `<div class="rolling-demo-event-empty">${usesDeltaRenkoStyleFeedControls() ? "No Renko signals yet." : "No Renko color changes yet."}</div>`;
            return;
        }
        ids.renkoHistoryLog.innerHTML = history.map(function (entry, index) {
            const color = normalizeRenkoColorValue(entry.color);
            const label = color === "green" ? "Green box confirmed" : "Red box confirmed";
            const toneClass = color === "green" ? "success" : "danger";
            const sourceText = String(entry.sourcePrice || "").trim()
                ? ` | From ${escapeHtml(String(entry.sourcePrice))}`
                : (entry.referencePrice ? ` | From ${escapeHtml(String(entry.referencePrice))}` : "");
            const anchorText = String(entry.anchorPrice || "").trim()
                ? ` | Anchor ${escapeHtml(String(entry.anchorPrice))}`
                : (entry.referencePrice ? ` | Anchor ${escapeHtml(String(entry.referencePrice))}` : "");
            const pointSizeText = String(entry.pointSize || "").trim()
                ? ` | Box ${escapeHtml(String(entry.pointSize))}`
                : "";
            return `
                <article class="rolling-demo-event-item ${toneClass}">
                    <div class="rolling-demo-event-head">
                        <div class="rolling-demo-event-title-stack">
                            <strong class="rolling-demo-event-title">${escapeHtml(label)}</strong>
                        </div>
                        <div class="rolling-demo-event-actions">
                            <span class="rolling-demo-event-time">${escapeHtml(formatDateTimeDisplay(entry.changedAt))}</span>
                            <button class="rolling-demo-icon-btn warn rolling-renko-delete-entry" type="button" data-entry-index="${escapeHtml(index)}" title="Delete this Renko feed entry" aria-label="Delete this Renko feed entry">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </div>
                    <p class="rolling-demo-event-message">${escapeHtml(currentSymbol)}${sourceText}${anchorText}${pointSizeText}</p>
                </article>
            `;
        }).join("");
    }

    function appendEmaHistoryEntry(symbol, state, price, emaValue, length, message) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        const normalizedState = String(state || "").trim().toLowerCase() === "below" ? "below" : "above";
        const currentEntries = Array.isArray(emaHistoryBySymbol[normalizedSymbol]) ? emaHistoryBySymbol[normalizedSymbol] : [];
        emaHistoryBySymbol[normalizedSymbol] = [{
            state: normalizedState,
            changedAt: new Date().toISOString(),
            price: normalizeRenkoBaseValue(price),
            emaValue: normalizeRenkoBaseValue(emaValue),
            length: String(clampRenkoEmaLengthValue(length || getRenkoEmaLengthValue())),
            message: String(message || "").trim()
        }, ...currentEntries].slice(0, 20);
    }

    function renderEmaHistory() {
        if (!ids.emaHistoryLog) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        const history = Array.isArray(emaHistoryBySymbol[currentSymbol]) ? emaHistoryBySymbol[currentSymbol] : [];
        if (!history.length) {
            ids.emaHistoryLog.innerHTML = `<div class="rolling-demo-event-empty">No EMA crossovers yet.</div>`;
            return;
        }
        ids.emaHistoryLog.innerHTML = history.map(function (entry) {
            const state = String(entry.state || "").trim().toLowerCase() === "below" ? "below" : "above";
            const toneClass = state === "above" ? "success" : "danger";
            const label = state === "above" ? "EMA green crossover" : "EMA red crossover";
            const message = String(entry.message || "").trim() || (state === "above" ? "Price crossed above the current EMA." : "Price crossed below the current EMA.");
            const detail = `Price ${fmt(Number(entry.price || 0), 2)} | EMA ${fmt(Number(entry.emaValue || 0), 2)} | Length ${String(entry.length || "")}`;
            return `
                <article class="rolling-demo-event-item ${toneClass}">
                    <div class="rolling-demo-event-head">
                        <div class="rolling-demo-event-title-stack">
                            <strong class="rolling-demo-event-title">${escapeHtml(label)}</strong>
                        </div>
                        <div class="rolling-demo-event-actions">
                            <span class="rolling-demo-event-time">${escapeHtml(formatDateTimeDisplay(entry.changedAt))}</span>
                        </div>
                    </div>
                    <p class="rolling-demo-event-message">${escapeHtml(message)}</p>
                    <p class="rolling-demo-event-message">${escapeHtml(detail)}</p>
                </article>
            `;
        }).join("");
    }

    function resetEmaFeedState(reasonText) {
        const currentSymbol = getCurrentSelectedSymbol();
        emaStateBySymbol[currentSymbol] = "waiting";
        emaSampleBucketBySymbol[currentSymbol] = "";
        emaPendingPriceBySymbol[currentSymbol] = 0;
        if (ids.emaFeedStatus) {
            ids.emaFeedStatus.classList.remove("on");
            ids.emaFeedStatus.classList.add("off");
            ids.emaFeedStatus.textContent = "OFF";
        }
        if (ids.emaCurrentValue) {
            ids.emaCurrentValue.textContent = "--";
        }
        if (ids.emaSignalState) {
            ids.emaSignalState.textContent = "-";
        }
        if (ids.emaFeedMeta) {
            ids.emaFeedMeta.textContent = String(reasonText || "").trim() || "EMA companion is OFF.";
        }
        renderEmaHistory();
    }

    function getEmaSampleBucketKey(sampleAtMs) {
        const normalizedAtMs = Number(sampleAtMs);
        const effectiveMs = Number.isFinite(normalizedAtMs) && normalizedAtMs > 0 ? normalizedAtMs : Date.now();
        return Math.floor(effectiveMs / 5000);
    }

    function renderEmaFeedFromCurrentState() {
        if (!usesDeltaRenkoStyleFeedControls()) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        const emaValue = getRenkoEmaValueForSymbol(currentSymbol);
        const currentPrice = Number(renkoLastLivePrice);
        const enabled = getRenkoEmaEnabled();
        const state = Number.isFinite(currentPrice) && Number.isFinite(emaValue) && emaValue > 0
            ? (currentPrice > emaValue ? "above" : (currentPrice < emaValue ? "below" : "equal"))
            : "waiting";
        if (ids.emaFeedStatus) {
            ids.emaFeedStatus.classList.remove("on", "off");
            ids.emaFeedStatus.classList.add(enabled ? "on" : "off");
            ids.emaFeedStatus.textContent = enabled ? "ON" : "OFF";
        }
        if (ids.emaCurrentValue) {
            ids.emaCurrentValue.textContent = Number.isFinite(currentPrice) && currentPrice > 0 ? fmt(currentPrice, 2) : "--";
        }
        if (ids.emaSignalState) {
            ids.emaSignalState.classList.remove("success", "danger", "neutral");
            ids.emaSignalState.classList.add(state === "above" ? "success" : (state === "below" ? "danger" : "neutral"));
            ids.emaSignalState.textContent = state === "above" ? "Above EMA" : (state === "below" ? "Below EMA" : "Waiting");
        }
        if (ids.emaFeedMeta) {
            ids.emaFeedMeta.textContent = `${enabled ? "EMA ON" : "EMA OFF"} | Length ${getRenkoEmaLengthValue()} | Price ${Number.isFinite(currentPrice) ? fmt(currentPrice, 2) : "--"} | Current EMA ${Number.isFinite(emaValue) && emaValue > 0 ? fmt(emaValue, 2) : "--"}`;
        }
        renderEmaHistory();
    }

    function appendRenkoHistoryEntry(symbol, color, referencePrice, sourcePrice, anchorPrice, pointSize) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        const normalizedColor = normalizeRenkoColorValue(color);
        if (normalizedColor === "neutral") {
            return;
        }
        const nextEntry = {
            color: normalizedColor,
            changedAt: new Date().toISOString(),
            referencePrice: normalizeRenkoBaseValue(referencePrice),
            sourcePrice: normalizeRenkoBaseValue(sourcePrice),
            anchorPrice: normalizeRenkoBaseValue(anchorPrice),
            pointSize: normalizeRenkoBaseValue(pointSize)
        };
        const currentEntries = Array.isArray(renkoHistoryBySymbol[normalizedSymbol]) ? renkoHistoryBySymbol[normalizedSymbol] : [];
        renkoHistoryBySymbol[normalizedSymbol] = [nextEntry].concat(currentEntries).slice(0, 20);
        if (normalizedSymbol === getCurrentSelectedSymbol()) {
            renderRenkoHistory();
        }
    }

    function getRenkoAutoTradeConfig(color) {
        const normalizedColor = normalizeRenkoColorValue(color);
        function buildRowTradeConfig(rowIndex) {
            const rowNodes = getOptionRowNodes(rowIndex);
            const rowAction = String(rowNodes.action?.value || "sell").trim().toLowerCase() === "buy"
                ? "buy"
                : "sell";
            let resolvedLegSide = String(rowNodes.legs?.value || "ce").trim().toLowerCase() === "pe"
                ? "pe"
                : "ce";
            if (isCoveredPlaceOppositeTradesEnabled()) {
                resolvedLegSide = resolvedLegSide === "pe" ? "ce" : "pe";
            }
            return {
                action: rowAction,
                legSide: resolvedLegSide,
                rowIndex: rowIndex,
                label: `${rowAction.toUpperCase()} ${resolvedLegSide.toUpperCase()}`
            };
        }
        if (normalizedColor === "green") {
            return buildRowTradeConfig(1);
        }
        if (normalizedColor === "red") {
            return buildRowTradeConfig(2);
        }
        return null;
    }

    function triggerRenkoAutoTrade(symbol, color) {
        if (!(isDemoVariant || isRenkoPage || isCoveredMode) || !supportsRenkoFeed || isDemoRenkoFeedMode()) {
            return;
        }
        const tradeConfig = getRenkoAutoTradeConfig(color);
        if (!tradeConfig || renkoAutoTradeInFlight) {
            return;
        }
        const signalName = "Renko";
        renkoAutoTradeInFlight = true;
        void Promise.resolve().then(function () {
            if (autoTraderEnabled) {
                return null;
            }
            return loadRuntimeStatus().catch(function () { return undefined; });
        }).then(function () {
            if (!autoTraderEnabled) {
                throw new Error(isDemoVariant
                    ? `Turn Auto Trader ON before ${signalName} auto trades can place paper positions.`
                    : `Turn Auto Trader ON before ${signalName} auto trades can place live option orders.`);
            }
            applyExpiryModeDefaults(true, tradeConfig.rowIndex);
            return placeManualOption(tradeConfig.action, tradeConfig.legSide, tradeConfig.rowIndex, "strategy_option_open");
        }).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || `${tradeConfig.label} paper option opened.`).trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(
                ids.pageStatus,
                vOrderId
                    ? `${signalName} ${String(color || "").trim().toUpperCase()} detected for ${symbol}. ${vMessage} Order ID: ${vOrderId}`
                    : `${signalName} ${String(color || "").trim().toUpperCase()} detected for ${symbol}. ${vMessage}`,
                "success"
            );
            return Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadConnectionStatus().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadSavedOpenPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(
                ids.pageStatus,
                error instanceof Error ? error.message : `Unable to place ${signalName} ${tradeConfig.label} paper option.`,
                "danger"
            );
        }).finally(function () {
            renkoAutoTradeInFlight = false;
        });
    }

    function triggerDemoEmaAutoTrade(symbol, color) {
        if (!isDemoVariant || !supportsRenkoFeed || !getRenkoEmaEnabled() || emaAutoTradeInFlight) {
            return;
        }
        const tradeConfig = getRenkoAutoTradeConfig(color);
        if (!tradeConfig) {
            return;
        }
        const signalName = "EMA crossover";
        emaAutoTradeInFlight = true;
        void Promise.resolve().then(function () {
            if (autoTraderEnabled) {
                return null;
            }
            return loadRuntimeStatus().catch(function () { return undefined; });
        }).then(function () {
            if (!autoTraderEnabled) {
                throw new Error(`Turn Auto Trader ON before ${signalName} trades can place paper positions.`);
            }
            applyExpiryModeDefaults(true, tradeConfig.rowIndex);
            return placeManualOption(tradeConfig.action, tradeConfig.legSide, tradeConfig.rowIndex, "strategy_option_open");
        }).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || `${tradeConfig.label} paper option opened.`).trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(
                ids.pageStatus,
                vOrderId
                    ? `${signalName} ${String(color || "").trim().toUpperCase()} detected for ${symbol}. ${vMessage} Order ID: ${vOrderId}`
                    : `${signalName} ${String(color || "").trim().toUpperCase()} detected for ${symbol}. ${vMessage}`,
                "success"
            );
            return Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadConnectionStatus().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadSavedOpenPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(
                ids.pageStatus,
                error instanceof Error ? error.message : `Unable to place ${signalName} ${tradeConfig.label} paper option.`,
                "danger"
            );
        }).finally(function () {
            emaAutoTradeInFlight = false;
        });
    }

    function clearRenkoFeedForSymbol(symbol) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        renkoHistoryBySymbol[normalizedSymbol] = [];
        setRenkoStateForSymbol(normalizedSymbol, "", "neutral");
        if (normalizedSymbol === getCurrentSelectedSymbol()) {
            renkoLastLivePrice = Number.NaN;
            renderRenkoHistory();
            setRenkoSpotPriceDisplay(Number.NaN);
            setRenkoColorDisplay("neutral", isDemoRenkoFeedMode() ? "-" : "Waiting", isDemoRenkoFeedMode()
                ? "Delta Renko feed cleared. Save or refresh to start tracking again."
                : "Renko feed cleared. Refresh to start tracking again.");
        }
    }

    function getRenkoFeedEnabled() {
        if (usesDeltaRenkoStyleFeedControls()) {
            return ids.renkoFeedEnabled instanceof HTMLInputElement && ids.renkoFeedEnabled.checked;
        }
        return supportsRenkoFeed && ids.renkoEnabled instanceof HTMLInputElement && ids.renkoEnabled.checked;
    }

    function getRenkoEmaEnabled() {
        return supportsRenkoFeed && ids.renkoEmaEnabled instanceof HTMLInputElement && ids.renkoEmaEnabled.checked;
    }

    function setRenkoColorDisplay(color, label, metaText) {
        if (ids.renkoCurrentBoxColor) {
            ids.renkoCurrentBoxColor.classList.remove("green", "red", "neutral");
            ids.renkoCurrentBoxColor.classList.add(color === "green" || color === "red" ? color : "neutral");
            ids.renkoCurrentBoxColor.textContent = label;
        }
        if (ids.renkoFeedMeta) {
            ids.renkoFeedMeta.textContent = metaText;
        }
    }

    function setRenkoSpotPriceDisplay(value) {
        if (!ids.renkoSpotPrice) {
            return;
        }
        ids.renkoSpotPrice.textContent = Number.isFinite(value) ? fmt(value, 2) : "--";
    }

    function setRenkoEmaDisplay(value, enabled) {
        if (!ids.renkoEmaValue) {
            return;
        }
        if (enabled === false) {
            ids.renkoEmaValue.textContent = "OFF";
            return;
        }
        ids.renkoEmaValue.textContent = Number.isFinite(value) ? fmt(value, 2) : "--";
    }

    function renderDemoRenkoFeedState(renkoState, historyBySymbol, uiState) {
        const currentSymbol = getCurrentSelectedSymbol();
        if (historyBySymbol && typeof historyBySymbol === "object") {
            renkoHistoryBySymbol = normalizeRenkoHistoryValues(historyBySymbol);
        }
        const objState = renkoState && typeof renkoState === "object" ? renkoState : {};
        const isEnabled = Boolean(uiState?.renkoFeedEnabled ?? getRenkoFeedEnabled());
        const signal = String(objState.lastColor || "").trim().toUpperCase();
        const signalLabel = signal === "G" ? "G" : (signal === "R" ? "R" : "-");
        const signalColor = signal === "G" ? "green" : (signal === "R" ? "red" : "neutral");
        const fromPrice = Number(objState.fromPrice);
        const anchorPrice = Number(objState.anchor);
        const pointSize = Number(objState.pointSize || uiState?.renkoFeedPts || uiState?.renkoStepPoints || 10);
        const timeframe = String(objState.timeframe || uiState?.renkoFeedTimeframe || "5m").trim().toLowerCase();
        const priceSource = String(objState.priceSource || uiState?.renkoFeedPriceSrc || "spot_price").trim().toLowerCase();
        const sourcePriceText = Number.isFinite(fromPrice) && fromPrice > 0 ? fmt(fromPrice, 2) : "--";
        const anchorPriceText = Number.isFinite(anchorPrice) && anchorPrice > 0 ? fmt(anchorPrice, 2) : "--";
        const priceSourceLabel = priceSource === "mark_price"
            ? "Mark Price"
            : (priceSource === "best_bid" ? "Best Bid" : (priceSource === "best_ask" ? "Best Ask" : "Spot Price"));
        const metaParts = [
            isEnabled ? "Feed ON" : "Feed OFF",
            `Source ${priceSourceLabel}`,
            `Box ${Number.isFinite(pointSize) && pointSize > 0 ? fmt(pointSize, 0) : "10"}`,
            `Timeframe ${timeframe}`,
            `From ${sourcePriceText}`,
            `Anchor ${anchorPriceText}`
        ];
        if (ids.renkoFeedStatus) {
            ids.renkoFeedStatus.classList.remove("on", "off");
            ids.renkoFeedStatus.classList.add(isEnabled ? "on" : "off");
            ids.renkoFeedStatus.textContent = isEnabled ? "ON" : "OFF";
        }
        if (ids.renkoFromPrice) {
            ids.renkoFromPrice.textContent = sourcePriceText;
        }
        if (ids.renkoAnchorPrice) {
            ids.renkoAnchorPrice.textContent = anchorPriceText;
        }
        setRenkoColorDisplay(signalColor, signalLabel, metaParts.join(" | "));
        renderRenkoHistory();
        if (!isEnabled) {
            setRenkoColorDisplay(signalColor, signalLabel, "Delta Renko feed is OFF. Enable it to start tracking live signals.");
        }
        if (!Number.isFinite(anchorPrice) || !(anchorPrice > 0)) {
            setRenkoColorDisplay(signalColor, signalLabel, "Delta Renko feed is waiting for the first valid anchor price.");
        }
        if (currentSymbol && !Array.isArray(renkoHistoryBySymbol[currentSymbol])) {
            renkoHistoryBySymbol[currentSymbol] = [];
        }
    }

    function renderDemoRenkoFeedFromCurrentState() {
        if (!usesDeltaRenkoStyleFeedControls()) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        renderDemoRenkoFeedState(getDemoRenkoRuntimeForSymbol(currentSymbol), renkoHistoryBySymbol, getUiState());
    }

    function renderEmaFeedState(uiState) {
        if (!ids.emaFeedStatus || !ids.emaCurrentValue || !ids.emaSignalState || !ids.emaFeedMeta || !ids.emaHistoryLog) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        const enabled = Boolean(uiState?.renkoEmaEnabled ?? getRenkoEmaEnabled());
        const currentPrice = Number(renkoLastLivePrice);
        let emaValue = getRenkoEmaValueForSymbol(currentSymbol);
        if (enabled && Number.isFinite(currentPrice) && currentPrice > 0 && !(Number.isFinite(emaValue) && emaValue > 0)) {
            updateRenkoEmaValue(currentSymbol, currentPrice, Date.now());
            emaValue = getRenkoEmaValueForSymbol(currentSymbol);
        }
        const state = Number.isFinite(currentPrice) && Number.isFinite(emaValue) && emaValue > 0
            ? (currentPrice > emaValue ? "above" : (currentPrice < emaValue ? "below" : "equal"))
            : "waiting";
        const previousState = String(emaStateBySymbol[currentSymbol] || "waiting").trim().toLowerCase();
        const isCrossover = enabled
            && (state === "above" || state === "below")
            && previousState !== "waiting"
            && previousState !== state;
        emaStateBySymbol[currentSymbol] = state;
        ids.emaFeedStatus.classList.remove("on", "off");
        ids.emaFeedStatus.classList.add(enabled ? "on" : "off");
        ids.emaFeedStatus.textContent = enabled ? "ON" : "OFF";
        ids.emaCurrentValue.textContent = Number.isFinite(emaValue) && emaValue > 0 ? fmt(emaValue, 2) : "--";
        ids.emaSignalState.classList.remove("success", "danger", "neutral");
        ids.emaSignalState.classList.add(state === "above" ? "success" : (state === "below" ? "danger" : "neutral"));
        ids.emaSignalState.textContent = state === "above" ? "Above EMA" : (state === "below" ? "Below EMA" : "Waiting");
        ids.emaFeedMeta.textContent = `${enabled ? "EMA ON" : "EMA OFF"} | Length ${getRenkoEmaLengthValue()} | Price ${Number.isFinite(currentPrice) ? fmt(currentPrice, 2) : "--"} | Current EMA ${Number.isFinite(emaValue) && emaValue > 0 ? fmt(emaValue, 2) : "--"}`;
        const history = Array.isArray(emaHistoryBySymbol[currentSymbol]) ? emaHistoryBySymbol[currentSymbol] : [];
        if (!history.length) {
            ids.emaHistoryLog.innerHTML = `<div class="rolling-demo-event-empty">No EMA crossovers yet.</div>`;
            return;
        }
        ids.emaHistoryLog.innerHTML = history.map(function (entry) {
            const entryState = String(entry.state || "").trim().toLowerCase() === "below" ? "below" : "above";
            const toneClass = entryState === "above" ? "success" : "danger";
            const label = entryState === "above" ? "Price crossed above EMA" : "Price crossed below EMA";
            const detail = `Price ${fmt(Number(entry.price || 0), 2)} | EMA ${fmt(Number(entry.emaValue || 0), 2)} | Length ${String(entry.length || "")}`;
            return `
                <article class="rolling-demo-event-item ${toneClass}">
                    <div class="rolling-demo-event-head">
                        <div class="rolling-demo-event-title-stack">
                            <strong class="rolling-demo-event-title">${escapeHtml(label)}</strong>
                        </div>
                        <div class="rolling-demo-event-actions">
                            <span class="rolling-demo-event-time">${escapeHtml(formatDateTimeDisplay(entry.changedAt))}</span>
                        </div>
                    </div>
                    <p class="rolling-demo-event-message">${escapeHtml(detail)}</p>
                </article>
            `;
        }).join("");
    }

    function disconnectRenkoFeedSocket() {
        if (renkoFeedSocketReconnectTimer) {
            clearTimeout(renkoFeedSocketReconnectTimer);
            renkoFeedSocketReconnectTimer = null;
        }
        if (renkoFeedSocket) {
            try {
                renkoFeedSocket.onopen = null;
                renkoFeedSocket.onmessage = null;
                renkoFeedSocket.onclose = null;
                renkoFeedSocket.onerror = null;
                renkoFeedSocket.close();
            }
            catch (_error) {
            }
        }
        renkoFeedSocket = null;
        renkoFeedSocketSymbol = "";
    }

    function scheduleRenkoFeedSocketReconnect() {
        if (renkoFeedSocketReconnectTimer || !usesDeltaRenkoStyleFeedControls()) {
            return;
        }
        renkoFeedSocketReconnectTimer = setTimeout(function () {
            renkoFeedSocketReconnectTimer = null;
            connectRenkoFeedSocket();
        }, 3000);
    }

    function connectRenkoFeedSocket() {
        if (!usesDeltaRenkoStyleFeedControls()) {
            disconnectRenkoFeedSocket();
            return;
        }
        const symbol = getCurrentSelectedSymbol();
        if (renkoFeedSocket && renkoFeedSocketSymbol === symbol && (renkoFeedSocket.readyState === WebSocket.OPEN || renkoFeedSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        disconnectRenkoFeedSocket();
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const socketPath = isDemoRenkoFeedMode() ? "/ws/option-hedged-futures/renko" : "/ws/covered-options/renko";
        const url = `${protocol}//${window.location.host}${socketPath}?symbol=${encodeURIComponent(symbol)}`;
        const socket = new WebSocket(url);
        renkoFeedSocket = socket;
        renkoFeedSocketSymbol = symbol;

        socket.onopen = function () {
            if (renkoFeedSocket !== socket) {
                return;
            }
            renderDemoRenkoFeedFromCurrentState();
        };
        socket.onmessage = function (event) {
            try {
                const payload = JSON.parse(String(event.data || ""));
                if (payload && payload.type === "renko_state") {
                    const normalizedSymbol = String(payload.symbol || getCurrentSelectedSymbol()).trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
                    if (payload.renkoHistoryBySymbol && typeof payload.renkoHistoryBySymbol === "object") {
                        renkoHistoryBySymbol = normalizeRenkoHistoryValues(payload.renkoHistoryBySymbol);
                    }
                    if (payload.emaHistoryBySymbol && typeof payload.emaHistoryBySymbol === "object") {
                        emaHistoryBySymbol = normalizeEmaHistoryValues(payload.emaHistoryBySymbol);
                    }
                    if (payload.renko && typeof payload.renko === "object") {
                        setDemoRenkoRuntimeForSymbol(normalizedSymbol, payload.renko);
                    }
                    renkoFeedLatestSnapshotBySymbol[normalizedSymbol] = {
                        symbol: normalizedSymbol,
                        spotPrice: Number(payload.spotPrice),
                        futuresPrice: Number(payload.futuresPrice),
                        bestBidPrice: Number(payload.bestBidPrice),
                        bestAskPrice: Number(payload.bestAskPrice),
                        ts: String(payload.ts || "").trim()
                    };
                    renkoLastLivePrice = getRenkoFeedSocketPrice(
                        renkoFeedLatestSnapshotBySymbol[normalizedSymbol],
                        String(ids.renkoFeedPriceSrc?.value || "spot_price")
                    );
                    setRenkoSpotPriceDisplay(renkoLastLivePrice);
                    updateRenkoEmaValue(normalizedSymbol, renkoLastLivePrice, Date.parse(String(payload.ts || "")) || Date.now());
                    renderDemoRenkoFeedState(getDemoRenkoRuntimeForSymbol(normalizedSymbol), renkoHistoryBySymbol, getUiState());
                    renderEmaFeedFromCurrentState();
                    if (payload.pendingCoveredLiveConfirmation && typeof payload.pendingCoveredLiveConfirmation === "object") {
                        pendingLiveConfirmation = payload.pendingCoveredLiveConfirmation;
                        renderPendingLiveConfirmation();
                    }
                    if (payload.emaSignal === "G" || payload.emaSignal === "R" || payload.autoTrade || payload.pendingCoveredLiveConfirmation) {
                        void loadRuntimeStatus().catch(function () { return undefined; });
                    }
                    if (payload.emaSignal === "G" || payload.emaSignal === "R") {
                        setStatus(
                            ids.pageStatus,
                            payload.autoTrade?.message
                                || (payload.emaSignal === "G"
                                    ? "EMA crossover above detected."
                                    : "EMA crossdown below detected."),
                            payload.autoTrade?.status || "success"
                        );
                    }
                    if (payload.trackedOpenPositions) {
                        scheduleOpenPositionsRender(payload.trackedOpenPositions);
                    }
                    if (payload.autoTrade && typeof payload.autoTrade === "object") {
                        if (payload.autoTrade.trackedOpenPositions) {
                            scheduleOpenPositionsRender(payload.autoTrade.trackedOpenPositions);
                        }
                        if (payload.autoTrade.message) {
                            setStatus(ids.pageStatus, String(payload.autoTrade.message), String(payload.autoTrade.status || "success"));
                        }
                    }
                    return;
                }
                if (payload && payload.type === "renko_error") {
                    setRenkoColorDisplay("neutral", "Waiting", String(payload.message || "Unable to load live Renko price."));
                }
            }
            catch (_error) {
            }
        };
        socket.onclose = function () {
            if (renkoFeedSocket === socket) {
                renkoFeedSocket = null;
                renkoFeedSocketSymbol = "";
                scheduleRenkoFeedSocketReconnect();
            }
        };
        socket.onerror = function () {
            scheduleRenkoFeedSocketReconnect();
        };
    }

    function disconnectStrangleDemoOpenPositionsSocket() {
        if (strangleDemoOpenPositionsSocketReconnectTimer) {
            clearTimeout(strangleDemoOpenPositionsSocketReconnectTimer);
            strangleDemoOpenPositionsSocketReconnectTimer = null;
        }
        if (strangleDemoOpenPositionsSocket) {
            try {
                strangleDemoOpenPositionsSocket.onopen = null;
                strangleDemoOpenPositionsSocket.onmessage = null;
                strangleDemoOpenPositionsSocket.onclose = null;
                strangleDemoOpenPositionsSocket.onerror = null;
                strangleDemoOpenPositionsSocket.close();
            }
            catch (_error) {
            }
        }
        strangleDemoOpenPositionsSocket = null;
    }

    function scheduleStrangleDemoOpenPositionsSocketReconnect() {
        if (strangleDemoOpenPositionsSocketReconnectTimer || !isStrangleDemoPage) {
            return;
        }
        strangleDemoOpenPositionsSocketReconnectTimer = setTimeout(function () {
            strangleDemoOpenPositionsSocketReconnectTimer = null;
            connectStrangleDemoOpenPositionsSocket();
        }, 3000);
    }

    function connectStrangleDemoOpenPositionsSocket() {
        if (!isStrangleDemoPage) {
            disconnectStrangleDemoOpenPositionsSocket();
            return;
        }
        if (strangleDemoOpenPositionsSocket && (strangleDemoOpenPositionsSocket.readyState === WebSocket.OPEN || strangleDemoOpenPositionsSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        disconnectStrangleDemoOpenPositionsSocket();
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const url = `${protocol}//${window.location.host}/ws/strangle-demo/open-positions`;
        const socket = new WebSocket(url);
        strangleDemoOpenPositionsSocket = socket;

        socket.onopen = function () {
            if (strangleDemoOpenPositionsSocket !== socket) {
                return;
            }
        };
        socket.onmessage = function (event) {
            try {
                const payload = JSON.parse(String(event.data || ""));
                if (payload && payload.type === "strangle_open_positions_state" && payload.trackedOpenPositions) {
                    scheduleOpenPositionsRender(payload.trackedOpenPositions);
                    return;
                }
                if (payload && payload.type === "strangle_open_positions_error") {
                    setStatus(ids.pageStatus, String(payload.message || "Unable to load demo open positions."), "danger");
                }
            }
            catch (_error) {
            }
        };
        socket.onclose = function () {
            if (strangleDemoOpenPositionsSocket === socket) {
                strangleDemoOpenPositionsSocket = null;
                scheduleStrangleDemoOpenPositionsSocketReconnect();
            }
        };
        socket.onerror = function () {
            scheduleStrangleDemoOpenPositionsSocketReconnect();
        };
    }

    function disconnectCalendarSpreadOpenPositionsSocket() {
        if (calendarSpreadOpenPositionsSocketReconnectTimer) {
            clearTimeout(calendarSpreadOpenPositionsSocketReconnectTimer);
            calendarSpreadOpenPositionsSocketReconnectTimer = null;
        }
        if (calendarSpreadOpenPositionsSocket) {
            try {
                calendarSpreadOpenPositionsSocket.onopen = null;
                calendarSpreadOpenPositionsSocket.onmessage = null;
                calendarSpreadOpenPositionsSocket.onclose = null;
                calendarSpreadOpenPositionsSocket.onerror = null;
                calendarSpreadOpenPositionsSocket.close();
            }
            catch (_error) {
            }
        }
        calendarSpreadOpenPositionsSocket = null;
    }

    function scheduleCalendarSpreadOpenPositionsSocketReconnect() {
        if (calendarSpreadOpenPositionsSocketReconnectTimer || !isCalendarSpreadPage) {
            return;
        }
        calendarSpreadOpenPositionsSocketReconnectTimer = setTimeout(function () {
            calendarSpreadOpenPositionsSocketReconnectTimer = null;
            connectCalendarSpreadOpenPositionsSocket();
        }, 3000);
    }

    // Force-close the open-positions push stream and reconnect it so a stale
    // or half-open socket reloads and the next state push refreshes all open
    // positions (options + futures) with live prices.
    function reconnectCalendarSpreadOpenPositionsSocket() {
        disconnectCalendarSpreadOpenPositionsSocket();
        lastWebSocketOpenPositionsUpdateAt = 0;
        connectCalendarSpreadOpenPositionsSocket();
    }

    // If the /ws/option-hedged-futures/open-positions WebSocket has not delivered a
    // positions state payload for more than 30 seconds, fall back to a REST
    // poll so open positions keep updating even when the socket is silent.
    function checkOpenPositionsStaleness() {
        if (!isCalendarSpreadPage) {
            return;
        }
        const vStaleMs = Date.now() - lastWebSocketOpenPositionsUpdateAt;
        if (vStaleMs > 30000) {
            lastWebSocketOpenPositionsUpdateAt = Date.now();
            void loadSavedOpenPositions().catch(function () { return undefined; });
        }
    }

    function startOpenPositionsStalenessMonitor() {
        stopOpenPositionsStalenessMonitor();
        openPositionsStalenessMonitorTimer = setInterval(checkOpenPositionsStaleness, 30000);
    }

    function stopOpenPositionsStalenessMonitor() {
        if (openPositionsStalenessMonitorTimer) {
            clearInterval(openPositionsStalenessMonitorTimer);
            openPositionsStalenessMonitorTimer = null;
        }
    }

    // Streams the option-hedged-futures open positions so the grid stays in sync with
    // whatever the server-side engine and manual actions have tracked. The
    // server binds this path to the "option-hedged-futures" strategy code only.
    function connectCalendarSpreadOpenPositionsSocket() {
        if (!isCalendarSpreadPage) {
            disconnectCalendarSpreadOpenPositionsSocket();
            return;
        }
        if (calendarSpreadOpenPositionsSocket && (calendarSpreadOpenPositionsSocket.readyState === WebSocket.OPEN || calendarSpreadOpenPositionsSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        disconnectCalendarSpreadOpenPositionsSocket();
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const url = `${protocol}//${window.location.host}/ws/option-hedged-futures/open-positions`;
        const socket = new WebSocket(url);
        calendarSpreadOpenPositionsSocket = socket;

        socket.onopen = function () {
            if (calendarSpreadOpenPositionsSocket !== socket) {
                return;
            }
        };
        socket.onmessage = function (event) {
            try {
                const payload = JSON.parse(String(event.data || ""));
                if (payload && payload.type === "option_hedged_futures_open_positions_state" && payload.trackedOpenPositions) {
                    lastWebSocketOpenPositionsUpdateAt = Date.now();
                    scheduleOpenPositionsRender(payload.trackedOpenPositions);
                    return;
                }
                if (payload && payload.type === "option_hedged_futures_open_positions_error") {
                    setStatus(ids.pageStatus, String(payload.message || "Unable to load Option Hedged Futures open positions."), "danger");
                }
            }
            catch (_error) {
            }
        };
        socket.onclose = function () {
            if (calendarSpreadOpenPositionsSocket === socket) {
                calendarSpreadOpenPositionsSocket = null;
                scheduleCalendarSpreadOpenPositionsSocketReconnect();
            }
        };
        socket.onerror = function () {
            scheduleCalendarSpreadOpenPositionsSocketReconnect();
        };
    }

    function getRenkoEmaMetaText(symbol) {
        if (!getRenkoEmaEnabled()) {
            return "EMA OFF";
        }
        const emaLength = getRenkoEmaLengthValue();
        const emaValue = getRenkoEmaValueForSymbol(symbol);
        return `EMA ${emaLength} ${Number.isFinite(emaValue) && emaValue > 0 ? fmt(emaValue, 2) : "--"}`;
    }

    function updateRenkoEmaValue(symbol, livePrice, sampleAtMs) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase() === "ETH" ? "ETH" : "BTC";
        if (!getRenkoEmaEnabled()) {
            setRenkoEmaDisplay(Number.NaN, false);
            return false;
        }
        if (!Number.isFinite(livePrice) || !(livePrice > 0)) {
            setRenkoEmaDisplay(getRenkoEmaValueForSymbol(normalizedSymbol), true);
            return false;
        }
        const sampleBucket = getEmaSampleBucketKey(sampleAtMs);
        const previousBucket = String(emaSampleBucketBySymbol[normalizedSymbol] || "");
        const previousEma = getRenkoEmaValueForSymbol(normalizedSymbol);
        const emaLength = getRenkoEmaLengthValue();
        const smoothing = 2 / (emaLength + 1);
        if (previousBucket && previousBucket === String(sampleBucket)) {
            emaPendingPriceBySymbol[normalizedSymbol] = livePrice;
            setRenkoEmaDisplay(previousEma, true);
            return false;
        }
        const samplePrice = Number.isFinite(Number(emaPendingPriceBySymbol[normalizedSymbol])) && Number(emaPendingPriceBySymbol[normalizedSymbol]) > 0
            ? Number(emaPendingPriceBySymbol[normalizedSymbol])
            : livePrice;
        emaSampleBucketBySymbol[normalizedSymbol] = String(sampleBucket);
        emaPendingPriceBySymbol[normalizedSymbol] = livePrice;
        const nextEma = Number.isFinite(previousEma) && previousEma > 0
            ? Number((previousEma + ((samplePrice - previousEma) * smoothing)).toFixed(2))
            : Number(samplePrice.toFixed(2));
        setRenkoEmaValueForSymbol(normalizedSymbol, nextEma);
        setRenkoEmaDisplay(nextEma, true);
        return normalizeRenkoBaseValue(previousEma) !== normalizeRenkoBaseValue(nextEma);
    }

    function getRenkoLivePrice(summary) {
        if (!supportsRenkoFeed) {
            return Number.NaN;
        }
        const directSpotPrice = Number(summary?.spotPrice ?? summary?.futuresPrice ?? summary?.markPrice);
        if (Number.isFinite(directSpotPrice) && directSpotPrice > 0) {
            return Number(directSpotPrice.toFixed(2));
        }
        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        const lotSize = Number(symbolConfig[vSymbol]?.lotSize || 0);
        const oneLotValue = Number(summary?.oneLotValue);
        if (!Number.isFinite(oneLotValue) || !(oneLotValue > 0) || !Number.isFinite(lotSize) || !(lotSize > 0)) {
            return Number.NaN;
        }
        return Number((oneLotValue / lotSize).toFixed(2));
    }

    function resetRenkoFeedState(reasonText, resetPersistentState) {
        if (resetPersistentState !== false) {
            setRenkoStateForSymbol(getCurrentSelectedSymbol(), "", "neutral");
        }
        renkoLastLivePrice = Number.NaN;
        if (!supportsRenkoFeed) {
            return;
        }
        renderRenkoHistory();
        if (ids.renkoFeedStatus) {
            ids.renkoFeedStatus.classList.remove("on");
            ids.renkoFeedStatus.classList.add("off");
            ids.renkoFeedStatus.textContent = "OFF";
        }
        setRenkoColorDisplay(
            "neutral",
            isDemoRenkoFeedMode() ? "-" : "Waiting",
            String(reasonText || "").trim() || (isDemoEmaCrossoverMode()
                ? "Delta Renko feed is ON. Waiting for source price and anchor."
                : "Turn the Renko feed ON to begin tracking live box color.")
        );
    }

    function updateRenkoFeedDisplay(summary, runtime) {
        if (!supportsRenkoFeed) {
            return;
        }
        const currentSymbol = getCurrentSelectedSymbol();
        const currentState = getRenkoStateForSymbol(currentSymbol);
        const livePrice = getRenkoLivePrice(summary);
        setRenkoSpotPriceDisplay(livePrice);
        if (usesDeltaRenkoStyleFeedControls()) {
            renderDemoRenkoFeedFromCurrentState();
            renderEmaFeedFromCurrentState();
            return;
        }
        if (isDemoEmaCrossoverMode()) {
            const previousLastColor = currentState.lastColor;
            const emaChanged = updateRenkoEmaValue(currentSymbol, livePrice, Date.now());
            const emaMeta = getRenkoEmaMetaText(currentSymbol);
            const emaValue = getRenkoEmaValueForSymbol(currentSymbol);
            if (!Number.isFinite(livePrice) || !(livePrice > 0)) {
                setRenkoColorDisplay("neutral", "Waiting", `EMA mode ON | ${emaMeta} | Waiting for live price...`);
                if (emaChanged) {
                    queueProfileSave();
                }
                return;
            }
            if (!Number.isFinite(emaValue) || !(emaValue > 0)) {
                setRenkoColorDisplay("neutral", "Waiting", `EMA mode ON | Price ${fmt(livePrice, 2)} | Waiting for EMA...`);
                if (emaChanged) {
                    queueProfileSave();
                }
                return;
            }
            renkoLastLivePrice = livePrice;
            let nextLastColor = "neutral";
            if (livePrice > emaValue) {
                nextLastColor = "green";
            }
            else if (livePrice < emaValue) {
                nextLastColor = "red";
            }
            setRenkoStateForSymbol(currentSymbol, emaValue, nextLastColor);
            if ((previousLastColor === "red" && nextLastColor === "green")
                || (previousLastColor === "green" && nextLastColor === "red")) {
                appendRenkoHistoryEntry(currentSymbol, nextLastColor, "");
                appendEmaHistoryEntry(
                    currentSymbol,
                    nextLastColor === "green" ? "above" : "below",
                    livePrice,
                    emaValue,
                    getRenkoEmaLengthValue(),
                    nextLastColor === "green"
                        ? "Renko crossed above the EMA and turned green."
                        : "Renko crossed below the EMA and turned red."
                );
            }
            if (nextLastColor === "green") {
                setRenkoColorDisplay("green", "Above EMA", `EMA mode ON | Price ${fmt(livePrice, 2)} | ${emaMeta} | Spot is above EMA.`);
            }
            else if (nextLastColor === "red") {
                setRenkoColorDisplay("red", "Below EMA", `EMA mode ON | Price ${fmt(livePrice, 2)} | ${emaMeta} | Spot is below EMA.`);
            }
            else {
                setRenkoColorDisplay("neutral", "Waiting", `EMA mode ON | Price ${fmt(livePrice, 2)} | ${emaMeta} | Spot is at EMA.`);
            }
            if (previousLastColor !== renkoStateBySymbol[currentSymbol].lastColor || emaChanged) {
                queueProfileSave();
            }
            renderEmaFeedFromCurrentState();
            return;
        }
        const boxSize = getRenkoBoxSizeValue();
        const baseValue = getRenkoBaseValue();
        const previousReferencePrice = currentState.referencePrice;
        const previousLastColor = currentState.lastColor;
        if (!getRenkoFeedEnabled()) {
            updateRenkoEmaValue(currentSymbol, livePrice, Date.now());
            resetRenkoFeedState("Renko feed is OFF.");
            return;
        }
        const emaChanged = updateRenkoEmaValue(currentSymbol, livePrice, Date.now());
        const emaMeta = getRenkoEmaMetaText(currentSymbol);
        if (!Number.isFinite(baseValue) || !(baseValue > 0)) {
            setRenkoStateForSymbol(currentSymbol, "", "neutral");
            setRenkoColorDisplay("neutral", "Waiting", `Feed ON | Box ${boxSize} | ${emaMeta} | Enter a base value to start tracking.`);
            if (emaChanged) {
                queueProfileSave();
            }
            return;
        }
        if (!Number.isFinite(livePrice) || !(livePrice > 0)) {
            setRenkoStateForSymbol(currentSymbol, currentState.referencePrice || baseValue, currentState.lastColor);
            setRenkoColorDisplay("neutral", "Waiting", `Feed ON | Base ${fmt(baseValue, 2)} | Box ${boxSize} | ${emaMeta} | Waiting for live price...`);
            if (emaChanged) {
                queueProfileSave();
            }
            return;
        }
        renkoLastLivePrice = livePrice;
        const currentReference = Number(currentState.referencePrice || 0);
        const hasReference = Number.isFinite(currentReference) && currentReference > 0;
        let nextReferencePrice = hasReference ? currentReference : baseValue;
        let nextLastColor = normalizeRenkoColorValue(currentState.lastColor);
        if (nextLastColor === "neutral") {
            const priceDeltaFromBase = livePrice - baseValue;
            if (priceDeltaFromBase >= boxSize) {
                nextReferencePrice = baseValue + (Math.floor(priceDeltaFromBase / boxSize) * boxSize);
                nextLastColor = "green";
            }
            else if (priceDeltaFromBase <= (-1 * boxSize)) {
                nextReferencePrice = baseValue - (Math.floor(Math.abs(priceDeltaFromBase) / boxSize) * boxSize);
                nextLastColor = "red";
            }
            else {
                nextReferencePrice = baseValue;
                nextLastColor = "neutral";
            }
        }
        else if (nextLastColor === "green") {
            if (livePrice >= nextReferencePrice + boxSize) {
                nextReferencePrice += Math.floor((livePrice - nextReferencePrice) / boxSize) * boxSize;
            }
            else if (livePrice <= nextReferencePrice - boxSize) {
                nextReferencePrice -= Math.floor((nextReferencePrice - livePrice) / boxSize) * boxSize;
                nextLastColor = "red";
            }
        }
        else if (nextLastColor === "red") {
            if (livePrice <= nextReferencePrice - boxSize) {
                nextReferencePrice -= Math.floor((nextReferencePrice - livePrice) / boxSize) * boxSize;
            }
            else if (livePrice >= nextReferencePrice + boxSize) {
                nextReferencePrice += Math.floor((livePrice - nextReferencePrice) / boxSize) * boxSize;
                nextLastColor = "green";
            }
        }
        setRenkoStateForSymbol(currentSymbol, nextReferencePrice, nextLastColor);
        if (previousLastColor !== nextLastColor && nextLastColor !== "neutral") {
            appendRenkoHistoryEntry(currentSymbol, nextLastColor, nextReferencePrice);
        }
        if (nextLastColor === "neutral") {
            setRenkoColorDisplay("neutral", "Waiting", `Feed ON | Base ${fmt(baseValue, 2)} | Price ${fmt(livePrice, 2)} | ${emaMeta} | Waiting for first box.`);
        }
        else {
            const colorLabel = nextLastColor === "green" ? "Green" : "Red";
            setRenkoColorDisplay(
                nextLastColor,
                colorLabel,
                `Feed ON | Anchor ${fmt(baseValue, 2)} | Box ${boxSize} | Price ${fmt(livePrice, 2)} | Current ${fmt(nextReferencePrice, 2)} | ${emaMeta}`
            );
        }
        if (previousReferencePrice !== renkoStateBySymbol[currentSymbol].referencePrice
            || previousLastColor !== renkoStateBySymbol[currentSymbol].lastColor
            || emaChanged) {
            queueProfileSave();
        }
        if (isCoveredMode && !isDemoVariant && previousLastColor !== nextLastColor && nextLastColor !== "neutral") {
            triggerRenkoAutoTrade(currentSymbol, nextLastColor === "green" ? "G" : "R");
        }
    }

    function isCoveredSameSideLegIncrementEnabled() {
        return ids.sameSideLegIncrementEnabled instanceof HTMLInputElement
            ? ids.sameSideLegIncrementEnabled.checked
            : true;
    }

    function isCoveredPlaceOppositeTradesEnabled() {
        return ids.placeOppositeTrades instanceof HTMLInputElement
            ? ids.placeOppositeTrades.checked
            : false;
    }

    function refreshCoveredBalanceSummaryDisplay() {
        if (!isCoveredMode) {
            return;
        }
        const vMultiplier = getCoveredMultiplierValue();
        const vRequiredMargin = getCoveredRequiredBlockedMargin(vMultiplier);
        if (ids.blockedMarginValue) {
            const vActualBlockedMargin = Number(lastAccountSummary?.blockedMarginDisplay ?? lastAccountSummary?.blockedMargin);
            const vBlockedMarginHint = String(lastAccountSummary?.blockedMarginHint || "").trim();
            if (!isPaperDemoVariant && Number.isFinite(vActualBlockedMargin) && vActualBlockedMargin >= 0) {
                ids.blockedMarginValue.textContent = fmtUsd(vActualBlockedMargin);
                ids.blockedMarginValue.title = vBlockedMarginHint || "Actual blocked amount from Delta Exchange.";
            }
            else {
                ids.blockedMarginValue.textContent = fmtUsd(vRequiredMargin);
                ids.blockedMarginValue.title = `Estimated blocked margin from Multiplier ${vMultiplier} x ${coveredMultiplierMarginPerUnit.toFixed(2)} USD`;
            }
        }
        if (ids.availableBalanceValue) {
            const vTotalBalance = Number(lastAccountSummary?.totalBalance);
            const vEstimatedAvailableBalance = Number.isFinite(vTotalBalance)
                ? Math.max(0, Number((vTotalBalance - vRequiredMargin).toFixed(2)))
                : null;
            if (vEstimatedAvailableBalance === null) {
                ids.availableBalanceValue.textContent = fmtUsd(lastAccountSummary?.availableBalance);
                ids.availableBalanceValue.removeAttribute("title");
            }
            else {
                ids.availableBalanceValue.textContent = fmtUsd(vEstimatedAvailableBalance);
                ids.availableBalanceValue.title = `Estimated available balance from Total Balance ${vTotalBalance.toFixed(2)} USD - Required Margin ${vRequiredMargin.toFixed(2)} USD`;
            }
        }
        renderNetPnlValue();
    }

    function ensureCoveredExecBalance() {
        if (!isCoveredMode) {
            return;
        }
        // Option Hedged Futures is paper-only: Exec Strategy opens simulated positions,
        // so the live margin check is not applicable. Strangle Demo does the same.
        if (isStrangleDemoPage || isCalendarSpreadPage) {
            return;
        }
        const vAvailableBalance = Number(lastAccountSummary?.availableBalance);
        const vRequiredMargin = getCoveredRequiredBlockedMargin(getCoveredMultiplierValue());
        if (!Number.isFinite(vAvailableBalance) || vAvailableBalance <= 0) {
            throw new Error("Available Balance is not loaded yet. Refresh connection and try again.");
        }
        if (vAvailableBalance < vRequiredMargin) {
            throw new Error(`Balance insufficient for the selected qty. Required ${vRequiredMargin.toFixed(2)} USD, available ${vAvailableBalance.toFixed(2)} USD.`);
        }
    }

    function escapeHtml(value) {
        return String(value ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll("\"", "&quot;")
            .replaceAll("'", "&#39;");
    }

    function fmt(value, digits) {
        const vNumber = Number(value);
        return Number.isFinite(vNumber) ? vNumber.toFixed(digits) : "-";
    }

    function fmtUsd(value) {
        const vNumber = Number(value);
        return Number.isFinite(vNumber) ? `${vNumber.toFixed(2)} USD` : "-";
    }

    function formatDateDisplay(value) {
        const objDate = new Date(String(value || ""));
        if (Number.isNaN(objDate.getTime())) {
            return "-";
        }
        const day = String(objDate.getDate()).padStart(2, "0");
        const month = String(objDate.getMonth() + 1).padStart(2, "0");
        const year = String(objDate.getFullYear());
        return `${day}-${month}-${year}`;
    }

    function formatDateTimeDisplay(value) {
        const objDate = new Date(String(value || ""));
        if (Number.isNaN(objDate.getTime())) {
            return "-";
        }
        const dateValue = formatDateDisplay(value);
        const timeValue = objDate.toLocaleTimeString();
        return `${dateValue} ${timeValue}`;
    }

    function formatSavedProfileValue(value, fallbackValue) {
        const text = String(value ?? "").trim();
        return text || String(fallbackValue ?? "-").trim() || "-";
    }

    function renderSavedManualTraderProfile(uiState) {
        if (!ids.savedProfilePanel || !ids.savedProfileBody) {
            return;
        }
        const state = { ...getDefaultUiState(), ...(uiState || {}) };
        const rowBlocks = getSupportedOptionRowIndexes().map(function (rowIndex) {
            const keys = getOptionRowStateKeys(rowIndex);
            return `
                <div class="rolling-futures-saved-profile-card">
                    <div class="rolling-futures-saved-profile-title">Row ${rowIndex}</div>
                    <div class="rolling-futures-saved-profile-grid">
                        <span>Action: <strong>${escapeHtml(formatSavedProfileValue(state[keys.action], "-"))}</strong></span>
                        <span>Legs: <strong>${escapeHtml(formatSavedProfileValue(state[keys.legs], "-"))}</strong></span>
                        <span>Expiry: <strong>${escapeHtml(formatSavedProfileValue(state[keys.expiryDate], "-"))}</strong></span>
                        <span>Qty: <strong>${escapeHtml(formatSavedProfileValue(state[keys.qty], "-"))}</strong></span>
                        <span>New D: <strong>${escapeHtml(formatSavedProfileValue(state[keys.newD], "-"))}</strong></span>
                        <span>% TP of Premium: <strong>${escapeHtml(formatSavedProfileValue(state[keys.tpD], "10"))}%</strong></span>
                        <span>% SL of Premium: <strong>${escapeHtml(formatSavedProfileValue(state[keys.slD], "20"))}%</strong></span>
                    </div>
                </div>
            `;
        }).join("");
        const gateBlock = isCoveredMode ? `
            <div class="rolling-futures-saved-profile-card">
                <div class="rolling-futures-saved-profile-title">${isStrangleLikePage ? "Delta Gap Replace Rule" : "Trade Lot Increment"}</div>
                <div class="rolling-futures-saved-profile-grid">
                    ${isStrangleLikePage
                        ? `<span>Enabled: <strong>${escapeHtml(String(Boolean(state.strangleDeltaDiffReplaceEnabled)) === "true" ? "ON" : "OFF")}</strong></span>
                    <span>Threshold %: <strong>${escapeHtml(formatSavedProfileValue(state.strangleDeltaDiffReplacePct, "50"))}</strong></span>`
                        : `<span>Enabled: <strong>OFF</strong></span>
                    <span>Increment Lots: <strong>0</strong></span>`}
                </div>
            </div>` : "";
        const renkoBlock = supportsRenkoFeed ? `
            <div class="rolling-futures-saved-profile-card">
                <div class="rolling-futures-saved-profile-title">Renko Feed</div>
                <div class="rolling-futures-saved-profile-grid">
                    <span>Enabled: <strong>${escapeHtml(String(Boolean(state.renkoEnabled)) === "true" ? "ON" : "OFF")}</strong></span>
                    <span>Box Size: <strong>${escapeHtml(formatSavedProfileValue(state.renkoStepPoints, "100"))}</strong></span>
                    <span>EMA: <strong>${escapeHtml(String(Boolean(state.renkoEmaEnabled)) === "true" ? "ON" : "OFF")}</strong></span>
                    <span>EMA Length: <strong>${escapeHtml(formatSavedProfileValue(state.renkoEmaLength, "20"))}</strong></span>
                    <span>BTC Base: <strong>${escapeHtml(formatSavedProfileValue(state.renkoBaseValues?.BTC || "", "-"))}</strong></span>
                    <span>ETH Base: <strong>${escapeHtml(formatSavedProfileValue(state.renkoBaseValues?.ETH || "", "-"))}</strong></span>
                </div>
            </div>
        ` : "";
        ids.savedProfileBody.innerHTML = `${rowBlocks}${gateBlock}${renkoBlock}`;
        ids.savedProfilePanel.style.display = "";
    }

    async function showSavedManualTraderProfile() {
        const objResult = await getJson(`${endpointBase}/profile`);
        renderSavedManualTraderProfile(objResult?.data?.uiState || {});
        return objResult;
    }

    function formatDateInputValue(dateValue) {
        if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) {
            return "";
        }
        const year = String(dateValue.getUTCFullYear());
        const month = String(dateValue.getUTCMonth() + 1).padStart(2, "0");
        const day = String(dateValue.getUTCDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    }

    function formatDateTimeInputValue(dateValue) {
        if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) {
            return "";
        }
        const objDeltaDate = new Date(dateValue.getTime() + (deltaUiTimezoneOffsetMinutes * 60 * 1000));
        const year = String(objDeltaDate.getUTCFullYear());
        const month = String(objDeltaDate.getUTCMonth() + 1).padStart(2, "0");
        const day = String(objDeltaDate.getUTCDate()).padStart(2, "0");
        const hour = String(objDeltaDate.getUTCHours()).padStart(2, "0");
        const minute = String(objDeltaDate.getUTCMinutes()).padStart(2, "0");
        return `${year}-${month}-${day}T${hour}:${minute}`;
    }

    function formatCountdownDuration(msRemaining) {
        const totalSeconds = Math.max(0, Math.ceil(msRemaining / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    }

    function applyBadgeTone(node, tone) {
        if (!node) {
            return;
        }
        node.className = "rolling-futures-badge";
        if (tone === "success" || tone === "danger" || tone === "warning") {
            node.classList.add(tone);
        }
    }

    function normalizeFuturesScalperLadderValue(pValue, pFallback, pMin) {
        const vNumber = Number(pValue);
        if (!Number.isFinite(vNumber) || vNumber <= 0) {
            return String(pFallback);
        }
        return String(Math.max(pMin, Math.floor(vNumber)));
    }

    function normalizeFuturesScalperLadderInput(node, pFallback, pMin) {
        return normalizeFuturesScalperLadderValue(node ? node.value : "", pFallback, pMin);
    }

    function normalizeFuturesScalperTradeSideValue(pValue) {
        const vValue = String(pValue || "").trim().toLowerCase();
        return (vValue === "sell_only" || vValue === "buy_only" || vValue === "both") ? vValue : "both";
    }

    function normalizeFuturesScalperTradeSideInput(node) {
        return normalizeFuturesScalperTradeSideValue(node ? node.value : "");
    }

    function getInputValue(node, fallbackValue) {
        return node instanceof HTMLInputElement || node instanceof HTMLSelectElement
            ? String(node.value || "").trim()
            : String(fallbackValue || "").trim();
    }

    function getCheckboxValue(node, fallbackValue) {
        return node instanceof HTMLInputElement ? node.checked : Boolean(fallbackValue);
    }

    function setInputValue(node, value) {
        if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement) {
            node.value = String(value ?? "");
        }
    }

    function setCheckboxValue(node, value) {
        if (node instanceof HTMLInputElement) {
            node.checked = Boolean(value);
        }
    }

    function setRadioValue(node, value) {
        if (node instanceof HTMLInputElement) {
            node.checked = Boolean(value);
        }
    }

    function getSupportedOptionRowIndexes() {
        // option-hedged-futures shows Row-1 only.
        return [1];
    }

    function normalizeOptionRowIndex(rowIndex) {
        // option-hedged-futures shows Row-1 only.
        return 1;
    }

    function getOptionRowNodes(rowIndex) {
        const vRowIndex = normalizeOptionRowIndex(rowIndex);
        if (vRowIndex === 2) {
            return {
                action: ids.action2,
                legs: ids.legs2,
                expiryMode: ids.optionExpiryMode2,
                expiryDate: ids.optionExpiryDate2,
                qty: ids.qty2,
                newD: ids.newD2,
                reD: ids.reD2,
                tpD: ids.tpD2,
                slD: ids.slD2,
                reEnter: ids.reEnter2,
                sellPeButton: ids.sellPeButton2,
                sellCeButton: ids.sellCeButton2,
                buyCeButton: ids.buyCeButton2,
                buyPeButton: ids.buyPeButton2
            };
        }
        return {
            action: ids.action1,
            legs: ids.legs1,
            expiryMode: ids.optionExpiryMode,
            expiryDate: ids.optionExpiryDate,
            qty: ids.qty1,
            newD: ids.newD1,
            reD: ids.reD1,
            tpD: ids.tpD1,
            slD: ids.slD1,
            oppLegPct: ids.oppLegPct1,
            reEnter: ids.reEnter1,
            reEntryMethodNewD1: ids.reEntryMethodNewD1,
            reEntryMethodOppLeg1: ids.reEntryMethodOppLeg1,
            sellPeButton: ids.sellPeButton,
            sellCeButton: ids.sellCeButton,
            buyCeButton: ids.buyCeButton,
            buyPeButton: ids.buyPeButton
        };
    }

    function getOptionRowStateKeys(rowIndex) {
        const vRowIndex = normalizeOptionRowIndex(rowIndex);
        return {
            action: `action${vRowIndex}`,
            legs: `legs${vRowIndex}`,
            expiryMode: `expiryMode${vRowIndex}`,
            expiryDate: `expiryDate${vRowIndex}`,
            qty: `qty${vRowIndex}`,
            newD: `newD${vRowIndex}`,
            reD: `reD${vRowIndex}`,
            tpD: `tpD${vRowIndex}`,
            slD: `slD${vRowIndex}`,
            oppLegPct: `oppLegPct${vRowIndex}`,
            reEnter: `reEnter${vRowIndex}`,
            reEntryMethod: `reEntryMethod${vRowIndex}`
        };
    }

    function getOptionRowDefaultState(rowIndex) {
        const vRowIndex = normalizeOptionRowIndex(rowIndex);
        const isLong = mode === "long";
        const defaultLegs = isDualLikeMode ? "both" : (mode === "short" ? "pe" : "ce");
        const bAllowCoveredDemoReEntry = usesOptionsDemoManualTraderSettings();
        const optionDefaults = {
            action: "sell",
            legs: defaultLegs,
            expiryMode: isDualLikeMode ? "5" : "5",
            expiryDate: "",
            qty: "1",
            newD: isDualLikeMode ? "0.65" : (isLong ? "0.65" : "0.65"),
            reD: isDualLikeMode ? "0.65" : (isLong ? "0.65" : "0.65"),
            tpD: isDualLikeMode ? "0.30" : (isLong ? "0.30" : "0.30"),
            slD: isDualLikeMode ? "0.80" : (isLong ? "0.80" : "0.80"),
            oppLegPct: "50",
            reEnter: bAllowCoveredDemoReEntry || !supportsRenkoFeed,
            reEntryMethod: "newD"
        };
        if (isCoveredMode && vRowIndex === 2) {
            const coveredBuyDefaults = {
                ...optionDefaults,
                action: "buy",
                expiryMode: "1",
                newD: "0.13",
                reD: "0.13",
                tpD: "1.00",
                slD: "0.05"
            };
            return isStrangleLikePage
                ? {
                    ...coveredBuyDefaults,
                    action: "none",
                    legs: "pe",
                    expiryMode: "6",
                    newD: "0.33",
                    reD: "0.33",
                    tpD: "0.10",
                    slD: "0.55"
                }
                : (isCoveredLivePageMode()
                    ? {
                        ...coveredBuyDefaults,
                        action: "sell",
                        legs: "ce",
                        expiryMode: "6",
                        newD: "0.27",
                        reD: "0.27",
                        tpD: "0.14",
                        slD: "0.54"
                    }
                    : coveredBuyDefaults);
        }
        if (isCoveredMode && vRowIndex === 1) {
            const coveredSellDefaults = {
                ...optionDefaults,
                action: "sell",
                expiryMode: "6",
                newD: "0.33",
                reD: "0.33",
                tpD: "10",
                slD: "20"
            };
            return isStrangleLikePage
                ? {
                    ...coveredSellDefaults,
                    legs: "ce",
                    slD: "0.55"
                }
                : (isCoveredLivePageMode()
                    ? {
                        ...coveredSellDefaults,
                        legs: "pe",
                        expiryMode: "6",
                        newD: "0.27",
                        reD: "0.27",
                        tpD: "0.14",
                        slD: "0.54"
                    }
                    : coveredSellDefaults);
        }
        return optionDefaults;
    }

    function normalizeCalendarSpreadTpPct(value, fallback) {
        // Option Hedged Futures "% TP of Premium" accepts whole percents 1-100.
        const vRaw = Number(value);
        if (Number.isFinite(vRaw) && vRaw >= 1 && vRaw <= 100) {
            return String(Math.round(vRaw));
        }
        const vFallback = Number(fallback);
        if (Number.isFinite(vFallback) && vFallback >= 1 && vFallback <= 100) {
            return String(Math.round(vFallback));
        }
        return "10";
    }

    function normalizeCalendarSpreadSlPct(value, fallback) {
        // Option Hedged Futures "% SL of Premium" accepts whole percents 1-100.
        const vRaw = Number(value);
        if (Number.isFinite(vRaw) && vRaw >= 1 && vRaw <= 100) {
            return String(Math.round(vRaw));
        }
        const vFallback = Number(fallback);
        if (Number.isFinite(vFallback) && vFallback >= 1 && vFallback <= 100) {
            return String(Math.round(vFallback));
        }
        return "20";
    }

    function readOptionRowState(rowIndex) {
        const vRowIndex = normalizeOptionRowIndex(rowIndex);
        const keys = getOptionRowStateKeys(vRowIndex);
        const nodes = getOptionRowNodes(vRowIndex);
        const defaults = getOptionRowDefaultState(vRowIndex);
        const bUseNewDForReEntry = usesOptionsDemoManualTraderSettings();
        const vLegs = getInputValue(nodes.legs, defaults.legs).toLowerCase();
        const rowState = {};
        const vAction = getInputValue(nodes.action, defaults.action).toLowerCase();
        rowState[keys.action] = vAction === "buy" || vAction === "sell" ? vAction : "none";
        rowState[keys.legs] = isDualLikeMode && vLegs === "both"
            ? "both"
            : (vLegs === "pe" ? "pe" : "ce");
        rowState[keys.expiryMode] = String(nodes.expiryMode?.value || defaults.expiryMode).trim();
        rowState[keys.expiryDate] = String(nodes.expiryDate?.value || defaults.expiryDate).trim();
        rowState[keys.qty] = getInputValue(nodes.qty, defaults.qty);
        rowState[keys.newD] = getInputValue(nodes.newD, defaults.newD);
        rowState[keys.reD] = isStrangleLikePage || bUseNewDForReEntry
            ? rowState[keys.newD]
            : getInputValue(nodes.reD, defaults.reD);
        rowState[keys.tpD] = normalizeCalendarSpreadTpPct(getInputValue(nodes.tpD, defaults.tpD), defaults.tpD);
        rowState[keys.slD] = normalizeCalendarSpreadSlPct(getInputValue(nodes.slD, defaults.slD), defaults.slD);
        rowState[keys.oppLegPct] = getInputValue(nodes.oppLegPct, defaults.oppLegPct);
        rowState[keys.reEnter] = (supportsRenkoFeed && !bUseNewDForReEntry)
            ? false
            : getCheckboxValue(nodes.reEnter, defaults.reEnter);
        rowState[keys.reEntryMethod] = (nodes.reEntryMethodNewD1?.checked === true) ? "newD" : "oppLegPct";
        return rowState;
    }

    function applyOptionRowState(uiState, rowIndex) {
        const vRowIndex = normalizeOptionRowIndex(rowIndex);
        const keys = getOptionRowStateKeys(vRowIndex);
        const nodes = getOptionRowNodes(vRowIndex);
        const defaults = getOptionRowDefaultState(vRowIndex);
        const bUseNewDForReEntry = usesOptionsDemoManualTraderSettings();
        const defaultLegs = defaults.legs;
        const savedLegs = uiState[keys.legs];
        const finalLegs = isDualLikeMode
            ? ((savedLegs === "both" || savedLegs === "pe" || savedLegs === "ce") ? savedLegs : defaultLegs)
            : ((savedLegs === "pe" || savedLegs === "ce") ? savedLegs : defaultLegs);
        const savedAction = String(uiState[keys.action] || defaults.action || "").trim().toLowerCase();
        setInputValue(nodes.action, savedAction === "buy" || savedAction === "sell" ? savedAction : "none");
        setInputValue(nodes.legs, finalLegs);
        setInputValue(nodes.expiryMode, String(uiState[keys.expiryMode] || defaults.expiryMode).trim() || defaults.expiryMode);
        setInputValue(nodes.expiryDate, String(uiState[keys.expiryDate] || defaults.expiryDate).trim());
        setInputValue(nodes.qty, uiState[keys.qty] ?? defaults.qty);
        setInputValue(nodes.newD, uiState[keys.newD] ?? defaults.newD);
        setInputValue(nodes.reD, (isStrangleLikePage || bUseNewDForReEntry) ? (uiState[keys.newD] ?? defaults.newD) : (uiState[keys.reD] ?? defaults.reD));
        setInputValue(nodes.tpD, normalizeCalendarSpreadTpPct(uiState[keys.tpD] ?? defaults.tpD, defaults.tpD));
        setInputValue(nodes.slD, normalizeCalendarSpreadSlPct(uiState[keys.slD] ?? defaults.slD, defaults.slD));
        setInputValue(nodes.oppLegPct, uiState[keys.oppLegPct] ?? defaults.oppLegPct);
        setCheckboxValue(nodes.reEnter, (supportsRenkoFeed && !bUseNewDForReEntry) ? false : (uiState[keys.reEnter] ?? defaults.reEnter));
        const vReEntryMethod = uiState[keys.reEntryMethod] ?? defaults.reEntryMethod;
        if (nodes.reEntryMethodNewD1 && nodes.reEntryMethodOppLeg1) {
            nodes.reEntryMethodNewD1.checked = (vReEntryMethod === "newD");
            nodes.reEntryMethodOppLeg1.checked = (vReEntryMethod === "oppLegPct");
        }
        if (nodes.oppLegPct?.parentElement) {
            nodes.oppLegPct.parentElement.style.display = (vReEntryMethod === "oppLegPct") ? "" : "none";
        }
    }

    function formatCurrentDateTimeLocalValue() {
        const dateValue = new Date(Date.now() + (deltaUiTimezoneOffsetMinutes * 60 * 1000));
        const yearValue = dateValue.getUTCFullYear();
        const monthValue = String(dateValue.getUTCMonth() + 1).padStart(2, "0");
        const dayValue = String(dateValue.getUTCDate()).padStart(2, "0");
        const hourValue = String(dateValue.getUTCHours()).padStart(2, "0");
        const minuteValue = String(dateValue.getUTCMinutes()).padStart(2, "0");
        return `${yearValue}-${monthValue}-${dayValue}T${hourValue}:${minuteValue}`;
    }

    function getDefaultUiState() {
        const defaultState = {
            startQty: (isDemoVariant || isStrangleLikePage || isCoveredLivePageMode()) ? "1" : "2",
            symbol: "BTC",
            manualFutOrderType: "market_order",
            bsFutQty: "1",
            // Option Hedged Futures Futures qty (page-local only, persisted like other controls).
            calendarSpreadFutQty: "1",
            calendarSpreadFutQtyMultiType: "step",
            calendarSpreadFutLoss2Recover: "0",
            calendarSpreadFutNextQty: "1",
            // Option Hedged Futures Hedge controls (page-local only, persisted like other controls).
            calendarSpreadHedgeType: "futures",
            calendarSpreadHedgeSide: "opp",
            calendarSpreadHedgeEntryPct: "20",
            calendarSpreadHedgeExitPct: "15",
            calendarSpreadHedgeQtyDelta: false,
            calendarSpreadHedgeLossRecoveryPct: "50",
            calendarSpreadHedgeCloseFutureOnSl: false,
            futuresLadderStepPoints: "200",
            futuresLadderGridOffsetPoints: "50",
            futuresLadderOrderOffsetPoints: "100",
            futuresLadderCancelOffsetPoints: "50",
            futuresLadderStopLossPoints: "100",
            futuresLadderTakeProfitPoints: "150",
            futuresLadderTrailingEnabled: false,
            futuresLadderTrailingStopPoints: "50",
            futuresLadderTrailingActivatePoints: "50",
            futuresTradeSide: "both",
            minusDelta: isDualLikeMode ? "-25" : "-15",
            plusDelta: isDualLikeMode ? "25" : "20",
            onlyDeltaNeutral: false,
            rangeDeltaNeutral: false,
            gammaAwareNeutral: false,
            closeNetProfitBrokerage: isCoveredLivePageMode(),
            brokerageMultiplier: isCoveredLivePageMode() ? "7" : (isStrangleLikePage ? "5" : "10"),
            profitCloseTimerSecs: isCoveredMode ? String(defaultProfitCloseConfirmationSeconds) : "",
            reEnterBrok: false,
            closeBlockedMargin: false,
            autoTraderOffOnProfitClose: false,
            blockedMarginPct: isStrangleLikePage ? "10" : "20",
            closePosPnlAboveBrokerage: false,
            closePosPnlAboveBrokerageX: "5",
            reEnterBlock: false,
            // Removed blocks: keep lot increment off and multiplier unlinked.
            buyHedgeSellPremiumGate: false,
            buyHedgeSellPremiumPct: "1",
            strangleDeltaDiffReplaceEnabled: isStrangleLikePage,
            strangleDeltaDiffReplacePct: isStrangleLikePage ? "40" : "50",
            buyHedgeOppositeLegOnGate: false,
            strangleReopenAtNewD: false,
            sameSideLegIncrementEnabled: !isCoveredLivePageMode(),
            allowDuplicateContracts: false,
            placeOppositeTrades: false,
            alternatingLegRestrictionEnabled: true,
            openIfLastPnlNegative: isCoveredLivePageMode(),
            renkoEnabled: false,
            renkoStepPoints: "100",
            renkoBaseValue: "",
            renkoBaseValues: { BTC: "", ETH: "" },
            renkoFeedEnabled: isCoveredLivePageMode(),
            renkoFeedPts: isCoveredLivePageMode() ? "50" : "10",
            renkoFeedManualPrice: "",
            renkoManualPriceResetToken: "0",
            renkoFeedTimeframe: isCoveredLivePageMode() ? "5s" : "5m",
            renkoFeedPriceSrc: isCoveredLivePageMode() ? "mark_price" : "spot_price",
            renkoEmaEnabled: false,
            renkoEmaLength: isCoveredLivePageMode() ? "5" : "20",
            renkoEmaValuesBySymbol: { BTC: "", ETH: "" },
            emaHistoryBySymbol: { BTC: [], ETH: [] },
            renkoStateBySymbol: {
                BTC: { referencePrice: "", lastColor: "neutral" },
                ETH: { referencePrice: "", lastColor: "neutral" }
            },
            renkoHistoryBySymbol: { BTC: [], ETH: [] },
            autoConfirmLiveActions: true,
            onlyDeltaNeutral: !isDualLikeMode && !isCoveredMode,
            rangeDeltaNeutral: isDualLikeMode && !isCoveredMode,
            gammaAwareNeutral: false,
            telegramAlertTypes: supportsTelegramAlerts
                ? [
                    "engine_stopped",
                    "engine_error",
                    "future_opened",
                    "future_closed",
                    "option_opened",
                    "option_closed",
                    "sl_triggered"
                ]
                : [],
            closedFromDate: "",
            closedToDate: ""
        };
        getSupportedOptionRowIndexes().forEach(function (rowIndex) {
            const keys = getOptionRowStateKeys(rowIndex);
            const defaults = getOptionRowDefaultState(rowIndex);
            defaultState[keys.action] = defaults.action;
            defaultState[keys.legs] = defaults.legs;
            defaultState[keys.expiryMode] = defaults.expiryMode;
            defaultState[keys.expiryDate] = defaults.expiryDate;
            defaultState[keys.qty] = defaults.qty;
            defaultState[keys.newD] = defaults.newD;
            defaultState[keys.reD] = defaults.reD;
            defaultState[keys.tpD] = defaults.tpD;
            defaultState[keys.slD] = defaults.slD;
            defaultState[keys.oppLegPct] = defaults.oppLegPct;
            defaultState[keys.reEntryMethod] = defaults.reEntryMethod;
            defaultState[keys.reEnter] = defaults.reEnter;
        });
        return defaultState;
    }

    function getCurrentDeltaDate() {
        const dateValue = new Date(Date.now() + (deltaUiTimezoneOffsetMinutes * 60 * 1000));
        return new Date(Date.UTC(dateValue.getUTCFullYear(), dateValue.getUTCMonth(), dateValue.getUTCDate()));
    }

    function getLastFridayOfMonth(yearValue, monthIndex) {
        const dateValue = new Date(Date.UTC(yearValue, monthIndex + 1, 0));
        while (dateValue.getUTCDay() !== 5) {
            dateValue.setUTCDate(dateValue.getUTCDate() - 1);
        }
        return dateValue;
    }

    function getFutureFriday(baseDate, fridayOffset) {
        const currentDayOfWeek = baseDate.getUTCDay();
        const daysToThisFriday = (5 - currentDayOfWeek + 7) % 7;
        const dateValue = new Date(baseDate);
        dateValue.setUTCDate(baseDate.getUTCDate() + daysToThisFriday + (fridayOffset * 7));
        return dateValue;
    }

    function resolveExpiryDateByMode(expiryMode) {
        const modeValue = String(expiryMode || "").trim();
        const currentDate = getCurrentDeltaDate();

        if (modeValue === "1") {
            currentDate.setUTCDate(currentDate.getUTCDate() + 1);
            return currentDate;
        }
        if (modeValue === "2") {
            currentDate.setUTCDate(currentDate.getUTCDate() + 2);
            return currentDate;
        }
        if (modeValue === "4") {
            const weeklyFridayOffset = (currentDate.getUTCDay() >= 3 && currentDate.getUTCDay() <= 5) ? 1 : 0;
            return getFutureFriday(currentDate, weeklyFridayOffset);
        }
        if (modeValue === "5") {
            const biWeeklyCandidate = getFutureFriday(currentDate, 1);
            const msPerDay = 24 * 60 * 60 * 1000;
            const daysToCandidate = Math.floor((biWeeklyCandidate.getTime() - currentDate.getTime()) / msPerDay);
            return daysToCandidate <= 10 ? getFutureFriday(currentDate, 2) : biWeeklyCandidate;
        }
        if (modeValue === "6") {
            const lastFridayOfMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth());
            const lastFridayOfNextMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1);
            const msPerDay = 24 * 60 * 60 * 1000;
            const daysToCandidate = Math.floor((lastFridayOfMonth.getTime() - currentDate.getTime()) / msPerDay);
            return daysToCandidate <= 14 ? lastFridayOfNextMonth : lastFridayOfMonth;
        }
        if (modeValue === "7") {
            const lastFridayOfNextMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1);
            const lastFridayOfThirdMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 2);
            const msPerDay = 24 * 60 * 60 * 1000;
            const daysToCandidate = Math.floor((lastFridayOfNextMonth.getTime() - currentDate.getTime()) / msPerDay);
            return daysToCandidate <= 40 ? lastFridayOfThirdMonth : lastFridayOfNextMonth;
        }

        return currentDate;
    }

    function setStatus(target, message, tone) {
        if (!target) {
            return;
        }
        target.textContent = String(message || "").trim();
        target.className = "rolling-live-status";
        if (!message) {
            return;
        }
        target.classList.add("show");
        if (tone) {
            target.classList.add(tone);
        }
    }

    function formatRuntimeStatusDateTime(dateValue) {
        const objDate = new Date(String(dateValue || "").trim());
        if (Number.isNaN(objDate.getTime())) {
            return "";
        }
        const objDeltaDate = new Date(objDate.getTime() + (deltaUiTimezoneOffsetMinutes * 60 * 1000));
        const day = String(objDeltaDate.getUTCDate()).padStart(2, "0");
        const month = String(objDeltaDate.getUTCMonth() + 1).padStart(2, "0");
        const year = String(objDeltaDate.getUTCFullYear());
        const hour = String(objDeltaDate.getUTCHours()).padStart(2, "0");
        const minute = String(objDeltaDate.getUTCMinutes()).padStart(2, "0");
        return `${day}-${month}-${year} ${hour}:${minute}`;
    }

    function isAdminTargetModeActive() {
        return (mode === "dual" && currentAccountIsAdmin)
            || (mode === "covered" && currentAccountIsVerifier);
    }

    function getEffectiveTargetUserId() {
        if (!isAdminTargetModeActive()) {
            return "";
        }
        const vTargetUserId = String(targetUserId || currentAccountId || "").trim();
        return vTargetUserId || currentAccountId;
    }

    function withTargetUrl(url) {
        if (!isAdminTargetModeActive()) {
            return url;
        }
        const vTargetUserId = getEffectiveTargetUserId();
        if (!vTargetUserId) {
            return url;
        }
        const objUrl = new URL(url, window.location.origin);
        objUrl.searchParams.set("targetUserId", vTargetUserId);
        return `${objUrl.pathname}${objUrl.search}`;
    }

    function withTargetPayload(payload) {
        if (!isAdminTargetModeActive()) {
            return payload || {};
        }
        const vTargetUserId = getEffectiveTargetUserId();
        return {
            ...(payload || {}),
            targetUserId: vTargetUserId
        };
    }

    function updateAdminTargetMeta() {
        if (!ids.adminTargetMeta) {
            return;
        }
        const objTarget = currentTargetAccount || {};
        const vFullName = String(objTarget.fullName || "").trim();
        const vEmail = String(objTarget.email || "").trim();
        if (requiresExplicitTargetSelection && !String(objTarget.accountId || "").trim()) {
            ids.adminTargetMeta.textContent = `Select a running ${strategyLabel} user to load settings and positions.`;
            return;
        }
        ids.adminTargetMeta.textContent = vFullName
            ? `Viewing ${vFullName}${vEmail ? ` (${vEmail})` : ""}.`
            : "Choose a running Dual strategy user to view or control.";
    }

    function updateTelegramNotice() {
        if (!supportsTelegramAlerts || !ids.telegramNotice) {
            return;
        }
        const objTarget = currentTargetAccount || {};
        const vChatId = String(objTarget.telegramChatId || "").trim();
        const vFullName = String(objTarget.fullName || "").trim();
        if (requiresExplicitTargetSelection && !String(objTarget.accountId || "").trim()) {
            ids.telegramNotice.innerHTML = `Select a running ${escapeHtml(strategyLabel)} user to view Telegram details.`;
            return;
        }
        if (vChatId) {
            ids.telegramNotice.innerHTML = isAdminTargetModeActive() && vFullName
                ? `Telegram Chat ID for <strong>${escapeHtml(vFullName)}</strong>: <strong>${escapeHtml(vChatId)}</strong>`
                : `Telegram Chat ID configured: <strong>${escapeHtml(vChatId)}</strong>`;
            return;
        }
        ids.telegramNotice.innerHTML = isAdminTargetModeActive() && vFullName
            ? `Telegram Chat ID is not set for <strong>${escapeHtml(vFullName)}</strong> yet.`
            : 'Telegram Chat ID is not set on your profile yet. Add it in <a href="/account/profile">My Profile</a> to receive alerts.';
    }

    async function getJson(url) {
        const objResponse = await fetch(withTargetUrl(url), { credentials: "same-origin" });
        const objPayload = await objResponse.json().catch(function () { return {}; });
        if (!objResponse.ok) {
            throw new Error(String(objPayload?.message || `Request failed with status ${objResponse.status}`));
        }
        return objPayload;
    }

    async function postJson(url, payload) {
        const objResponse = await fetch(withTargetUrl(url), {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(withTargetPayload(payload))
        });
        const objPayload = await objResponse.json().catch(function () { return {}; });
        if (!objResponse.ok) {
            throw new Error(String(objPayload?.message || `Request failed with status ${objResponse.status}`));
        }
        return objPayload;
    }

    function getSelectedConfig() {
        const symbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        return symbolConfig[symbol] || symbolConfig.BTC;
    }

    function applySymbolDefaults() {
        const objConfig = getSelectedConfig();
        if (ids.lotSize instanceof HTMLInputElement) {
            ids.lotSize.value = String(objConfig.lotSize);
        }
    }

    function applyExpiryModeDefaults(force, rowIndex) {
        const rowIndexes = typeof rowIndex === "number" ? [normalizeOptionRowIndex(rowIndex)] : getSupportedOptionRowIndexes();
        rowIndexes.forEach(function (currentRowIndex) {
            const nodes = getOptionRowNodes(currentRowIndex);
            if (!(nodes.expiryMode instanceof HTMLSelectElement) || !(nodes.expiryDate instanceof HTMLInputElement)) {
                return;
            }
            const resolvedDate = resolveExpiryDateByMode(nodes.expiryMode.value);
            const formattedDate = formatDateInputValue(resolvedDate);
            if ((force || !String(nodes.expiryDate.value || "").trim()) && formattedDate) {
                nodes.expiryDate.value = formattedDate;
            }
        });
    }

    function syncNeutralModeCheckboxes(changedKey) {
        if (isCoveredMode) {
            return;
        }
        const onlyDeltaNeutral = ids.onlyDeltaNeutral instanceof HTMLInputElement ? ids.onlyDeltaNeutral : null;
        const rangeDeltaNeutral = ids.rangeDeltaNeutral instanceof HTMLInputElement ? ids.rangeDeltaNeutral : null;
        const gammaAwareNeutral = ids.gammaAwareNeutral instanceof HTMLInputElement ? ids.gammaAwareNeutral : null;
        if (!onlyDeltaNeutral || !rangeDeltaNeutral || !gammaAwareNeutral) {
            return;
        }

        const checkboxMap = {
            only: onlyDeltaNeutral,
            range: rangeDeltaNeutral,
            gamma: gammaAwareNeutral
        };
        const changedNode = checkboxMap[changedKey];
        if (!changedNode) {
            return;
        }

        if (changedNode.checked) {
            Object.entries(checkboxMap).forEach(function ([key, checkbox]) {
                if (key !== changedKey) {
                    checkbox.checked = false;
                }
            });
            return;
        }
    }

    function getActiveNeutralModeKey() {
        if (isCoveredMode) {
            return "none";
        }
        if (ids.gammaAwareNeutral instanceof HTMLInputElement && ids.gammaAwareNeutral.checked) {
            return "gamma";
        }
        if (ids.rangeDeltaNeutral instanceof HTMLInputElement && ids.rangeDeltaNeutral.checked) {
            return "theta";
        }
        if (ids.onlyDeltaNeutral instanceof HTMLInputElement && ids.onlyDeltaNeutral.checked) {
            return "only";
        }
        return "only";
    }

    function getCurrentNeutralModeFromCheckboxes() {
        if (isCoveredMode) {
            return "none";
        }
        if (ids.gammaAwareNeutral instanceof HTMLInputElement && ids.gammaAwareNeutral.checked) {
            return "gamma";
        }
        if (ids.rangeDeltaNeutral instanceof HTMLInputElement && ids.rangeDeltaNeutral.checked) {
            return "theta";
        }
        if (ids.onlyDeltaNeutral instanceof HTMLInputElement && ids.onlyDeltaNeutral.checked) {
            return "delta";
        }
        return "none";
    }

    function getNeutralBadgeSummaryText(status) {
        if (isCoveredMode) {
            return "";
        }
        const minDelta = Number(status.minDelta);
        const maxDelta = Number(status.maxDelta);
        const driftPct = Number(status.deltaDriftPct);
        const gammaFactor = Number(status.gammaFactor);
        const totalGamma = Number(status.totalGamma || 0);
        const baseDelta = Number(status.baseOptionDeltaAbs);
        const effectiveBaseDelta = Number(status.effectiveBaseOptionDeltaAbs);
        const baselineFloorDelta = Number(status.baselineFloorDeltaAbs);
        if (status.mode === "theta") {
            return Number.isFinite(minDelta) && Number.isFinite(maxDelta)
                ? `Theta: ${fmt(Number(status.totalTheta || 0), 3)} | Trigger: ${fmt(minDelta, 3)} to ${fmt(maxDelta, 3)}`
                : `Theta: ${fmt(Number(status.totalTheta || 0), 3)} | Trigger: 0.000 to 0.000`;
        }
        if (status.mode === "gamma") {
            if (mode === "dual") {
                const bandText = Number.isFinite(minDelta) && Number.isFinite(maxDelta)
                    ? `${fmt(minDelta, 2)}% to ${fmt(maxDelta, 2)}%`
                    : "0.00% to 0.00%";
                const driftText = Number.isFinite(driftPct) ? fmt(driftPct, 2) : "0.00";
                const baseText = Number.isFinite(baseDelta) ? fmt(baseDelta, 3) : "0.000";
                const floorText = Number.isFinite(baselineFloorDelta) ? fmt(baselineFloorDelta, 3) : "0.000";
                const effectiveText = Number.isFinite(effectiveBaseDelta) ? fmt(effectiveBaseDelta, 3) : "0.000";
                return `Scaled Drift: ${driftText}% | Trigger: ${bandText} | Base: ${baseText} | Floor: ${floorText} | Eff: ${effectiveText}`;
            }
            const bandText = Number.isFinite(minDelta) && Number.isFinite(maxDelta)
                ? `${fmt(minDelta, 2)}% to ${fmt(maxDelta, 2)}%`
                : "0.00% to 0.00%";
            const gammaText = Number.isFinite(totalGamma) ? fmt(totalGamma, 4) : "0.0000";
            const factorText = Number.isFinite(gammaFactor) ? fmt(gammaFactor, 2) : "1.00";
            const driftText = Number.isFinite(driftPct) ? fmt(driftPct, 2) : "0.00";
            return `Gamma: ${gammaText} | Drift: ${driftText}% | Band: ${bandText} | x${factorText}`;
        }
        return Number.isFinite(minDelta) && Number.isFinite(maxDelta)
            ? `Drift: ${Number.isFinite(driftPct) ? fmt(driftPct, 2) : "0.00"}% | Trigger: ${fmt(minDelta, 2)}% to ${fmt(maxDelta, 2)}%`
            : "Drift: 0.00% | Trigger: 0.00% to 0.00%";
    }

    function canUseLiveActions() {
        return selectedApiProfileId && connectionState === "connected";
    }

    function canUseExecStrategy() {
        if (isStrangleDemoPage) {
            return true;
        }
        if (isCalendarSpreadPage) {
            return true;
        }
        if (isCoveredMode) {
            return false;
        }
        return !isDualLikeMode || execStrategyEnabled;
    }

    function setButtonsEnabled() {
        [
            ids.importButton,
            ids.refreshOpenPositionsButton,
            ids.refreshClosedPositionsButton
        ].forEach(function (button) {
            if (button instanceof HTMLButtonElement) {
                button.disabled = !canUseLiveActions();
            }
        });
        if (ids.killSwitchButton instanceof HTMLButtonElement) {
            ids.killSwitchButton.disabled = !canUseLiveActions() || !displayedPositions.some(function (row) {
                return !isDisplayedPositionInactive(row);
            });
        }
        if (ids.copyWhitelistIpButton instanceof HTMLButtonElement) {
            const ip = String(ids.whitelistIpValue?.textContent || "").trim();
            ids.copyWhitelistIpButton.disabled = !ip || ip === "-";
        }
        [ids.sellFutureButton, ids.buyFutureButton].forEach(function (button) {
            if (button instanceof HTMLButtonElement) {
                button.disabled = manualFutureOrderInFlight || !canUseLiveActions();
            }
        });
        getSupportedOptionRowIndexes().forEach(function (rowIndex) {
            const nodes = getOptionRowNodes(rowIndex);
            [nodes.sellPeButton, nodes.sellCeButton, nodes.buyCeButton, nodes.buyPeButton].forEach(function (button) {
                if (button instanceof HTMLButtonElement) {
                    button.disabled = manualOptionOrderInFlight || !canUseLiveActions();
                }
            });
        });
        if (ids.execStrategyButton instanceof HTMLButtonElement) {
            // Option Hedged Futures runs Exec Strategy from the Manual Trader settings.
            const canRunExec = isStrangleDemoPage || isCalendarSpreadPage
                ? canUseLiveActions()
                : false;
            ids.execStrategyButton.disabled = !canRunExec || execStrategyInFlight;
            ids.execStrategyButton.title = isStrangleDemoPage
                ? "Execute the paper strategy"
                : (isCalendarSpreadPage
                    ? "Open paper trades using the Manual Trader settings"
                    : (isDemoVariant
                        ? `Exec Strategy is disabled on ${strategyLabel} for now.`
                        : (canUseExecStrategy()
                            ? "Execute the live strategy"
                            : "Not Authorised to Execute, Please Contact Admin")));
        }
    }

    function extractOpenPositionsPayload(payload) {
        if (Array.isArray(payload)) {
            return {
                positions: payload,
                totals: null,
                neutralStatus: null,
                recoveryMetrics: null
            };
        }
        const objPayload = payload && typeof payload === "object" ? payload : {};
        return {
            positions: Array.isArray(objPayload.positions) ? objPayload.positions : [],
            totals: objPayload.totals || null,
            neutralStatus: objPayload.neutralStatus || null,
            closedFromDate: String(objPayload.closedFromDate || "").trim(),
            recoveryMetrics: objPayload.recoveryMetrics || null
        };
    }

    function isDisplayedPositionInactive(row) {
        const metadata = row && typeof row.metadata === "object" ? row.metadata : {};
        return String(metadata.positionState || "").trim().toLowerCase() === "inactive"
            || Boolean(String(metadata.inactiveAt || "").trim());
    }

    function getCoveredNetPnlReferenceMargin() {
        if (!isCoveredMode) {
            return Number.NaN;
        }
        const vBlockedMarginDisplay = Number(lastAccountSummary?.blockedMarginDisplay);
        if (Number.isFinite(vBlockedMarginDisplay) && vBlockedMarginDisplay > 0) {
            return vBlockedMarginDisplay;
        }
        const vBlockedMargin = Number(lastAccountSummary?.blockedMargin);
        if (Number.isFinite(vBlockedMargin) && vBlockedMargin > 0) {
            return vBlockedMargin;
        }
        const vRequiredMargin = getCoveredRequiredBlockedMargin(getCoveredMultiplierValue());
        return Number.isFinite(vRequiredMargin) && vRequiredMargin > 0 ? vRequiredMargin : Number.NaN;
    }

    function computeSectionTotals() {
        // Mirrors the three table TOTAL rows exactly:
        // - Options TOTAL row: buildFallbackOpenPositionSourceTotals(displayedPositions)
        // - Futures TOTAL row: vFuturesTotalCharges / vFuturesTotalPnl reduces
        // - Closed TOTAL row: totalCharges / totalPnl reduces over closedPositions
        const optionsTotals = buildFallbackOpenPositionSourceTotals(displayedPositions);

        const arrAllRows = Array.isArray(lastOpenPositionsPayload?.positions)
            ? lastOpenPositionsPayload.positions
            : [];
        const futuresRows = arrAllRows.filter(isCalendarSpreadFutureRow);
        const futuresCharges = futuresRows.reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const futuresHasPnl = futuresRows.some(function (row) {
            return Number.isFinite(Number(row?.pnl));
        });
        const futuresPnl = futuresRows.reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0);

        const closedCharges = (Array.isArray(closedPositions) ? closedPositions : []).reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const closedPnl = (Array.isArray(closedPositions) ? closedPositions : []).reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0);

        return {
            optionsCharges: Number(optionsTotals.totalCharges || 0),
            optionsPnl: Number(optionsTotals.totalPnl || 0),
            futuresCharges: Number(futuresCharges || 0),
            futuresPnl: futuresHasPnl ? Number(futuresPnl || 0) : 0,
            closedCharges: Number(closedCharges || 0),
            closedPnl: Number(closedPnl || 0)
        };
    }

    function computeCombinedNetPnl() {
        // Legacy alias kept for compatibility: Net PnL = Section PnL sums - Section charge sums.
        const objSections = computeSectionTotals();
        return Number((
            (objSections.optionsPnl - objSections.optionsCharges) +
            (objSections.futuresPnl - objSections.futuresCharges) +
            (objSections.closedPnl - objSections.closedCharges)
        ).toFixed(4));
    }

    function renderHeroTotals() {
        const objSections = computeSectionTotals();
        const vTotalBrokerage = Number((objSections.optionsCharges + objSections.futuresCharges + objSections.closedCharges).toFixed(4));
        const vTotalPnl = Number((objSections.optionsPnl + objSections.futuresPnl + objSections.closedPnl).toFixed(4));
        const vNetPnl = Number((vTotalPnl - vTotalBrokerage).toFixed(4));
        if (ids.brok2Rec instanceof HTMLInputElement) {
            ids.brok2Rec.value = fmt(vTotalBrokerage, 4) === "-" ? "0" : fmt(vTotalBrokerage, 4);
        }
        if (ids.yet2Recover instanceof HTMLInputElement) {
            ids.yet2Recover.value = fmt(vTotalPnl, 4) === "-" ? "0" : fmt(vTotalPnl, 4);
        }
        return { totalBrokerage: vTotalBrokerage, totalPnl: vTotalPnl, netPnl: vNetPnl };
    }

    function renderNetPnlValue() {
        if (!ids.netPl) {
            return;
        }
        const vNetPnl = renderHeroTotals().netPnl;
        trackMaxLoss(vNetPnl);
        const vNetPnlText = fmt(vNetPnl, 4) === "-" ? "0.0000" : fmt(vNetPnl, 4);
        if (!isCoveredMode) {
            ids.netPl.textContent = vNetPnlText;
            return;
        }
        const vReferenceMargin = getCoveredNetPnlReferenceMargin();
        if (!Number.isFinite(vNetPnl) || !Number.isFinite(vReferenceMargin) || vReferenceMargin <= 0) {
            ids.netPl.textContent = vNetPnlText;
            ids.netPl.removeAttribute("title");
            return;
        }
        const vRoundedPct = Math.round((vNetPnl / vReferenceMargin) * 100);
        ids.netPl.textContent = `${vNetPnlText} (${vRoundedPct}%)`;
        ids.netPl.title = `Net PnL as percentage of blocked margin ${vReferenceMargin.toFixed(2)} USD`;
    }

    function applyRecoveryMetrics(recoveryMetrics) {
        const objMetrics = recoveryMetrics || {};
        lastRecoveryMetrics = objMetrics;
        // Hero metrics are section-driven (options + futures + closed sums).
        // Do not overwrite the hero inputs with the stale server snapshot here;
        // renderHeroTotals (via renderNetPnlValue) keeps them in sync with the tables.
        renderNetPnlValue();
    }

    function readStoredMaxLoss() {
        try {
            const vStored = Number(window.localStorage.getItem(maxLossStorageKey));
            return Number.isFinite(vStored) && vStored < 0 ? vStored : 0;
        }
        catch (_error) {
            return 0;
        }
    }

    function saveMaxLoss() {
        try {
            window.localStorage.setItem(maxLossStorageKey, String(maxLossValue));
        }
        catch (_error) {
        }
    }

    function renderMaxLoss() {
        if (!ids.maxLoss) {
            return;
        }
        ids.maxLoss.textContent = fmt(maxLossValue, 4) === "-" ? "0.0000" : fmt(maxLossValue, 4);
    }

    // Max Loss tracks the most negative Net PnL seen. It only moves lower (more
    // negative) when the live Net PnL drops below the current value; profits
    // never reset it. Persisted per account so a page reload keeps the worst
    // drawdown. Click the value to reset it back to 0.
    function trackMaxLoss(vNetPnl) {
        if (Number.isFinite(vNetPnl) && vNetPnl < maxLossValue) {
            maxLossValue = Number(vNetPnl.toFixed(4));
            saveMaxLoss();
        }
        renderMaxLoss();
    }

    if (ids.maxLoss) {
        ids.maxLoss.style.cursor = "pointer";
        ids.maxLoss.addEventListener("click", function () {
            maxLossValue = 0;
            saveMaxLoss();
            renderMaxLoss();
        });
    }

    function mergeRuntimeRecoveryMetrics(runtimeState) {
        const vBrokerage = Number(runtimeState?.brokerageRecoveryTotal);
        const vRecoveredPnl = Number(runtimeState?.recoveredTotalPnl);
        if (!Number.isFinite(vBrokerage) || !Number.isFinite(vRecoveredPnl)) {
            return null;
        }
        const objCurrent = lastRecoveryMetrics && typeof lastRecoveryMetrics === "object"
            ? lastRecoveryMetrics
            : {};
        if (objCurrent.includesOpenPositions) {
            return objCurrent;
        }
        const vCurrentNet = Number(objCurrent.netPnl);
        const vCurrentRecoveredPnl = Number(objCurrent.totalPnl);
        const vCurrentBrokerage = Number(objCurrent.totalBrokerageToRecover);
        const vOpenComponent = Number.isFinite(vCurrentNet) && Number.isFinite(vCurrentRecoveredPnl) && Number.isFinite(vCurrentBrokerage)
            ? (vCurrentNet - vCurrentRecoveredPnl + vCurrentBrokerage)
            : 0;
        return {
            totalBrokerageToRecover: Number(vBrokerage.toFixed(4)),
            totalPnl: Number(vRecoveredPnl.toFixed(4)),
            netPnl: Number((vRecoveredPnl + vOpenComponent - vBrokerage).toFixed(4))
        };
    }

    function updateNeutralBadges(neutralStatus) {
        if (isCoveredMode) {
            if (ids.deltaBadgesGroup) {
                ids.deltaBadgesGroup.hidden = true;
            }
            if (ids.neutralBadgesRow) {
                ids.neutralBadgesRow.hidden = true;
            }
            return;
        }
        const objStatus = neutralStatus || {};
        const totalDelta = Number(objStatus.totalDelta || 0);
        const bRulesActive = autoTraderEnabled;
        const currentNeutralMode = getCurrentNeutralModeFromCheckboxes();
        const bShowDeltaGroup = bRulesActive && ["delta", "theta", "gamma"].includes(currentNeutralMode);
        if (ids.deltaBadgesGroup) {
            ids.deltaBadgesGroup.hidden = !bShowDeltaGroup;
        }
        if (ids.neutralBadgesRow) {
            ids.neutralBadgesRow.hidden = !bShowDeltaGroup;
        }
        if (ids.deltaNeutralTotalDelta) {
            ids.deltaNeutralTotalDelta.textContent = `Delta: ${fmt(totalDelta, 3)}`;
        }
        if (ids.deltaNeutralRange) {
            ids.deltaNeutralRange.textContent = getNeutralBadgeSummaryText(objStatus);
        }
        if (ids.deltaNeutralBalance) {
            ids.deltaNeutralBalance.textContent = bRulesActive
                ? String(objStatus.deltaBalanceText || "Balance: Mode OFF")
                : "Balance: Mode OFF";
            applyBadgeTone(ids.deltaNeutralBalance, bRulesActive ? String(objStatus.deltaBalanceTone || "secondary") : "secondary");
        }
    }

    function renderProfitCloseCountdown() {
        if (!ids.profitCloseTimer) {
            return;
        }
        const objPending = profitClosePending && typeof profitClosePending === "object"
            ? profitClosePending
            : (localProfitClosePending && typeof localProfitClosePending === "object"
                ? localProfitClosePending
                : null);
        const startedAtText = String(objPending?.startedAt || "").trim();
        const startedAtMs = startedAtText ? new Date(startedAtText).getTime() : Number.NaN;
        const reason = String(objPending?.reason || "").trim().toLowerCase();
        if (!objPending || !startedAtText || !Number.isFinite(startedAtMs)) {
            ids.profitCloseTimer.hidden = true;
            ids.profitCloseTimer.textContent = "";
            ids.profitCloseTimer.removeAttribute("title");
            return;
        }
        const elapsedMs = Date.now() - startedAtMs;
        const confirmationWindowMs = getProfitCloseConfirmationMs();
        const remainingMs = Math.max(0, confirmationWindowMs - elapsedMs);
        const reasonLabel = reason === "brokerage"
            ? "Brokerage"
            : (reason === "blockmargin" ? "Blocked Margin" : "Profit");
        ids.profitCloseTimer.hidden = false;
        ids.profitCloseTimer.textContent = `${reasonLabel} close in ${formatCountdownDuration(remainingMs)}`;
        ids.profitCloseTimer.title = remainingMs > 0
            ? `Close All will trigger if the profit target stays satisfied for the full ${getProfitCloseConfirmationSeconds()}-second confirmation window.`
            : "Profit target confirmation window completed. Close All should trigger on the next runtime pass.";
        maybeAutoCloseOptionsDemoFromProfitTimer(objPending, remainingMs);
    }

    function restartProfitCloseCountdown() {
        renderProfitCloseCountdown();
        if (profitCloseCountdownTimer) {
            clearInterval(profitCloseCountdownTimer);
            profitCloseCountdownTimer = null;
        }
        const objPending = profitClosePending && typeof profitClosePending === "object"
            ? profitClosePending
            : (localProfitClosePending && typeof localProfitClosePending === "object"
                ? localProfitClosePending
                : null);
        if (!objPending || !String(objPending.startedAt || "").trim()) {
            return;
        }
        profitCloseCountdownTimer = window.setInterval(function () {
            renderProfitCloseCountdown();
        }, 1000);
    }

    function isBrokerageProfitCloseRuleSatisfied() {
        const objPayload = lastOpenPositionsPayload && typeof lastOpenPositionsPayload === "object"
            ? lastOpenPositionsPayload
            : null;
        const arrPositions = Array.isArray(objPayload?.positions) ? objPayload.positions : [];
        const objTotals = objPayload?.totals || null;
        const bBrokerageEnabled = ids.closeNetProfitBrokerage instanceof HTMLInputElement && ids.closeNetProfitBrokerage.checked;
        const vBrokerageMultiplier = Math.max(0, Number(ids.brokerageMultiplier instanceof HTMLInputElement ? ids.brokerageMultiplier.value : 0));
        const vTotalCharges = Math.max(0, Number(objTotals?.totalCharges || 0));
        const vTotalPnl = Number(objTotals?.totalPnl || 0);
        return autoTraderEnabled
            && arrPositions.length > 0
            && bBrokerageEnabled
            && vBrokerageMultiplier > 0
            && vTotalCharges > 0
            && vTotalPnl >= (vTotalCharges * vBrokerageMultiplier);
    }

    function maybeAutoCloseOptionsDemoFromProfitTimer(objPending, remainingMs) {
        if (!isPaperDemoVariant || !isCoveredMode || profitCloseAutoExitInFlight || remainingMs > 0) {
            return;
        }
        const reason = String(objPending?.reason || "").trim().toLowerCase();
        if (reason !== "brokerage" && reason !== "blockmargin") {
            return;
        }
        if (reason === "brokerage" && !isBrokerageProfitCloseRuleSatisfied()) {
            return;
        }
        profitCloseAutoExitInFlight = true;
        void runKillSwitch().then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            else {
                renderOpenPositions([]);
            }
            localProfitClosePending = null;
            profitClosePending = null;
            restartProfitCloseCountdown();
            setStatus(ids.pageStatus, objResult?.message || "Profit target reached. Demo positions closed.", "success");
            return Promise.all([
                loadRuntimeStatus().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to auto-close demo positions after profit timer.", "danger");
        }).finally(function () {
            profitCloseAutoExitInFlight = false;
        });
    }

    function syncLocalProfitClosePendingFromOpenPositions() {
        if (!isCoveredMode || !isPaperDemoVariant) {
            localProfitClosePending = null;
            return;
        }
        if (profitClosePending && typeof profitClosePending === "object" && String(profitClosePending.startedAt || "").trim()) {
            localProfitClosePending = null;
            return;
        }
        const objPayload = lastOpenPositionsPayload && typeof lastOpenPositionsPayload === "object"
            ? lastOpenPositionsPayload
            : null;
        const arrPositions = Array.isArray(objPayload?.positions) ? objPayload.positions : [];
        const objTotals = objPayload?.totals || null;
        const bBrokerageEnabled = ids.closeNetProfitBrokerage instanceof HTMLInputElement && ids.closeNetProfitBrokerage.checked;
        const vBrokerageMultiplier = Math.max(0, Number(ids.brokerageMultiplier instanceof HTMLInputElement ? ids.brokerageMultiplier.value : 0));
        const vTotalCharges = Math.max(0, Number(objTotals?.totalCharges || 0));
        const vTotalPnl = Number(objTotals?.totalPnl || 0);
        const bRuleSatisfied = autoTraderEnabled
            && arrPositions.length > 0
            && bBrokerageEnabled
            && vBrokerageMultiplier > 0
            && vTotalCharges > 0
            && vTotalPnl >= (vTotalCharges * vBrokerageMultiplier);
        if (!bRuleSatisfied) {
            localProfitClosePending = null;
            return;
        }
        if (localProfitClosePending && String(localProfitClosePending.reason || "").trim() === "brokerage") {
            return;
        }
        localProfitClosePending = {
            reason: "brokerage",
            thresholdValue: Number((vTotalCharges * vBrokerageMultiplier).toFixed(6)),
            startedAt: new Date().toISOString()
        };
    }

    function applyConnectionStatus(connectionStatus) {
        const objStatus = connectionStatus || {};
        const vPreviousConnectionState = connectionState;
        connectionState = String(objStatus.state || "not_selected").trim();
        if (ids.connectionStateValue) {
            ids.connectionStateValue.textContent = connectionState.replaceAll("_", " ").toUpperCase();
        }
        if (ids.lastCheckedValue) {
            ids.lastCheckedValue.textContent = objStatus.lastCheckedAt ? formatDateTimeDisplay(objStatus.lastCheckedAt) : "-";
        }
        if (ids.whitelistIpValue) {
            ids.whitelistIpValue.textContent = String(objStatus.outboundIp || "").trim() || "-";
        }
        const tone = connectionState === "connected"
            ? "success"
            : (connectionState === "not_selected" || connectionState === "checking" ? "warning" : "danger");
        setStatus(ids.connectionStatus, objStatus.message || "", tone);
        setButtonsEnabled();
        // When the Delta portfolio connection becomes healthy, pull the live
        // futures positions for it. The in-flight guard inside
        // loadLiveFuturesPositions keeps repeated status refreshes cheap.
        if (connectionState === "connected" && vPreviousConnectionState !== "connected") {
            void loadLiveFuturesPositions().catch(function () { return undefined; });
        }
    }

    function applyRuntimeStatus(runtime) {
        const objRuntime = runtime || {};
        runtimeStatus = String(objRuntime.status || "idle").trim() || "idle";
        autoTraderEnabled = Boolean(objRuntime.autoTraderEnabled);
        pendingLiveConfirmation = objRuntime?.state?.pendingCoveredLiveConfirmation || null;
        profitClosePending = objRuntime?.state?.profitClosePending || null;
        const closedPositionsRefreshAt = String(objRuntime?.state?.closedPositionsRefreshAt || "").trim();
        if (ids.engineStatus) {
            ids.engineStatus.textContent = runtimeStatus.charAt(0).toUpperCase() + runtimeStatus.slice(1);
        }
        if (ids.openRenkoSignal) {
            ids.openRenkoSignal.textContent = modeLabel;
        }
        if (ids.autoTraderButton instanceof HTMLButtonElement) {
            ids.autoTraderButton.textContent = autoTraderEnabled ? "Auto Trader - ON" : "Auto Trader - OFF";
            ids.autoTraderButton.classList.toggle("success", autoTraderEnabled);
            ids.autoTraderButton.classList.toggle("warn", !autoTraderEnabled);
        }
        const objRuntimeRecoveryMetrics = mergeRuntimeRecoveryMetrics(objRuntime.state);
        if (objRuntimeRecoveryMetrics) {
            applyRecoveryMetrics(objRuntimeRecoveryMetrics);
        }
        else if (!lastRecoveryMetrics) {
            applyRecoveryMetrics({
                totalBrokerageToRecover: 0,
                totalPnl: 0,
                netPnl: 0
            });
        }
        if (closedPositionsRefreshAt && closedPositionsRefreshAt !== lastClosedPositionsRefreshAt) {
            lastClosedPositionsRefreshAt = closedPositionsRefreshAt;
            queueClosedPositionsRefresh();
            if (isCoveredMode) {
                void loadProfile().catch(function () { return undefined; });
            }
        }
        updateNeutralBadges(lastNeutralStatus);
        restartProfitCloseCountdown();
        updateRenkoFeedDisplay(lastAccountSummary, objRuntime);
        renderPendingLiveConfirmation();
        setButtonsEnabled();
    }

    function isAutoConfirmLiveActionsEnabled() {
        return isPaperDemoVariant
            || (ids.autoConfirmLiveActions instanceof HTMLInputElement && ids.autoConfirmLiveActions.checked);
    }

    function renderPendingLiveConfirmation() {
        if (!isCoveredMode) {
            return;
        }
        const objPending = pendingLiveConfirmation && typeof pendingLiveConfirmation === "object"
            ? pendingLiveConfirmation
            : null;
        if (!objPending && isAutoConfirmLiveActionsEnabled()) {
            queuedConfirmationSoundActionId = "";
            if (ids.confirmationEmpty) {
                ids.confirmationEmpty.style.display = "";
            }
            if (ids.confirmationPanel) {
                ids.confirmationPanel.style.display = "none";
            }
            return;
        }
        if (!objPending) {
            queuedConfirmationSoundActionId = "";
            if (ids.confirmationEmpty) {
                ids.confirmationEmpty.style.display = "";
            }
            if (ids.confirmationPanel) {
                ids.confirmationPanel.style.display = "none";
            }
            return;
        }
        if (ids.confirmationEmpty) {
            ids.confirmationEmpty.style.display = "none";
        }
        if (ids.confirmationPanel) {
            ids.confirmationPanel.style.display = "";
        }
        if (ids.confirmationTitle) {
            ids.confirmationTitle.textContent = String(objPending.title || "Pending Confirmation");
        }
        if (ids.confirmationTime) {
            ids.confirmationTime.textContent = formatDateTimeDisplay(objPending.createdAt);
        }
        if (ids.confirmationMessage) {
            ids.confirmationMessage.textContent = String(objPending.message || "");
        }
        if (ids.confirmActionButton instanceof HTMLButtonElement) {
            ids.confirmActionButton.disabled = confirmationInFlight;
        }
        if (ids.rejectActionButton instanceof HTMLButtonElement) {
            ids.rejectActionButton.disabled = confirmationInFlight;
        }
        maybePlayPendingLiveConfirmationSound(objPending);
    }

    function readConfirmationSoundPreference() {
        try {
            return window.localStorage.getItem(confirmationSoundStorageKey) !== "off";
        }
        catch (_error) {
            return true;
        }
    }

    function saveConfirmationSoundPreference() {
        try {
            window.localStorage.setItem(confirmationSoundStorageKey, confirmationSoundEnabled ? "on" : "off");
        }
        catch (_error) {
        }
    }

    function getConfirmationAudioContext() {
        if (confirmationAudioContext) {
            return confirmationAudioContext;
        }
        const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
        if (typeof AudioContextConstructor !== "function") {
            return null;
        }
        confirmationAudioContext = new AudioContextConstructor();
        return confirmationAudioContext;
    }

    function playConfirmationBeep(actionId) {
        const normalizedActionId = String(actionId || "").trim();
        if (!confirmationSoundEnabled || !normalizedActionId || normalizedActionId === lastConfirmationSoundActionId) {
            return false;
        }
        const audioContext = getConfirmationAudioContext();
        if (!audioContext || audioContext.state !== "running") {
            queuedConfirmationSoundActionId = normalizedActionId;
            return false;
        }
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const startAt = audioContext.currentTime;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.16, startAt + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.23);
        lastConfirmationSoundActionId = normalizedActionId;
        queuedConfirmationSoundActionId = "";
        return true;
    }

    function maybePlayPendingLiveConfirmationSound(pPending) {
        const vActionId = String(pPending?.actionId || "").trim();
        if (!vActionId || vActionId === lastConfirmationSoundActionId) {
            return;
        }
        playConfirmationBeep(vActionId);
    }

    function unlockConfirmationAudio() {
        if (!isCoveredMode) {
            return Promise.resolve();
        }
        const audioContext = getConfirmationAudioContext();
        if (!audioContext) {
            return Promise.resolve();
        }
        const objResume = audioContext.state === "running"
            ? Promise.resolve()
            : audioContext.resume();
        return objResume.then(function () {
            if (queuedConfirmationSoundActionId) {
                playConfirmationBeep(queuedConfirmationSoundActionId);
            }
        }).catch(function () {
        });
    }

    async function confirmPendingLiveAction() {
        confirmationInFlight = true;
        renderPendingLiveConfirmation();
        try {
            return await postJson(`${endpointBase}/live-action/confirm`, {});
        }
        finally {
            confirmationInFlight = false;
            renderPendingLiveConfirmation();
        }
    }

    async function rejectPendingLiveAction() {
        confirmationInFlight = true;
        renderPendingLiveConfirmation();
        try {
            return await postJson(`${endpointBase}/live-action/reject`, {});
        }
        finally {
            confirmationInFlight = false;
            renderPendingLiveConfirmation();
        }
    }

    function clearAccountSummary() {
        lastAccountSummary = null;
        clearOptionsDemoIndicator();
        resetRenkoFeedState(getRenkoFeedEnabled()
            ? "Waiting for fresh live price..."
            : "Renko feed is OFF.", false);
        [
            ids.oneLotValue,
            ids.totalBalanceValue,
            ids.blockedMarginValue,
            ids.availableBalanceValue,
            ids.healthValue,
            ids.profileLabel
        ].forEach(function (node) {
            if (node) {
                node.textContent = "-";
            }
        });
    }

    function formatIndicatorOi(value) {
        const numberValue = Number(value);
        if (!Number.isFinite(numberValue)) {
            return "-";
        }
        const absValue = Math.abs(numberValue);
        const digits = absValue >= 1000 ? 0 : 2;
        return numberValue.toLocaleString(undefined, {
            minimumFractionDigits: 0,
            maximumFractionDigits: digits
        });
    }

    function getIndicatorDirectionText(direction) {
        const normalized = String(direction || "").trim().toLowerCase();
        if (normalized === "bullish") {
            return "Bullish";
        }
        if (normalized === "bearish") {
            return "Bearish";
        }
        return "Neutral";
    }

    function getIndicatorBadgeTone(direction) {
        const normalized = String(direction || "").trim().toLowerCase();
        if (normalized === "bullish") {
            return "success";
        }
        if (normalized === "bearish") {
            return "danger";
        }
        return "warning";
    }

    function clearOptionsDemoIndicator() {
        if (!isDemoVariant || !ids.indicatorCard || !ids.indicatorBody) {
            return;
        }
        ids.indicatorCard.classList.add("rolling-futures-hidden");
        ids.indicatorCard.classList.remove(
            "indicator-strength-weak",
            "indicator-strength-medium",
            "indicator-strength-strong",
            "indicator-strength-neutral"
        );
        ids.indicatorBody.innerHTML = "<tr class=\"rolling-futures-empty-body\"><td colspan=\"12\">No indicator data yet.</td></tr>";
        if (ids.indicatorOverall) {
            ids.indicatorOverall.className = "rolling-futures-badge";
            ids.indicatorOverall.textContent = "Overall: Waiting";
        }
        if (ids.indicatorPcr) {
            ids.indicatorPcr.className = "rolling-futures-badge";
            ids.indicatorPcr.textContent = "PCR: -";
        }
        if (ids.indicatorSupport) {
            ids.indicatorSupport.className = "rolling-futures-badge";
            ids.indicatorSupport.textContent = "Support: -";
        }
        if (ids.indicatorResistance) {
            ids.indicatorResistance.className = "rolling-futures-badge";
            ids.indicatorResistance.textContent = "Resistance: -";
        }
        if (ids.indicatorOrderBook) {
            ids.indicatorOrderBook.className = "rolling-futures-badge";
            ids.indicatorOrderBook.textContent = "Order Book: -";
        }
        if (ids.indicatorFlow) {
            ids.indicatorFlow.className = "rolling-futures-badge";
            ids.indicatorFlow.textContent = "Flow: -";
        }
        if (ids.indicatorTrend) {
            ids.indicatorTrend.className = "rolling-futures-badge";
            ids.indicatorTrend.textContent = "Trend: -";
        }
        if (ids.indicatorStrength) {
            ids.indicatorStrength.className = "rolling-futures-badge";
            ids.indicatorStrength.textContent = "Strength: -";
        }
        if (ids.indicatorStrengthBar) {
            ids.indicatorStrengthBar.querySelectorAll(".rolling-futures-strength-step").forEach(function (step) {
                step.classList.remove("active");
                step.removeAttribute("data-tone");
            });
        }
        if (ids.indicatorHistoryBar) {
            ids.indicatorHistoryBar.querySelectorAll(".rolling-futures-history-step").forEach(function (step) {
                step.classList.remove("active");
                step.removeAttribute("data-tone");
                step.style.height = "";
            });
        }
        if (ids.indicatorMeta) {
            ids.indicatorMeta.textContent = "Open interest direction will appear after the latest market snapshot loads.";
        }
        if (ids.indicatorConfidence) {
            ids.indicatorConfidence.className = "rolling-futures-indicator-confidence";
            ids.indicatorConfidence.textContent = "Confidence: -";
        }
        if (ids.indicatorHeadline) {
            ids.indicatorHeadline.className = "rolling-futures-indicator-headline";
            ids.indicatorHeadline.textContent = "Headline: -";
        }
    }

    function getIndicatorRefreshMinutes() {
        const value = Number(ids.indicatorRefreshInput?.value || 5);
        if (!Number.isFinite(value) || value < 1) {
            return 5;
        }
        return Math.min(60, Math.max(1, Math.trunc(value)));
    }

    function scheduleIndicatorAutoRefresh() {
        if (!isDemoVariant) {
            return;
        }
        if (indicatorRefreshTimer) {
            clearInterval(indicatorRefreshTimer);
            indicatorRefreshTimer = null;
        }
        const minutes = getIndicatorRefreshMinutes();
        indicatorRefreshTimer = window.setInterval(function () {
            void loadOptionsDemoIndicator().catch(function () { return undefined; });
        }, minutes * 60 * 1000);
    }

    function formatIndicatorWall(wall) {
        const strike = Number(wall?.strike);
        const oi = Number(wall?.oi);
        if (!Number.isFinite(strike) || !Number.isFinite(oi)) {
            return "-";
        }
        return `${fmt(strike, 0)} (${formatIndicatorOi(oi)})`;
    }

    function formatOrderBookImbalance(value) {
        const numberValue = Number(value);
        if (!Number.isFinite(numberValue)) {
            return "-";
        }
        return `${Math.abs(numberValue * 100).toFixed(1)}%`;
    }

    function getOrderBookTone(direction) {
        const normalized = String(direction || "").trim().toLowerCase();
        if (normalized === "bullish") {
            return "success";
        }
        if (normalized === "bearish") {
            return "danger";
        }
        return "warning";
    }

    function getOrderBookLabel(indicator) {
        const direction = getIndicatorDirectionText(indicator?.orderBookDirection);
        const imbalance = Number(indicator?.orderBookImbalance);
        const source = String(indicator?.orderBookSource || "").trim().replaceAll("_", " ");
        if (!Number.isFinite(imbalance)) {
            return `Order Book: ${direction}`;
        }
        return `Order Book: ${direction} ${formatOrderBookImbalance(imbalance)}${source ? ` (${source})` : ""}`;
    }

    function getFlowTone(flow) {
        const bias = String(flow?.bias || "").trim().toLowerCase();
        if (bias === "bullish") {
            return "success";
        }
        if (bias === "bearish") {
            return "danger";
        }
        return "warning";
    }

    function getFlowLabel(flow) {
        const classification = String(flow?.classification || "").trim().toLowerCase();
        if (classification === "long_buildup") {
            return "Long Buildup";
        }
        if (classification === "short_buildup") {
            return "Short Buildup";
        }
        if (classification === "short_covering") {
            return "Short Covering";
        }
        if (classification === "long_unwinding") {
            return "Long Unwinding";
        }
        return "Flat";
    }

    function getTrendTone(trend) {
        const normalized = String(trend || "").trim().toLowerCase();
        if (normalized === "improving") {
            return "success";
        }
        if (normalized === "weakening") {
            return "danger";
        }
        return "warning";
    }

    function getTrendLabel(trend) {
        const normalized = String(trend || "").trim().toLowerCase();
        if (normalized === "improving") {
            return "Improving";
        }
        if (normalized === "weakening") {
            return "Weakening";
        }
        return "Stable";
    }

    function getStrengthLabel(score) {
        const vScore = Number(score);
        if (!Number.isFinite(vScore)) {
            return { label: "Unknown", tone: "warning" };
        }
        if (vScore >= 5) {
            return { label: "Very Strong", tone: "success" };
        }
        if (vScore >= 4) {
            return { label: "Strong", tone: "success" };
        }
        if (vScore >= 3) {
            return { label: "Moderate", tone: "warning" };
        }
        if (vScore >= 2) {
            return { label: "Weak", tone: "warning" };
        }
        return { label: "Very Weak", tone: "danger" };
    }

    function getSummaryStrengthWord(strength) {
        const value = Number(strength);
        if (!Number.isFinite(value)) {
            return "Neutral";
        }
        if (value >= 4) {
            return "Strong";
        }
        if (value >= 3) {
            return "Moderate";
        }
        return "Weak";
    }

    function getOverallSummaryLabel(direction, strength) {
        const normalizedDirection = String(direction || "").trim().toLowerCase();
        const strengthWord = getSummaryStrengthWord(strength);
        if (normalizedDirection === "bullish") {
            return `${strengthWord} Bullish`;
        }
        if (normalizedDirection === "bearish") {
            return `${strengthWord} Bearish`;
        }
        return `${strengthWord} Neutral`;
    }

    function getTrendDelta(currentScore, previousScore, direction) {
        const current = Number(currentScore);
        const previous = Number(previousScore);
        if (!Number.isFinite(current) || !Number.isFinite(previous)) {
            return { trend: "stable", delta: 0 };
        }
        const delta = Number((current - previous).toFixed(4));
        const dir = String(direction || "").trim().toLowerCase();
        if (Math.abs(delta) < 0.03) {
            return { trend: "stable", delta };
        }
        const improving = (dir === "bullish" && delta > 0) || (dir === "bearish" && delta < 0);
        const weakening = (dir === "bullish" && delta < 0) || (dir === "bearish" && delta > 0);
        return {
            trend: improving ? "improving" : (weakening ? "weakening" : "stable"),
            delta
        };
    }

    function loadIndicatorMemory(symbol) {
        if (!isDemoVariant) {
            return null;
        }
        try {
            const key = `optionyze.option-hedged-futures.indicator.${String(symbol || "BTC").trim().toUpperCase()}`;
            const raw = window.localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        }
        catch {
            return null;
        }
    }

    function saveIndicatorMemory(symbol, payload) {
        if (!isDemoVariant) {
            return;
        }
        try {
            const key = `optionyze.option-hedged-futures.indicator.${String(symbol || "BTC").trim().toUpperCase()}`;
            const currentHistory = Array.isArray(payload?.history) ? payload.history : [];
            const prior = loadIndicatorMemory(symbol) || {};
            const mergedHistory = Array.isArray(prior.history) ? prior.history.slice(-7) : [];
            const nextHistory = mergedHistory.concat(currentHistory).slice(-8);
            window.localStorage.setItem(key, JSON.stringify({
                ...prior,
                ...payload,
                history: nextHistory
            }));
        }
        catch {
            // best effort
        }
    }

    function calculateSignalStrength(indicator, trend, orderBookDirection) {
        const score = Math.abs(Number(indicator?.overallScore));
        let strength = 1;
        if (score >= 0.10) {
            strength += 1;
        }
        if (score >= 0.22) {
            strength += 1;
        }
        if (String(indicator?.overallFlow?.classification || "").trim().toLowerCase() !== "flat") {
            strength += 1;
        }
        if (String(trend || "").trim().toLowerCase() === "improving") {
            strength += 1;
        }
        const direction = String(indicator?.overallDirection || "").trim().toLowerCase();
        const bookDirection = String(orderBookDirection || "").trim().toLowerCase();
        if (bookDirection && bookDirection !== "neutral" && direction === bookDirection) {
            strength += 1;
        }
        return Math.max(1, Math.min(5, strength));
    }

    function getSignalStrengthTone(strength) {
        const value = Number(strength);
        if (!Number.isFinite(value)) {
            return "warning";
        }
        if (value >= 4) {
            return "success";
        }
        if (value >= 2) {
            return "warning";
        }
        return "danger";
    }

    function getSignalStrengthCardClass(strength) {
        const value = Number(strength);
        if (!Number.isFinite(value)) {
            return "indicator-strength-neutral";
        }
        if (value >= 4) {
            return "indicator-strength-strong";
        }
        if (value >= 2) {
            return "indicator-strength-medium";
        }
        return "indicator-strength-weak";
    }

    function getBucketGroupLabel(horizon) {
        const normalized = String(horizon || "").trim().toLowerCase();
        if (normalized === "short_term") {
            return "Short Term";
        }
        if (normalized === "medium_term") {
            return "Medium Term";
        }
        if (normalized === "long_term") {
            return "Long Term";
        }
        return "Other";
    }

    function updateStrengthBar(strength) {
        if (!ids.indicatorStrengthBar) {
            return;
        }
        const value = Math.max(1, Math.min(5, Math.trunc(Number(strength) || 1)));
        const tone = getSignalStrengthTone(value);
        ids.indicatorStrengthBar.querySelectorAll(".rolling-futures-strength-step").forEach(function (step) {
            const stepValue = Number(step.dataset.step || 0);
            step.classList.toggle("active", stepValue <= value);
            step.setAttribute("data-tone", tone);
        });
    }

    function updateHistoryBar(history) {
        if (!ids.indicatorHistoryBar) {
            return;
        }
        const arrHistory = Array.isArray(history) ? history.slice(-8) : [];
        const arrSteps = Array.from(ids.indicatorHistoryBar.querySelectorAll(".rolling-futures-history-step"));
        arrSteps.forEach(function (step, index) {
            const value = Number(arrHistory[index]);
            const tone = getSignalStrengthTone(value);
            const isActive = Number.isFinite(value);
            step.classList.toggle("active", isActive);
            step.setAttribute("data-tone", tone);
            step.style.height = isActive ? `${Math.max(18, Math.min(34, 8 + (value * 5)))}px` : "8px";
        });
    }

    function updateIndicatorCardTone(strength) {
        if (!ids.indicatorCard) {
            return;
        }
        ids.indicatorCard.classList.remove(
            "indicator-strength-weak",
            "indicator-strength-medium",
            "indicator-strength-strong",
            "indicator-strength-neutral"
        );
        ids.indicatorCard.classList.add(getSignalStrengthCardClass(strength));
    }

    function getConfidenceTone(level) {
        const normalized = String(level || "").trim().toLowerCase();
        if (normalized === "high") {
            return "high";
        }
        if (normalized === "medium") {
            return "medium";
        }
        return "low";
    }

    function summarizeConfidence(indicator, signalStrength, overallTrend, memory) {
        const direction = String(indicator?.overallDirection || "").trim().toLowerCase();
        const orderBookDirection = String(indicator?.orderBookDirection || "").trim().toLowerCase();
        const flowBias = String(indicator?.overallFlow?.bias || "").trim().toLowerCase();
        const flowClassification = String(indicator?.overallFlow?.classification || "").trim().toLowerCase();
        const trend = String(overallTrend || "").trim().toLowerCase();
        const support = Number(indicator?.overallSupport?.strike);
        const resistance = Number(indicator?.overallResistance?.strike);
        const spot = Number(indicator?.markPrice ?? indicator?.spotPrice);
        const wallAgreement = Number.isFinite(support) && Number.isFinite(resistance) && Number.isFinite(spot)
            ? (direction === "bullish" ? (support < spot && resistance > spot) : (direction === "bearish" ? (support < spot && resistance > spot) : true))
            : false;
        const alignments = [
            direction && flowBias && ((direction === "bullish" && (flowBias === "bullish" || flowClassification === "short_covering")) || (direction === "bearish" && (flowBias === "bearish" || flowClassification === "long_unwinding"))),
            direction && trend && ((direction === "bullish" && trend === "improving") || (direction === "bearish" && trend === "improving")),
            direction && orderBookDirection && ((direction === "bullish" && orderBookDirection === "bullish") || (direction === "bearish" && orderBookDirection === "bearish")),
            wallAgreement,
            Number(signalStrength) >= 4,
            Number(memory?.history?.length || 0) >= 3
        ].filter(Boolean).length;
        if (alignments >= 4) {
            return { level: "high", text: "Confidence: High, because trend, flow, order book, and walls agree." };
        }
        if (alignments >= 2) {
            return { level: "medium", text: "Confidence: Medium, because most signals agree." };
        }
        return { level: "low", text: "Confidence: Low, because the signals are mixed." };
    }

    function summarizeHeadline(indicator, signalStrength, overallTrend, confidence, memory) {
        const direction = String(indicator?.overallDirection || "").trim().toLowerCase();
        const orderBookDirection = String(indicator?.orderBookDirection || "").trim().toLowerCase();
        const flow = String(indicator?.overallFlow?.classification || "").trim().toLowerCase();
        const trend = String(overallTrend || "").trim().toLowerCase();
        const support = Number(indicator?.overallSupport?.strike);
        const resistance = Number(indicator?.overallResistance?.strike);
        const spot = Number(indicator?.markPrice ?? indicator?.spotPrice);
        const strengthWord = getSummaryStrengthWord(signalStrength);
        const directionWord = direction === "bullish" ? "bullish" : (direction === "bearish" ? "bearish" : "neutral");
        const trendWord = trend === "improving" ? "strengthening" : (trend === "weakening" ? "softening" : "steady");
        const flowWord = flow === "long_buildup" || flow === "short_covering"
            ? "supportive flow"
            : (flow === "short_buildup" || flow === "long_unwinding"
                ? "pressured flow"
                : "balanced flow");
        const wallWord = Number.isFinite(support) && Number.isFinite(resistance) && Number.isFinite(spot)
            ? `walls around ${fmt(spot, 0)}`
            : "key walls nearby";
        const confidenceWord = String(confidence?.level || "").trim().toLowerCase() === "high"
            ? "high confidence"
            : (String(confidence?.level || "").trim().toLowerCase() === "medium" ? "moderate confidence" : "limited confidence");
        const historyWord = Number(Array.isArray(memory?.history) ? memory.history.length : 0) >= 3 ? "with history agreeing" : "with limited history";
        const bookWord = orderBookDirection === "bullish"
            ? "order book leaning bullish"
            : (orderBookDirection === "bearish" ? "order book leaning bearish" : "order book balanced");
        if (directionWord === "neutral") {
            return `Headline: ${strengthWord} neutral bias, ${trendWord}, ${flowWord}, ${bookWord}, ${wallWord}, ${confidenceWord}, ${historyWord}.`;
        }
        return `Headline: ${strengthWord} ${directionWord} bias, ${trendWord}, ${flowWord}, ${bookWord}, ${wallWord}, ${confidenceWord}, ${historyWord}.`;
    }

    function pulseOverallBadge() {
        if (!ids.indicatorOverall) {
            return;
        }
        ids.indicatorOverall.classList.remove("badge-pulse");
        void ids.indicatorOverall.offsetWidth;
        ids.indicatorOverall.classList.add("badge-pulse");
        window.setTimeout(function () {
            ids.indicatorOverall?.classList.remove("badge-pulse");
        }, 700);
    }

    function renderOptionsDemoIndicator(indicator) {
        if (!isDemoVariant || !ids.indicatorCard || !ids.indicatorBody) {
            return;
        }
        const buckets = Array.isArray(indicator?.buckets) ? indicator.buckets : [];
        if (!buckets.length) {
            clearOptionsDemoIndicator();
            return;
        }
        const overallDirection = getIndicatorDirectionText(indicator?.overallDirection);
        const overallTone = getIndicatorBadgeTone(indicator?.overallDirection);
        const overallPcr = Number(indicator?.overallPutCallRatio);
        const asOfText = indicator?.asOf ? formatDateTimeDisplay(indicator.asOf) : "-";
        const markPrice = Number(indicator?.markPrice);
        const spotPrice = Number(indicator?.spotPrice);
        const overallSupportText = formatIndicatorWall(indicator?.overallSupport);
        const overallResistanceText = formatIndicatorWall(indicator?.overallResistance);
        const orderBookText = getOrderBookLabel(indicator);
        const overallFlowLabel = getFlowLabel(indicator?.overallFlow);
        const memory = loadIndicatorMemory(indicator?.symbol || ids.symbol?.value || "BTC");
        const overallTrend = getTrendDelta(indicator?.overallScore, memory?.overallScore, indicator?.overallDirection);
        const signalStrength = calculateSignalStrength(indicator, overallTrend.trend, indicator?.orderBookDirection);
        const strengthInfo = getStrengthLabel(signalStrength);
        const overallSummaryLabel = getOverallSummaryLabel(indicator?.overallDirection, signalStrength);
        const previousBucketByWindow = new Map(Array.isArray(memory?.buckets) ? memory.buckets.map(function (bucket) {
            return [String(bucket?.window || ""), bucket];
        }) : []);
        const history = Array.isArray(memory?.history) ? memory.history.slice(-7) : [];
        const nextHistory = history.concat(signalStrength).slice(-8);
        const confidence = summarizeConfidence(indicator, signalStrength, overallTrend.trend, memory);
        const headline = summarizeHeadline(indicator, signalStrength, overallTrend.trend, confidence, memory);
        ids.indicatorCard.classList.remove("rolling-futures-hidden");
        let lastGroupLabel = "";
        ids.indicatorBody.innerHTML = buckets.map(function (bucket) {
            const tone = getIndicatorBadgeTone(bucket?.direction);
            const horizonText = String(bucket?.horizon || "").trim().replaceAll("_", " ");
            const flowTone = getFlowTone(bucket?.flow);
            const flowLabel = getFlowLabel(bucket?.flow);
            const prevBucket = previousBucketByWindow.get(String(bucket?.window || ""));
            const bucketTrend = getTrendDelta(bucket?.score, prevBucket?.score, bucket?.direction);
            const groupLabel = getBucketGroupLabel(bucket?.horizon);
            const groupRow = groupLabel !== lastGroupLabel
                ? `<tr class="rolling-futures-section-row"><td colspan="12">${escapeHtml(groupLabel)}</td></tr>`
                : "";
            lastGroupLabel = groupLabel;
            return `
                ${groupRow}
                <tr>
                    <td>${escapeHtml(horizonText.replace(/\b\w/g, function (char) { return char.toUpperCase(); }))}</td>
                    <td>${escapeHtml(String(bucket?.label || "-"))}</td>
                    <td>${escapeHtml(String(bucket?.expiry || "-"))}</td>
                    <td>${Number.isFinite(Number(bucket?.dte)) ? escapeHtml(fmt(bucket.dte, 1)) : "-"}</td>
                    <td>${escapeHtml(formatIndicatorOi(bucket?.callOi))}</td>
                    <td>${escapeHtml(formatIndicatorOi(bucket?.putOi))}</td>
                    <td>${Number.isFinite(Number(bucket?.putCallRatio)) ? escapeHtml(Number(bucket.putCallRatio).toFixed(2)) : "-"}</td>
                    <td>${escapeHtml(formatIndicatorWall(bucket?.support))}</td>
                    <td>${escapeHtml(formatIndicatorWall(bucket?.resistance))}</td>
                    <td><span class="rolling-futures-badge ${flowTone}">${escapeHtml(flowLabel)}</span></td>
                    <td><span class="rolling-futures-badge ${getTrendTone(bucketTrend.trend)}">${escapeHtml(getTrendLabel(bucketTrend.trend))}</span></td>
                    <td><span class="rolling-futures-badge ${tone}">${escapeHtml(getIndicatorDirectionText(bucket?.direction))}</span></td>
                </tr>
            `;
        }).join("");
        if (ids.indicatorOverall) {
            ids.indicatorOverall.className = `rolling-futures-badge ${overallTone}`;
            ids.indicatorOverall.textContent = `Overall: ${overallSummaryLabel}`;
            pulseOverallBadge();
        }
        if (ids.indicatorPcr) {
            ids.indicatorPcr.className = "rolling-futures-badge";
            ids.indicatorPcr.textContent = `PCR: ${Number.isFinite(overallPcr) ? overallPcr.toFixed(2) : "-"}`;
        }
        if (ids.indicatorSupport) {
            ids.indicatorSupport.className = "rolling-futures-badge success";
            ids.indicatorSupport.textContent = `Support: ${overallSupportText}`;
        }
        if (ids.indicatorResistance) {
            ids.indicatorResistance.className = "rolling-futures-badge danger";
            ids.indicatorResistance.textContent = `Resistance: ${overallResistanceText}`;
        }
        if (ids.indicatorOrderBook) {
            ids.indicatorOrderBook.className = `rolling-futures-badge ${getOrderBookTone(indicator?.orderBookDirection)}`;
            ids.indicatorOrderBook.textContent = orderBookText;
        }
        if (ids.indicatorFlow) {
            ids.indicatorFlow.className = `rolling-futures-badge ${getFlowTone(indicator?.overallFlow)}`;
            ids.indicatorFlow.textContent = `Flow: ${overallFlowLabel}`;
        }
        if (ids.indicatorTrend) {
            ids.indicatorTrend.className = `rolling-futures-badge ${getTrendTone(overallTrend.trend)}`;
            ids.indicatorTrend.textContent = `Trend: ${getTrendLabel(overallTrend.trend)}`;
        }
        if (ids.indicatorStrength) {
            ids.indicatorStrength.className = `rolling-futures-badge ${strengthInfo.tone}`;
            ids.indicatorStrength.textContent = `Strength: ${signalStrength}/5 (${strengthInfo.label})`;
        }
        updateStrengthBar(signalStrength);
        updateIndicatorCardTone(signalStrength);
        updateHistoryBar(nextHistory);
        if (ids.indicatorMeta) {
            const priceChange = Number(indicator?.overallFlow?.priceChange);
            const oiChange = Number(indicator?.overallFlow?.oiChange);
            const parts = [
                `Symbol ${String(indicator?.symbol || ids.symbol?.value || "BTC").trim().toUpperCase()}`,
                `Mark ${Number.isFinite(markPrice) ? fmt(markPrice, 2) : "-"}`,
                `Spot ${Number.isFinite(spotPrice) ? fmt(spotPrice, 2) : "-"}`,
                `Price Chg ${Number.isFinite(priceChange) ? fmt(priceChange, 2) : "-"}`,
                `OI Chg ${Number.isFinite(oiChange) ? formatIndicatorOi(oiChange) : "-"}`,
                `Updated ${asOfText}`
            ];
            ids.indicatorMeta.textContent = parts.join(" | ");
        }
        if (ids.indicatorConfidence) {
            ids.indicatorConfidence.className = `rolling-futures-indicator-confidence ${getConfidenceTone(confidence.level)}`;
            ids.indicatorConfidence.textContent = confidence.text;
        }
        if (ids.indicatorHeadline) {
            ids.indicatorHeadline.className = `rolling-futures-indicator-headline ${getConfidenceTone(confidence.level)}`;
            ids.indicatorHeadline.textContent = headline;
        }
        saveIndicatorMemory(indicator?.symbol || ids.symbol?.value || "BTC", {
            overallScore: indicator?.overallScore,
            signalStrength: signalStrength,
            history: nextHistory,
            buckets: buckets.map(function (bucket) {
                return {
                    window: bucket?.window,
                    score: bucket?.score
                };
            })
        });
    }

    function applyAccountSummaryData(objData) {
        lastAccountSummary = objData || null;
        execStrategyEnabled = mode === "dual" ? Boolean(objData.execStrategy) : true;
        if (isDemoVariant && Object.prototype.hasOwnProperty.call(objData || {}, "indicator")) {
            renderOptionsDemoIndicator(objData.indicator || null);
        }
        if (isDemoRenkoFeedMode() && !renkoFeedSocket && objData) {
            if (objData.renkoHistoryBySymbol && typeof objData.renkoHistoryBySymbol === "object") {
                renkoHistoryBySymbol = normalizeRenkoHistoryValues(objData.renkoHistoryBySymbol);
            }
            if (objData.renko && typeof objData.renko === "object") {
                setDemoRenkoRuntimeForSymbol(getCurrentSelectedSymbol(), objData.renko);
            }
        }
        updateRenkoFeedDisplay(objData);
        if (ids.oneLotValue) {
            ids.oneLotValue.textContent = fmtUsd(objData.oneLotValue);
        }
        if (ids.totalBalanceValue) {
            ids.totalBalanceValue.textContent = fmtUsd(objData.totalBalance);
        }
        if (ids.blockedMarginValue) {
            if (isCoveredMode) {
                refreshCoveredBalanceSummaryDisplay();
            }
            else {
                ids.blockedMarginValue.textContent = fmtUsd(
                    Number.isFinite(Number(objData.blockedMarginDisplay))
                        ? objData.blockedMarginDisplay
                        : objData.blockedMargin
                );
                const blockedMarginHint = String(objData.blockedMarginHint || "").trim();
                if (blockedMarginHint) {
                    ids.blockedMarginValue.title = blockedMarginHint;
                }
                else {
                    ids.blockedMarginValue.removeAttribute("title");
                }
            }
        }
        if (ids.availableBalanceValue) {
            if (!isCoveredMode) {
                ids.availableBalanceValue.textContent = fmtUsd(objData.availableBalance);
            }
        }
        if (ids.healthValue) {
            ids.healthValue.textContent = Number.isFinite(Number(objData.healthPct)) ? `${Number(objData.healthPct).toFixed(2)} %` : "-";
        }
        if (ids.profileLabel) {
            ids.profileLabel.textContent = String(objData.profileLabel || "").trim() || "-";
        }
        if (ids.openCount) {
            ids.openCount.textContent = Number.isFinite(Number(objData.openCount)) ? String(Math.max(0, Math.trunc(Number(objData.openCount)))) : "0";
        }
        setButtonsEnabled();
    }

    function getUiState() {
        const state = {
            startQty: getInputValue(ids.startQty, (isDemoVariant || isStrangleLikePage) ? "1" : "2"),
            symbol: String(ids.symbol?.value || "BTC").trim().toUpperCase(),
            manualFutOrderType: String(ids.futureOrderType?.value || "market_order").trim() === "limit_order" ? "limit_order" : "market_order",
            bsFutQty: getInputValue(ids.bsFutQty, "1"),
            // Option Hedged Futures Futures qty (page-local only, persisted like other controls).
            calendarSpreadFutQty: getInputValue(ids.futQty, "1"),
            calendarSpreadFutQtyMultiType: getInputValue(ids.futQtyMultiType, "step"),
            calendarSpreadFutLoss2Recover: getInputValue(ids.futLoss2Recover, "0"),
            calendarSpreadFutNextQty: getInputValue(ids.futNextQty, getInputValue(ids.futQty, "1")),
            // Option Hedged Futures Hedge controls (page-local only, persisted like other controls).
            calendarSpreadHedgeType: String(ids.hedgeType?.value || "futures").trim(),
            calendarSpreadHedgeSide: (ids.hedgeSideSame?.checked === true ? "same" : "opp"),
            calendarSpreadHedgeEntryPct: getInputValue(ids.hedgeEntryPct, "20"),
            calendarSpreadHedgeExitPct: getInputValue(ids.hedgeExitPct, "15"),
            calendarSpreadHedgeQtyDelta: getCheckboxValue(ids.hedgeQtyDelta, false),
            calendarSpreadHedgeLossRecoveryPct: getInputValue(ids.hedgeLossRecoveryPct, "50"),
            calendarSpreadHedgeCloseFutureOnSl: getCheckboxValue(ids.hedgeCloseFutureOnSl, false),
            futuresLadderStepPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderStepPoints, 200, 1),
            futuresLadderGridOffsetPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderGridOffsetPoints, 50, 0),
            futuresLadderOrderOffsetPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderOrderOffsetPoints, 100, 0),
            futuresLadderCancelOffsetPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderCancelOffsetPoints, 50, 1),
            futuresLadderStopLossPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderStopLossPoints, 100, 0),
            futuresLadderTakeProfitPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderTakeProfitPoints, 150, 0),
            futuresLadderTrailingEnabled: getCheckboxValue(ids.futuresLadderTrailingEnabled, false),
            futuresLadderTrailingStopPoints: normalizeFuturesScalperLadderInput(ids.futuresLadderTrailingStopPoints, 50, 1),
            futuresLadderTrailingActivatePoints: normalizeFuturesScalperLadderInput(ids.futuresLadderTrailingActivatePoints, 50, 0),
            futuresTradeSide: normalizeFuturesScalperTradeSideInput(ids.futuresTradeSide),
            minusDelta: getInputValue(ids.minusDelta, "-25"),
            plusDelta: getInputValue(ids.plusDelta, "25"),
            onlyDeltaNeutral: isCoveredMode ? false : getCheckboxValue(ids.onlyDeltaNeutral, false),
            rangeDeltaNeutral: isCoveredMode ? false : getCheckboxValue(ids.rangeDeltaNeutral, false),
            gammaAwareNeutral: getCheckboxValue(ids.gammaAwareNeutral, false),
            closeNetProfitBrokerage: getCheckboxValue(ids.closeNetProfitBrokerage, false),
            brokerageMultiplier: getInputValue(ids.brokerageMultiplier, "3"),
            profitCloseTimerSecs: isCoveredMode ? String(getProfitCloseConfirmationSeconds()) : "",
            reEnterBrok: false,
            closeBlockedMargin: getCheckboxValue(ids.closeBlockedMargin, false),
            autoTraderOffOnProfitClose: isCoveredLivePageMode() ? getCheckboxValue(ids.autoTraderOffOnProfitClose, false) : false,
            blockedMarginPct: getInputValue(ids.blockedMarginPct, "20"),
            closePosPnlAboveBrokerage: getCheckboxValue(ids.closePosPnlAboveBrokerage, false),
            closePosPnlAboveBrokerageX: getInputValue(ids.closePosPnlAboveBrokerageX, "5"),
            reEnterBlock: false,
            // Removed blocks: increment permanently off on option-hedged-futures.
            buyHedgeSellPremiumGate: false,
            buyHedgeSellPremiumPct: "1",
            strangleDeltaDiffReplaceEnabled: isStrangleLikePage ? getCheckboxValue(ids.strangleDeltaDiffReplaceEnabled, false) : false,
            strangleDeltaDiffReplacePct: isStrangleLikePage ? getInputValue(ids.strangleDeltaDiffReplacePct, "50") : "50",
            buyHedgeOppositeLegOnGate: getCheckboxValue(ids.buyHedgeOppositeLegOnGate, false),
            strangleReopenAtNewD: isStrangleLikePage ? getCheckboxValue(ids.strangleReopenAtNewD, false) : false,
            sameSideLegIncrementEnabled: isStrangleLikePage ? false : getCheckboxValue(ids.sameSideLegIncrementEnabled, true),
            allowDuplicateContracts: isStrangleLikePage ? false : getCheckboxValue(ids.allowDuplicateContracts, false),
            placeOppositeTrades: isStrangleLikePage ? false : getCheckboxValue(ids.placeOppositeTrades, false),
            alternatingLegRestrictionEnabled: isStrangleLikePage ? true : getCheckboxValue(ids.alternatingLegRestrictionEnabled, true),
            openIfLastPnlNegative: isStrangleLikePage ? false : getCheckboxValue(ids.openIfLastPnlNegative, false),
        // Removed blocks (option-hedged-futures cleanup): force off / unlinked.
        autoRolloverT2BuyEnabled: false,
        linkRowQtyToMultiplier: false,
        autoReenterOnLossEnabled: false,
        lossReenterThreshold: "1000",
            renkoEnabled: supportsRenkoFeed ? getCheckboxValue(ids.renkoEnabled, false) : false,
            renkoStepPoints: supportsRenkoFeed ? String(getRenkoBoxSizeValue()) : "100",
            renkoBaseValue: supportsRenkoFeed ? normalizeRenkoBaseValue(ids.renkoBaseValue?.value || "") : "",
            renkoBaseValues: supportsRenkoFeed
                ? {
                    ...renkoBaseValuesBySymbol,
                    [getCurrentSelectedSymbol()]: normalizeRenkoBaseValue(ids.renkoBaseValue?.value || "")
                }
                : { BTC: "", ETH: "" },
            renkoFeedEnabled: usesDeltaRenkoStyleFeedControls()
                ? getCheckboxValue(ids.renkoFeedEnabled, false)
                : false,
            renkoFeedPts: usesDeltaRenkoStyleFeedControls()
                ? String(Math.max(1, Math.floor(Number(ids.renkoFeedPts?.value || 10) || 10)))
                : "10",
            renkoFeedManualPrice: usesDeltaRenkoStyleFeedControls()
                ? normalizeRenkoBaseValue(ids.renkoFeedManualPrice?.value || "")
                : "",
            renkoManualPriceResetToken: usesDeltaRenkoStyleFeedControls()
                ? renkoFeedManualPriceResetToken
                : "0",
            renkoFeedTimeframe: usesDeltaRenkoStyleFeedControls()
                ? String(ids.renkoFeedTimeframe?.value || "5m")
                : "5m",
            renkoFeedPriceSrc: usesDeltaRenkoStyleFeedControls()
                ? String(ids.renkoFeedPriceSrc?.value || "spot_price").trim().toLowerCase()
                : "spot_price",
            renkoEmaEnabled: supportsRenkoFeed ? getCheckboxValue(ids.renkoEmaEnabled, false) : false,
            renkoEmaLength: supportsRenkoFeed ? String(getRenkoEmaLengthValue()) : "20",
            renkoEmaValuesBySymbol: supportsRenkoFeed
                ? renkoEmaValuesBySymbol
                : { BTC: "", ETH: "" },
            emaHistoryBySymbol: supportsRenkoFeed
                ? emaHistoryBySymbol
                : { BTC: [], ETH: [] },
            renkoStateBySymbol: supportsRenkoFeed
                ? renkoStateBySymbol
                : {
                    BTC: { referencePrice: "", lastColor: "neutral" },
                    ETH: { referencePrice: "", lastColor: "neutral" }
                },
            renkoHistoryBySymbol: supportsRenkoFeed
                ? renkoHistoryBySymbol
                : { BTC: [], ETH: [] },
            autoConfirmLiveActions: isPaperDemoVariant ? true : getCheckboxValue(ids.autoConfirmLiveActions, false),
            telegramAlertTypes: supportsTelegramAlerts
                ? ids.telegramEventCheckboxes.filter(function (checkbox) {
                    return checkbox instanceof HTMLInputElement && checkbox.checked;
                }).map(function (checkbox) {
                    return String(checkbox.value || "").trim();
                }).filter(Boolean)
                : [],
            closedFromDate: String(ids.closedFromDate?.value || "").trim(),
            closedToDate: String(ids.closedToDate?.value || "").trim()
        };
        getSupportedOptionRowIndexes().forEach(function (rowIndex) {
            Object.assign(state, readOptionRowState(rowIndex));
        });
        return state;
    }

    function applyUiState(uiState) {
        const previousClosedFromDate = String(ids.closedFromDate?.value || "").trim();
            const previousClosedToDate = String(ids.closedToDate?.value || "").trim();
            let closedFiltersChanged = false;
            isApplyingState = true;
            try {
                const objUiState = { ...getDefaultUiState(), ...(uiState || {}) };
                renkoBaseValuesBySymbol = normalizeRenkoBaseValues(objUiState.renkoBaseValues);
                renkoEmaValuesBySymbol = normalizeRenkoEmaValues(objUiState.renkoEmaValuesBySymbol);
                emaHistoryBySymbol = normalizeEmaHistoryValues(objUiState.emaHistoryBySymbol);
                renkoStateBySymbol = normalizeRenkoStateValues(objUiState.renkoStateBySymbol);
                renkoHistoryBySymbol = normalizeRenkoHistoryValues(objUiState.renkoHistoryBySymbol);
            setInputValue(ids.startQty, objUiState.startQty);
            setInputValue(ids.symbol, String(objUiState.symbol || "BTC").trim().toUpperCase() === "ETH" ? "ETH" : "BTC");
            if (!renkoBaseValuesBySymbol[getCurrentSelectedSymbol()] && supportsRenkoFeed) {
                renkoBaseValuesBySymbol[getCurrentSelectedSymbol()] = normalizeRenkoBaseValue(objUiState.renkoBaseValue || "");
            }
            syncRenkoBaseValueForSymbol(getCurrentSelectedSymbol());
            setInputValue(ids.futureOrderType, String(objUiState.manualFutOrderType || "market_order").trim() === "limit_order" ? "limit_order" : "market_order");
            if (isFuturesScalperPage) {
                setInputValue(ids.futuresTradeSide, normalizeFuturesScalperTradeSideValue(objUiState.futuresTradeSide));
            }
            setInputValue(ids.bsFutQty, objUiState.bsFutQty);
            // Option Hedged Futures Futures qty (page-local only, persisted like other controls).
            setInputValue(ids.futQty, objUiState.calendarSpreadFutQty ?? objUiState.bsFutQty ?? "1");
            setInputValue(ids.futQtyMultiType, objUiState.calendarSpreadFutQtyMultiType ?? "step");
            setInputValue(ids.futLoss2Recover, objUiState.calendarSpreadFutLoss2Recover ?? "0");
            setInputValue(ids.futNextQty, objUiState.calendarSpreadFutNextQty ?? objUiState.calendarSpreadFutQty ?? "1");
            // Option Hedged Futures Hedge controls (page-local only, persisted like other controls).
            setInputValue(ids.hedgeType, String(objUiState.calendarSpreadHedgeType || "futures").trim());
            setRadioValue(ids.hedgeSideSame, objUiState.calendarSpreadHedgeSide === "same");
            setRadioValue(ids.hedgeSideOpp, objUiState.calendarSpreadHedgeSide === "opp");
            setInputValue(ids.hedgeEntryPct, objUiState.calendarSpreadHedgeEntryPct ?? "20");
            setInputValue(ids.hedgeExitPct, objUiState.calendarSpreadHedgeExitPct ?? "15");
            setCheckboxValue(ids.hedgeQtyDelta, Boolean(objUiState.calendarSpreadHedgeQtyDelta));
            setCheckboxValue(ids.hedgeCloseFutureOnSl, Boolean(objUiState.calendarSpreadHedgeCloseFutureOnSl));
            setInputValue(ids.hedgeLossRecoveryPct, objUiState.calendarSpreadHedgeLossRecoveryPct ?? "50");
            if (isFuturesScalperPage) {
                setInputValue(ids.futuresLadderStepPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderStepPoints, 200, 1));
                setInputValue(ids.futuresLadderGridOffsetPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderGridOffsetPoints, 50, 0));
                setInputValue(ids.futuresLadderOrderOffsetPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderOrderOffsetPoints, 100, 0));
                setInputValue(ids.futuresLadderCancelOffsetPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderCancelOffsetPoints, 50, 1));
                setInputValue(ids.futuresLadderStopLossPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderStopLossPoints, 100, 0));
                setInputValue(ids.futuresLadderTakeProfitPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderTakeProfitPoints, 150, 0));
                setCheckboxValue(ids.futuresLadderTrailingEnabled, Boolean(objUiState.futuresLadderTrailingEnabled));
                setInputValue(ids.futuresLadderTrailingStopPoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderTrailingStopPoints, 50, 1));
                setInputValue(ids.futuresLadderTrailingActivatePoints, normalizeFuturesScalperLadderValue(objUiState.futuresLadderTrailingActivatePoints, 50, 0));
            }
            setInputValue(ids.minusDelta, objUiState.minusDelta);
            setInputValue(ids.plusDelta, objUiState.plusDelta);
            setCheckboxValue(ids.onlyDeltaNeutral, isCoveredMode ? false : objUiState.onlyDeltaNeutral);
            setCheckboxValue(ids.rangeDeltaNeutral, isCoveredMode ? false : objUiState.rangeDeltaNeutral);
            setCheckboxValue(ids.gammaAwareNeutral, isCoveredMode ? false : objUiState.gammaAwareNeutral);
            getSupportedOptionRowIndexes().forEach(function (rowIndex) {
                applyOptionRowState(objUiState, rowIndex);
            });
            setCheckboxValue(ids.closeNetProfitBrokerage, objUiState.closeNetProfitBrokerage);
            setInputValue(ids.brokerageMultiplier, objUiState.brokerageMultiplier);
            setInputValue(ids.profitCloseTimerInput, isCoveredMode ? String(objUiState.profitCloseTimerSecs || defaultProfitCloseConfirmationSeconds) : "");
            setCheckboxValue(ids.closeBlockedMargin, objUiState.closeBlockedMargin);
            setCheckboxValue(ids.autoTraderOffOnProfitClose, isCoveredLivePageMode() ? objUiState.autoTraderOffOnProfitClose : false);
            setInputValue(ids.blockedMarginPct, objUiState.blockedMarginPct);
            setCheckboxValue(ids.closePosPnlAboveBrokerage, objUiState.closePosPnlAboveBrokerage);
            setInputValue(ids.closePosPnlAboveBrokerageX, objUiState.closePosPnlAboveBrokerageX);
            // Removed blocks have no DOM nodes; increment stays off.
            // setCheckboxValue(ids.buyHedgeSellPremiumGate, isStrangleLikePage ? false : objUiState.buyHedgeSellPremiumGate);
            // setInputValue(ids.buyHedgeSellPremiumPct, isStrangleLikePage ? "2" : objUiState.buyHedgeSellPremiumPct);
            setCheckboxValue(ids.strangleDeltaDiffReplaceEnabled, objUiState.strangleDeltaDiffReplaceEnabled);
            setInputValue(ids.strangleDeltaDiffReplacePct, objUiState.strangleDeltaDiffReplacePct);
            setCheckboxValue(ids.buyHedgeOppositeLegOnGate, objUiState.buyHedgeOppositeLegOnGate);
            setCheckboxValue(ids.strangleReopenAtNewD, objUiState.strangleReopenAtNewD);
            setCheckboxValue(
                ids.sameSideLegIncrementEnabled,
                isStrangleLikePage ? false : (objUiState.sameSideLegIncrementEnabled ?? objUiState.buyQtyPercentEnabled ?? true)
            );
            setCheckboxValue(ids.allowDuplicateContracts, isStrangleLikePage ? false : objUiState.allowDuplicateContracts);
            setCheckboxValue(ids.placeOppositeTrades, isStrangleLikePage ? false : objUiState.placeOppositeTrades);
            setCheckboxValue(ids.alternatingLegRestrictionEnabled, isStrangleLikePage ? true : (objUiState.alternatingLegRestrictionEnabled ?? true));
            setCheckboxValue(ids.openIfLastPnlNegative, isStrangleLikePage ? false : objUiState.openIfLastPnlNegative);
        // Removed blocks have no DOM nodes; skip restoring them.
        // setCheckboxValue(ids.autoRolloverT2BuyEnabled, objUiState.autoRolloverT2BuyEnabled ?? true);
        // setCheckboxValue(ids.linkRowQtyToMultiplier, objUiState.linkRowQtyToMultiplier ?? true);
        // setCheckboxValue(ids.autoReenterOnLossEnabled, Boolean(objUiState.autoReenterOnLossEnabled));
        // setInputValue(ids.lossReenterThreshold, String(objUiState.lossReenterThreshold ?? "1000"));
            if (usesDeltaRenkoStyleFeedControls()) {
                setCheckboxValue(ids.renkoFeedEnabled, Boolean(objUiState.renkoFeedEnabled));
                setInputValue(ids.renkoFeedPts, objUiState.renkoFeedPts || "10");
                setInputValue(ids.renkoFeedManualPrice, String(objUiState.renkoFeedManualPrice || ""));
                setInputValue(ids.renkoFeedTimeframe, String(objUiState.renkoFeedTimeframe || "5m"));
                setInputValue(ids.renkoFeedPriceSrc, String(objUiState.renkoFeedPriceSrc || "spot_price"));
                renkoFeedManualPriceResetToken = String(objUiState.renkoManualPriceResetToken || "0").trim() || "0";
                setCheckboxValue(ids.renkoEmaEnabled, supportsRenkoFeed ? objUiState.renkoEmaEnabled : false);
                setInputValue(ids.renkoEmaLength, supportsRenkoFeed ? objUiState.renkoEmaLength : "20");
                if (supportsRenkoFeed) {
                    emaHistoryBySymbol = normalizeEmaHistoryValues(objUiState.emaHistoryBySymbol);
                }
            }
            else {
                setCheckboxValue(ids.renkoEnabled, supportsRenkoFeed ? objUiState.renkoEnabled : false);
                setInputValue(ids.renkoBoxSize, supportsRenkoFeed ? objUiState.renkoStepPoints : "100");
                setInputValue(ids.renkoBaseValue, supportsRenkoFeed ? String(renkoBaseValuesBySymbol[getCurrentSelectedSymbol()] || "") : "");
            }
            if (ids.profitCloseTimerInput instanceof HTMLInputElement) {
                ids.profitCloseTimerInput.value = String(clampProfitCloseConfirmationSecondsValue(ids.profitCloseTimerInput.value));
            }
            if (ids.renkoBoxSize instanceof HTMLInputElement) {
                ids.renkoBoxSize.value = String(clampRenkoBoxSizeValue(ids.renkoBoxSize.value));
            }
            if (ids.renkoEmaLength instanceof HTMLInputElement) {
                ids.renkoEmaLength.value = String(clampRenkoEmaLengthValue(ids.renkoEmaLength.value));
            }
            setRenkoEmaDisplay(getRenkoEmaValueForSymbol(getCurrentSelectedSymbol()), getRenkoEmaEnabled());
            renderEmaFeedFromCurrentState();
            setCheckboxValue(ids.autoConfirmLiveActions, isPaperDemoVariant ? true : objUiState.autoConfirmLiveActions);
            setInputValue(ids.closedFromDate, String(objUiState.closedFromDate || "").trim());
            setInputValue(ids.closedToDate, String(objUiState.closedToDate || "").trim());
            closedFiltersChanged = previousClosedFromDate !== String(ids.closedFromDate?.value || "").trim()
                || previousClosedToDate !== String(ids.closedToDate?.value || "").trim();
            if (supportsTelegramAlerts) {
                const selectedTypes = new Set(Array.isArray(objUiState.telegramAlertTypes) ? objUiState.telegramAlertTypes.map(String) : []);
                ids.telegramEventCheckboxes.forEach(function (checkbox) {
                    if (checkbox instanceof HTMLInputElement) {
                        checkbox.checked = selectedTypes.has(String(checkbox.value || ""));
                    }
                });
            }
            applySymbolDefaults();
            applyExpiryModeDefaults(false);
            syncQtyFromStartQty();
            syncNeutralModeCheckboxes(getActiveNeutralModeKey());
            updateNeutralBadges(lastNeutralStatus);
            refreshCoveredBalanceSummaryDisplay();
            updateRenkoFeedDisplay(lastAccountSummary);
            syncLocalProfitClosePendingFromOpenPositions();
            restartProfitCloseCountdown();
        }
        finally {
            isApplyingState = false;
        }
        if (closedFiltersChanged && selectedApiProfileId && connectionState === "connected") {
            queueClosedPositionsRefresh();
        }
    }

    function isRowQtyLinkedToMultiplier() {
        // Removed block: rows always keep independent qty on option-hedged-futures.
        return false;
    }

    // Typing a Row Qty means "size this Leg independently", so unlink straight
    // away. Without this the Multiplier overwrites the field on every keystroke
    // while linked, which makes the Row Qty look read-only.
    function unlinkRowQtyOnManualEdit() {
        // Removed block: already unlinked.
        return false;
    }

    function syncQtyFromStartQty() {
        // Removed block: each Row keeps its own independent Qty.
        return;
    }

    async function resetManualTraderDefaults() {
        const defaultState = getDefaultUiState();
        defaultState.closedFromDate = String(ids.closedFromDate?.value || "").trim();
        defaultState.closedToDate = String(ids.closedToDate?.value || "").trim();
        applyUiState(defaultState);
        applySymbolDefaults();
        applyExpiryModeDefaults(true);
        await saveProfile();
    }

    function queueProfileSave() {
        if (isApplyingState) {
            return;
        }
        if (saveTimer) {
            clearTimeout(saveTimer);
        }
        saveTimer = setTimeout(function () {
            saveTimer = null;
            void saveProfile().catch(function (_error) {
            });
        }, 300);
    }

    async function saveProfileNow() {
        if (isApplyingState) {
            return;
        }
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
        await saveProfile();
    }

    function saveProfileNowQuietly() {
        void saveProfileNow().catch(function (_error) {
        });
    }

    function queueClosedPositionsRefresh() {
        if (closedFiltersRefreshTimer) {
            clearTimeout(closedFiltersRefreshTimer);
        }
        closedFiltersRefreshTimer = setTimeout(function () {
            closedFiltersRefreshTimer = null;
            void loadClosedPositions().catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh closed positions.", "danger");
            });
        }, 150);
    }

    async function saveProfile() {
        return postJson(`${endpointBase}/profile`, {
            selectedApiProfileId: String(ids.apiProfile?.value || selectedApiProfileId || "").trim(),
            uiState: getUiState()
        });
    }

    function renderAdminRunningUsers(users) {
        if (!(ids.adminTargetUser instanceof HTMLSelectElement)) {
            return;
        }
        const arrUsers = Array.isArray(users) ? users : [];
        if (requiresExplicitTargetSelection) {
            ids.adminTargetUser.innerHTML = [
                `<option value="">Select running user</option>`,
                ...arrUsers.map(function (user) {
                    const vAccountId = String(user.accountId || "").trim();
                    const vFullName = String(user.fullName || "User").trim();
                    const vEmail = String(user.email || "").trim();
                    const vLabel = vEmail ? `${vFullName} (${vEmail})` : vFullName;
                    return `<option value="${escapeHtml(vAccountId)}">${escapeHtml(vLabel)}</option>`;
                })
            ].join("");
            ids.adminTargetUser.disabled = false;
            ids.adminTargetUser.value = targetUserId || "";
            return;
        }
        const arrOtherRunningUsers = arrUsers.filter(function (user) {
            return String(user.accountId || "").trim() !== currentAccountId;
        });
        const vCurrentUserLabel = currentAccountEmail
            ? `${currentAccountFullName || "Current User"} (${currentAccountEmail})`
            : (currentAccountFullName || "Current User");
        ids.adminTargetUser.innerHTML = [
            `<option value="${escapeHtml(currentAccountId)}">${escapeHtml(vCurrentUserLabel)}</option>`,
            ...arrOtherRunningUsers.map(function (user) {
                const vAccountId = String(user.accountId || "").trim();
                const vFullName = String(user.fullName || "User").trim();
                const vEmail = String(user.email || "").trim();
                const vLabel = vEmail ? `${vFullName} (${vEmail})` : vFullName;
                return `<option value="${escapeHtml(vAccountId)}">${escapeHtml(vLabel)}</option>`;
            })
        ].join("");
        ids.adminTargetUser.disabled = false;
        ids.adminTargetUser.value = targetUserId || currentAccountId;
    }

    async function loadAdminRunningUsers() {
        if (!isAdminTargetModeActive()) {
            return;
        }
        const objResult = await getJson(`${endpointBase}/admin/running-users`);
        adminRunningUsers = Array.isArray(objResult?.data) ? objResult.data : [];
        if (requiresExplicitTargetSelection) {
            const bCurrentSelectionValid = adminRunningUsers.some(function (user) {
                return String(user.accountId || "").trim() === targetUserId;
            });
            if (!bCurrentSelectionValid) {
                targetUserId = "";
            }
            renderAdminRunningUsers(adminRunningUsers);
            const objSelectedUser = adminRunningUsers.find(function (user) {
                return String(user.accountId || "").trim() === targetUserId;
            });
            currentTargetAccount = objSelectedUser
                ? {
                    accountId: String(objSelectedUser.accountId || "").trim(),
                    fullName: String(objSelectedUser.fullName || "").trim(),
                    email: String(objSelectedUser.email || "").trim(),
                    telegramChatId: String(objSelectedUser.telegramChatId || "").trim(),
                    execStrategy: Boolean(objSelectedUser.execStrategy)
                }
                : {
                    accountId: "",
                    fullName: "",
                    email: "",
                    telegramChatId: "",
                    execStrategy: false
                };
            updateAdminTargetMeta();
            updateTelegramNotice();
            return;
        }
        if (!adminRunningUsers.length) {
            targetUserId = currentAccountId;
            currentTargetAccount = {
                accountId: currentAccountId,
                fullName: currentAccountFullName,
                email: currentAccountEmail,
                telegramChatId: currentAccountTelegramChatId,
                execStrategy: initialExecStrategyEnabled
            };
            renderAdminRunningUsers([]);
            updateAdminTargetMeta();
            updateTelegramNotice();
            return;
        }
        const bCurrentSelectionValid = targetUserId === currentAccountId || adminRunningUsers.some(function (user) {
            return String(user.accountId || "").trim() === targetUserId;
        });
        if (!bCurrentSelectionValid) {
            targetUserId = currentAccountId;
        }
        renderAdminRunningUsers(adminRunningUsers);
        const objSelectedUser = targetUserId === currentAccountId ? null : adminRunningUsers.find(function (user) {
            return String(user.accountId || "").trim() === targetUserId;
        });
        if (objSelectedUser) {
            currentTargetAccount = {
                accountId: String(objSelectedUser.accountId || "").trim(),
                fullName: String(objSelectedUser.fullName || "").trim(),
                email: String(objSelectedUser.email || "").trim(),
                telegramChatId: String(objSelectedUser.telegramChatId || "").trim(),
                execStrategy: Boolean(objSelectedUser.execStrategy)
            };
        }
        else {
            currentTargetAccount = {
                accountId: currentAccountId,
                fullName: currentAccountFullName,
                email: currentAccountEmail,
                telegramChatId: currentAccountTelegramChatId,
                execStrategy: initialExecStrategyEnabled
            };
        }
        updateAdminTargetMeta();
        updateTelegramNotice();
    }

    async function loadApiProfiles() {
        const objResult = await getJson(withTargetUrl("/api/account/delta-api-profiles"));
        const arrProfiles = Array.isArray(objResult?.data) ? objResult.data : [];
        if (!(ids.apiProfile instanceof HTMLSelectElement)) {
            return;
        }
        ids.apiProfile.innerHTML = "<option value=\"\">Select API profile</option>" + arrProfiles.map(function (profile) {
            return `<option value="${escapeHtml(profile.profileId)}">${escapeHtml(profile.referenceName || profile.apiKey || "API Profile")}</option>`;
        }).join("");
        if (!arrProfiles.length) {
            setStatus(ids.pageStatus, "No Delta API profiles found. Add one in Delta API Settings before using this page.", "warning");
        }
    }

    async function loadProfile() {
        const objResult = await getJson(`${endpointBase}/profile`);
        const objData = objResult?.data || {};
        selectedApiProfileId = String(objData.selectedApiProfileId || "").trim();
        if (objData.targetAccount && typeof objData.targetAccount === "object") {
            currentTargetAccount = {
                accountId: String(objData.targetAccount.accountId || getEffectiveTargetUserId() || currentAccountId).trim(),
                fullName: String(objData.targetAccount.fullName || "").trim(),
                email: String(objData.targetAccount.email || "").trim(),
                telegramChatId: String(objData.targetAccount.telegramChatId || "").trim(),
                execStrategy: Boolean(objData.targetAccount.execStrategy)
            };
            if (isAdminTargetModeActive() && ids.adminTargetUser instanceof HTMLSelectElement && currentTargetAccount.accountId) {
                targetUserId = currentTargetAccount.accountId;
                if (Array.from(ids.adminTargetUser.options).some(function (option) { return option.value === targetUserId; })) {
                    ids.adminTargetUser.value = targetUserId;
                }
            }
            updateAdminTargetMeta();
            updateTelegramNotice();
        }
        if (ids.apiProfile instanceof HTMLSelectElement) {
            ids.apiProfile.value = selectedApiProfileId;
        }
        applyUiState(objData.uiState || {});
        applyConnectionStatus(objData.connectionStatus || {});
        startConfirmationPolling();
    }

    async function loadConnectionStatus() {
        const objResult = await getJson(`${endpointBase}/connection/status`);
        const objData = objResult?.data || {};
        selectedApiProfileId = String(objData.selectedApiProfileId || selectedApiProfileId || "").trim();
        applyConnectionStatus(objData.connectionStatus || {});
    }

    async function loadRuntimeStatus() {
        const objResult = await getJson(`${endpointBase}/runtime`);
        applyRuntimeStatus(objResult?.data || {});
    }

    async function updateRecoveryMetrics(vBrokerage, vTotalPnl) {
        if (!Number.isFinite(vBrokerage) || !Number.isFinite(vTotalPnl)) {
            throw new Error("Enter valid numeric values for Total Brokerage to Recvr and Total PnL.");
        }
        const objResult = await postJson(`${endpointBase}/metrics/update`, {
            totalBrokerageToRecover: vBrokerage,
            totalPnl: vTotalPnl
        });
        renderOpenPositions(objResult?.data);
        return objResult;
    }

    async function saveRecoveryMetricsOverride() {
        const vBrokerage = Number(ids.brok2Rec instanceof HTMLInputElement ? ids.brok2Rec.value : 0);
        const vTotalPnl = Number(ids.yet2Recover instanceof HTMLInputElement ? ids.yet2Recover.value : 0);
        return updateRecoveryMetrics(vBrokerage, vTotalPnl);
    }

    async function recalculateTotalPnlFromHistory() {
        const objResult = await postJson(`${endpointBase}/metrics/recalculate-total-pnl`, {});
        renderOpenPositions(objResult?.data);
        return objResult;
    }

    async function calculateRecommendedStartQty() {
        return postJson(`${endpointBase}/start-qty/calculate`, {});
    }

    async function checkConnection() {
        const profileId = String(ids.apiProfile?.value || "").trim();
        selectedApiProfileId = profileId;
        const objResult = await postJson(`${endpointBase}/connection/check`, { profileId: profileId });
        const objData = objResult?.data || {};
        if (objData.selectedApiProfileId) {
            selectedApiProfileId = String(objData.selectedApiProfileId || "").trim();
        }
        applyConnectionStatus(objData.connectionStatus || {});
        if (objData.summary && typeof objData.summary === "object") {
            applyAccountSummaryData({
                totalBalance: objData.summary.totalBalance,
                blockedMargin: objData.summary.blockedMargin,
                blockedMarginDisplay: objData.summary.blockedMarginDisplay,
                blockedMarginHint: objData.summary.blockedMarginHint,
                availableBalance: objData.summary.availableBalance
            });
        }
        return objResult;
    }

    async function refreshExchangeConnectionSection() {
        const objResult = await checkConnection();
        await Promise.all([
            loadAccountSummary().catch(function () { return undefined; }),
            loadClosedPositions().catch(function () { return undefined; }),
            loadSavedOpenPositions().catch(function () { return undefined; })
        ]);
        return objResult;
    }

    async function toggleAutoTrader() {
        const url = autoTraderEnabled
            ? `${endpointBase}/auto-trader/stop`
            : `${endpointBase}/auto-trader/start`;
        const objResult = await postJson(url, autoTraderEnabled ? {} : { engineMode: isFuturesScalperPage ? "futures" : "options" });
        applyRuntimeStatus(objResult?.data || {});
        return objResult;
    }

    async function placeManualFuture(action, qtyOverride) {
        const vAction = String(action || "").trim().toUpperCase();
        if (vAction !== "BUY" && vAction !== "SELL") {
            throw new Error("Future action must be BUY or SELL.");
        }
        if (manualFutureOrderInFlight) {
            throw new Error("A live futures order is already being processed. Please wait for it to finish.");
        }

        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error("Delta connection is not healthy enough to place a live futures order.");
        }

        const vRawQty = qtyOverride !== undefined && qtyOverride !== null ? qtyOverride : ids.bsFutQty?.value;
        const vQty = Math.max(1, Math.floor(Number(vRawQty || 1)));
        const vOrderType = String(ids.futureOrderType?.value || "market_order").trim() === "limit_order"
            ? "limit_order"
            : "market_order";
        const vLimitPriceRaw = Number(ids.futuresLimitPrice?.value);
        const vLimitPrice = Number.isFinite(vLimitPriceRaw) && vLimitPriceRaw > 0 ? vLimitPriceRaw : null;
        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();

        manualFutureOrderInFlight = true;
        setButtonsEnabled();
        try {
            return await postJson(`${endpointBase}/manual/future`, {
                action: vAction,
                symbol: vSymbol,
                qty: vQty,
                orderType: vOrderType,
                limitPrice: vOrderType === "limit_order" ? vLimitPrice : null
            });
        }
        finally {
            manualFutureOrderInFlight = false;
            setButtonsEnabled();
        }
    }

    async function executeStrategy(rowIndex) {
        const optionRowIndex = normalizeOptionRowIndex(rowIndex);
        const rowNodes = getOptionRowNodes(optionRowIndex);
        if (execStrategyInFlight) {
            throw new Error("Exec Strategy is already running. Please wait for it to finish.");
        }
        if (!canUseExecStrategy()) {
            throw new Error("Not Authorised to Execute, Please Contact Admin");
        }

        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error("Delta connection is not healthy enough to execute the live strategy.");
        }
        // Exec Strategy is a server-side action gated on the Auto Trader being
        // running, so the client mirrors that requirement before calling it.
        if (!isStrangleDemoPage && !autoTraderEnabled) {
            throw new Error("Turn Auto Trader ON before executing the live strategy.");
        }
        if (!isStrangleDemoPage) {
            ensureCoveredExecBalance();
        }

        await saveProfile();

        const vAction = String(rowNodes.action?.value || "").trim().toLowerCase();
        const vLegSide = String(rowNodes.legs?.value || "").trim().toLowerCase();
        const vExpiryMode = String(rowNodes.expiryMode?.value || "5").trim();
        const vExpiryDate = String(rowNodes.expiryDate?.value || "").trim();
        const vBaseQty = Math.max(1, Math.floor(Number(rowNodes.qty?.value || 1)));
        const vTargetDelta = Math.max(0, Number(rowNodes.newD?.value || 0.53));
        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        const vQty = resolveCoveredTradeQty(vAction, vLegSide, vBaseQty, vSymbol);

        if (vAction !== "buy" && vAction !== "sell") {
            throw new Error("Select Buy or Sell in Action before executing the live strategy.");
        }
        if (!vExpiryDate) {
            throw new Error("Select an expiry date before executing the live strategy.");
        }

        execStrategyInFlight = true;
        setButtonsEnabled();
        try {
            return await postJson(`${endpointBase}/strategy/execute`, {
                selectedApiProfileId: String(ids.apiProfile?.value || selectedApiProfileId || "").trim(),
                uiState: getUiState(),
                rowIndex: optionRowIndex,
                action: vAction,
                symbol: vSymbol,
                legSide: vLegSide,
                expiryMode: vExpiryMode,
                expiryDate: vExpiryDate,
                qty: vQty,
                targetDelta: vTargetDelta
            });
        }
        finally {
            execStrategyInFlight = false;
            setButtonsEnabled();
        }
    }

    // Places one Manual Trader row through the same paper execution endpoint
    // the single-row path uses, reusing that path's validation rules.
    async function postCalendarSpreadExecRow(rowIndex) {
        const vOptionRowIndex = normalizeOptionRowIndex(rowIndex);
        const rowNodes = getOptionRowNodes(vOptionRowIndex);
        const vAction = String(rowNodes.action?.value || "").trim().toLowerCase();
        const vLegSide = String(rowNodes.legs?.value || "").trim().toLowerCase();
        const vExpiryMode = String(rowNodes.expiryMode?.value || "5").trim();
        const vExpiryDate = String(rowNodes.expiryDate?.value || "").trim();
        const vBaseQty = Math.max(1, Math.floor(Number(rowNodes.qty?.value || 1)));
        const vTargetDelta = Math.max(0, Number(rowNodes.newD?.value || 0.53));
        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        const vQty = resolveCoveredTradeQty(vAction, vLegSide, vBaseQty, vSymbol);

        if (vAction !== "buy" && vAction !== "sell") {
            throw new Error("Select Buy or Sell in Action before executing the strategy.");
        }
        if (!vExpiryDate) {
            throw new Error("Select an expiry date before executing the strategy.");
        }

        return await postJson(`${endpointBase}/strategy/execute`, {
            selectedApiProfileId: String(ids.apiProfile?.value || selectedApiProfileId || "").trim(),
            uiState: getUiState(),
            rowIndex: vOptionRowIndex,
            action: vAction,
            symbol: vSymbol,
            legSide: vLegSide,
            expiryMode: vExpiryMode,
            expiryDate: vExpiryDate,
            qty: vQty,
            targetDelta: vTargetDelta
        });
    }

    async function postStrangleDemoExecRow(rowIndex, vSymbol, extraFields) {
        const rowNodes = getOptionRowNodes(rowIndex);
        const vAction = String(rowNodes.action?.value || "").trim().toLowerCase();
        const vLegSide = String(rowNodes.legs?.value || "").trim().toLowerCase();
        const vExpiryMode = String(rowNodes.expiryMode?.value || "5").trim();
        const vExpiryDate = String(rowNodes.expiryDate?.value || "").trim();
        const vBaseQty = Math.max(1, Math.floor(Number(rowNodes.qty?.value || 1)));
        const vTargetDelta = Math.max(0, Number(rowNodes.newD?.value || 0.53));
        const vQty = resolveCoveredTradeQty(vAction, vLegSide, vBaseQty, vSymbol);
        const objExtra = extraFields && typeof extraFields === "object" ? extraFields : {};
        return await postJson(`${endpointBase}/strategy/execute`, Object.assign({}, {
            selectedApiProfileId: String(ids.apiProfile?.value || selectedApiProfileId || "").trim(),
            uiState: getUiState(),
            rowIndex: rowIndex,
            action: vAction,
            symbol: vSymbol,
            legSide: vLegSide,
            expiryMode: vExpiryMode,
            expiryDate: vExpiryDate,
            qty: vQty,
            targetDelta: vTargetDelta
        }, objExtra));
    }

    // Exec Strategy runs every supported Manual Trader row so both Row 1 and
    // Row 2 are placed from their own settings. Rows are independent: a row that
    // is not configured (or fails) is reported without blocking the others.
    async function executeCalendarSpreadStrategy() {
        if (execStrategyInFlight) {
            throw new Error("Exec Strategy is already running. Please wait for it to finish.");
        }
        if (!canUseExecStrategy()) {
            throw new Error("Not Authorised to Execute, Please Contact Admin");
        }

        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error("Delta connection is not healthy enough to execute the strategy.");
        }
        if (!autoTraderEnabled) {
            throw new Error("Turn Auto Trader ON before executing the strategy.");
        }

        await saveProfile();

        const arrRowErrors = [];
        const arrPlacedRows = [];
        let vPlacedOrders = 0;
        let lastTrackedPayload = null;

        execStrategyInFlight = true;
        setButtonsEnabled();
        try {
            for (const rowIndex of getSupportedOptionRowIndexes()) {
                const rowNodes = getOptionRowNodes(rowIndex);
                const vAction = String(rowNodes.action?.value || "").trim().toLowerCase();
                if (vAction !== "buy" && vAction !== "sell") {
                    continue;
                }
                if (!String(rowNodes.expiryDate?.value || "").trim()) {
                    arrRowErrors.push(`Row ${rowIndex}: select an expiry date before executing the strategy.`);
                    continue;
                }
                try {
                    const objResult = await postCalendarSpreadExecRow(rowIndex);
                    const arrOrders = Array.isArray(objResult?.data?.orders) ? objResult.data.orders : [];
                    vPlacedOrders += arrOrders.length;
                    if (objResult?.data?.trackedOpenPositions) {
                        lastTrackedPayload = objResult.data.trackedOpenPositions;
                    }
                    arrPlacedRows.push(rowIndex);
                }
                catch (error) {
                    arrRowErrors.push(`Row ${rowIndex}: ${error instanceof Error ? error.message : "unable to execute the strategy."}`);
                }
            }
            if (!arrPlacedRows.length && !arrRowErrors.length) {
                throw new Error("Select Buy or Sell in Action for at least one row before executing the strategy.");
            }
            if (lastTrackedPayload) {
                renderOpenPositions(lastTrackedPayload);
            }
            return {
                placedOrders: vPlacedOrders,
                placedRows: arrPlacedRows,
                errors: arrRowErrors,
                trackedOpenPositions: lastTrackedPayload
            };
        }
        finally {
            execStrategyInFlight = false;
            setButtonsEnabled();
        }
    }

    async function executeStrangleDemoStrategy() {
        if (execStrategyInFlight) {
            throw new Error("Exec Strategy is already running. Please wait for it to finish.");
        }
        if (!canUseExecStrategy()) {
            throw new Error("Not Authorised to Execute, Please Contact Admin");
        }

        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error("Delta connection is not healthy enough to execute the paper strategy.");
        }
        if (!autoTraderEnabled) {
            throw new Error("Turn Auto Trader ON before executing the paper strategy.");
        }

        await saveProfile();

        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        const arrRowErrors = [];
        const arrPlacedRows = [];
        let vPlacedOrders = 0;
        let lastTrackedPayload = null;
        let requestedStrikes = null;

        execStrategyInFlight = true;
        setButtonsEnabled();
        try {
            for (const rowIndex of getSupportedOptionRowIndexes()) {
                const rowNodes = getOptionRowNodes(rowIndex);
                const vAction = String(rowNodes.action?.value || "").trim().toLowerCase();
                if (vAction !== "buy" && vAction !== "sell") {
                    continue;
                }
                if (!String(rowNodes.expiryDate?.value || "").trim()) {
                    arrRowErrors.push(`Row ${rowIndex}: select an expiry date before executing the paper strategy.`);
                    continue;
                }
                try {
                    // Row 1 paper contracts are picked from the CoinSwitch option
                    // chain and Row 2 from the Delta Exchange option chain. The
                    // server routes the contract lookup by rowIndex. When Row 1
                    // (CoinSwitch) was placed first, Row 2 (Delta) reuses the same
                    // strike via requestedStrikes, on the row's own "Select Expiry".
                    const objExtra = requestedStrikes ? { requestedStrikes: requestedStrikes } : {};
                    const objResult = await postStrangleDemoExecRow(rowIndex, vSymbol, objExtra);
                    const arrOrders = Array.isArray(objResult?.data?.orders) ? objResult.data.orders : [];
                    vPlacedOrders += arrOrders.length;
                    if (objResult?.data?.trackedOpenPositions) {
                        lastTrackedPayload = objResult.data.trackedOpenPositions;
                    }
                    arrPlacedRows.push(rowIndex);
                    if (!requestedStrikes && rowIndex === 1) {
                        const arrContracts = Array.isArray(objResult?.data?.contracts) ? objResult.data.contracts : [];
                        const arrStrikes = arrContracts
                            .map(function (objContract) {
                                const vSide = String(objContract?.optionSide || "").trim().toUpperCase() === "PE" ? "pe" : "ce";
                                const vStrike = Number(objContract?.strike);
                                // Row 2 (Delta) offset: CE = CS strike - 500, PE = CS strike + 500
                                const vOffset = vSide === "pe" ? 500 : -500;
                                return {
                                    side: vSide,
                                    strike: Number.isFinite(vStrike) && vStrike > 0 ? vStrike + vOffset : vStrike
                                };
                            })
                            .filter(function (objStrike) {
                                return Number.isFinite(objStrike.strike) && objStrike.strike > 0;
                            });
                        if (arrStrikes.length) {
                            requestedStrikes = arrStrikes;
                        }
                    }
                }
                catch (error) {
                    arrRowErrors.push(`Row ${rowIndex}: ${error instanceof Error ? error.message : "unable to execute the paper strategy."}`);
                }
            }
            if (!arrPlacedRows.length && !arrRowErrors.length) {
                throw new Error("Select Buy or Sell in Action for at least one row before executing the paper strategy.");
            }
            if (lastTrackedPayload) {
                renderOpenPositions(lastTrackedPayload);
            }
            return {
                placedOrders: vPlacedOrders,
                placedRows: arrPlacedRows,
                errors: arrRowErrors,
                trackedOpenPositions: lastTrackedPayload,
                matchedStrike: Boolean(requestedStrikes)
            };
        }
        finally {
            execStrategyInFlight = false;
            setButtonsEnabled();
        }
    }

    async function placeManualOption(action, legSide, rowIndex, openedReason) {
        const optionRowIndex = normalizeOptionRowIndex(rowIndex);
        const rowNodes = getOptionRowNodes(optionRowIndex);
        const vAction = String(action || "").trim().toLowerCase();
        const vLegSide = String(legSide || "").trim().toLowerCase();
        if ((vAction !== "buy" && vAction !== "sell") || (vLegSide !== "ce" && vLegSide !== "pe")) {
            throw new Error("Option action and leg must be valid before placing a live option order.");
        }
        if (manualOptionOrderInFlight) {
            throw new Error("A live option order is already being processed. Please wait for it to finish.");
        }

        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error("Delta connection is not healthy enough to place a live option order.");
        }
        if (!isStrangleDemoPage && isPaperDemoVariant && !autoTraderEnabled) {
            throw new Error("Turn Auto Trader ON before placing paper option orders.");
        }

        await saveProfile();

        const vExpiryMode = String(rowNodes.expiryMode?.value || "5").trim();
        const vExpiryDate = String(rowNodes.expiryDate?.value || "").trim();
        const vBaseQty = Math.max(1, Math.floor(Number(rowNodes.qty?.value || 1)));
        const vTargetDelta = Math.max(0, Number(rowNodes.newD?.value || 0.53));
        const vSymbol = String(ids.symbol?.value || "BTC").trim().toUpperCase();
        const vQty = resolveCoveredTradeQty(vAction, vLegSide, vBaseQty, vSymbol);

        if (!vExpiryDate) {
            throw new Error("Select an expiry date before placing a live option order.");
        }
        if (!(vTargetDelta > 0)) {
            throw new Error("Enter a valid New D before placing a live option order.");
        }

        manualOptionOrderInFlight = true;
        setButtonsEnabled();
        try {
            return await postJson(`${endpointBase}/manual/option`, {
                rowIndex: optionRowIndex,
                action: vAction,
                symbol: vSymbol,
                legSide: vLegSide,
                expiryMode: vExpiryMode,
                expiryDate: vExpiryDate,
                qty: vQty,
                targetDelta: vTargetDelta,
                openedReason: String(openedReason || "").trim() || "manual_option_open"
            });
        }
        finally {
            manualOptionOrderInFlight = false;
            setButtonsEnabled();
        }
    }

    async function loadAccountSummary() {
        if (!canUseLiveActions()) {
            clearAccountSummary();
            return;
        }
        const query = new URLSearchParams();
        query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
        const objResult = await getJson(`${endpointBase}/account-summary?${query.toString()}`);
        applyAccountSummaryData(objResult?.data || {});
    }


    async function loadOptionsDemoIndicator() {
        if (!isDemoVariant) {
            return;
        }
        const query = new URLSearchParams();
        query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
        const objResult = await getJson(`${endpointBase}/indicator?${query.toString()}`);
        renderOptionsDemoIndicator(objResult?.data || null);
    }

    function getLtpBlinkClass(positionId, markPrice) {
        const currentLtp = Number(markPrice);
        if (!positionId || !Number.isFinite(currentLtp)) {
            return "";
        }
        const previousLtp = previousOpenPositionLtps.get(positionId);
        if (!Number.isFinite(previousLtp)) {
            return "";
        }
        if (currentLtp > previousLtp) {
            return "rolling-demo-ltp-up";
        }
        if (currentLtp < previousLtp) {
            return "rolling-demo-ltp-down";
        }
        return "";
    }

    function renderGreekCell(contractValue, totalValue, digits) {
        return `
            <div class="rolling-demo-greek-value current">${escapeHtml(fmt(contractValue, digits))}</div>
            <div class="rolling-demo-greek-value reference">${escapeHtml(fmt(totalValue, digits))}</div>
        `;
    }

    function renderPositionSide(side) {
        const normalizedSide = String(side || "-").trim().toUpperCase();
        if (!isCoveredMode || (normalizedSide !== "BUY" && normalizedSide !== "SELL")) {
            return escapeHtml(normalizedSide);
        }
        const sideClass = normalizedSide.toLowerCase();
        const directionArrow = normalizedSide === "BUY" ? "\u2191" : "\u2193";
        return `<span class="rolling-covered-side-badge ${sideClass}"><span aria-hidden="true">${directionArrow}</span>${normalizedSide}</span>`;
    }

    function renderPnlValue(value, isTotal) {
        if (value === null || value === undefined || !Number.isFinite(Number(value))) {
            return "-";
        }
        const pnl = Number(value);
        if (!isCoveredMode) {
            return escapeHtml(fmt(pnl, 2));
        }
        const toneClass = pnl > 0 ? "positive" : (pnl < 0 ? "negative" : "neutral");
        const displayValue = `${pnl > 0 ? "+" : ""}${fmt(pnl, 2)}`;
        return `<span class="rolling-covered-pnl-value ${toneClass}${isTotal ? " total" : ""}">${escapeHtml(displayValue)}</span>`;
    }

    function getCoveredContractLegSide(contractName) {
        const symbol = String(contractName || "").trim().toUpperCase();
        if (symbol.startsWith("P-") || symbol.includes("-P-") || symbol.endsWith("-P") || symbol.includes("PUT")) {
            return "PE";
        }
        if (symbol.startsWith("C-") || symbol.includes("-C-") || symbol.endsWith("-C") || symbol.includes("CALL")) {
            return "CE";
        }
        return "";
    }

    function findLatestCoveredSellLeg(rows, legSide) {
        return (Array.isArray(rows) ? rows : [])
            .filter(function (row) {
                return String(row?.side || "").trim().toUpperCase() === "SELL"
                    && getCoveredContractLegSide(row?.contractName) === legSide;
            })
            .sort(function (left, right) {
                return new Date(String(right?.openedAt || right?.updatedAt || "")).getTime()
                    - new Date(String(left?.openedAt || left?.updatedAt || "")).getTime();
            })[0] || null;
    }

    function getCoveredTradeIncrementLots() {
        // Removed block: increment is always off on option-hedged-futures.
        return {
            enabled: false,
            incrementLots: 0
        };
    }

    function isTrackedCoveredTradeForSymbol(row, symbol) {
        const normalizedSymbol = String(symbol || "").trim().toUpperCase();
        const contractName = String(row?.contractName || "").trim().toUpperCase();
        if (!normalizedSymbol || !contractName) {
            return false;
        }
        return contractName.includes(`-${normalizedSymbol}-`)
            || contractName.startsWith(`${normalizedSymbol}-`)
            || contractName.includes(normalizedSymbol);
    }

    function isIncrementEligibleCoveredTrade(row) {
        const metadata = row && typeof row.metadata === "object" ? row.metadata : {};
        const openedReason = String(metadata.openedReason || "").trim().toLowerCase();
        return !openedReason.includes("reentry");
    }

    function countActiveCoveredTradesByLeg(symbol, legSide, action) {
        const normalizedLegSide = String(legSide || "").trim().toUpperCase() === "PE" ? "PE" : "CE";
        const normalizedAction = String(action || "").trim().toUpperCase() === "BUY" ? "BUY" : "SELL";
        return (Array.isArray(displayedPositions) ? displayedPositions : []).filter(function (row) {
            return isIncrementEligibleCoveredTrade(row)
                && isTrackedCoveredTradeForSymbol(row, symbol)
                && String(row?.side || "").trim().toUpperCase() === normalizedAction
                && getCoveredContractLegSide(row?.contractName) === normalizedLegSide;
        }).length;
    }

    function countActiveCoveredTradesForSymbol(symbol, action) {
        const normalizedAction = String(action || "").trim().toUpperCase() === "BUY" ? "BUY" : "SELL";
        return (Array.isArray(displayedPositions) ? displayedPositions : []).filter(function (row) {
            return isIncrementEligibleCoveredTrade(row)
                && isTrackedCoveredTradeForSymbol(row, symbol)
                && String(row?.side || "").trim().toUpperCase() === normalizedAction;
        }).length;
    }

    function resolveCoveredTradeQty(action, legSide, rowQty, symbol) {
        // Removed block: use the row qty exactly as entered.
        return Math.max(1, Math.floor(Number(rowQty || 1)));
    }

    function renderCoveredHedgeGateSummary(rows) {
        if (!isCoveredMode || !ids.hedgeGateSummary) {
            return;
        }
        if (isStrangleLikePage) {
            const bEnabled = ids.strangleDeltaDiffReplaceEnabled instanceof HTMLInputElement
                && ids.strangleDeltaDiffReplaceEnabled.checked;
            const vThresholdPctRaw = Number(ids.strangleDeltaDiffReplacePct instanceof HTMLInputElement
                ? ids.strangleDeltaDiffReplacePct.value
                : 50);
            const vThresholdPct = Number.isFinite(vThresholdPctRaw)
                ? Math.min(100, Math.max(0, vThresholdPctRaw))
                : 50;
            if (!bEnabled) {
                ids.hedgeGateSummary.innerHTML = '<span class="rolling-covered-hedge-chip off">Replace Off</span>';
                return;
            }
            const sellRows = Array.isArray(rows) ? rows.filter(function (row) {
                const legSide = getCoveredContractLegSide(String(row?.contractName || "").trim());
                return String(row?.side || "").trim().toUpperCase() === "SELL"
                    && (legSide === "CE" || legSide === "PE");
            }) : [];
            const liveDeltas = sellRows.map(function (row) {
                const greeks = row?.greeks || {};
                const rawDelta = Number(greeks.deltaPerContract);
                return Math.abs(rawDelta);
            }).filter(function (value) {
                return Number.isFinite(value) && value > 0;
            }).sort(function (left, right) {
                return left - right;
            });
            let currentPctText = "\u2014";
            if (liveDeltas.length >= 2) {
                const weakerDelta = liveDeltas[0];
                const strongerDelta = liveDeltas[liveDeltas.length - 1];
                const totalLiveDelta = weakerDelta + strongerDelta;
                if (totalLiveDelta > 0) {
                    currentPctText = fmt(((strongerDelta - weakerDelta) / totalLiveDelta) * 100, 0);
                }
            }
            ids.hedgeGateSummary.innerHTML = `<span class="rolling-covered-hedge-chip gate">Replace at ${escapeHtml(fmt(vThresholdPct, 0))}% Current at ${escapeHtml(currentPctText)}%</span>`;
            return;
        }
        // Removed increment block: always show off on option-hedged-futures.
        ids.hedgeGateSummary.innerHTML = '<span class="rolling-covered-hedge-chip off">Increment Off</span>';
    }

    function resolveSecondaryGreekValue(displayValue, fallbackValue) {
        const vDisplayValue = Number(displayValue);
        const vFallbackValue = Number(fallbackValue);
        if (Number.isFinite(vDisplayValue) && (vDisplayValue !== 0 || !Number.isFinite(vFallbackValue) || vFallbackValue === 0)) {
            return vDisplayValue;
        }
        return vFallbackValue;
    }

    function scheduleRefreshAfterNewOpenPosition() {
        if (!isCoveredLivePageMode()) {
            return;
        }
        if (openPositionSideEffectsRefreshTimer) {
            window.clearTimeout(openPositionSideEffectsRefreshTimer);
        }
        openPositionSideEffectsRefreshTimer = window.setTimeout(function () {
            openPositionSideEffectsRefreshTimer = null;
            void Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; })
            ]);
        }, 250);
    }

    function isCalendarSpreadFutureRow(row) {
        const vName = String(row?.contractName || "").trim().toUpperCase();
        if (!vName) {
            return false;
        }
        // Options contracts carry -C- / -P- / CALL / PUT markers; futures don't.
        if (vName.includes("-C-") || vName.includes("-P-")) {
            return false;
        }
        if (vName.startsWith("C-") || vName.startsWith("P-")) {
            return false;
        }
        if (vName.endsWith("-C") || vName.endsWith("-P")) {
            return false;
        }
        if (vName.includes("CALL") || vName.includes("PUT")) {
            return false;
        }
        return true;
    }

    // Futures qty recovery: compare the previous tracked futures snapshot with
    // the current one. Rows that disappeared are treated as closed. A close with
    // negative last-known PNL accumulates Loss 2 Recover and grows Next Qty
    // (Step adds Fut Start Qty, Martingale doubles). A non-negative close resets
    // Loss 2 Recover to 0 and Next Qty back to Fut Start Qty.
    // Server is authoritative for futures qty recovery: adopt persisted Loss 2 Recover /
    // Next Qty from each open-positions payload (the engine persists on every futures
    // close, browser open or not). Local snapshot diffing only re-baselines the row list,
    // it never computes recovery itself, so server + client can never double-count.
    function syncFuturesQtyRecoveryFromPayload(payload) {
        var objRec = payload && payload.futQtyRecovery ? payload.futQtyRecovery : null;
        if (objRec) {
            if (ids.futQtyMultiType && objRec.multiType) { ids.futQtyMultiType.value = String(objRec.multiType) === "martingale" ? "martingale" : "step"; }
            if (ids.futQty && objRec.startQty) { ids.futQty.value = String(objRec.startQty); }
            if (ids.futLoss2Recover && objRec.loss2Recover !== undefined) { ids.futLoss2Recover.value = String(objRec.loss2Recover); }
            if (ids.futNextQty && objRec.nextQty) { ids.futNextQty.value = String(objRec.nextQty); }
        }
        var arrRows = Array.isArray(payload && payload.positions) ? payload.positions : [];
        previousFuturesRows = arrRows.filter(isCalendarSpreadFutureRow).slice();
    }


    function formatFuturesDateTime(value) {
        return formatDateTimeDisplay(value);
    }

    function renderCalendarSpreadFuturesPositions(arrRows) {
        if (!ids.futuresPositionsBody) {
            return;
        }
        const arrFutures = (Array.isArray(arrRows) ? arrRows : []).filter(isCalendarSpreadFutureRow)
            .slice().sort(function (left, right) {
                return new Date(String(right?.openedAt || right?.updatedAt || "")).getTime()
                    - new Date(String(left?.openedAt || left?.updatedAt || "")).getTime();
            });
        if (!arrFutures.length) {
            ids.futuresPositionsBody.innerHTML = `<tr><td colspan="11" class="rolling-demo-empty">No Option Hedged Futures futures positions are currently shown.</td></tr>`;
            return;
        }
        const vFuturesTotalCharges = arrFutures.reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const bFuturesHasPnl = arrFutures.some(function (row) {
            return Number.isFinite(Number(row?.pnl));
        });
        const vFuturesTotalPnl = bFuturesHasPnl ? arrFutures.reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0) : null;
        ids.futuresPositionsBody.innerHTML = arrFutures.map(function (row) {
            const side = String(row.side || "-").trim().toUpperCase();
            const contractName = String(row.contractName || "-");
            const importId = String(row.importId || contractName || "");
            const mark = row.markPrice !== undefined && row.markPrice !== null && row.markPrice !== ""
                ? row.markPrice
                : row.ltpPrice;
            // Option Hedged Futures hedge: "Cls" = the linked SELL option's ACTIVE close trigger.
            // Fresh hedges close on pullback (Sell x (1 + Hedge Exit % / 100));
            // inherited hedges with an outstanding loss reference close ONLY via
            // loss-recovery (option live PnL >= recovery% x |lossRef|).
            // Non-hedge futures show "-".
            const clsCellHtml = (function () {
                const objHMeta = row?.metadata && typeof row.metadata === "object" ? row.metadata : {};
                if (String(objHMeta.openedReason || "").trim() !== "calendar_hedge"
                    || !objHMeta.hedgeImportId) {
                    return "-";
                }
                const arrOptionSource = Array.isArray(lastOpenPositionsPayload?.positions)
                    ? lastOpenPositionsPayload.positions
                    : (Array.isArray(arrRows) ? arrRows : []);
                const objOption = arrOptionSource.find(function (candidate) {
                    return String(candidate?.importId || "").trim() === String(objHMeta.hedgeImportId || "").trim();
                }) || null;
                if (!objOption || String(objOption.side || "").trim().toUpperCase() !== "SELL") {
                    return "-";
                }
                const objOptMeta = objOption?.metadata && typeof objOption.metadata === "object" ? objOption.metadata : {};
                const vLossRef = Number(objOptMeta.hedgeLossRefPnl || 0);
                if (Number.isFinite(vLossRef) && vLossRef < 0) {
                    const vRecPctRaw = Number(ids.hedgeLossRecoveryPct instanceof HTMLInputElement ? ids.hedgeLossRecoveryPct.value : 50);
                    const vRecPct = Number.isFinite(vRecPctRaw) ? Math.max(1, Math.floor(vRecPctRaw)) : 50;
                    const vTarget = Math.abs(vLossRef) * (vRecPct / 100);
                    const vTip = `Hedge closes when ${escapeHtml(String(objOption.contractName || "-"))} PnL >= +${fmt(vTarget, 2)} (recovers ${vRecPct}% of ${fmt(vLossRef, 2)})`;
                    return `<span title="${escapeHtml(vTip)}"><div>+${escapeHtml(fmt(vTarget, 2))} PnL</div></span>`;
                }
                const vOptEntry = Number(objOption.entryPrice || 0);
                if (!(vOptEntry > 0)) {
                    return "-";
                }
                const vExitPctRaw = Number(ids.hedgeExitPct instanceof HTMLInputElement ? ids.hedgeExitPct.value : 15);
                const vExitPct = Number.isFinite(vExitPctRaw) ? Math.max(1, Math.min(100, Math.floor(vExitPctRaw))) : 15;
                const vCls = vOptEntry * (1 + vExitPct / 100);
                const vTip = `Hedge closes when ${escapeHtml(String(objOption.contractName || "-"))} LTP <= ${fmt(vCls, 2)} (sell ${fmt(vOptEntry, 2)} + ${vExitPct}%)`;
                return `<span title="${escapeHtml(vTip)}"><div>${escapeHtml(fmt(vCls, 2))}</div></span>`;
            })();
            return `<tr>
                <td>${escapeHtml(contractName)}</td>
                <td>${renderPositionSide(side)}</td>
                <td>${escapeHtml(fmt(row.qty, 0))}</td>
                <td>${escapeHtml(fmt(row.entryPrice, 2))}</td>
                <td>${escapeHtml(fmt(mark, 2))}</td>
                <td>${clsCellHtml}</td>
                <td>${escapeHtml(fmt(row.charges, 4))}</td>
                <td>${renderPnlValue(row.pnl, false)}</td>
                <td>${escapeHtml(formatFuturesDateTime(row.openedAt))}</td>
                <td>${escapeHtml(formatFuturesDateTime(row.updatedAt))}</td>
                <td>
                    <div class="rolling-demo-table-actions">
                        <button class="rolling-demo-icon-btn primary rolling-live-edit-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="Edit the quantity of this futures position" aria-label="Edit the quantity of this futures position">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                        </button>
                        <button class="rolling-demo-icon-btn danger rolling-live-close-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="Close this futures position" aria-label="Close this futures position">
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join("") + `<tr class="rolling-demo-total-row">
            <td colspan="6">Total</td>
            <td class="rolling-demo-total-value">${escapeHtml(fmt(vFuturesTotalCharges, 4))}</td>
            <td class="rolling-demo-total-value">${renderPnlValue(vFuturesTotalPnl, true)}</td>
            <td colspan="3">-</td>
        </tr>`;
    }


    function renderOpenPositions(payload) {
        const objPayload = extractOpenPositionsPayload(payload);
        lastOpenPositionsPayload = objPayload;
        const arrAllRows = Array.isArray(objPayload.positions)
            ? objPayload.positions.slice().sort(function (left, right) {
                return new Date(String(right?.openedAt || right?.updatedAt || "")).getTime()
                    - new Date(String(left?.openedAt || left?.updatedAt || "")).getTime();
            })
            : [];
        // Option Hedged Futures page: main table shows options only. The futures
        // table is fed exclusively by loadLiveFuturesPositions() (live Delta
        // positions for the selected portfolio), so tracked futures rows from
        // this payload must not overwrite it.
        const arrRows = arrAllRows.filter(function (row) { return !isCalendarSpreadFutureRow(row); });
        syncFuturesQtyRecoveryFromPayload(objPayload);
        // Compute options-only totals (futures are rendered separately with their own totals).
        const objTotals = buildFallbackOpenPositionSourceTotals(arrRows);
        const vPreviousOpenCount = previousOpenPositionCount;
        const bFirstOpenTransition = isCoveredMode && vPreviousOpenCount === 0 && arrRows.length > 0;
        const bSessionResetTransition = isCoveredMode && vPreviousOpenCount > 0 && arrRows.length === 0;
        const bNewOpenPositionAdded = isCoveredLivePageMode() && arrRows.length > vPreviousOpenCount;
        previousOpenPositionCount = arrRows.length;
        displayedPositions = arrRows;
        if (bNewOpenPositionAdded) {
            scheduleRefreshAfterNewOpenPosition();
        }
        renderCoveredHedgeGateSummary(arrRows);
        lastNeutralStatus = objPayload.neutralStatus || null;
        applyRecoveryMetrics(objPayload.recoveryMetrics || null);
        const vPayloadClosedFromDate = String(objPayload.closedFromDate || "").trim();
        if (isCoveredMode && ids.closedFromDate instanceof HTMLInputElement) {
            if (bFirstOpenTransition && vPayloadClosedFromDate && !String(ids.closedFromDate.value || "").trim()) {
                ids.closedFromDate.value = vPayloadClosedFromDate;
            }
            else if (bSessionResetTransition && !vPayloadClosedFromDate) {
                ids.closedFromDate.value = "";
                renderClosedPositions([]);
            }
        }
        updateNeutralBadges(lastNeutralStatus);
        syncLocalProfitClosePendingFromOpenPositions();
        restartProfitCloseCountdown();
        if (isStrangleDemoPage) {
            renderStrangleDemoOpenPositionSections(objPayload, arrRows);
            if (ids.openCount) {
                ids.openCount.textContent = String(arrRows.length);
            }
            setButtonsEnabled();
            renderNetPnlValue();
            return;
        }
        if (!ids.openPositionsBody) {
            return;
        }
        if (!arrRows.length) {
            previousOpenPositionLtps = new Map();
            const openPositionsColumnCount = isCoveredMode ? 13 : 14;
            ids.openPositionsBody.innerHTML = `<tr><td colspan="${openPositionsColumnCount}" class="rolling-demo-empty">${escapeHtml(openPositionsEmptyText)}</td></tr>`;
            if (ids.openCount) {
                ids.openCount.textContent = "0";
            }
            if (ids.openPageInfo) {
                ids.openPageInfo.textContent = "Page 0 of 0";
            }
            if (ids.openPageNumbers) {
                ids.openPageNumbers.innerHTML = "";
            }
            setButtonsEnabled();
            renderNetPnlValue();
            return;
        }
        const totalPages = Math.max(1, Math.ceil(arrRows.length / openPositionsPageSize));
        openPositionsPage = Math.min(openPositionsPage, totalPages);
        openPositionsPage = Math.max(openPositionsPage, 1);
        const startIndex = (openPositionsPage - 1) * openPositionsPageSize;
        const pageRows = arrRows.slice(startIndex, startIndex + openPositionsPageSize);
        const nextLtps = new Map();
        const openRowsHtml = pageRows.map(function (row) {
            return buildOpenPositionRowHtml(row, nextLtps);
        }).join("");
        ids.openPositionsBody.innerHTML = `${openRowsHtml}${buildOpenPositionTotalsRowHtml(objTotals)}`;
        previousOpenPositionLtps = nextLtps;
        if (ids.openCount) {
            ids.openCount.textContent = String(arrRows.length);
        }
        if (ids.openPageInfo) {
            ids.openPageInfo.textContent = `Page ${openPositionsPage} of ${totalPages} | ${arrRows.length} records`;
        }
        if (ids.openPageNumbers) {
            const pageNumbers = [];
            for (let page = 1; page <= totalPages; page += 1) {
                pageNumbers.push(`<button class="rolling-demo-icon-btn ${page === openPositionsPage ? "primary" : "warn"} rolling-live-open-page-btn" type="button" data-page="${page}">${page}</button>`);
            }
            ids.openPageNumbers.innerHTML = pageNumbers.join("");
        }
        setButtonsEnabled();
        renderNetPnlValue();
    }

    function buildOpenPositionRowHtml(row, nextLtps) {
            const side = String(row.side || "-").trim().toUpperCase();
            const contractName = String(row.contractName || "-");
            const lotSize = contractName.includes("ETH") ? 0.01 : 0.001;
            const importId = String(row.importId || contractName || "");
            const isInactive = isDisplayedPositionInactive(row);
            const inactiveReason = String((row?.metadata && row.metadata.inactiveReason) || "").trim().toUpperCase();
            const inactiveAt = String((row?.metadata && row.metadata.inactiveAt) || "").trim();
            const currentLtp = Number(row.ltpPrice);
            if (importId && Number.isFinite(currentLtp)) {
                nextLtps.set(importId, currentLtp);
            }
            const ltpBlinkClass = isInactive ? "" : getLtpBlinkClass(importId, currentLtp);
            const greeks = row.greeks || {};
            // Option Hedged Futures: show SL / TP trigger premium prices computed from
            // entry price and % SL / % TP (SELL: SL above / TP below entry;
            // BUY: SL below / TP above entry).
            const slTpCellHtml = (function () {
                const vSide = String(side || "").trim().toUpperCase();
                if (vSide !== "SELL" && vSide !== "BUY") {
                    return "-";
                }
                const vEntryPrice = Number(row.entryPrice || 0);
                if (!(vEntryPrice > 0)) {
                    return "-";
                }
                const objMeta = row?.metadata && typeof row.metadata === "object" ? row.metadata : {};
                const vTpRaw = Number(objMeta.takeProfitDelta);
                const vSlRaw = Number(objMeta.stopLossDelta);
                const vTpPct = Number.isFinite(vTpRaw) && vTpRaw >= 1 && vTpRaw <= 100 ? Math.round(vTpRaw) : null;
                const vSlPct = Number.isFinite(vSlRaw) && vSlRaw >= 1 && vSlRaw <= 100 ? Math.round(vSlRaw) : null;
                const vTpPrice = vTpPct !== null
                    ? (vSide === "BUY" ? vEntryPrice * (1 + vTpPct / 100) : vEntryPrice * (1 - vTpPct / 100))
                    : null;
                const vSlPrice = vSlPct !== null
                    ? (vSide === "BUY" ? vEntryPrice * (1 - vSlPct / 100) : vEntryPrice * (1 + vSlPct / 100))
                    : null;
                if (vTpPrice === null && vSlPrice === null) {
                    return "-";
                }
                const vSlText = vSlPrice !== null ? escapeHtml(fmt(vSlPrice, 2)) : "-";
                const vTpText = vTpPrice !== null ? escapeHtml(fmt(vTpPrice, 2)) : "-";
                const vSlDir = vSide === "BUY" ? "below" : "above";
                const vTpDir = vSide === "BUY" ? "above" : "below";
                const vTitle = `SL triggers at ${vSlPct !== null ? vSlPct + "% " + vSlDir : "-"} entry (${vSlText}); TP triggers at ${vTpPct !== null ? vTpPct + "% " + vTpDir : "-"} entry (${vTpText})`;
                return `<span title="${escapeHtml(vTitle)}"><div>${vSlText}</div><div>${vTpText}</div></span>`;
            })();
            // Option Hedged Futures hedge column:
            // - hedge linked  -> open hedge values (side/qty/contract, mark/entry);
            // - no hedge yet  -> entry trigger LTP at which the hedge WILL open
            //   (SELL: entry x (1 + Hedge Entry % / 100)); (BUY: entry x (1 - Hedge Entry % / 100))
            const hedgeCellHtml = (function () {
                const objMeta = row?.metadata && typeof row.metadata === "object" ? row.metadata : {};
                const vHedgeContract = String(objMeta.hedgeContractName || "").trim();
                if (!vHedgeContract && !objMeta.hedgeImportId) {
                    const vRowSide = String(side || "").trim().toUpperCase();
                    const vRowEntry = Number(row.entryPrice || 0);
                    if (!(vRowEntry > 0) || (vRowSide !== "SELL" && vRowSide !== "BUY")) {
                        return "-";
                    }
                    const vEntryPctRaw = Number(ids.hedgeEntryPct instanceof HTMLInputElement ? ids.hedgeEntryPct.value : 20);
                    const vEntryPct = Number.isFinite(vEntryPctRaw) ? Math.max(1, Math.min(100, Math.floor(vEntryPctRaw))) : 20;
                    const bIsSell = vRowSide === "SELL";
                    const vTrigger = bIsSell
                        ? vRowEntry * (1 + vEntryPct / 100)
                        : vRowEntry * (1 - vEntryPct / 100);
                    const vTriggerDir = bIsSell ? ">=" : "<=";
                    const vPctDir = bIsSell ? "+" : "-";
                    const vTip = `Hedge opens when LTP ${vTriggerDir} ${fmt(vTrigger, 2)} (entry ${fmt(vRowEntry, 2)} ${vPctDir} ${vEntryPct}%)`;
                    return `<span title="${escapeHtml(vTip)}"><div>${escapeHtml(fmt(vTrigger, 2))}</div></span>`;
                }
                const arrHedgeSource = Array.isArray(lastOpenPositionsPayload?.positions)
                    ? lastOpenPositionsPayload.positions
                    : (Array.isArray(displayedPositions) ? displayedPositions : []);
                const objHedge = arrHedgeSource.find(function (candidate) {
                    return String(candidate?.importId || "").trim() === String(objMeta.hedgeImportId || "").trim()
                        || (!objMeta.hedgeImportId && String(candidate?.contractName || "").trim().toUpperCase() === vHedgeContract.toUpperCase());
                }) || null;
                if (objHedge) {
                    const vHedgeSide = String(objHedge.side || "").trim().toUpperCase();
                    const vHedgeQty = Math.max(0, Math.floor(Number(objHedge.qty || 0)));
                    const vHedgeMark = Number(objHedge.markPrice || objHedge.ltpPrice || objHedge.entryPrice || 0);
                    const vHedgeEntry = Number(objHedge.entryPrice || 0);
                    let vTip = `Hedge open for ${contractName}: ${vHedgeSide} ${vHedgeQty} lot(s) ${String(objHedge.contractName || "-")}`;
                    if (vHedgeMark > 0) {
                        vTip += ` | Mk ${fmt(vHedgeMark, 2)}`;
                    }
                    if (vHedgeEntry > 0) {
                        vTip += ` | En ${fmt(vHedgeEntry, 2)}`;
                    }
                    const vLossRefPnl = Number(objMeta.hedgeLossRefPnl);
                    if (Number.isFinite(vLossRefPnl) && vLossRefPnl < 0) {
                        const vRecPctRaw = Number(ids.hedgeLossRecoveryPct instanceof HTMLInputElement ? ids.hedgeLossRecoveryPct.value : 50);
                        const vRecPct = Number.isFinite(vRecPctRaw) ? Math.max(1, Math.floor(vRecPctRaw)) : 50;
                        const vTarget = Math.abs(vLossRefPnl) * (vRecPct / 100);
                        vTip += ` | loss ref ${fmt(vLossRefPnl, 2)} closes at +${fmt(vTarget, 2)} (${vRecPct}%)`;
                        return `<span title="${escapeHtml(vTip)}"><div>+${escapeHtml(fmt(vTarget, 2))}</div></span>`;
                    }
                    return `<span title="${escapeHtml(vTip)}"><div>-</div></span>`;
                }
                return `<span title="Hedge linked for ${escapeHtml(contractName)}"><div>${escapeHtml(vHedgeContract || "-")}</div><div>pending</div></span>`;
            })();
            const coveredSideRowClass = isCoveredMode && (side === "BUY" || side === "SELL")
                ? `rolling-covered-side-row ${side.toLowerCase()}`
                : "";
            const inactiveRowClass = isInactive ? "rolling-demo-open-row-inactive" : "";
            const swapActionButton = isCoveredMode && !isPaperDemoVariant
                ? `
                            <button class="rolling-demo-icon-btn rolling-live-swap-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="Replace this position using Manual Trader settings" aria-label="Replace this position using Manual Trader settings" ${isInactive ? "disabled" : ""}>
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M17 1v6h-6" />
                                    <path d="M3 11a8 8 0 0 1 14-5l0 1" />
                                    <path d="M7 23v-6h6" />
                                    <path d="M21 13a8 8 0 0 1-14 5l0-1" />
                                </svg>
                            </button>
                `
                : "";
            // Option Hedged Futures: close this position and immediately reopen it from
            // the Manual Trader settings of the Row that opened it.
            const reenterActionButton = isCalendarSpreadPage
                ? `
                            <button class="rolling-demo-icon-btn primary rolling-live-reenter-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="${escapeHtml(isInactive ? "Inactive paper position cannot be re-entered." : "Close this position and reopen it using its Manual Trader Row settings")}" aria-label="${escapeHtml(isInactive ? "Inactive paper position cannot be re-entered." : "Close this position and reopen it using its Manual Trader Row settings")}" ${isInactive ? "disabled" : ""}>
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                                    <path d="M21 3v6h-6" />
                                    <path d="M3 12a9 9 0 0 0 2.64 6.36" />
                                    <path d="M3 21v-6h6" />
                                </svg>
                            </button>
                `
                : "";
            // Option Hedged Futures: edit the current qty of a single open position.
            const editQtyActionButton = isCalendarSpreadPage
                ? `
                            <button class="rolling-demo-icon-btn rolling-live-edit-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="${escapeHtml("Edit the quantity of this open position")}" aria-label="${escapeHtml("Edit the quantity of this open position")}">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 20h9" />
                                    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                            </button>
                `
                : "";
            return `
                <tr class="${coveredSideRowClass} ${inactiveRowClass}">
                    <td>${renderGreekCell(
                        isCoveredMode ? greeks.deltaPerContract : greeks.deltaTotal,
                        resolveSecondaryGreekValue(
                            isCoveredMode ? greeks.deltaDisplayPerContract : greeks.deltaDisplayTotal,
                            isCoveredMode ? greeks.deltaPerContract : greeks.deltaTotal
                        ),
                        2
                    )}</td>
                    <td>${escapeHtml(contractName)}</td>
                    <td>${escapeHtml(fmt(row.lotSize || lotSize, 3))}</td>
                    <td>${escapeHtml(fmt(row.qty, 0))}${buildOpenPositionSourceLotHintHtml(row)}</td>
                    <td>${side === "BUY" ? escapeHtml(fmt(row.entryPrice, 2)) : "-"}</td>
                    <td>${side === "SELL" ? escapeHtml(fmt(row.entryPrice, 2)) : "-"}</td>
                    <td class="${escapeHtml(ltpBlinkClass)}">${escapeHtml(fmt(row.ltpPrice, 2))}</td>
                    <td>${slTpCellHtml}</td>
                    <td>${hedgeCellHtml}</td>
                    <td>${escapeHtml(fmt(row.charges, 4))}</td>
                    <td>${renderPnlValue(row.pnl, false)}</td>
                    <td>${escapeHtml(formatDateTimeDisplay(row.openedAt))}</td>
                    ${isCoveredMode ? "" : `<td><span class="rolling-demo-open-state ${isInactive ? "inactive" : "active"}" title="${escapeHtml(isInactive ? `Triggered by ${inactiveReason || "RULE"}${inactiveAt ? ` at ${formatDateTimeDisplay(inactiveAt)}` : ""}` : "Active paper position")}">${isInactive ? "INACTIVE" : "LIVE"}</span></td>`}
                    <td>
                        <div class="rolling-demo-table-actions">
                            ${swapActionButton}
                            ${editQtyActionButton}
                            ${reenterActionButton}
                            <button class="rolling-demo-icon-btn sell rolling-live-close-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="${escapeHtml(isInactive ? "Inactive paper position cannot be closed again." : "Close this open position")}" aria-label="${escapeHtml(isInactive ? "Inactive paper position cannot be closed again." : "Close this open position")}" ${isInactive ? "disabled" : ""}>
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 2v10" />
                                    <path d="M6.2 6.2a8 8 0 1 0 11.3 0" />
                                </svg>
                            </button>
                            <button class="rolling-demo-icon-btn warn rolling-live-delete-open-position" type="button" data-import-id="${escapeHtml(importId)}" title="Delete this open position permanently" aria-label="Delete this open position permanently">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
    }

    function buildOpenPositionSourceLotHintHtml(row) {
        const objMetadata = row?.metadata && typeof row.metadata === "object" ? row.metadata : {};
        const vFactor = Number(objMetadata.equalizedLotFactor);
        if (!Number.isFinite(vFactor) || !(vFactor > 1)) {
            return "";
        }
        const vSymbol = String(row?.contractName || "").includes("ETH") ? "ETH" : "BTC";
        const vSourceLot = vSymbol === "ETH" ? "0.1 ETH" : "0.01 BTC";
        const vDeltaLot = vSymbol === "ETH" ? "0.01 ETH" : "0.001 BTC";
        return `<span class="rolling-demo-equalized-lot-hint" title="Lot sizes equalized: 1 ${vSymbol} CoinSwitch lot (${vSourceLot}) = ${escapeHtml(fmt(vFactor, 3))} Delta Exchange lots (${vDeltaLot}). This Delta position qty was scaled by ${escapeHtml(fmt(vFactor, 0))}ÃƒÆ’Ã¢â‚¬â€ so both legs carry the same underlying exposure.">ÃƒÂ¢Ã¢â‚¬Â°Ã‹â€ ${escapeHtml(fmt(vFactor, 0))}ÃƒÆ’Ã¢â‚¬â€</span>`;
    }

    function buildOpenPositionTotalsRowHtml(objTotals) {
        return `
            <tr class="rolling-demo-total-row">
                <td>${renderGreekCell(
                    isCoveredMode ? objTotals.totalDeltaPerContract : objTotals.totalDelta,
                    resolveSecondaryGreekValue(
                        isCoveredMode ? objTotals.totalDeltaDisplayPerContract : objTotals.totalDeltaDisplay,
                        isCoveredMode ? objTotals.totalDeltaPerContract : objTotals.totalDelta
                    ),
                    2
                )}</td>
                <td><strong>TOTAL</strong></td>
                <td>-</td>
                <td>-</td>
                <td>
                    <div>${escapeHtml(fmt(Number(objTotals.totalQty || 0), 0))}</div>
                    <div class="rolling-demo-total-breakdown">
                        CE ${escapeHtml(fmt(Number(objTotals.ceQty || 0), 0))} | PE ${escapeHtml(fmt(Number(objTotals.peQty || 0), 0))}
                    </div>
                </td>
                <td>-</td>
                <td>-</td>
                <td>-</td>
                <td>-</td>
                <td class="rolling-demo-total-value">${escapeHtml(fmt(objTotals.totalCharges, 4))}</td>
                <td class="rolling-demo-total-value">${renderPnlValue(objTotals.totalPnl, true)}</td>
                <td>-</td>
                ${isCoveredMode ? "" : "<td>-</td>"}
                <td>-</td>
            </tr>
        `;
    }

    function resolveOpenPositionSourceKey(row) {
        const vExplicit = String(row?.chainSource || "").trim().toLowerCase();
        if (vExplicit === "coinswitch" || vExplicit === "delta") {
            return vExplicit;
        }
        const objMetadata = row?.metadata && typeof row.metadata === "object" ? row.metadata : {};
        if (Number(objMetadata.rowIndex) === 1) {
            return "coinswitch";
        }
        if (Number(objMetadata.rowIndex) === 2) {
            return "delta";
        }
        return String(row?.contractName || "").trim().toUpperCase().endsWith("-USDT") ? "coinswitch" : "delta";
    }

    function buildFallbackOpenPositionSourceTotals(arrRows) {
        const objTotals = {
            totalDeltaPerContract: 0,
            totalDelta: 0,
            totalDeltaDisplayPerContract: 0,
            totalDeltaDisplay: 0,
            totalGammaPerContract: 0,
            totalGamma: 0,
            totalVegaPerContract: 0,
            totalVega: 0,
            totalCharges: 0,
            totalPnl: 0,
            totalMargin: 0,
            totalQty: 0,
            positionCount: 0,
            ceQty: 0,
            peQty: 0
        };
        (Array.isArray(arrRows) ? arrRows : []).forEach(function (row) {
            const greeks = row?.greeks || {};
            objTotals.totalDeltaPerContract += Number(greeks.deltaPerContract || 0);
            objTotals.totalDelta += Number(greeks.deltaTotal || 0);
            objTotals.totalDeltaDisplayPerContract += Number(greeks.deltaDisplayPerContract || 0);
            objTotals.totalDeltaDisplay += Number(greeks.deltaDisplayTotal || 0);
            objTotals.totalCharges += Number(row?.charges || 0);
            objTotals.totalPnl += Number(row?.pnl || 0);
            objTotals.totalMargin += Number(row?.margin || 0);
            objTotals.totalQty += Number(row?.qty || 0);
            objTotals.positionCount += 1;
        });
        return objTotals;
    }

    function renderStrangleDemoOpenPositionSections(objPayload, arrRows) {
        const objSourceTotals = objPayload?.sourceTotals && typeof objPayload.sourceTotals === "object"
            ? objPayload.sourceTotals
            : null;
        const nextLtps = new Map();
        const arrGroups = [
            {
                key: "coinswitch",
                body: ids.openPositionsBodyCoinswitch,
                countNode: ids.openCountCoinswitch,
                emptyText: "No CoinSwitch demo positions are currently shown."
            },
            {
                key: "delta",
                body: ids.openPositionsBodyDelta,
                countNode: ids.openCountDelta,
                emptyText: "No Delta Exchange demo positions are currently shown."
            }
        ];
        arrGroups.forEach(function (objGroup) {
            if (!(objGroup.body instanceof HTMLElement)) {
                return;
            }
            const arrGroupRows = arrRows.filter(function (row) {
                return resolveOpenPositionSourceKey(row) === objGroup.key;
            });
            const objGroupTotals = objSourceTotals && objSourceTotals[objGroup.key]
                ? objSourceTotals[objGroup.key]
                : buildFallbackOpenPositionSourceTotals(arrGroupRows);
            if (!arrGroupRows.length) {
                objGroup.body.innerHTML = `<tr><td colspan="13" class="rolling-demo-empty">${escapeHtml(objGroup.emptyText)}</td></tr>`;
            }
            else {
                const rowsHtml = arrGroupRows.map(function (row) {
                    return buildOpenPositionRowHtml(row, nextLtps);
                }).join("");
                objGroup.body.innerHTML = `${rowsHtml}${buildOpenPositionTotalsRowHtml(objGroupTotals)}`;
            }
            if (objGroup.countNode) {
                objGroup.countNode.textContent = String(arrGroupRows.length);
            }
        });
        previousOpenPositionLtps = nextLtps;
    }

    function getOpenPositionsRenderSignature(payload) {
        try {
            return JSON.stringify(payload || {});
        }
        catch (_error) {
            return "";
        }
    }

    function scheduleOpenPositionsRender(payload) {
        pendingOpenPositionsPayload = payload;
        if (openPositionsRenderLocked || openPositionsRenderQueued) {
            return;
        }
        openPositionsRenderQueued = true;
        window.setTimeout(function () {
            openPositionsRenderQueued = false;
            drainOpenPositionsRenderQueue();
        }, 0);
    }

    function drainOpenPositionsRenderQueue() {
        if (openPositionsRenderLocked || !pendingOpenPositionsPayload) {
            return;
        }
        openPositionsRenderLocked = true;
        try {
            while (pendingOpenPositionsPayload) {
                const nextPayload = pendingOpenPositionsPayload;
                pendingOpenPositionsPayload = null;
                const objPayload = extractOpenPositionsPayload(nextPayload);
                const signature = getOpenPositionsRenderSignature(objPayload);
                if (signature && signature === lastOpenPositionsRenderSignature) {
                    continue;
                }
                renderOpenPositions(objPayload);
                lastOpenPositionsRenderSignature = signature;
            }
        }
        finally {
            openPositionsRenderLocked = false;
            if (pendingOpenPositionsPayload && !openPositionsRenderQueued) {
                openPositionsRenderQueued = true;
                window.setTimeout(function () {
                    openPositionsRenderQueued = false;
                    drainOpenPositionsRenderQueue();
                }, 0);
            }
        }
    }

    async function loadSavedOpenPositions() {
        const objResult = await getJson(`${endpointBase}/open-positions`);
        const objOpenPositions = extractOpenPositionsPayload(objResult?.data);
        scheduleOpenPositionsRender(objOpenPositions);
        return objOpenPositions.positions;
    }

    // Live futures positions for the selected Delta portfolio (API profile).
    // Futures-only: options keep using the tracked open-positions stream. Each
    // row carries a portfolio-scoped unique importId so positions stay unique
    // per portfolio across Open and Closed positions.
    let liveFuturesInFlight = false;
    async function loadLiveFuturesPositions() {
        if (!ids.futuresPositionsBody) {
            return [];
        }
        if (!canUseLiveActions() || !selectedApiProfileId) {
            renderCalendarSpreadFuturesPositions([]);
            return [];
        }
        if (liveFuturesInFlight) {
            return [];
        }
        liveFuturesInFlight = true;
        try {
            const query = new URLSearchParams();
            query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
            query.set("profileId", String(selectedApiProfileId || "").trim());
            const objResult = await getJson(`${endpointBase}/futures-live-positions?${query.toString()}`);
            const arrFutures = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
            renderCalendarSpreadFuturesPositions(arrFutures);
            return arrFutures;
        }
        catch (objError) {
            renderCalendarSpreadFuturesPositions([]);
            setStatus(ids.pageStatus, objError instanceof Error ? objError.message : "Unable to load live futures positions.", "danger");
            return [];
        }
        finally {
            liveFuturesInFlight = false;
        }
    }

    async function saveImportedPositions(positions) {
        const objResult = await postJson(`${endpointBase}/open-positions`, { positions: positions });
        renderOpenPositions(objResult?.data);
        return objResult;
    }

    async function deleteSavedOpenPosition(importId) {
        return postJson(`${endpointBase}/open-positions/delete`, { importId: importId });
    }

    async function clearSavedOpenPositions() {
        return postJson(`${endpointBase}/open-positions/clear`, {});
    }

    async function clearSavedClosedPositions() {
        return postJson(`${endpointBase}/closed-positions/clear`, {});
    }

    async function clearSavedOptionsClosedPositions() {
        return postJson(`${endpointBase}/options-closed-positions/clear`, {});
    }

    async function clearSavedFuturesClosedPositions() {
        return postJson(`${endpointBase}/futures-closed-positions/clear`, {});
    }

    async function deleteSavedClosedPosition(closeId) {
        return postJson(`${endpointBase}/closed-positions/delete`, { closeId: closeId });
    }

    // Option Hedged Futures only: move a Closed Positions row back to Open Positions.
    async function restoreSavedClosedPosition(closeId) {
        return postJson(`${endpointBase}/closed-positions/restore`, { closeId: closeId });
    }

    function handleClosedRestoreClick(closeId) {
        const vCloseId = String(closeId || "").trim();
        if (!vCloseId) {
            setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
            return;
        }
        const confirmed = window.confirm("Restore this position back to Open Positions? It will re-enter at the live price with its saved % TP / % SL.");
        if (!confirmed) {
            return;
        }
        void restoreSavedClosedPosition(vCloseId).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const vMessage = objResult?.message || "Closed position restored to Open Positions.";
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            return Promise.all([
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; }),
                loadClosedAltPositions().catch(function () { return undefined; }),
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]).then(function () {
                setStatus(ids.pageStatus, vMessage, "success");
            });
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to restore the closed position.", "danger");
        });
    }

    async function updateSavedClosedPositionQty(closeId, qty) {
        return postJson(`${endpointBase}/closed-positions/update`, { closeId: closeId, qty: qty });
    }

    async function reconcileOpenPositions() {
        const objResult = await postJson(`${endpointBase}/open-positions/reconcile`, {});
        renderOpenPositions(objResult?.data);
        return objResult;
    }

    async function closeImportedOpenPosition(row) {
        return postJson(`${endpointBase}/open-positions/close`, {
            importId: row.importId,
            contractName: row.contractName,
            side: row.side,
            qty: row.qty
        });
    }

    async function swapImportedOpenPosition(row) {
        return postJson(`${endpointBase}/open-positions/swap`, {
            importId: row.importId,
            contractName: row.contractName
        });
    }

    function renderClosedPositions(rows) {
        closedPositions = Array.isArray(rows)
            ? rows.slice().sort(function (left, right) {
                return new Date(String(right?.startAt || right?.endAt || "")).getTime()
                    - new Date(String(left?.startAt || left?.endAt || "")).getTime();
            })
            : [];
        const totalPages = Math.max(1, Math.ceil(closedPositions.length / closedPositionsPageSize));
        closedPositionsPage = Math.min(closedPositionsPage, totalPages);
        closedPositionsPage = Math.max(closedPositionsPage, 1);
        if (!ids.closedPositionsBody) {
            return;
        }
        if (!closedPositions.length) {
            const closedPositionsColumnCount = isCoveredMode ? 10 : 11;
            ids.closedPositionsBody.innerHTML = `<tr><td colspan="${closedPositionsColumnCount}" class="rolling-demo-empty">${escapeHtml(closedPositionsEmptyText)}</td></tr>`;
            if (ids.closedPageInfo) {
                ids.closedPageInfo.textContent = "Page 0 of 0";
            }
            if (ids.closedPageNumbers) {
                ids.closedPageNumbers.innerHTML = "";
            }
            renderNetPnlValue();
            return;
        }
        const startIndex = (closedPositionsPage - 1) * closedPositionsPageSize;
        const pageRows = closedPositions.slice(startIndex, startIndex + closedPositionsPageSize);
        const closedRowsHtml = pageRows.map(function (row) {
            const closeId = String(row.closeId || row.rowId || "").trim();
            const contractName = String(row.symbol || "-");
            const side = String(row.side || "-").trim().toUpperCase();
            const lotSize = contractName.includes("ETH") ? 0.01 : 0.001;
            const coveredSideRowClass = isCoveredMode && (side === "BUY" || side === "SELL")
                ? `rolling-covered-side-row ${side.toLowerCase()}`
                : "";
            return `
                <tr class="${coveredSideRowClass}">
                    <td>${escapeHtml(formatDateTimeDisplay(isCoveredMode ? (row.endAt || row.startAt) : row.startAt))}</td>
                    ${isCoveredMode ? "" : `<td>${escapeHtml(formatDateTimeDisplay(row.endAt))}</td>`}
                    <td>${escapeHtml(contractName)}</td>
                    <td>${renderPositionSide(side)}</td>
                    <td>${escapeHtml(fmt(lotSize, 3))}</td>
                    <td>${escapeHtml(fmt(row.qty, 0))}</td>
                    <td>${row.buyPrice === null ? "-" : escapeHtml(fmt(row.buyPrice, 2))}</td>
                    <td>${row.sellPrice === null ? "-" : escapeHtml(fmt(row.sellPrice, 2))}</td>
                    <td>${escapeHtml(fmt(row.charges, 2))}</td>
                    <td>${renderPnlValue(row.pnl, false)}</td>
                    <td>
                        <div class="rolling-demo-table-actions">
                            ${isPaperDemoVariant ? `
                                <button class="rolling-demo-icon-btn primary rolling-live-edit-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Edit closed position qty" aria-label="Edit closed position qty">
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M12 20h9" />
                                        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                </button>
                            ` : ""}
                            <button class="rolling-demo-icon-btn primary rolling-live-restore-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Restore this position to Open Positions" aria-label="Restore this position to Open Positions">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3 12a9 9 0 1 0 3-6.7" />
                                    <path d="M3 3v6h6" />
                                </svg>
                            </button>
                            <button class="rolling-demo-icon-btn warn rolling-live-delete-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Delete this closed position permanently" aria-label="Delete this closed position permanently">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
        const totalCharges = closedPositions.reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const hasPnl = closedPositions.some(function (row) {
            return Number.isFinite(Number(row?.pnl));
        });
        const totalPnl = hasPnl ? closedPositions.reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0) : null;
        ids.closedPositionsBody.innerHTML = `${closedRowsHtml}
            <tr class="rolling-demo-total-row">
                <td colspan="${isCoveredMode ? 7 : 8}">Total</td>
                <td class="rolling-demo-total-value">${escapeHtml(fmt(totalCharges, 2))}</td>
                <td class="rolling-demo-total-value">${renderPnlValue(totalPnl, true)}</td>
                <td>-</td>
            </tr>
        `;
        if (ids.closedPageInfo) {
            ids.closedPageInfo.textContent = `Page ${closedPositionsPage} of ${totalPages} | ${closedPositions.length} records`;
        }
        if (ids.closedPageNumbers) {
            const pageNumbers = [];
            for (let page = 1; page <= totalPages; page += 1) {
                pageNumbers.push(`<button class="rolling-demo-icon-btn ${page === closedPositionsPage ? "primary" : "warn"} rolling-live-closed-page-btn" type="button" data-page="${page}">${page}</button>`);
            }
            ids.closedPageNumbers.innerHTML = pageNumbers.join("");
        }
        renderNetPnlValue();
    }
    function renderClosedAltPositions(rows) {
        closedAltPositions = Array.isArray(rows)
            ? rows.slice().sort(function (left, right) {
                return new Date(String(right?.startAt || right?.endAt || "")).getTime()
                    - new Date(String(left?.startAt || left?.endAt || "")).getTime();
            })
            : [];
        const totalPages = Math.max(1, Math.ceil(closedAltPositions.length / closedPositionsPageSize));
        closedAltPositionsPage = Math.min(closedAltPositionsPage, totalPages);
        closedAltPositionsPage = Math.max(closedAltPositionsPage, 1);
        if (!ids.closedAltPositionsBody) {
            return;
        }
        if (!closedAltPositions.length) {
            const closedPositionsColumnCount = isCoveredMode ? 10 : 11;
            ids.closedAltPositionsBody.innerHTML = `<tr><td colspan="${closedPositionsColumnCount}" class="rolling-demo-empty">${escapeHtml(closedPositionsEmptyText)}</td></tr>`;
            if (ids.closedAltPageInfo) {
                ids.closedAltPageInfo.textContent = "Page 0 of 0";
            }
            if (ids.closedAltPageNumbers) {
                ids.closedAltPageNumbers.innerHTML = "";
            }
            return;
        }
        const startIndex = (closedAltPositionsPage - 1) * closedPositionsPageSize;
        const pageRows = closedAltPositions.slice(startIndex, startIndex + closedPositionsPageSize);
        const closedRowsHtml = pageRows.map(function (row) {
            const closeId = String(row.closeId || row.rowId || "").trim();
            const contractName = String(row.symbol || "-");
            const side = String(row.side || "-").trim().toUpperCase();
            const lotSize = contractName.includes("ETH") ? 0.01 : 0.001;
            const coveredSideRowClass = isCoveredMode && (side === "BUY" || side === "SELL")
                ? `rolling-covered-side-row ${side.toLowerCase()}`
                : "";
            return `
                <tr class="${coveredSideRowClass}">
                    <td>${escapeHtml(formatDateTimeDisplay(isCoveredMode ? (row.endAt || row.startAt) : row.startAt))}</td>
                    ${isCoveredMode ? "" : `<td>${escapeHtml(formatDateTimeDisplay(row.endAt))}</td>`}
                    <td>${escapeHtml(contractName)}</td>
                    <td>${renderPositionSide(side)}</td>
                    <td>${escapeHtml(fmt(lotSize, 3))}</td>
                    <td>${escapeHtml(fmt(row.qty, 0))}</td>
                    <td>${row.buyPrice === null ? "-" : escapeHtml(fmt(row.buyPrice, 2))}</td>
                    <td>${row.sellPrice === null ? "-" : escapeHtml(fmt(row.sellPrice, 2))}</td>
                    <td>${escapeHtml(fmt(row.charges, 2))}</td>
                    <td>${renderPnlValue(row.pnl, false)}</td>
                    <td>
                        <div class="rolling-demo-table-actions">
                            ${isPaperDemoVariant ? `
                                <button class="rolling-demo-icon-btn primary rolling-live-edit-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Edit closed position qty" aria-label="Edit closed position qty">
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M12 20h9" />
                                        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                </button>
                            ` : ""}
                            <button class="rolling-demo-icon-btn primary rolling-live-restore-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Restore this position to Open Positions" aria-label="Restore this position to Open Positions">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3 12a9 9 0 1 0 3-6.7" />
                                    <path d="M3 3v6h6" />
                                </svg>
                            </button>
                            <button class="rolling-demo-icon-btn warn rolling-live-delete-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Delete this closed position permanently" aria-label="Delete this closed position permanently">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
        const totalCharges = closedAltPositions.reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const hasPnl = closedAltPositions.some(function (row) {
            return Number.isFinite(Number(row?.pnl));
        });
        const totalPnl = hasPnl ? closedAltPositions.reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0) : null;
        ids.closedAltPositionsBody.innerHTML = `${closedRowsHtml}
            <tr class="rolling-demo-total-row">
                <td colspan="${isCoveredMode ? 7 : 8}">Total</td>
                <td class="rolling-demo-total-value">${escapeHtml(fmt(totalCharges, 2))}</td>
                <td class="rolling-demo-total-value">${renderPnlValue(totalPnl, true)}</td>
                <td>-</td>
            </tr>
        `;
        if (ids.closedAltPageInfo) {
            ids.closedAltPageInfo.textContent = `Page ${closedAltPositionsPage} of ${totalPages} | ${closedAltPositions.length} records`;
        }
        if (ids.closedAltPageNumbers) {
            const pageNumbers = [];
            for (let page = 1; page <= totalPages; page += 1) {
                pageNumbers.push(`<button class="rolling-demo-icon-btn ${page === closedAltPositionsPage ? "primary" : "warn"} rolling-live-closed-page-btn" type="button" data-page="${page}">${page}</button>`);
            }
            ids.closedAltPageNumbers.innerHTML = pageNumbers.join("");
        }
    }

    async function loadClosedAltPositions() {
        if (!canUseLiveActions()) {
            renderClosedAltPositions([]);
            return [];
        }
        const query = new URLSearchParams();
        query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
        if (ids.closedAltFromDate instanceof HTMLInputElement && ids.closedAltFromDate.value) {
            query.set("fromDate", ids.closedAltFromDate.value);
        }
        if (ids.closedAltToDate instanceof HTMLInputElement && ids.closedAltToDate.value) {
            query.set("toDate", ids.closedAltToDate.value);
        }
        const objResult = await getJson(`${endpointBase}/closed-positions?${query.toString()}`);
        const arrRows = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
        closedAltPositionsPage = 1;
        renderClosedAltPositions(arrRows);
        return arrRows;
    }

    function renderOptionsClosedPositions(rows) {
        optionsClosedPositions = Array.isArray(rows)
            ? rows.slice().sort(function (left, right) {
                return new Date(String(right?.startAt || right?.endAt || "")).getTime()
                    - new Date(String(left?.startAt || left?.endAt || "")).getTime();
            })
            : [];
        const totalPages = Math.max(1, Math.ceil(optionsClosedPositions.length / closedPositionsPageSize));
        optionsClosedPositionsPage = Math.min(optionsClosedPositionsPage, totalPages);
        optionsClosedPositionsPage = Math.max(optionsClosedPositionsPage, 1);
        if (!ids.optionsClosedPositionsBody) {
            return;
        }
        if (!optionsClosedPositions.length) {
            ids.optionsClosedPositionsBody.innerHTML = `<tr><td colspan="10" class="rolling-demo-empty">No options closed positions found.</td></tr>`;
            if (ids.optionsClosedPageInfo) {
                ids.optionsClosedPageInfo.textContent = "Page 0 of 0";
            }
            if (ids.optionsClosedPageNumbers) {
                ids.optionsClosedPageNumbers.innerHTML = "";
            }
            return;
        }
        const startIndex = (optionsClosedPositionsPage - 1) * closedPositionsPageSize;
        const pageRows = optionsClosedPositions.slice(startIndex, startIndex + closedPositionsPageSize);
        const closedRowsHtml = pageRows.map(function (row) {
            const closeId = String(row.closeId || row.rowId || "").trim();
            const contractName = String(row.symbol || "-");
            const side = String(row.side || "-").trim().toUpperCase();
            const lotSize = contractName.includes("ETH") ? 0.01 : 0.001;
            return `
                <tr>
                    <td>${escapeHtml(formatDateTimeDisplay(row.endAt || row.startAt))}</td>
                    <td>${escapeHtml(contractName)}</td>
                    <td>${renderPositionSide(side)}</td>
                    <td>${escapeHtml(fmt(lotSize, 3))}</td>
                    <td>${escapeHtml(fmt(row.qty, 0))}</td>
                    <td>${row.buyPrice === null ? "-" : escapeHtml(fmt(row.buyPrice, 2))}</td>
                    <td>${row.sellPrice === null ? "-" : escapeHtml(fmt(row.sellPrice, 2))}</td>
                    <td>${escapeHtml(fmt(row.charges, 2))}</td>
                    <td>${renderPnlValue(row.pnl, false)}</td>
                    <td>
                        <div class="rolling-demo-table-actions">
                            <button class="rolling-demo-icon-btn warn rolling-live-delete-closed-position" type="button" data-close-id="${escapeHtml(closeId)}" title="Delete this closed position permanently" aria-label="Delete this closed position permanently">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
        const totalCharges = optionsClosedPositions.reduce(function (sum, row) {
            return sum + Number(row?.charges || 0);
        }, 0);
        const hasPnl = optionsClosedPositions.some(function (row) {
            return Number.isFinite(Number(row?.pnl));
        });
        const totalPnl = hasPnl ? optionsClosedPositions.reduce(function (sum, row) {
            return sum + Number(row?.pnl || 0);
        }, 0) : null;
        ids.optionsClosedPositionsBody.innerHTML = `${closedRowsHtml}
            <tr class="rolling-demo-total-row">
                <td colspan="7">Total</td>
                <td class="rolling-demo-total-value">${escapeHtml(fmt(totalCharges, 2))}</td>
                <td class="rolling-demo-total-value">${renderPnlValue(totalPnl, true)}</td>
                <td>-</td>
            </tr>
        `;
        if (ids.optionsClosedPageInfo) {
            ids.optionsClosedPageInfo.textContent = `Page ${optionsClosedPositionsPage} of ${totalPages} | ${optionsClosedPositions.length} records`;
        }
        if (ids.optionsClosedPageNumbers) {
            const pageNumbers = [];
            for (let page = 1; page <= totalPages; page += 1) {
                pageNumbers.push(`<button class="rolling-demo-icon-btn ${page === optionsClosedPositionsPage ? "primary" : "warn"} rolling-live-closed-page-btn" type="button" data-page="${page}">${page}</button>`);
            }
            ids.optionsClosedPageNumbers.innerHTML = pageNumbers.join("");
        }
    }

    async function loadOptionsClosedPositions() {
        if (!canUseLiveActions()) {
            renderOptionsClosedPositions([]);
            return [];
        }
        const query = new URLSearchParams();
        query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
        if (ids.optionsClosedFromDate instanceof HTMLInputElement && ids.optionsClosedFromDate.value) {
            query.set("fromDate", ids.optionsClosedFromDate.value);
        }
        if (ids.optionsClosedToDate instanceof HTMLInputElement && ids.optionsClosedToDate.value) {
            query.set("toDate", ids.optionsClosedToDate.value);
        }
        const objResult = await getJson(`${endpointBase}/options-closed-positions?${query.toString()}`);
        const arrRows = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
        optionsClosedPositionsPage = 1;
        renderOptionsClosedPositions(arrRows);
        return arrRows;
    }

    async function loadClosedPositions() {
        if (!canUseLiveActions()) {
            renderClosedPositions([]);
            return [];
        }
        const query = new URLSearchParams();
        query.set("symbol", String(ids.symbol?.value || "BTC").trim().toUpperCase());
        if (ids.closedFromDate instanceof HTMLInputElement && ids.closedFromDate.value) {
            query.set("fromDate", ids.closedFromDate.value);
        }
        if (ids.closedToDate instanceof HTMLInputElement && ids.closedToDate.value) {
            query.set("toDate", ids.closedToDate.value);
        }
        const objResult = await getJson(`${endpointBase}/closed-positions?${query.toString()}`);
        const arrRows = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
        if (objResult?.data?.recoveryMetrics) {
            applyRecoveryMetrics(objResult.data.recoveryMetrics);
        }
        if (objResult?.data?.trackedOpenPositions) {
            lastOpenPositionsPayload = extractOpenPositionsPayload(objResult.data.trackedOpenPositions);
        }
        closedPositionsPage = 1;
        renderClosedPositions(arrRows);
        return arrRows;
    }

    function calculateClosedPositionRecoveryTotals(rows) {
        const arrRows = Array.isArray(rows) ? rows : [];
        return arrRows.reduce(function (totals, row) {
            const vCharges = Number(row?.charges);
            const vPnl = Number(row?.pnl);
            return {
                totalBrokerageToRecover: totals.totalBrokerageToRecover + (Number.isFinite(vCharges) ? vCharges : 0),
                totalPnl: totals.totalPnl + (Number.isFinite(vPnl) ? vPnl : 0)
            };
        }, {
            totalBrokerageToRecover: 0,
            totalPnl: 0
        });
    }

    function renderEvents(rows) {
        const arrRows = Array.isArray(rows) ? rows : [];
        if (!ids.eventLog) {
            return;
        }
        if (!arrRows.length) {
            ids.eventLog.innerHTML = `<div class="rolling-demo-event-empty">${escapeHtml(eventLogEmptyText)}</div>`;
            return;
        }
        ids.eventLog.innerHTML = arrRows.map(function (row) {
            const severity = String(row.severity || "info").trim().toLowerCase();
            const title = String(row.title || "Activity").trim();
            const message = String(row.message || "").trim();
            const eventType = String(row.eventType || "").trim().toLowerCase();
            const createdAt = formatDateTimeDisplay(row.createdAt);
            const eventId = String(row.eventId || "").trim();
            const eventBadge = eventType === "delta_exchange_error"
                ? '<span class="rolling-demo-event-badge delta">Delta Exchange</span>'
                : (eventType === "engine_error"
                    ? '<span class="rolling-demo-event-badge engine">Engine</span>'
                    : "");
            return `
                <article class="rolling-demo-event-item ${escapeHtml(severity)}">
                    <div class="rolling-demo-event-head">
                        <div class="rolling-demo-event-title-stack">
                            <strong class="rolling-demo-event-title">${escapeHtml(title)}</strong>
                            ${eventBadge}
                        </div>
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span class="rolling-demo-event-time">${escapeHtml(createdAt)}</span>
                            <button class="rolling-demo-icon-btn warn rolling-live-delete-event" type="button" data-event-id="${escapeHtml(eventId)}" title="Delete this activity log entry" aria-label="Delete this activity log entry">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M18 6 6 18" />
                                    <path d="m6 6 12 12" />
                                </svg>
                            </button>
                        </div>
                    </div>
                    <p class="rolling-demo-event-message">${escapeHtml(message)}</p>
                </article>
            `;
        }).join("");
    }

    async function deleteEvent(eventId) {
        return postJson(`${endpointBase}/events/delete`, { eventId: eventId });
    }

    async function loadEvents() {
        const objResult = await getJson(`${endpointBase}/events`);
        renderEvents(Array.isArray(objResult?.data) ? objResult.data : []);
    }

    function openImportModal() {
        ids.importOverlay?.classList.add("show");
        ids.importModal?.classList.add("show");
        ids.importModal?.setAttribute("aria-hidden", "false");
    }

    function closeImportModal() {
        ids.importOverlay?.classList.remove("show");
        ids.importModal?.classList.remove("show");
        ids.importModal?.setAttribute("aria-hidden", "true");
    }

    function openClosedEditModal(row) {
        const closeId = String(row?.closeId || row?.rowId || "").trim();
        if (!closeId) {
            setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
            return;
        }
        editingClosedPositionCloseId = closeId;
        if (ids.closedEditSymbol) {
            ids.closedEditSymbol.textContent = `Update Qty for ${String(row?.symbol || "this closed position").trim() || "this closed position"}.`;
        }
        if (ids.closedEditQty instanceof HTMLInputElement) {
            ids.closedEditQty.value = String(Math.max(1, Math.floor(Number(row?.qty || 1))));
            window.setTimeout(function () {
                ids.closedEditQty?.focus();
                ids.closedEditQty?.select();
            }, 0);
        }
        setStatus(ids.closedEditStatus, "", "");
        ids.closedEditOverlay?.classList.add("show");
        ids.closedEditModal?.classList.add("show");
        ids.closedEditModal?.setAttribute("aria-hidden", "false");
    }

    function closeClosedEditModal() {
        editingClosedPositionCloseId = "";
        ids.closedEditOverlay?.classList.remove("show");
        ids.closedEditModal?.classList.remove("show");
        ids.closedEditModal?.setAttribute("aria-hidden", "true");
        setStatus(ids.closedEditStatus, "", "");
    }

    function openOpenEditModal(row) {
        editingOpenPositionImportId = String(row?.importId || "").trim();
        if (ids.openEditSymbol) {
            ids.openEditSymbol.textContent = `Update ${String(row?.contractName || "this open position").trim() || "this open position"}.`;
        }
        if (ids.openEditQty instanceof HTMLInputElement) {
            ids.openEditQty.value = String(Math.max(1, Math.floor(Number(row?.qty || 1))));
        }
        if (ids.openEditEntry instanceof HTMLInputElement) {
            ids.openEditEntry.value = String(Number(row?.entryPrice || 0));
        }
        const bIsFutureRow = isCalendarSpreadFutureRow(row);
        const objMeta = (row?.metadata && typeof row.metadata === "object" ? row.metadata : {});
        if (ids.openEditTpPct instanceof HTMLInputElement) {
            const vTp = Number(objMeta.takeProfitDelta);
            ids.openEditTpPct.value = Number.isFinite(vTp) && vTp >= 1 && vTp <= 100 ? String(Math.round(vTp)) : "";
            ids.openEditTpPct.placeholder = "Row default";
        }
        if (ids.openEditSlPct instanceof HTMLInputElement) {
            const vSl = Number(objMeta.stopLossDelta);
            ids.openEditSlPct.value = Number.isFinite(vSl) && vSl >= 1 && vSl <= 100 ? String(Math.round(vSl)) : "";
            ids.openEditSlPct.placeholder = "Row default";
        }
        if (ids.openEditTpWrap instanceof HTMLElement) {
            ids.openEditTpWrap.style.display = bIsFutureRow ? "none" : "";
        }
        if (ids.openEditSlWrap instanceof HTMLElement) {
            ids.openEditSlWrap.style.display = bIsFutureRow ? "none" : "";
        }
        setStatus(ids.openEditStatus, "", "");
        ids.openEditOverlay?.classList.add("show");
        ids.openEditModal?.classList.add("show");
        ids.openEditModal?.setAttribute("aria-hidden", "false");
        setTimeout(function () {
            ids.openEditQty?.focus();
            ids.openEditQty?.select();
        }, 0);
    }

    function closeOpenEditModal() {
        editingOpenPositionImportId = "";
        ids.openEditOverlay?.classList.remove("show");
        ids.openEditModal?.classList.remove("show");
        ids.openEditModal?.setAttribute("aria-hidden", "true");
        setStatus(ids.openEditStatus, "", "");
    }

    async function saveOpenEditQty() {
        const importId = String(editingOpenPositionImportId || "").trim();
        const qty = Math.floor(Number(ids.openEditQty?.value || 0));
        if (!importId) {
            throw new Error("Select an open position to edit.");
        }
        if (!(qty > 0)) {
            throw new Error("Qty must be greater than 0.");
        }
        const objPayload = { importId: importId, qty: qty };
        const vEntryRaw = ids.openEditEntry instanceof HTMLInputElement ? String(ids.openEditEntry.value || "").trim() : "";
        if (vEntryRaw !== "") {
            const vEntry = Number(vEntryRaw);
            if (!Number.isFinite(vEntry) || !(vEntry > 0)) {
                throw new Error("Enter a valid entry price.");
            }
            objPayload.entryPrice = vEntry;
        }
        const vTpRaw = ids.openEditTpPct instanceof HTMLInputElement ? String(ids.openEditTpPct.value || "").trim() : "";
        if (vTpRaw !== "" && ids.openEditTpWrap instanceof HTMLElement && ids.openEditTpWrap.style.display !== "none") {
            const vTp = Number(vTpRaw);
            if (!Number.isFinite(vTp) || vTp < 1 || vTp > 100) {
                throw new Error("TP % must be between 1 and 100.");
            }
            objPayload.takeProfitDelta = Math.round(vTp);
        }
        const vSlRaw = ids.openEditSlPct instanceof HTMLInputElement ? String(ids.openEditSlPct.value || "").trim() : "";
        if (vSlRaw !== "" && ids.openEditSlWrap instanceof HTMLElement && ids.openEditSlWrap.style.display !== "none") {
            const vSl = Number(vSlRaw);
            if (!Number.isFinite(vSl) || vSl < 1 || vSl > 100) {
                throw new Error("SL % must be between 1 and 100.");
            }
            objPayload.stopLossDelta = Math.round(vSl);
        }
        setStatus(ids.openEditStatus, "Saving...", "info");
        const objResult = await postJson(`${endpointBase}/open-positions/update-qty`, objPayload);
        const trackedPayload = objResult?.data?.trackedOpenPositions || null;
        if (trackedPayload) {
            renderOpenPositions(trackedPayload);
        }
        closeOpenEditModal();
        setStatus(ids.pageStatus, String(objResult?.message || "Open position qty updated."), "success");
        await Promise.all([
            loadAccountSummary().catch(function () { return undefined; }),
            loadEvents().catch(function () { return undefined; })
        ]);
        return objResult;
    }

    async function saveClosedEditQty() {
        const closeId = String(editingClosedPositionCloseId || "").trim();
        const qty = Math.max(0, Math.floor(Number(ids.closedEditQty?.value || 0)));
        if (!closeId) {
            throw new Error("Select a closed position to edit.");
        }
        if (!(qty > 0)) {
            throw new Error("Qty must be greater than 0.");
        }
        const objResult = await updateSavedClosedPositionQty(closeId, qty);
        await Promise.all([
            loadClosedPositions().catch(function () { return undefined; }),
            loadClosedAltPositions().catch(function () { return undefined; }),
            loadAccountSummary().catch(function () { return undefined; }),
            loadEvents().catch(function () { return undefined; })
        ]);
        closeClosedEditModal();
        return objResult;
    }

    function renderImportablePositions(rows) {
        importablePositions = Array.isArray(rows) ? rows : [];
        if (!ids.importList) {
            return;
        }
        if (!importablePositions.length) {
            ids.importList.innerHTML = `<div class="rolling-demo-event-empty">${escapeHtml(importableEmptyText)}</div>`;
            return;
        }
        ids.importList.innerHTML = importablePositions.map(function (row) {
            return `
                <label class="rolling-live-import-item">
                    <input type="checkbox" class="rolling-live-import-checkbox" value="${escapeHtml(String(row.importId || ""))}" />
                    <div>
                        <div class="rolling-live-import-head">
                            <strong>${escapeHtml(String(row.contractName || "-"))}</strong>
                            <span>${escapeHtml(String(row.side || "-"))}</span>
                        </div>
                        <div class="rolling-live-import-metrics">
                            <span>Qty: ${escapeHtml(fmt(row.qty, 0))}</span>
                            <span>Entry: ${escapeHtml(fmt(row.entryPrice, 2))}</span>
                            <span>Mark: ${escapeHtml(fmt(row.markPrice, 2))}</span>
                        </div>
                    </div>
                </label>
            `;
        }).join("");
    }

    async function loadImportablePositions() {
        await checkConnection();
        if (!canUseLiveActions()) {
            throw new Error(isCoveredMode
                ? "Delta connection is not healthy enough to import live option positions."
                : "Delta connection is not healthy enough to import live futures positions.");
        }
        const objResult = await getJson(`${endpointBase}/open-positions/importable`);
        const arrPositions = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
        renderImportablePositions(arrPositions);
        setStatus(
            ids.importStatus,
            arrPositions.length
                ? ""
                : (isCoveredMode
                    ? "No live option positions were returned for the selected symbol."
                    : "No live futures positions were returned for the selected symbol."),
            arrPositions.length ? "" : "warning"
        );
        openImportModal();
    }

    async function refreshImportablePositionsSilently() {
        if (!canUseLiveActions()) {
            return [];
        }
        const objResult = await getJson(`${endpointBase}/open-positions/importable`);
        const arrPositions = Array.isArray(objResult?.data?.positions) ? objResult.data.positions : [];
        renderImportablePositions(arrPositions);
        return arrPositions;
    }

    async function applyImportedPositions() {
        const selectedIds = Array.from(document.querySelectorAll(".rolling-live-import-checkbox"))
            .filter(function (node) {
                return node instanceof HTMLInputElement && node.checked;
            })
            .map(function (node) {
                return String(node.value || "").trim();
            });
        const selectedRows = importablePositions.filter(function (row) {
            return selectedIds.includes(String(row.importId || "").trim());
        });
        if (!selectedRows.length) {
            throw new Error(isCoveredMode
                ? "Select at least one live option position to import."
                : "Select at least one live futures position to import.");
        }
        const oldestOpenedAt = selectedRows.reduce(function (oldest, row) {
            const currentOpenedAt = new Date(String(row?.openedAt || ""));
            if (!(currentOpenedAt instanceof Date) || Number.isNaN(currentOpenedAt.getTime())) {
                return oldest;
            }
            if (!oldest || Number.isNaN(oldest.getTime()) || currentOpenedAt.getTime() < oldest.getTime()) {
                return currentOpenedAt;
            }
            return oldest;
        }, null);
        const objResult = await saveImportedPositions(selectedRows);
        if (ids.closedFromDate instanceof HTMLInputElement && !isCoveredMode) {
            const vClosedFromDate = formatDateTimeInputValue(oldestOpenedAt);
            if (vClosedFromDate) {
                ids.closedFromDate.value = vClosedFromDate;
                await saveProfile();
            }
        }
        await Promise.all([
            loadClosedPositions().catch(function () { return undefined; }),
            loadSavedOpenPositions().catch(function () { return undefined; }),
            loadRuntimeStatus().catch(function () { return undefined; }),
            loadEvents().catch(function () { return undefined; })
        ]);
        closeImportModal();
        return objResult;
    }

    async function runKillSwitch() {
        return postJson(`${endpointBase}/kill-switch`, {});
    }

    async function copyWhitelistIp() {
        const ip = String(ids.whitelistIpValue?.textContent || "").trim();
        if (!ip || ip === "-") {
            throw new Error("Whitelist IP is not available yet. Run connection check first.");
        }
        await navigator.clipboard.writeText(ip);
        return ip;
    }

    function startConnectionPolling() {
        if (connectionPollTimer) {
            clearInterval(connectionPollTimer);
        }
        connectionPollTimer = setInterval(function () {
            if (!selectedApiProfileId) {
                return;
            }
            void Promise.all([
                loadProfile().catch(function () { return undefined; }),
                loadConnectionStatus(),
                loadRuntimeStatus(),
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadLiveFuturesPositions().catch(function () { return undefined; })
            ]).then(function () {
                if (!autoTraderEnabled) {
                    return;
                }
                return Promise.all([
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (_error) {
            });
        }, 30000);
    }

    function startConfirmationPolling() {
        if (!isCoveredMode || isPaperDemoVariant || isAutoConfirmLiveActionsEnabled()) {
            return;
        }
        if (confirmationPollTimer) {
            clearInterval(confirmationPollTimer);
        }
        confirmationPollTimer = setInterval(function () {
            void loadRuntimeStatus().catch(function () { return undefined; });
        }, 5000);
    }

    applySymbolDefaults();
    applyExpiryModeDefaults(true);
    if (ids.engineStatus) {
        ids.engineStatus.textContent = "Idle";
    }
    if (ids.openRenkoSignal) {
        ids.openRenkoSignal.textContent = modeLabel;
    }
    resetRenkoFeedState(undefined, false);
    resetEmaFeedState(undefined, false);
    setButtonsEnabled();
    connectRenkoFeedSocket();
    connectStrangleDemoOpenPositionsSocket();
    connectCalendarSpreadOpenPositionsSocket();
    startOpenPositionsStalenessMonitor();
    applyCalendarSpreadAlertDeepLink();
    void loadLiveFuturesPositions().catch(function () { return undefined; });

    ids.symbol?.addEventListener("change", function () {
        captureRenkoBaseValueForCurrentSymbol();
        applySymbolDefaults();
        syncRenkoBaseValueForSymbol(getCurrentSelectedSymbol());
        resetRenkoFeedState("Symbol changed. Waiting for fresh Renko base price.", false);
        resetEmaFeedState("Symbol changed. EMA history is waiting for the next crossover.");
        queueProfileSave();
        connectRenkoFeedSocket();
        connectStrangleDemoOpenPositionsSocket();
        connectCalendarSpreadOpenPositionsSocket();
        const refreshTasks = [
            loadAccountSummary().catch(function () { return undefined; }),
            loadClosedPositions().catch(function () { return undefined; }),
            loadLiveFuturesPositions().catch(function () { return undefined; })
        ];
        if (isDemoVariant && ids.indicatorCard) {
            refreshTasks.unshift(loadOptionsDemoIndicator().catch(function () { return undefined; }));
        }
        if (isDemoVariant && ids.emaFeedStatus) {
            renderEmaFeedFromCurrentState();
        }
        void Promise.all(refreshTasks);
    });
    ids.indicatorRefreshButton?.addEventListener("click", function () {
        void loadOptionsDemoIndicator().catch(function () { return undefined; });
    });
    ids.indicatorRefreshInput?.addEventListener("change", function () {
        scheduleIndicatorAutoRefresh();
        void loadOptionsDemoIndicator().catch(function () { return undefined; });
    });
    ids.indicatorRefreshInput?.addEventListener("input", function () {
        scheduleIndicatorAutoRefresh();
    });
    ids.emaRefreshButton?.addEventListener("click", function () {
        renderEmaFeedFromCurrentState();
    });
    ids.emaClearButton?.addEventListener("click", function () {
        const currentSymbol = getCurrentSelectedSymbol();
        emaHistoryBySymbol[currentSymbol] = [];
        renderEmaFeedFromCurrentState();
        void saveProfile().then(function () {
            setStatus(ids.pageStatus, "EMA history cleared.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear EMA history.", "danger");
        });
    });
    ids.resetDefaultsButton?.addEventListener("click", function () {
        void resetManualTraderDefaults().then(function () {
            setStatus(ids.pageStatus, `${manualTraderLabel} defaults restored for this user.`, "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : `Unable to reset ${manualTraderLabel} defaults.`, "danger");
        });
    });
    ids.showSavedProfileButton?.addEventListener("click", function () {
        void showSavedManualTraderProfile().then(function () {
            setStatus(ids.pageStatus, `Saved ${manualTraderLabel} values loaded from DB.`, "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : `Unable to load saved ${manualTraderLabel} values.`, "danger");
        });
    });
    ids.startQty?.addEventListener("blur", function () {
        if (isCoveredMode && ids.startQty instanceof HTMLInputElement) {
            ids.startQty.value = String(clampCoveredMultiplierValue(ids.startQty.value));
        }
        syncQtyFromStartQty();
        queueProfileSave();
    });
    ids.calculateStartQtyButton?.addEventListener("click", function () {
        void calculateRecommendedStartQty().then(function (objResult) {
            const objData = objResult?.data || {};
            const vQty = Math.max(0, Math.floor(Number(objData.recommendedQty || 0)));
            if (!(ids.startQty instanceof HTMLInputElement)) {
                return;
            }
            if (vQty < (isCoveredMode ? 2 : 1)) {
                setStatus(ids.pageStatus, String(objResult?.message || (isCoveredMode ? "Available Balance is too low for the selected multiplier estimate." : "Available Balance is too low for a safe Start Qty estimate.")), "warning");
                return;
            }
            ids.startQty.value = String(isCoveredMode ? clampCoveredMultiplierValue(vQty) : vQty);
            syncQtyFromStartQty();
            return saveProfile().then(function () {
                const vMessage = String(objResult?.message || (isCoveredMode ? `Estimated Multiplier ${vQty}.` : `Estimated Start Qty ${vQty}.`)).trim();
                setStatus(ids.pageStatus, `${vMessage} ${isCoveredMode ? "Multiplier" : "Start Qty"} has been updated.`, "success");
            });
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : `Unable to calculate ${isCoveredMode ? "Multiplier" : "Start Qty"}.`, "danger");
        });
    });
    ids.futureOrderType?.addEventListener("change", queueProfileSave);
    ids.futuresTradeSide?.addEventListener("change", queueProfileSave);
    ids.onlyDeltaNeutral?.addEventListener("change", function () {
        syncNeutralModeCheckboxes("only");
        updateNeutralBadges(lastNeutralStatus);
        queueProfileSave();
    });
    ids.rangeDeltaNeutral?.addEventListener("change", function () {
        syncNeutralModeCheckboxes("range");
        updateNeutralBadges(lastNeutralStatus);
        queueProfileSave();
    });
    ids.gammaAwareNeutral?.addEventListener("change", function () {
        syncNeutralModeCheckboxes("gamma");
        updateNeutralBadges(lastNeutralStatus);
        queueProfileSave();
    });
    [
        ids.bsFutQty,
        // Option Hedged Futures Futures qty (page-local only, persisted like other controls).
        ids.futQty,
        ids.futQtyMultiType,
        ids.futLoss2Recover,
        ids.futNextQty,
        // Option Hedged Futures Hedge controls (page-local only, persisted like other controls).
        ids.hedgeType,
        ids.hedgeSideSame,
        ids.hedgeSideOpp,
        ids.hedgeEntryPct,
        ids.hedgeExitPct,
        ids.hedgeQtyDelta,
        ids.hedgeLossRecoveryPct,
        ids.hedgeCloseFutureOnSl,
        ids.futuresLadderStepPoints,
        ids.futuresLadderGridOffsetPoints,
        ids.futuresLadderOrderOffsetPoints,
        ids.futuresLadderCancelOffsetPoints,
        ids.futuresLadderStopLossPoints,
        ids.futuresLadderTakeProfitPoints,
        ids.futuresLadderTrailingEnabled,
        ids.futuresLadderTrailingStopPoints,
        ids.futuresLadderTrailingActivatePoints,
        ids.minusDelta,
        ids.plusDelta,
        ids.closeNetProfitBrokerage,
        ids.brokerageMultiplier,
        ids.profitCloseTimerInput,
        ids.reEnterBrok,
        ids.closeBlockedMargin,
        ids.blockedMarginPct,
        ids.closePosPnlAboveBrokerage,
        ids.closePosPnlAboveBrokerageX,
        ids.reEnterBlock,
        ids.strangleDeltaDiffReplaceEnabled,
        ids.strangleDeltaDiffReplacePct,
        ids.buyHedgeOppositeLegOnGate,
        ids.strangleReopenAtNewD,
        ids.sameSideLegIncrementEnabled,
        ids.allowDuplicateContracts,
        ids.placeOppositeTrades,
        ids.renkoEnabled,
        ids.renkoBoxSize,
        usesDeltaRenkoStyleFeedControls() ? null : ids.renkoEmaEnabled,
        usesDeltaRenkoStyleFeedControls() ? null : ids.renkoEmaLength,
        ids.autoConfirmLiveActions
    ].forEach(function (node) {
        node?.addEventListener("change", queueProfileSave);
        node?.addEventListener("change", function () {
            syncLocalProfitClosePendingFromOpenPositions();
            restartProfitCloseCountdown();
        });
        if (node instanceof HTMLInputElement && node.type !== "checkbox") {
            node.addEventListener("input", queueProfileSave);
            node.addEventListener("input", function () {
                if (node === ids.profitCloseTimerInput) {
                    ids.profitCloseTimerInput.value = String(clampProfitCloseConfirmationSecondsValue(ids.profitCloseTimerInput.value));
                }
                syncLocalProfitClosePendingFromOpenPositions();
                restartProfitCloseCountdown();
            });
        }
    });
    ids.autoTraderOffOnProfitClose?.addEventListener("change", queueProfileSave);
    ids.autoConfirmLiveActions?.addEventListener("change", function () {
        queueProfileSave();
        renderPendingLiveConfirmation();
        if (isAutoConfirmLiveActionsEnabled()) {
            if (confirmationPollTimer) {
                clearInterval(confirmationPollTimer);
                confirmationPollTimer = null;
            }
        }
        else {
            startConfirmationPolling();
        }
    });
    [ids.strangleDeltaDiffReplaceEnabled, ids.strangleDeltaDiffReplacePct].forEach(function (node) {
        node?.addEventListener("change", function () {
            renderCoveredHedgeGateSummary(displayedPositions);
        });
        if (node instanceof HTMLInputElement && node.type !== "checkbox") {
            node.addEventListener("input", function () {
                renderCoveredHedgeGateSummary(displayedPositions);
            });
        }
    });
    [ids.sameSideLegIncrementEnabled, ids.allowDuplicateContracts, ids.placeOppositeTrades, ids.alternatingLegRestrictionEnabled, ids.openIfLastPnlNegative].forEach(function (node) {
        node?.addEventListener("change", function () {
            syncQtyFromStartQty();
            queueProfileSave();
        });
    });
    function normalizeLossReenterThresholdInput(node) {
        const vRaw = Number(node instanceof HTMLInputElement ? node.value : 1000);
        if (!Number.isFinite(vRaw) || !(vRaw > 0)) {
            return "1000";
        }
        return String(Math.max(1, Math.round(vRaw * 100) / 100));
    }

    function applyCalendarSpreadAlertDeepLink() {
        let vParams;
        try {
            vParams = new URLSearchParams(window.location.search || "");
        }
        catch (_error) {
            return;
        }
        const vAlertType = String(vParams.get("alert") || "").trim().toLowerCase();
        const vContract = String(vParams.get("contract") || "").trim();
        const vLoss = String(vParams.get("loss") || "").trim();
        const vNextAction = String(vParams.get("next") || "").trim();
        if (vAlertType !== "loss") {
            return;
        }
        // Deep link from the Optionyze Mobile loss alert: surface the open
        // positions and highlight the contract that triggered the alert.
        const vMessage = vContract
            ? `${vContract} breached the loss limit${vLoss ? ` (down ${vLoss} USD)` : ""}. ${vNextAction === "re_entered" ? "It was re-entered from Row settings." : "Re-entry is queued and retrying."}`
            : "A position breached the loss limit.";
        setStatus(ids.pageStatus, vMessage, vNextAction === "re_entered" ? "warning" : "danger");
        if (vContract) {
            ids.openPositionsBody?.querySelectorAll("tr").forEach(function (row) {
                if (String(row.textContent || "").includes(vContract)) {
                    row.classList.add("rolling-demo-open-row-inactive");
                }
            });
        }
        window.setTimeout(function () {
            document.getElementById("calendarSpreadOpenPositions")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 400);
    }

    // Removed blocks (option-hedged-futures cleanup): no DOM nodes, no listeners.
    // ids.linkRowQtyToMultiplier?.addEventListener("change", function () {
    //     // Re-link immediately so the Row Qty values visibly follow the Multiplier.
    //     syncQtyFromStartQty();
    //     queueProfileSave();
    // });
    // ids.autoRolloverT2BuyEnabled?.addEventListener("change", function () {
    //     queueProfileSave();
    // });
    // [ids.autoReenterOnLossEnabled, ids.lossReenterThreshold].forEach(function (node) {
    //     node?.addEventListener("change", function () {
    //         queueProfileSave();
    //     });
    // });
    // ids.lossReenterThreshold?.addEventListener("blur", function () {
    //     setInputValue(ids.lossReenterThreshold, normalizeLossReenterThresholdInput(ids.lossReenterThreshold));
    //     queueProfileSave();
    // });
    [
        ids.renkoEnabled,
        ids.renkoBoxSize,
        ids.renkoBaseValue,
        usesDeltaRenkoStyleFeedControls() ? null : ids.renkoEmaEnabled,
        usesDeltaRenkoStyleFeedControls() ? null : ids.renkoEmaLength
    ].forEach(function (node) {
        node?.addEventListener("change", function () {
            if (ids.renkoBoxSize instanceof HTMLInputElement) {
                ids.renkoBoxSize.value = String(clampRenkoBoxSizeValue(ids.renkoBoxSize.value));
            }
            if (ids.renkoEmaLength instanceof HTMLInputElement) {
                ids.renkoEmaLength.value = String(clampRenkoEmaLengthValue(ids.renkoEmaLength.value));
            }
            captureRenkoBaseValueForCurrentSymbol();
            if (!getRenkoEmaEnabled()) {
                setRenkoEmaDisplay(Number.NaN, false);
            }
            resetRenkoFeedState(getRenkoFeedEnabled()
                ? "Renko feed updated. Waiting for fresh box color."
                : "Renko feed is OFF.");
            renderDemoRenkoFeedFromCurrentState();
            queueProfileSave();
        });
        if (node instanceof HTMLInputElement && node.type !== "checkbox") {
            if (node === ids.renkoBoxSize) {
                node.addEventListener("input", function () {
                    ids.renkoBoxSize.value = String(clampRenkoBoxSizeValue(ids.renkoBoxSize.value));
                    resetRenkoFeedState("Renko box size changed. Waiting for fresh box color.");
                    renderDemoRenkoFeedFromCurrentState();
                    queueProfileSave();
                });
            }
            else if (node === ids.renkoEmaLength) {
                node.addEventListener("input", function () {
                    ids.renkoEmaLength.value = String(clampRenkoEmaLengthValue(ids.renkoEmaLength.value));
                    renderDemoRenkoFeedFromCurrentState();
                    queueProfileSave();
                });
                node.addEventListener("blur", function () {
                    ids.renkoEmaLength.value = String(clampRenkoEmaLengthValue(ids.renkoEmaLength.value));
                    renderDemoRenkoFeedFromCurrentState();
                    void saveProfile().catch(function (_error) {
                    });
                });
            }
            else if (node === ids.renkoBaseValue) {
                node.addEventListener("blur", function () {
                    captureRenkoBaseValueForCurrentSymbol();
                    resetRenkoFeedState("Renko base value changed. Waiting for fresh box color.");
                    renderDemoRenkoFeedFromCurrentState();
                    queueProfileSave();
                });
            }
        }
    });
    getSupportedOptionRowIndexes().forEach(function (rowIndex) {
        const nodes = getOptionRowNodes(rowIndex);
        [
            nodes.legs,
            nodes.qty,
            nodes.newD,
            nodes.reD,
            nodes.tpD,
            nodes.slD,
            nodes.reEnter,
            nodes.oppLegPct,
            nodes.reEntryMethodNewD1,
            nodes.reEntryMethodOppLeg1
        ].forEach(function (node) {
            node?.addEventListener("change", function () {
                if (node === nodes.oppLegPct || node === nodes.reEntryMethodNewD1 || node === nodes.reEntryMethodOppLeg1) {
                    if (nodes.oppLegPct?.parentElement) {
                        nodes.oppLegPct.parentElement.style.display =
                            (nodes.reEntryMethodOppLeg1.checked === true) ? "" : "none";
                    }
                }
                queueProfileSave();
            });
            if (node instanceof HTMLInputElement && node.type !== "checkbox") {
                node.addEventListener("input", queueProfileSave);
            }
        });
        nodes.action?.addEventListener("change", function () {
            syncQtyFromStartQty();
            renderCoveredHedgeGateSummary(displayedPositions);
            queueProfileSave();
        });
        // Editing a Row Qty always means independent sizing: unlink first, then
        // only refresh derived summaries. syncQtyFromStartQty() is intentionally
        // skipped here so the typed value is never overwritten.
        nodes.qty?.addEventListener("change", function () {
            unlinkRowQtyOnManualEdit();
            if (!isCoveredMode) {
                return;
            }
            renderCoveredHedgeGateSummary(displayedPositions);
            queueProfileSave();
        });
        if (nodes.qty instanceof HTMLInputElement) {
            nodes.qty.addEventListener("input", function () {
                unlinkRowQtyOnManualEdit();
                if (!isCoveredMode) {
                    return;
                }
                renderCoveredHedgeGateSummary(displayedPositions);
                queueProfileSave();
            });
        }
        nodes.expiryMode?.addEventListener("change", function () {
            applyExpiryModeDefaults(true, rowIndex);
            queueProfileSave();
        });
        nodes.expiryDate?.addEventListener("change", queueProfileSave);
    });
    ids.telegramEventCheckboxes.forEach(function (checkbox) {
        checkbox.addEventListener("change", queueProfileSave);
    });
    ids.closedFromDate?.addEventListener("change", function () {
        void saveProfile().then(function () {
            return Promise.all([
                loadClosedPositions().catch(function () { return undefined; }),
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadRuntimeStatus().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to update Closed Positions start date.", "danger");
        });
    });
    ids.closedToDate?.addEventListener("change", function () {
        void saveProfile().then(function () {
            return loadClosedPositions();
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to filter closed positions.", "danger");
        });
    });
ids.closedAltFromDate?.addEventListener("change", function () {
        void loadClosedAltPositions().catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to update Closed Positions start date.", "danger");
        });
    });
    ids.closedAltToDate?.addEventListener("change", function () {
        void loadClosedAltPositions().catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to filter closed positions.", "danger");
        });
    });
    ids.closedAltClearFiltersButton?.addEventListener("click", function () {
        if (ids.closedAltFromDate instanceof HTMLInputElement) {
            ids.closedAltFromDate.value = "";
        }
        if (ids.closedAltToDate instanceof HTMLInputElement) {
            ids.closedAltToDate.value = "";
        }
        void loadClosedAltPositions().catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear closed-position filters.", "danger");
        });
    });
    ids.closedAltRefreshButton?.addEventListener("click", function () {
        void loadClosedAltPositions().then(function () {
            setStatus(ids.pageStatus, "Closed-position history refreshed.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh closed positions.", "danger");
        });
    });
    ids.closedAltClearButton?.addEventListener("click", function () {
        const confirmed = window.confirm("Clear all Futures Closed Positions for this demo page? Options Closed Positions will be kept.");
        if (!confirmed) {
            return;
        }
        void clearSavedFuturesClosedPositions().then(function () {
            renderClosedAltPositions([]);
            return Promise.all([
                loadClosedAltPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, "Futures closed positions cleared.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear closed positions.", "danger");
        });
    });
    ids.optionsClosedRefreshButton?.addEventListener("click", function () {
        void loadOptionsClosedPositions().then(function () {
            setStatus(ids.pageStatus, "Options closed positions refreshed.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh options closed positions.", "danger");
        });
    });
    ids.optionsClosedClearButton?.addEventListener("click", function () {
        const confirmed = window.confirm("Clear all Options Closed Positions for this demo page? Futures Closed Positions will be kept.");
        if (!confirmed) {
            return;
        }
        void clearSavedOptionsClosedPositions().then(function () {
            renderOptionsClosedPositions([]);
            return Promise.all([
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, "Options closed positions cleared.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear options closed positions.", "danger");
        });
    });
    [ids.brok2Rec, ids.yet2Recover].forEach(function (node) {
        node?.addEventListener("change", function () {
            void saveRecoveryMetricsOverride().then(function (objResult) {
                setStatus(ids.pageStatus, String(objResult?.message || "Recovery metrics updated."), "success");
                return Promise.all([
                    loadRuntimeStatus().catch(function () { return undefined; }),
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to update recovery metrics.", "danger");
            });
        });
    });
    ids.recalculateTotalPnlButton?.addEventListener("click", function () {
        void recalculateTotalPnlFromHistory().then(function (objResult) {
            setStatus(ids.pageStatus, String(objResult?.message || "Total PnL recalculated from Delta history."), "success");
            return Promise.all([
                loadRuntimeStatus().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to recalculate Total PnL from Delta history.", "danger");
        });
    });
    ids.apiProfile?.addEventListener("change", function () {
        void saveProfile().then(function () {
            return checkConnection();
        }).then(function () {
            return Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; }),
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadLiveFuturesPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to load live account data.", "danger");
        });
    });
    ids.checkConnectionButton?.addEventListener("click", function () {
        if (ids.checkConnectionButton instanceof HTMLButtonElement) {
            ids.checkConnectionButton.disabled = true;
        }
        setStatus(ids.pageStatus, "Refreshing Exchange Connection...", "info");
        void refreshExchangeConnectionSection().then(function () {
            setStatus(ids.pageStatus, "Delta connection checked.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to check Delta connection.", "danger");
        }).finally(function () {
            if (ids.checkConnectionButton instanceof HTMLButtonElement) {
                ids.checkConnectionButton.disabled = false;
            }
        });
    });
    if (!isPaperDemoVariant && ids.confirmationSound instanceof HTMLInputElement) {
        ids.confirmationSound.checked = confirmationSoundEnabled;
        const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
        if (typeof AudioContextConstructor !== "function") {
            ids.confirmationSound.checked = false;
            ids.confirmationSound.disabled = true;
            ids.confirmationSound.title = "Confirmation sounds are not supported by this browser.";
        }
        ids.confirmationSound.addEventListener("change", function () {
            confirmationSoundEnabled = ids.confirmationSound instanceof HTMLInputElement
                ? ids.confirmationSound.checked
                : true;
            saveConfirmationSoundPreference();
            if (!confirmationSoundEnabled) {
                queuedConfirmationSoundActionId = "";
                return;
            }
            const vPendingActionId = String(pendingLiveConfirmation?.actionId || "").trim();
            if (vPendingActionId && vPendingActionId !== lastConfirmationSoundActionId) {
                queuedConfirmationSoundActionId = vPendingActionId;
            }
            void unlockConfirmationAudio();
        });
    }
    if (!isPaperDemoVariant) {
        document.addEventListener("pointerdown", function () {
            void unlockConfirmationAudio();
        }, { once: true, capture: true });
        document.addEventListener("keydown", function () {
            void unlockConfirmationAudio();
        }, { once: true, capture: true });
    }
    ids.confirmActionButton?.addEventListener("click", function () {
        void confirmPendingLiveAction().then(function (objResult) {
            return Promise.all([
                loadRuntimeStatus(),
                loadAccountSummary().catch(function () { return undefined; }),
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadProfile()
                    .then(function () { return loadClosedPositions(); })
                    .catch(function () { return undefined; })
            ]).then(function () {
                setStatus(ids.pageStatus, String(objResult?.message || "Live action confirmed."), "success");
            });
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to confirm the live action.", "danger");
        });
    });
    ids.rejectActionButton?.addEventListener("click", function () {
        void rejectPendingLiveAction().then(function (objResult) {
            return Promise.all([
                loadRuntimeStatus(),
                loadEvents().catch(function () { return undefined; })
            ]).then(function () {
                setStatus(ids.pageStatus, String(objResult?.message || "Live action rejected."), "warning");
            });
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to reject the live action.", "danger");
        });
    });
    ids.autoTraderButton?.addEventListener("click", function () {
        void checkConnection().then(function () {
            if (!canUseLiveActions()) {
                throw new Error("Delta connection is not healthy enough to change live auto trader state.");
            }
            return toggleAutoTrader();
        }).then(function () {
            return Promise.all([
                loadRuntimeStatus(),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, autoTraderEnabled ? "Live auto trader enabled." : "Live auto trader disabled.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to change live auto trader state.", "danger");
        });
    });
    ids.sellFutureButton?.addEventListener("click", function () {
        void placeManualFuture("SELL").then(function (objResult) {
            const objData = objResult?.data || {};
            const objOrder = objData.order || {};
            const trackedPayload = objData.trackedOpenPositions || null;
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = objResult?.message || "SELL future live order placed.";
            const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, vTone);
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL FUT order.", "danger");
        });
    });
    ids.buyFutureButton?.addEventListener("click", function () {
        void placeManualFuture("BUY").then(function (objResult) {
            const objData = objResult?.data || {};
            const objOrder = objData.order || {};
            const trackedPayload = objData.trackedOpenPositions || null;
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = objResult?.message || "BUY future live order placed.";
            const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, vTone);
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY FUT order.", "danger");
        });
    });
    ids.buyFutButton?.addEventListener("click", function () {
        void placeManualFuture("BUY", ids.futNextQty?.value).then(function (objResult) {
            const objData = objResult?.data || {};
            const objOrder = objData.order || {};
            const trackedPayload = objData.trackedOpenPositions || null;
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = objResult?.message || "BUY future order placed.";
            const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, vTone);
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY FUT order.", "danger");
        });
    });
    ids.sellFutButton?.addEventListener("click", function () {
        void placeManualFuture("SELL", ids.futNextQty?.value).then(function (objResult) {
            const objData = objResult?.data || {};
            const objOrder = objData.order || {};
            const trackedPayload = objData.trackedOpenPositions || null;
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = objResult?.message || "SELL future order placed.";
            const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, vTone);
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL FUT order.", "danger");
        });
    });
    ids.futuresRefreshButton?.addEventListener("click", function () {
        reconnectCalendarSpreadOpenPositionsSocket();
        void Promise.all([
            loadLiveFuturesPositions().catch(function () { return undefined; }),
            reconcileOpenPositions().catch(function () { return undefined; })
        ]).then(function () {
            setStatus(ids.pageStatus, "Live futures positions refreshed from Delta Exchange.", "success");
            return Promise.all([loadAccountSummary(), loadEvents()]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh futures open positions.", "danger");
        });
    });
    ids.futuresClearButton?.addEventListener("click", function () {
        const arrFutures = (Array.isArray(lastOpenPositionsPayload?.positions)
            ? lastOpenPositionsPayload.positions
            : displayedPositions
        ).filter(isCalendarSpreadFutureRow);
        if (!arrFutures.length) {
            setStatus(ids.pageStatus, "No futures open positions to clear.", "info");
            return;
        }
        const confirmed = window.confirm(`Clear all ${arrFutures.length} futures open position${arrFutures.length === 1 ? "" : "s"} locally? No Delta Exchange order will be placed. Options stay untouched.`);
        if (!confirmed) {
            return;
        }
        void Promise.all(arrFutures.map(function (row) {
            return deleteSavedOpenPosition(String(row?.importId || "").trim()).catch(function () { return undefined; });
        })).then(function () {
            setStatus(ids.pageStatus, "Futures open positions cleared locally.", "success");
            return Promise.all([
                loadSavedOpenPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear futures open positions.", "danger");
        });
    });
    ids.sellPeButton?.addEventListener("click", function () {
        void placeManualOption("sell", "pe", 1).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "SELL PE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL PE order.", "danger");
        });
    });
    ids.sellCeButton?.addEventListener("click", function () {
        void placeManualOption("sell", "ce", 1).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "SELL CE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL CE order.", "danger");
        });
    });
    ids.buyCeButton?.addEventListener("click", function () {
        void placeManualOption("buy", "ce", 1).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "BUY CE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY CE order.", "danger");
        });
    });
    ids.buyPeButton?.addEventListener("click", function () {
        void placeManualOption("buy", "pe", 1).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "BUY PE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY PE order.", "danger");
        });
    });
    ids.execStrategyButton?.addEventListener("click", function () {
        if (isCalendarSpreadPage) {
            // Exec Strategy places the paper positions described by the Manual
            // Trader settings (both rows), then the open-positions WebSocket
            // keeps the grid in sync from the option-hedged-futures partition.
            void executeCalendarSpreadStrategy().then(function (objSummary) {
                const vPlacedOrders = Number(objSummary?.placedOrders || 0);
                const arrPlacedRows = Array.isArray(objSummary?.placedRows) ? objSummary.placedRows : [];
                const arrErrors = Array.isArray(objSummary?.errors) ? objSummary.errors : [];
                const vRowsLabel = arrPlacedRows.length
                    ? ` (${arrPlacedRows.map(function (vRow) { return `Row ${vRow}`; }).join(", ")})`
                    : "";
                let vMessage = vPlacedOrders > 0
                    ? `Exec Strategy placed ${vPlacedOrders} paper option order${vPlacedOrders === 1 ? "" : "s"}${vRowsLabel}.`
                    : "Exec Strategy placed no paper option orders.";
                if (arrErrors.length) {
                    vMessage += ` ${arrErrors.join(" ")}`;
                }
                setStatus(ids.pageStatus, vMessage, arrErrors.length ? (vPlacedOrders > 0 ? "warning" : "danger") : "success");
                return Promise.all([
                    loadProfile()
                        .then(function () { return loadClosedPositions(); })
                        .catch(function () { return undefined; }),
                    loadAccountSummary(),
                    loadConnectionStatus(),
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to execute the strategy.", "danger");
            });
            return;
        }
        if (isCoveredMode && !isStrangleDemoPage) {
            setStatus(ids.pageStatus, "Covered live trades run only through Delta Renko-Style Feed or EMA Trigger while Auto Trader is ON.", "warning");
            return;
        }
        if (isDemoVariant) {
            setStatus(ids.pageStatus, `Exec Strategy is disabled on ${strategyLabel} for now.`, "warning");
            return;
        }
        if (isStrangleDemoPage) {
            void executeStrangleDemoStrategy().then(function (objSummary) {
                const vPlacedOrders = Number(objSummary?.placedOrders || 0);
                const arrErrors = Array.isArray(objSummary?.errors) ? objSummary.errors : [];
                let vMessage = vPlacedOrders > 0
                    ? `Exec Strategy placed ${vPlacedOrders} paper option order${vPlacedOrders === 1 ? "" : "s"} (Row 1 from CoinSwitch with delta above 0.40, Row 2 from Delta Exchange with CE -500 / PE +500 offset).`
                    : "Exec Strategy placed no paper option orders.";
                if (arrErrors.length) {
                    vMessage += ` ${arrErrors.join(" ")}`;
                }
                setStatus(ids.pageStatus, vMessage, arrErrors.length ? (vPlacedOrders > 0 ? "warning" : "danger") : "success");
                return Promise.all([
                    loadProfile()
                        .then(function () { return loadClosedPositions(); })
                        .catch(function () { return undefined; }),
                    loadAccountSummary(),
                    loadConnectionStatus(),
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to execute the paper strategy.", "danger");
            });
            return;
        }
        void executeStrategy(1).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objNeutralCheck = objResult?.data?.neutralCheck || {};
            const bHedgePlaced = Boolean(objNeutralCheck?.hedgePlaced);
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            const vMessage = String(objResult?.message || "Exec Strategy placed live option order(s).").trim();
            setStatus(ids.pageStatus, bHedgePlaced ? `${vMessage} Server-side neutrality hedge also executed.` : vMessage, "success");
            return Promise.all([
                loadProfile()
                    .then(function () { return loadClosedPositions(); })
                    .catch(function () { return undefined; }),
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to execute the live strategy.", "danger");
        });
    });
    ids.sellPeButton2?.addEventListener("click", function () {
        void placeManualOption("sell", "pe", 2).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "SELL PE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL PE order.", "danger");
        });
    });
    ids.sellCeButton2?.addEventListener("click", function () {
        void placeManualOption("sell", "ce", 2).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "SELL CE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place SELL CE order.", "danger");
        });
    });
    ids.buyCeButton2?.addEventListener("click", function () {
        void placeManualOption("buy", "ce", 2).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "BUY CE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY CE order.", "danger");
        });
    });
    ids.buyPeButton2?.addEventListener("click", function () {
        void placeManualOption("buy", "pe", 2).then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            const objOrder = objResult?.data?.order || {};
            const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
            const vMessage = String(objResult?.message || "BUY PE live option order placed.").trim();
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, "success");
            return Promise.all([
                loadAccountSummary(),
                loadConnectionStatus(),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to place BUY PE order.", "danger");
        });
    });
    ids.importButton?.addEventListener("click", function () {
        void loadImportablePositions().catch(function (error) {
            setStatus(ids.importStatus, error instanceof Error ? error.message : "Unable to load open positions.", "danger");
        });
    });
    ids.refreshOpenPositionsButton?.addEventListener("click", function () {
        reconnectCalendarSpreadOpenPositionsSocket();
        void reconcileOpenPositions().then(function (objResult) {
            setStatus(ids.pageStatus, objResult?.message || "Open positions reconciled with Delta Exchange.", "success");
            return Promise.all([loadAccountSummary(), loadEvents()]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh open positions.", "danger");
        });
    });
    ids.killSwitchButton?.addEventListener("click", function () {
        const confirmed = window.confirm(isCoveredMode
            ? "Kill switch will place reduce-only market close orders for all saved live option positions. Continue?"
            : "Kill switch will place reduce-only market close orders for all saved live futures positions. Continue?");
        if (!confirmed) {
            return;
        }
        void runKillSwitch().then(function (objResult) {
            const trackedPayload = objResult?.data?.trackedOpenPositions || null;
            if (trackedPayload) {
                renderOpenPositions(trackedPayload);
            }
            else {
                renderOpenPositions([]);
            }
            setStatus(ids.pageStatus, objResult?.message || "Live kill switch completed.", "success");
            return Promise.all([
                loadRuntimeStatus().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to execute live kill switch.", "danger");
        });
    });
    ids.refreshClosedPositionsButton?.addEventListener("click", function () {
        void loadClosedPositions().then(function (rows) {
            if (!(ids.updateRecoveryTotalsCheckbox instanceof HTMLInputElement) || !ids.updateRecoveryTotalsCheckbox.checked) {
                setStatus(ids.pageStatus, "Closed-position history refreshed.", "success");
                return null;
            }
            if (isCoveredMode) {
                return recalculateTotalPnlFromHistory();
            }
            const objTotals = calculateClosedPositionRecoveryTotals(rows);
            return updateRecoveryMetrics(objTotals.totalBrokerageToRecover, objTotals.totalPnl);
        }).then(function (objResult) {
            if (!objResult) {
                return;
            }
            if (ids.updateRecoveryTotalsCheckbox instanceof HTMLInputElement) {
                ids.updateRecoveryTotalsCheckbox.checked = false;
            }
            setStatus(ids.pageStatus, "Closed-position history refreshed and live recovery totals updated.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to load closed positions.", "danger");
        });
    });
    ids.clearClosedPositionsButton?.addEventListener("click", function () {
        const confirmed = window.confirm("Clear all Closed Positions for this demo page?");
        if (!confirmed) {
            return;
        }
        void clearSavedClosedPositions().then(function (objResult) {
            renderClosedPositions([]);
            if (ids.updateRecoveryTotalsCheckbox instanceof HTMLInputElement) {
                ids.updateRecoveryTotalsCheckbox.checked = false;
            }
            setStatus(ids.pageStatus, objResult?.message || "Closed positions cleared.", "success");
            return Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadProfile().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear closed positions.", "danger");
        });
    });
    ids.clearClosedFiltersButton?.addEventListener("click", function () {
        if (ids.closedFromDate instanceof HTMLInputElement) {
            ids.closedFromDate.value = "";
        }
        if (ids.closedToDate instanceof HTMLInputElement) {
            ids.closedToDate.value = "";
        }
        queueProfileSave();
        void loadClosedPositions().then(function () {
            setStatus(ids.pageStatus, "Closed-position filters cleared.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear closed-position filters.", "danger");
        });
    });
    ids.openPrevPageButton?.addEventListener("click", function () {
        if (openPositionsPage <= 1) {
            return;
        }
        openPositionsPage -= 1;
        renderOpenPositions(displayedPositions);
    });
    ids.openNextPageButton?.addEventListener("click", function () {
        const totalPages = Math.max(1, Math.ceil(displayedPositions.length / openPositionsPageSize));
        if (openPositionsPage >= totalPages) {
            return;
        }
        openPositionsPage += 1;
        renderOpenPositions(displayedPositions);
    });
    ids.openPageNumbers?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target.closest(".rolling-live-open-page-btn") : null;
        if (!(target instanceof HTMLButtonElement)) {
            return;
        }
        const page = Number(target.dataset.page || 0);
        if (!Number.isFinite(page) || page <= 0) {
            return;
        }
        openPositionsPage = page;
        renderOpenPositions(displayedPositions);
    });
    ids.closedPrevPageButton?.addEventListener("click", function () {
        if (closedPositionsPage <= 1) {
            return;
        }
        closedPositionsPage -= 1;
        renderClosedPositions(closedPositions);
    });
    ids.closedNextPageButton?.addEventListener("click", function () {
        const totalPages = Math.max(1, Math.ceil(closedPositions.length / closedPositionsPageSize));
        if (closedPositionsPage >= totalPages) {
            return;
        }
        closedPositionsPage += 1;
        renderClosedPositions(closedPositions);
    });
    ids.closedPageNumbers?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target.closest(".rolling-live-closed-page-btn") : null;
        if (!(target instanceof HTMLButtonElement)) {
            return;
        }
        const page = Number(target.dataset.page || 0);
        if (!Number.isFinite(page) || page <= 0) {
            return;
        }
        closedPositionsPage = page;
        renderClosedPositions(closedPositions);
    });
ids.closedAltPrevPageButton?.addEventListener("click", function () {
        if (closedAltPositionsPage <= 1) {
            return;
        }
        closedAltPositionsPage -= 1;
        renderClosedAltPositions(closedAltPositions);
    });
    ids.closedAltNextPageButton?.addEventListener("click", function () {
        const totalPages = Math.max(1, Math.ceil(closedAltPositions.length / closedPositionsPageSize));
        if (closedAltPositionsPage >= totalPages) {
            return;
        }
        closedAltPositionsPage += 1;
        renderClosedAltPositions(closedAltPositions);
    });
    ids.closedAltPageNumbers?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target.closest(".rolling-live-closed-page-btn") : null;
        if (!(target instanceof HTMLButtonElement)) {
            return;
        }
        const page = Number(target.dataset.page || 0);
        if (!Number.isFinite(page) || page <= 0) {
            return;
        }
        closedAltPositionsPage = page;
        renderClosedAltPositions(closedAltPositions);
    });
    ids.refreshEventsButton?.addEventListener("click", function () {
        void loadEvents().catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to refresh activity log.", "danger");
        });
    });
    ids.renkoRefreshButton?.addEventListener("click", function () {
        void Promise.all([
            loadAccountSummary().catch(function () { return undefined; }),
            loadRuntimeStatus().catch(function () { return undefined; })
        ]).then(function () {
            setStatus(ids.pageStatus, isDemoRenkoFeedMode() ? "Delta Renko feed refreshed." : "Renko feed refreshed.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : (isDemoRenkoFeedMode() ? "Unable to refresh Delta Renko feed." : "Unable to refresh Renko feed."), "danger");
        });
    });
    ids.renkoClearButton?.addEventListener("click", function () {
        const currentSymbol = getCurrentSelectedSymbol();
        const confirmed = window.confirm(`Clear the Renko feed for ${currentSymbol}?`);
        if (!confirmed) {
            return;
        }
        clearRenkoFeedForSymbol(currentSymbol);
        void saveProfile().then(function () {
            return Promise.all([
                loadAccountSummary().catch(function () { return undefined; }),
                loadRuntimeStatus().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, isDemoRenkoFeedMode() ? `Delta Renko feed cleared for ${currentSymbol}.` : `Renko feed cleared for ${currentSymbol}.`, "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : (isDemoRenkoFeedMode() ? "Unable to clear Delta Renko feed." : "Unable to clear Renko feed."), "danger");
        });
    });
    if (usesDeltaRenkoStyleFeedControls()) {
        [
            ids.renkoFeedEnabled,
            ids.renkoFeedTimeframe,
            ids.renkoFeedPriceSrc,
            ids.renkoEmaEnabled
        ].forEach(function (node) {
            node?.addEventListener("change", function () {
                renderDemoRenkoFeedFromCurrentState();
                saveProfileNowQuietly();
            });
        });
        ids.renkoFeedPts?.addEventListener("blur", function () {
            if (ids.renkoFeedPts instanceof HTMLInputElement) {
                ids.renkoFeedPts.value = String(Math.max(1, Math.floor(Number(ids.renkoFeedPts.value || 10) || 10)));
            }
            renderDemoRenkoFeedFromCurrentState();
            saveProfileNowQuietly();
        });
        ids.renkoFeedManualPrice?.addEventListener("blur", function () {
            renkoFeedManualPriceResetToken = String(Math.max(0, Math.floor(Number(renkoFeedManualPriceResetToken || 0)) + 1));
            renderDemoRenkoFeedFromCurrentState();
            saveProfileNowQuietly();
        });
        ids.renkoEmaLength?.addEventListener("blur", function () {
            if (ids.renkoEmaLength instanceof HTMLInputElement) {
                ids.renkoEmaLength.value = String(clampRenkoEmaLengthValue(ids.renkoEmaLength.value));
            }
            renderDemoRenkoFeedFromCurrentState();
            saveProfileNowQuietly();
        });
        ids.renkoUpdateButton?.addEventListener("click", function () {
            void saveProfile().then(function () {
                return Promise.all([
                    loadAccountSummary().catch(function () { return undefined; }),
                    loadRuntimeStatus().catch(function () { return undefined; })
                ]);
            }).then(function () {
                setStatus(ids.pageStatus, "Delta Renko settings updated.", "success");
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to update Delta Renko settings.", "danger");
            });
        });
        ids.renkoManualRedButton?.addEventListener("click", function () {
            if (!isDemoRenkoFeedMode() && !isCoveredLivePageMode()) {
                const currentSymbol = getCurrentSelectedSymbol();
                const currentRuntime = getDemoRenkoRuntimeForSymbol(currentSymbol);
                const anchorPrice = Number(currentRuntime.anchor || currentRuntime.fromPrice || renkoLastLivePrice || 0);
                setDemoRenkoRuntimeForSymbol(currentSymbol, {
                    ...currentRuntime,
                    lastColor: "R",
                    lastDir: -1,
                    anchor: Number.isFinite(anchorPrice) && anchorPrice > 0 ? anchorPrice : currentRuntime.anchor,
                    pointSize: Math.max(1, Math.floor(Number(ids.renkoFeedPts?.value || currentRuntime.pointSize || 10) || 10)),
                    priceSource: String(ids.renkoFeedPriceSrc?.value || currentRuntime.priceSource || "spot_price"),
                    timeframe: String(ids.renkoFeedTimeframe?.value || currentRuntime.timeframe || "5m")
                });
                appendRenkoHistoryEntry(currentSymbol, "red", anchorPrice, renkoLastLivePrice, anchorPrice, ids.renkoFeedPts?.value || "10");
                renderDemoRenkoFeedFromCurrentState();
                void saveProfile().then(function () {
                    setStatus(ids.pageStatus, "Manual Renko signal set to R.", "success");
                }).catch(function (error) {
                    setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to save manual Renko signal.", "danger");
                });
                return;
            }
            let manualSignalMessage = "Manual Renko signal set to R.";
            void postJson(`${endpointBase}/renko/manual-signal`, { signal: "R" }).then(function (result) {
                manualSignalMessage = String(result?.message || manualSignalMessage);
                return Promise.all([
                    loadAccountSummary().catch(function () { return undefined; }),
                    loadRuntimeStatus().catch(function () { return undefined; }),
                    loadProfile().catch(function () { return undefined; }),
                    loadSavedOpenPositions().catch(function () { return undefined; })
                ]);
            }).then(function () {
                setStatus(ids.pageStatus, manualSignalMessage, "success");
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to set manual Renko signal.", "danger");
            });
        });
        ids.renkoManualGreenButton?.addEventListener("click", function () {
            if (!isDemoRenkoFeedMode() && !isCoveredLivePageMode()) {
                const currentSymbol = getCurrentSelectedSymbol();
                const currentRuntime = getDemoRenkoRuntimeForSymbol(currentSymbol);
                const anchorPrice = Number(currentRuntime.anchor || currentRuntime.fromPrice || renkoLastLivePrice || 0);
                setDemoRenkoRuntimeForSymbol(currentSymbol, {
                    ...currentRuntime,
                    lastColor: "G",
                    lastDir: 1,
                    anchor: Number.isFinite(anchorPrice) && anchorPrice > 0 ? anchorPrice : currentRuntime.anchor,
                    pointSize: Math.max(1, Math.floor(Number(ids.renkoFeedPts?.value || currentRuntime.pointSize || 10) || 10)),
                    priceSource: String(ids.renkoFeedPriceSrc?.value || currentRuntime.priceSource || "spot_price"),
                    timeframe: String(ids.renkoFeedTimeframe?.value || currentRuntime.timeframe || "5m")
                });
                appendRenkoHistoryEntry(currentSymbol, "green", anchorPrice, renkoLastLivePrice, anchorPrice, ids.renkoFeedPts?.value || "10");
                renderDemoRenkoFeedFromCurrentState();
                void saveProfile().then(function () {
                    setStatus(ids.pageStatus, "Manual Renko signal set to G.", "success");
                }).catch(function (error) {
                    setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to save manual Renko signal.", "danger");
                });
                return;
            }
            let manualSignalMessage = "Manual Renko signal set to G.";
            void postJson(`${endpointBase}/renko/manual-signal`, { signal: "G" }).then(function (result) {
                manualSignalMessage = String(result?.message || manualSignalMessage);
                return Promise.all([
                    loadAccountSummary().catch(function () { return undefined; }),
                    loadRuntimeStatus().catch(function () { return undefined; }),
                    loadProfile().catch(function () { return undefined; }),
                    loadSavedOpenPositions().catch(function () { return undefined; })
                ]);
            }).then(function () {
                setStatus(ids.pageStatus, manualSignalMessage, "success");
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to set manual Renko signal.", "danger");
            });
        });
    }
    ids.renkoHistoryLog?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target : null;
        const deleteButton = target ? target.closest(".rolling-renko-delete-entry") : null;
        if (!(deleteButton instanceof HTMLButtonElement)) {
            return;
        }
        const entryIndex = Number(deleteButton.dataset.entryIndex || -1);
        const currentSymbol = getCurrentSelectedSymbol();
        const history = Array.isArray(renkoHistoryBySymbol[currentSymbol]) ? renkoHistoryBySymbol[currentSymbol].slice() : [];
        if (!Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex >= history.length) {
            setStatus(ids.pageStatus, "Unable to find the selected Renko feed entry.", "danger");
            return;
        }
        history.splice(entryIndex, 1);
        renkoHistoryBySymbol[currentSymbol] = history;
        renderRenkoHistory();
        void saveProfile().then(function () {
            setStatus(ids.pageStatus, `Renko feed entry deleted for ${currentSymbol}.`, "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to delete Renko feed entry.", "danger");
        });
    });
    ids.clearEventsButton?.addEventListener("click", function () {
        const confirmed = window.confirm("Clear all messages from the Activity Log?");
        if (!confirmed) {
            return;
        }
        void postJson(`${endpointBase}/events/clear`, {}).then(function (objResult) {
            renderEvents([]);
            setStatus(ids.pageStatus, objResult?.message || "Live activity log cleared.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear activity log.", "danger");
        });
    });
    ids.eventLog?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target : null;
        const deleteButton = target ? target.closest(".rolling-live-delete-event") : null;
        if (!(deleteButton instanceof HTMLButtonElement)) {
            return;
        }
        const eventId = String(deleteButton.dataset.eventId || "").trim();
        if (!eventId) {
            setStatus(ids.pageStatus, "Unable to find the selected activity log entry.", "danger");
            return;
        }
        void deleteEvent(eventId).then(function (objResult) {
            setStatus(ids.pageStatus, objResult?.message || "Activity log entry deleted.", "success");
            return loadEvents();
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to delete activity log entry.", "danger");
        });
    });
    ids.copyWhitelistIpButton?.addEventListener("click", function () {
        void copyWhitelistIp().then(function (ip) {
            setStatus(ids.pageStatus, `Whitelist IP copied: ${ip}`, "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to copy whitelist IP.", "warning");
        });
    });
    ids.importOverlay?.addEventListener("click", closeImportModal);
    ids.closeImportModalButton?.addEventListener("click", closeImportModal);
    ids.closedEditOverlay?.addEventListener("click", closeClosedEditModal);
    ids.closeOpenEditModalButton?.addEventListener("click", closeOpenEditModal);
    ids.openEditOverlay?.addEventListener("click", closeOpenEditModal);
    ids.saveOpenEditButton?.addEventListener("click", function () {
        ids.saveOpenEditButton.disabled = true;
        void saveOpenEditQty().then(function (objResult) {
            setStatus(ids.pageStatus, objResult?.message || "Open position qty updated.", "success");
        }).catch(function (error) {
            setStatus(ids.openEditStatus, error instanceof Error ? error.message : "Unable to update open position qty.", "danger");
        }).finally(function () {
            ids.saveOpenEditButton.disabled = false;
        });
    });
    ids.openEditQty?.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            ids.saveOpenEditButton?.click();
        }
        if (event.key === "Escape") {
            closeOpenEditModal();
        }
    });
    ids.closeClosedEditModalButton?.addEventListener("click", closeClosedEditModal);
    ids.saveClosedEditButton?.addEventListener("click", function () {
        void saveClosedEditQty().then(function (objResult) {
            setStatus(ids.pageStatus, objResult?.message || "Closed position qty updated.", "success");
        }).catch(function (error) {
            setStatus(ids.closedEditStatus, error instanceof Error ? error.message : "Unable to update closed position qty.", "danger");
        });
    });
    ids.closedEditQty?.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            ids.saveClosedEditButton?.click();
        }
        if (event.key === "Escape") {
            closeClosedEditModal();
        }
    });
    ids.applyImportedPositionsButton?.addEventListener("click", function () {
        void applyImportedPositions().then(function (objResult) {
            setStatus(
                ids.pageStatus,
                objResult?.message || (isCoveredMode ? "Imported live option positions saved." : "Imported live futures positions saved."),
                "success"
            );
            return Promise.all([loadAccountSummary(), loadEvents()]);
        }).catch(function (error) {
            setStatus(
                ids.importStatus,
                error instanceof Error ? error.message : (isCoveredMode ? "Unable to import live option positions." : "Unable to import live futures positions."),
                "danger"
            );
        });
    });
    ids.clearOpenPositionsButton?.addEventListener("click", function () {
        const confirmed = window.confirm("Clear all imported open positions from the Open Positions section only? No Delta Exchange close order will be placed.");
        if (!confirmed) {
            return;
        }
        void clearSavedOpenPositions().then(function (objResult) {
            setStatus(
                ids.pageStatus,
                objResult?.message || "All imported open positions were cleared locally.",
                "warning"
            );
            return Promise.all([
                loadSavedOpenPositions(),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to clear imported open positions.", "danger");
        });
    });
    const handleOpenPositionsBodyClick = function (event) {
        const target = event.target instanceof Element ? event.target : null;
        // Option Hedged Futures: futures rows live outside displayedPositions (options
        // only), so resolve every action against the full payload first.
        const arrAllOpenRows = Array.isArray(lastOpenPositionsPayload?.positions)
            ? lastOpenPositionsPayload.positions
            : displayedPositions;
        const findOpenRowByImportId = function (importId) {
            return arrAllOpenRows.find(function (item) {
                return String(item?.importId || "").trim() === importId;
            });
        };
        const editButton = target ? target.closest(".rolling-live-edit-open-position") : null;
        if (editButton instanceof HTMLButtonElement) {
            const importId = String(editButton.dataset.importId || "").trim();
            const row = findOpenRowByImportId(importId);
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected open position.", "danger");
                return;
            }
            openOpenEditModal(row);
            return;
        }
        const reenterButton = target ? target.closest(".rolling-live-reenter-open-position") : null;
        if (reenterButton instanceof HTMLButtonElement) {
            const importId = String(reenterButton.dataset.importId || "").trim();
            const row = findOpenRowByImportId(importId);
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected open position.", "danger");
                return;
            }
            const confirmed = window.confirm(`Close ${row.contractName || "this position"} and reopen it using its Manual Trader Row settings?`);
            if (!confirmed) {
                return;
            }
            reenterButton.disabled = true;
            void postJson(`${endpointBase}/open-positions/reenter`, { importId: importId }).then(function (objResult) {
                const trackedPayload = objResult?.data?.trackedOpenPositions || null;
                if (trackedPayload) {
                    renderOpenPositions(trackedPayload);
                }
                setStatus(ids.pageStatus, String(objResult?.message || "Position closed and re-entered."), "success");
                return Promise.all([
                    loadAccountSummary().catch(function () { return undefined; }),
                    loadConnectionStatus().catch(function () { return undefined; }),
                    loadClosedPositions().catch(function () { return undefined; }),
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to re-enter the open position.", "danger");
            }).finally(function () {
                reenterButton.disabled = false;
            });
            return;
        }
        const swapButton = target ? target.closest(".rolling-live-swap-open-position") : null;
        if (swapButton instanceof HTMLButtonElement) {
            const importId = String(swapButton.dataset.importId || "").trim();
            const row = findOpenRowByImportId(importId);
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected imported live position.", "danger");
                return;
            }
            const confirmed = window.confirm(`Replace ${row.contractName || "this position"} on Delta Exchange now? This will close it and reopen the same leg using the current Manual Trader settings.`);
            if (!confirmed) {
                return;
            }
            void swapImportedOpenPosition(row).then(function (objResult) {
                const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
                const objData = objResult?.data || {};
                const objCloseOrder = objData.closeOrder || {};
                const objOpenOrder = objData.openOrder || {};
                const vCloseOrderId = String(objCloseOrder.id || objCloseOrder.order_id || "").trim();
                const vOpenOrderId = String(objOpenOrder.id || objOpenOrder.order_id || "").trim();
                const arrOrderBits = [];
                if (vCloseOrderId) {
                    arrOrderBits.push(`Close Order ID: ${vCloseOrderId}`);
                }
                if (vOpenOrderId) {
                    arrOrderBits.push(`Open Order ID: ${vOpenOrderId}`);
                }
                const vMessage = objResult?.message || "Live position swapped on Delta Exchange.";
                const trackedPayload = objData.trackedOpenPositions || null;
                setStatus(ids.pageStatus, arrOrderBits.length ? `${vMessage} ${arrOrderBits.join(" | ")}` : vMessage, vTone);
                if (trackedPayload) {
                    renderOpenPositions(trackedPayload);
                }
                return Promise.all([
                    loadAccountSummary(),
                    loadConnectionStatus(),
                    refreshImportablePositionsSilently().catch(function () { return undefined; }),
                    loadEvents().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to replace imported live position.", "danger");
            });
            return;
        }
        const closeButton = target ? target.closest(".rolling-live-close-open-position") : null;
        if (closeButton instanceof HTMLButtonElement) {
            const importId = String(closeButton.dataset.importId || "").trim();
            const row = findOpenRowByImportId(importId);
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected imported live position.", "danger");
                return;
            }
            const confirmed = window.confirm(`Close ${row.contractName || "this position"} on Delta Exchange now?`);
            if (!confirmed) {
                return;
            }
            void closeImportedOpenPosition(row).then(function (objResult) {
                const vTone = String(objResult?.status || "").trim() === "warning" ? "warning" : "success";
                const objData = objResult?.data || {};
                const objOrder = objData.order || {};
                const vOrderId = String(objOrder.id || objOrder.order_id || "").trim();
                const vMessage = objResult?.message || "Live close order placed on Delta Exchange.";
                const trackedPayload = objResult?.data?.trackedOpenPositions || null;
                setStatus(ids.pageStatus, vOrderId ? `${vMessage} Order ID: ${vOrderId}` : vMessage, vTone);
                if (trackedPayload) {
                    renderOpenPositions(trackedPayload);
                }
                else {
                    // Option Hedged Futures: keep futures rows too ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â filter the full
                    // payload, not the options-only displayedPositions.
                    const arrRemaining = (Array.isArray(lastOpenPositionsPayload?.positions)
                        ? lastOpenPositionsPayload.positions
                        : displayedPositions
                    ).filter(function (item) {
                        return String(item?.importId || "").trim() !== importId;
                    });
                    renderOpenPositions(arrRemaining);
                }
                return Promise.all([
                    loadAccountSummary(),
                    loadConnectionStatus(),
                    refreshImportablePositionsSilently().catch(function () { return undefined; }),
                    loadEvents().catch(function () { return undefined; }),
                    // Closed on this page moves the row server-side already; refresh
                    // the visible Closed Positions card (and legacy list) so it
                    // appears there immediately.
                    loadClosedPositions().catch(function () { return undefined; }),
                    loadClosedAltPositions().catch(function () { return undefined; }),
                    loadOptionsClosedPositions().catch(function () { return undefined; })
                ]);
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to close imported live position.", "danger");
            });
            return;
        }
        const deleteButton = target ? target.closest(".rolling-live-delete-open-position") : null;
        if (deleteButton instanceof HTMLButtonElement) {
            const importId = String(deleteButton.dataset.importId || "").trim();
            void deleteSavedOpenPosition(importId).then(function () {
                void loadSavedOpenPositions().catch(function () { return undefined; });
                void loadEvents().catch(function () { return undefined; });
                setStatus(ids.pageStatus, "Position removed from the Open Positions section only. No Delta Exchange order was placed.", "success");
            }).catch(function (error) {
                setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to remove imported open position.", "danger");
            });
        }
    };
    ids.openPositionsBody?.addEventListener("click", handleOpenPositionsBodyClick);
    ids.openPositionsBodyCoinswitch?.addEventListener("click", handleOpenPositionsBodyClick);
    ids.openPositionsBodyDelta?.addEventListener("click", handleOpenPositionsBodyClick);
    // Option Hedged Futures Futures section reuses the same row actions (close on exchange).
    ids.futuresPositionsBody?.addEventListener("click", handleOpenPositionsBodyClick);
    ids.closedPositionsBody?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target : null;
        const editButton = target ? target.closest(".rolling-live-edit-closed-position") : null;
        if (editButton instanceof HTMLButtonElement) {
            const closeId = String(editButton.dataset.closeId || "").trim();
            const row = closedPositions.find(function (item) {
                return String(item?.closeId || item?.rowId || "").trim() === closeId;
            });
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
                return;
            }
            openClosedEditModal(row);
            return;
        }
        const deleteButton = target ? target.closest(".rolling-live-delete-closed-position") : null;
        if (!(deleteButton instanceof HTMLButtonElement)) {
            const restoreLegacyButton = target ? target.closest(".rolling-live-restore-closed-position") : null;
            if (restoreLegacyButton instanceof HTMLButtonElement) {
                handleClosedRestoreClick(restoreLegacyButton.dataset.closeId);
            }
            return;
        }
        const closeId = String(deleteButton.dataset.closeId || "").trim();
        const row = closedPositions.concat(closedAltPositions).find(function (item) {
            return String(item?.closeId || item?.rowId || "").trim() === closeId;
        });
        if (!row) {
            setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
            return;
        }
        const confirmed = window.confirm(`Delete ${row.symbol || "this closed position"} permanently? This will remove it from Closed Positions only.`);
        if (!confirmed) {
            return;
        }
        void deleteSavedClosedPosition(closeId).then(function () {
            return Promise.all([
                loadClosedPositions().catch(function () { return undefined; }),
                loadClosedAltPositions().catch(function () { return undefined; }),
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, "Closed position deleted.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to delete closed position.", "danger");
        });
    });
ids.closedAltPositionsBody?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target : null;
        const editButton = target ? target.closest(".rolling-live-edit-closed-position") : null;
        if (editButton instanceof HTMLButtonElement) {
            const closeId = String(editButton.dataset.closeId || "").trim();
            const row = closedAltPositions.find(function (item) {
                return String(item?.closeId || item?.rowId || "").trim() === closeId;
            });
            if (!row) {
                setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
                return;
            }
            openClosedEditModal(row);
            return;
        }
        const deleteButton = target ? target.closest(".rolling-live-delete-closed-position") : null;
        if (!(deleteButton instanceof HTMLButtonElement)) {
            const restoreAltButton = target ? target.closest(".rolling-live-restore-closed-position") : null;
            if (restoreAltButton instanceof HTMLButtonElement) {
                handleClosedRestoreClick(restoreAltButton.dataset.closeId);
            }
            return;
        }
        const closeId = String(deleteButton.dataset.closeId || "").trim();
        const row = closedAltPositions.concat(closedPositions).find(function (item) {
            return String(item?.closeId || item?.rowId || "").trim() === closeId;
        });
        if (!row) {
            setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
            return;
        }
        const confirmed = window.confirm(`Delete ${row.symbol || "this closed position"} permanently? This will remove it from Closed Positions only.`);
        if (!confirmed) {
            return;
        }
        void deleteSavedClosedPosition(closeId).then(function () {
            return Promise.all([
                loadClosedPositions().catch(function () { return undefined; }),
                loadClosedAltPositions().catch(function () { return undefined; }),
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, "Closed position deleted.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to delete closed position.", "danger");
        });
    });
    ids.optionsClosedPositionsBody?.addEventListener("click", function (event) {
        const target = event.target instanceof Element ? event.target : null;
        const deleteButton = target ? target.closest(".rolling-live-delete-closed-position") : null;
        if (!(deleteButton instanceof HTMLButtonElement)) {
            return;
        }
        const closeId = String(deleteButton.dataset.closeId || "").trim();
        const row = optionsClosedPositions.find(function (item) {
            return String(item?.closeId || item?.rowId || "").trim() === closeId;
        });
        if (!row) {
            setStatus(ids.pageStatus, "Unable to find the selected closed position.", "danger");
            return;
        }
        const confirmed = window.confirm(`Delete ${row.symbol || "this closed position"} permanently? This will remove it from Options Closed Positions only.`);
        if (!confirmed) {
            return;
        }
        void deleteSavedClosedPosition(closeId).then(function () {
            return Promise.all([
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadClosedAltPositions().catch(function () { return undefined; }),
                loadOptionsClosedPositions().catch(function () { return undefined; }),
                loadClosedPositions().catch(function () { return undefined; }),
                loadAccountSummary().catch(function () { return undefined; }),
                loadEvents().catch(function () { return undefined; })
            ]);
        }).then(function () {
            setStatus(ids.pageStatus, "Closed position deleted.", "success");
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : "Unable to delete closed position.", "danger");
        });
    });
    async function loadPageForCurrentTarget() {
        displayedPositions = [];
        importablePositions = [];
        closedPositions = [];
        closedPositionsPage = 1;
        closedAltPositions = [];
        closedAltPositionsPage = 1;
        selectedApiProfileId = "";
        renderEvents([]);
        renderOpenPositions([]);
        renderClosedPositions([]);
        renderClosedAltPositions([]);
        clearAccountSummary();
        applyConnectionStatus({
            state: "not_selected",
            message: requiresExplicitTargetSelection && !getEffectiveTargetUserId()
                ? `Select a running ${strategyLabel} user to load settings.`
                : ""
        });
        applyRuntimeStatus({
            status: "idle",
            autoTraderEnabled: false,
            state: {}
        });
        applyUiState({});
        if (requiresExplicitTargetSelection && !getEffectiveTargetUserId()) {
            if (ids.apiProfile instanceof HTMLSelectElement) {
                ids.apiProfile.innerHTML = "<option value=\"\">Select API profile</option>";
                ids.apiProfile.value = "";
            }
            setButtonsEnabled();
            return;
        }
        await loadApiProfiles();
        await loadProfile();
        if (isDemoVariant && ids.indicatorCard) {
            await loadOptionsDemoIndicator().catch(function () { return undefined; });
            scheduleIndicatorAutoRefresh();
        }
        await Promise.all([
            loadRuntimeStatus().catch(function () { return undefined; }),
            loadSavedOpenPositions().catch(function () { return []; }),
            loadEvents().catch(function () { return []; })
        ]);
        if (!selectedApiProfileId) {
            return;
        }
        await checkConnection();
        await Promise.all([
            loadAccountSummary().catch(function () { return undefined; }),
            loadClosedPositions().catch(function () { return undefined; }),
            loadClosedAltPositions().catch(function () { return undefined; }),
            loadOptionsClosedPositions().catch(function () { return undefined; }),
        ]);
    }

    ids.adminTargetUser?.addEventListener("change", function () {
        const vNextTargetUserId = String(ids.adminTargetUser instanceof HTMLSelectElement ? ids.adminTargetUser.value : "").trim();
        if (vNextTargetUserId === targetUserId) {
            return;
        }
        targetUserId = vNextTargetUserId;
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
        const objSelectedUser = adminRunningUsers.find(function (user) {
            return String(user.accountId || "").trim() === targetUserId;
        });
        if (objSelectedUser) {
            currentTargetAccount = {
                accountId: String(objSelectedUser.accountId || "").trim(),
                fullName: String(objSelectedUser.fullName || "").trim(),
                email: String(objSelectedUser.email || "").trim(),
                telegramChatId: String(objSelectedUser.telegramChatId || "").trim(),
                execStrategy: Boolean(objSelectedUser.execStrategy)
            };
        }
        else if (requiresExplicitTargetSelection) {
            currentTargetAccount = {
                accountId: "",
                fullName: "",
                email: "",
                telegramChatId: "",
                execStrategy: false
            };
        }
        updateAdminTargetMeta();
        updateTelegramNotice();
        void loadPageForCurrentTarget().then(function () {
            setStatus(
                ids.pageStatus,
                currentTargetAccount.fullName
                    ? `Loaded ${isCoveredMode ? strategyLabel : "Dual"} view for ${currentTargetAccount.fullName}.`
                    : (isCoveredMode ? "Waiting for user selection." : "Loaded strategy view."),
                currentTargetAccount.fullName ? "success" : "info"
            );
        }).catch(function (error) {
            setStatus(ids.pageStatus, error instanceof Error ? error.message : `Unable to load the selected ${isCoveredMode ? strategyLabel : "Dual"} user.`, "danger");
        });
    });

    void Promise.resolve().then(function () {
        if (!isAdminTargetModeActive()) {
            return undefined;
        }
        return loadAdminRunningUsers();
    }).then(function () {
        return loadPageForCurrentTarget();
    }).catch(function (error) {
        setStatus(
            ids.pageStatus,
            error instanceof Error ? error.message : (isCoveredMode ? "Unable to load covered options page." : "Unable to load live futures page."),
            "danger"
        );
    });

    startConnectionPolling();
    startConfirmationPolling();
})();