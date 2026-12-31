(function () {
    "use strict";

    function normalizeTpMultipleValue(pRaw, pFallback) {
        var vRounded = Math.round(Number(String(pRaw == null ? "" : pRaw).trim().replace(/x$/i, "")));
        if (!Number.isFinite(vRounded) || vRounded < 1) {
            return pFallback === null ? null : (pFallback || 2);
        }
        return Math.min(5, vRounded);
    }

    function normalizeStartQtyValue(pRaw, pFallback) {
        var vQty = Math.floor(Number(pRaw));
        if (!Number.isFinite(vQty) || vQty < 1) {
            return pFallback || 1;
        }
        return Math.min(1000, vQty);
    }

    function normalizeNextQtyValue(pRaw, pStartQty) {
        var vQty = Math.floor(Number(pRaw));
        var vStart = normalizeStartQtyValue(pStartQty, 1);
        if (!Number.isFinite(vQty) || vQty < vStart) {
            return vStart;
        }
        return Math.min(1000000000000, vQty);
    }

    function normalizeLossAmountValue(pRaw, pFallback) {
        var vAmount = Number(pRaw);
        if (!Number.isFinite(vAmount) || vAmount < 0) {
            return pFallback === null ? null : (pFallback || 0);
        }
        return Number(Math.min(100000000, vAmount).toFixed(2));
    }

    function normalizeRecoveryMultiplierValue(pRaw, pFallback) {
        var vRaw = Number(String(pRaw == null ? "" : pRaw).trim());
        if (!Number.isFinite(vRaw) || vRaw <= 0) {
            return pFallback == null ? 1.5 : pFallback;
        }
        return Number(Math.min(100, Math.max(0.1, vRaw)).toFixed(2));
    }

    function normalizeMaxSlValue(pRaw, pFallback) {
        var vRaw = Number(String(pRaw == null ? "" : pRaw).trim());
        if (!Number.isFinite(vRaw) || vRaw <= 0) {
            return pFallback == null ? 50 : pFallback;
        }
        return Number(Math.min(1000000, Math.max(1, vRaw)).toFixed(2));
    }

    function normalizeMaxSlPercentValue(pRaw, pFallback) {
        var vRaw = Number(String(pRaw == null ? "" : pRaw).trim());
        if (!Number.isFinite(vRaw) || vRaw <= 0) {
            return pFallback == null ? 0.1 : pFallback;
        }
        return Number(Math.min(10, Math.max(0.01, vRaw)).toFixed(3));
    }

    function calculateMaxSlPoints(pPercent, pPrice) {
        var vPercent = normalizeMaxSlPercentValue(pPercent, 0.1);
        var vPrice = Number(pPrice);
        if (!Number.isFinite(vPrice) || vPrice <= 0) { return 0; }
        return Math.min(1000000, Math.max(1, Math.round((vPercent / 100) * vPrice)));
    }

    function formatMaxSlHint(pPercent, pPrice) {
        var vPercentText = String(normalizeMaxSlPercentValue(pPercent, 0.1));
        var vPrice = Number(pPrice);
        var vPoints = calculateMaxSlPoints(pPercent, vPrice);
        if (!vPoints || !Number.isFinite(vPrice) || vPrice <= 0) {
            return vPercentText + "% Â· awaiting futures price";
        }
        return "â‰ˆ " + vPoints + " pts @ " + vPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function normalizeDirectionValue(pRaw) {
        var vText = String(pRaw == null ? "" : pRaw).trim().toLowerCase().replace(/[\s_-]+/g, "");
        return vText === "buy" || vText === "buyonly" ? "buy"
            : vText === "sell" || vText === "sellonly" ? "sell"
                : "both";
    }

    var deltaUiTimezoneOffsetMinutes = 5.5 * 60;

    function getCurrentDeltaDate() {
        var dateValue = new Date(Date.now() + (deltaUiTimezoneOffsetMinutes * 60 * 1000));
        return new Date(Date.UTC(dateValue.getUTCFullYear(), dateValue.getUTCMonth(), dateValue.getUTCDate()));
    }

    function getLastFridayOfMonth(yearValue, monthIndex) {
        var dateValue = new Date(Date.UTC(yearValue, monthIndex + 1, 0));
        while (dateValue.getUTCDay() !== 5) {
            dateValue.setUTCDate(dateValue.getUTCDate() - 1);
        }
        return dateValue;
    }

    function getFutureFriday(baseDate, fridayOffset) {
        var currentDayOfWeek = baseDate.getUTCDay();
        var daysToThisFriday = (5 - currentDayOfWeek + 7) % 7;
        var dateValue = new Date(baseDate);
        dateValue.setUTCDate(baseDate.getUTCDate() + daysToThisFriday + (fridayOffset * 7));
        return dateValue;
    }

    function resolveExpiryDateByMode(expiryMode) {
        var modeValue = String(expiryMode || "").trim();
        var currentDate = getCurrentDeltaDate();

        if (modeValue === "1") {
            currentDate.setUTCDate(currentDate.getUTCDate() + 1);
            return currentDate;
        }
        if (modeValue === "2") {
            currentDate.setUTCDate(currentDate.getUTCDate() + 2);
            return currentDate;
        }
        if (modeValue === "4") {
            var weeklyFridayOffset = (currentDate.getUTCDay() >= 3 && currentDate.getUTCDay() <= 5) ? 1 : 0;
            return getFutureFriday(currentDate, weeklyFridayOffset);
        }
        if (modeValue === "5") {
            var biWeeklyCandidate = getFutureFriday(currentDate, 1);
            var msPerDay5 = 24 * 60 * 60 * 1000;
            var daysToCandidate5 = Math.floor((biWeeklyCandidate.getTime() - currentDate.getTime()) / msPerDay5);
            return daysToCandidate5 <= 10 ? getFutureFriday(currentDate, 2) : biWeeklyCandidate;
        }
        if (modeValue === "6") {
            var lastFridayOfMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth());
            var lastFridayOfNextMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1);
            var msPerDay6 = 24 * 60 * 60 * 1000;
            var daysToCandidate6 = Math.floor((lastFridayOfMonth.getTime() - currentDate.getTime()) / msPerDay6);
            return daysToCandidate6 <= 14 ? lastFridayOfNextMonth : lastFridayOfMonth;
        }
        if (modeValue === "7") {
            var lastFridayOfNextMonth7 = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1);
            var lastFridayOfThirdMonth = getLastFridayOfMonth(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 2);
            var msPerDay7 = 24 * 60 * 60 * 1000;
            var daysToCandidate7 = Math.floor((lastFridayOfNextMonth7.getTime() - currentDate.getTime()) / msPerDay7);
            return daysToCandidate7 <= 40 ? lastFridayOfThirdMonth : lastFridayOfNextMonth7;
        }

        return currentDate;
    }

    function formatDateInputValue(dateValue) {
        if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) {
            return "";
        }
        var year = String(dateValue.getUTCFullYear());
        var month = String(dateValue.getUTCMonth() + 1).padStart(2, "0");
        var day = String(dateValue.getUTCDate()).padStart(2, "0");
        return year + "-" + month + "-" + day;
    }

    var body = document.body;
    var autoTraderEnabled = body.getAttribute("data-fvg-auto-trader-enabled") === "true";
    var timeframe = body.getAttribute("data-fvg-timeframe") || "5m";
    var tpMultiple = normalizeTpMultipleValue(body.getAttribute("data-fvg-tp-multiple"), 2);
    var startQty = normalizeStartQtyValue(body.getAttribute("data-fvg-start-qty"), 1);
    var vInitialMinPoints = Math.floor(Number(body.getAttribute("data-fvg-min-points")));
    var minFvgPoints = Number.isFinite(vInitialMinPoints) && vInitialMinPoints >= 0 ? Math.min(1000000, vInitialMinPoints) : 30;
    var vInitialMaxPoints = Math.floor(Number(body.getAttribute("data-fvg-max-points")));
    var maxFvgPoints = Number.isFinite(vInitialMaxPoints) && vInitialMaxPoints >= 0 ? Math.min(1000000, vInitialMaxPoints) : 60;
    var tradeSideMode = body.getAttribute("data-fvg-trade-side") === "opposite" ? "opposite" : "same";
    var directionMode = normalizeDirectionValue(body.getAttribute("data-fvg-direction"));
    var vMultiTypeAttr = String(body.getAttribute("data-fvg-multi-type") || "flat").trim().toLowerCase();
    var multiType = (vMultiTypeAttr === "martingale" || vMultiTypeAttr === "step") ? vMultiTypeAttr : "flat";
    var nextQty = normalizeNextQtyValue(body.getAttribute("data-fvg-next-qty"), startQty);
    var lossAmount = normalizeLossAmountValue(body.getAttribute("data-fvg-loss-amount"), 0);
    var recoveryMultiplier = normalizeRecoveryMultiplierValue(body.getAttribute("data-fvg-recovery-multiplier"), 1.5);
    var maxSlPercent = normalizeMaxSlPercentValue(body.getAttribute("data-fvg-max-sl-percent"), 0.1);
    var maxSlPoints = normalizeMaxSlValue(body.getAttribute("data-fvg-max-sl"), 50);
    var demoFuturesPrice = 0;
    var bNextQtyManuallyEdited = false;

    var autoTraderButton = document.getElementById("btnRollingFuturesDemoAutoTrader");
    var collapseButton = document.getElementById("btnManualSettingsCollapse");
    var manualSettingsBody = document.getElementById("rollingManualSettingsBody");
    var timeframeSelect = document.getElementById("ddlFvgTimeframe");
    var startQtyInput = document.getElementById("txtFvgStartQty");
    var minFvgPointsInput = document.getElementById("txtFvgMinPoints");
    var maxFvgPointsInput = document.getElementById("txtFvgMaxPoints");
    var tradeSideSelect = document.getElementById("ddlFvgTradeSide");
    var tpMultipleInput = document.getElementById("txtFvgTpMultiple");
    var directionSelect = document.getElementById("ddlFvgDirection");
    var multiTypeSelect = document.getElementById("ddlFvgMultiType");
    var nextQtyInput = document.getElementById("txtFvgNextQty");
    var lossAmountInput = document.getElementById("txtFvgLossAmount");
    var recoveryMultiplierInput = document.getElementById("txtFvgRecoveryMultiplier");
    var maxSlInput = document.getElementById("txtFvgMaxSl");
    var maxSlPointsHint = document.getElementById("fvgMaxSlPointsHint");
    var bidAskStatus = document.getElementById("fvgBidAskStatus");
    var pageStatus = document.getElementById("fvgPageStatus");
    var messageStatus = document.getElementById("fvgMessageStatus");
    var bullishRange = document.getElementById("fvgBullishRange");
    var bullishMeta = document.getElementById("fvgBullishMeta");
    var bearishRange = document.getElementById("fvgBearishRange");
    var bearishMeta = document.getElementById("fvgBearishMeta");
    var swingHighPrice = document.getElementById("fvgSwingHighPrice");
    var swingHighMeta = document.getElementById("fvgSwingHighMeta");
    var swingLowPrice = document.getElementById("fvgSwingLowPrice");
    var swingLowMeta = document.getElementById("fvgSwingLowMeta");
    var messagesBox = document.getElementById("fvgMessages");
    var eventLog = document.getElementById("fvgDemoEventLog");
    var logStatus = document.getElementById("fvgLogStatus");
    var refreshEventsButton = document.getElementById("btnFvgDemoRefreshEvents");
    var clearEventsButton = document.getElementById("btnFvgDemoClearEvents");
    var crossoverEventLog = document.getElementById("fvgDemoCrossoverLog");
    var crossoverLogStatus = document.getElementById("fvgCrossoverLogStatus");
    var refreshCrossoversButton = document.getElementById("btnFvgDemoRefreshCrossovers");
    var clearCrossoversButton = document.getElementById("btnFvgDemoClearCrossovers");

    var optionActionSelect = document.getElementById("ddlRollingFuturesAction1");
    var optionLegsSelect = document.getElementById("ddlRollingFuturesLegs1");
    var optionExpiryModeSelect = document.getElementById("ddlRollingFuturesExpiryType1");
    var optionExpiryDateInput = document.getElementById("txtRollingFuturesExpiry1");
    var optionNewDInput = document.getElementById("txtRollingFuturesNewD1");
    var buyCeButton = document.getElementById("btnRollingFuturesBuyCe");
    var buyPeButton = document.getElementById("btnRollingFuturesBuyPe");
    var sellCeButton = document.getElementById("btnRollingFuturesSellCe");
    var sellPeButton = document.getElementById("btnRollingFuturesSellPe");
    var optionSlPctInput = document.getElementById("txtRollingFuturesSlPct");
    var optionTpPctInput = document.getElementById("txtRollingFuturesTpPct");

    var openPositionsBody = document.getElementById("fvgFuturesOpenPositionsBody");
    var openPositionsStatus = document.getElementById("fvgOpenPositionsStatus");
    var refreshOpenPositionsButton = document.getElementById("btnFvgFuturesOpenRefresh");
    var clearOpenPositionsButton = document.getElementById("btnFvgFuturesOpenClear");
    var closedPositionsBody = document.getElementById("fvgFuturesClosedPositionsBody");
    var closedPositionsStatus = document.getElementById("fvgClosedPositionsStatus");
    var closedFromDate = document.getElementById("txtFvgFuturesClosedFromDate");
    var closedToDate = document.getElementById("txtFvgFuturesClosedToDate");
    var closedClearFiltersButton = document.getElementById("btnFvgFuturesClosedClearFilters");
    var closedRefreshButton = document.getElementById("btnFvgFuturesClosedRefresh");
    var closedClearButton = document.getElementById("btnFvgFuturesClosedClear");
    var closedPrevPageButton = document.getElementById("btnFvgFuturesClosedPrevPage");
    var closedNextPageButton = document.getElementById("btnFvgFuturesClosedNextPage");
    var closedPageInfo = document.getElementById("fvgFuturesClosedPositionsPageInfo");
    var closedPageNumbers = document.getElementById("fvgFuturesClosedPageNumbers");

    var qtyEditOverlay = document.getElementById("fvgQtyEditOverlay");
    var qtyEditModal = document.getElementById("fvgQtyEditModal");
    var qtyEditTitle = document.getElementById("fvgQtyEditTitle");
    var qtyEditHint = document.getElementById("fvgQtyEditHint");
    var qtyEditStatus = document.getElementById("fvgQtyEditStatus");
    var qtyEditInput = document.getElementById("txtFvgQtyEditQty");
    var qtyEditSaveButton = document.getElementById("btnFvgQtyEditSave");
    var qtyEditCloseButton = document.getElementById("btnFvgQtyEditClose");
    var qtyEditCancelButton = document.getElementById("btnFvgQtyEditCancel");
    var qtyEditContext = null;

    var priceEl = document.querySelector("#fvgBtcTicker [data-pos-trg-ticker-price]");
    var tickerStatusEl = document.querySelector("#fvgBtcTicker [data-pos-trg-ticker-vs]");

    var tickerSocket = null;
    var tickerReconnectTimer = null;
    var tickerReconnectDelay = 5000;

    var liveOptionSocket = null;
    var liveOptionReconnectTimer = null;
    var liveOptionReconnectDelay = 5000;
    var liveOptionSymbols = [];
    var currentOpenPositions = [];
    var liveOptionPrices = {};

    var scanTimer = null;
    var scanAbortController = null;
    var scanInFlight = false;
    var latestPayload = null;

    var closedPositions = [];
    var closedPositionsPage = 1;
    var closedPositionsPageSize = 10;

    var lastOpenPositionSignature = null;
    var lastClosedPositionSignature = null;
    var positionSyncInFlight = false;

    function setPageStatus(pText) {
        if (pageStatus) { pageStatus.textContent = pText; }
        if (messageStatus) { messageStatus.textContent = pText; }
    }

    function getLogElements(pLogType) {
        return pLogType === "crossover"
            ? { log: crossoverEventLog, status: crossoverLogStatus, name: "FVG Crossover Log" }
            : { log: eventLog, status: logStatus, name: "FVG Log" };
    }

    function setLogStatus(pLogType, pText, pIsError) {
        var objElements = getLogElements(pLogType);
        if (!objElements.status) { return; }
        objElements.status.textContent = pText || "";
        objElements.status.style.color = pIsError ? "#f87171" : "";
    }

    function escapeHtml(pValue) {
        return String(pValue === undefined || pValue === null ? "" : pValue)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatIstEventTime(pValue) {
        var objDate = new Date(String(pValue || ""));
        if (Number.isNaN(objDate.getTime())) {
            return "--";
        }
        var arrParts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).formatToParts(objDate);
        var objParts = {};
        arrParts.forEach(function (objPart) {
            if (objPart.type !== "literal") {
                objParts[objPart.type] = objPart.value;
            }
        });
        return (objParts.day || "--") + "-" + (objParts.month || "--") + "-" + (objParts.year || "----")
            + " " + (objParts.hour || "--") + ":" + (objParts.minute || "--") + " IST";
    }

    function setPositionStatus(pElement, pText, pIsError) {
        if (!pElement) { return; }
        pElement.textContent = pText || "";
        pElement.style.color = pIsError ? "#f87171" : "";
    }

    function fmtNumber(pValue, pDigits) {
        var vNumber = Number(pValue);
        return Number.isFinite(vNumber) ? vNumber.toFixed(pDigits) : "-";
    }

    function renderPositionSide(pSide) {
        return escapeHtml(String(pSide || "-").trim().toUpperCase());
    }

    function renderPositionPnl(pValue) {
        var vPnl = Number(pValue);
        if (!Number.isFinite(vPnl)) { return "-"; }
        var vClass = vPnl > 0 ? "fvg-pnl-positive" : (vPnl < 0 ? "fvg-pnl-negative" : "");
        return '<span class="fvg-pnl-value ' + vClass + '">' + escapeHtml((vPnl > 0 ? "+" : "") + vPnl.toFixed(2)) + '</span>';
    }

    function renderLabeledValue(pLabel, pValue) {
        return '<span class="fvg-cell-label">' + escapeHtml(pLabel) + '</span>' + escapeHtml(pValue);
    }

    function renderLabeledPnl(pLabel, pValue) {
        return '<span class="fvg-cell-label">' + escapeHtml(pLabel) + '</span>' + renderPositionPnl(pValue);
    }

    function getRowBrokerage(pRow) {
        var objRow = pRow && typeof pRow === "object" ? pRow : {};
        var vBrokerage = objRow.brokerage !== undefined && objRow.brokerage !== null
            ? objRow.brokerage
            : objRow.charges;
        return Number.isFinite(Number(vBrokerage)) ? Number(vBrokerage) : 0;
    }

    function getPositionLotSize(pContractName) {
        return String(pContractName || "").toUpperCase().indexOf("ETH") >= 0 ? 0.01 : 0.001;
    }

    function fmtPriceOrDash(pValue) {
        return pValue === null || pValue === undefined || pValue === "" ? "-" : escapeHtml(fmtNumber(pValue, 2));
    }

    function renderOpenPositions(pRows) {
        if (!openPositionsBody) { return; }
        var arrRows = (Array.isArray(pRows) ? pRows : []).slice().sort(function (pLeft, pRight) {
            return new Date(String(pRight && (pRight.openedAt || pRight.updatedAt) || "")).getTime()
                - new Date(String(pLeft && (pLeft.openedAt || pLeft.updatedAt) || "")).getTime();
        });
        if (!arrRows.length) {
            currentOpenPositions = [];
            openPositionsBody.innerHTML = '<tr><td colspan="7" class="rolling-demo-empty">No FVG Options Demo option positions are currently shown.</td></tr>';
            refreshLiveOptionSubscription();
            return;
        }
        var vTotalBrokerage = arrRows.reduce(function (pSum, pRow) { return pSum + getRowBrokerage(pRow); }, 0);
        var bHasPnl = arrRows.some(function (pRow) { return Number.isFinite(Number(pRow && pRow.pnl)); });
        var vTotalPnl = bHasPnl ? arrRows.reduce(function (pSum, pRow) { return pSum + Number(pRow && pRow.pnl || 0); }, 0) : null;
        openPositionsBody.innerHTML = arrRows.map(function (pRow) {
            var objRow = pRow && typeof pRow === "object" ? pRow : {};
            var vImportId = String(objRow.importId || objRow.contractName || "");
            var vMark = objRow.markPrice !== undefined && objRow.markPrice !== null && objRow.markPrice !== ""
                ? objRow.markPrice
                : objRow.ltpPrice;
            var vContractKey = String(objRow.contractName || "").trim().toUpperCase();
            return '<tr data-import-id="' + escapeHtml(vImportId) + '" data-contract="' + escapeHtml(vContractKey) + '">'
                + '<td>' + escapeHtml(objRow.contractName || "-") + '</td>'
                + '<td>' + renderPositionSide(objRow.side) + '</td>'
                + '<td>' + escapeHtml(fmtNumber(objRow.qty, 0)) + '</td>'
                + '<td>' + fmtPriceOrDash(objRow.entryPrice) + '</td>'
                + '<td>' + fmtPriceOrDash(objRow.slPrice) + '</td>'
                + '<td>' + fmtPriceOrDash(objRow.tpPrice) + '</td>'
                + '<td class="fvg-open-mark">' + fmtPriceOrDash(vMark) + '</td>'
                + '</tr>'
                + '<tr class="fvg-detail-row">'
                + '<td colspan="7"><div class="fvg-detail-items">'
                + renderLabeledValue("Cls", "-")
                + '<span class="fvg-cell-label">Brokerage</span><span class="fvg-open-brokerage">' + fmtNumber(getRowBrokerage(objRow), 4) + '</span>'
                + renderLabeledPnl("PnL", objRow.pnl)
                + renderLabeledValue("Opened", formatIstEventTime(objRow.openedAt))
                + renderLabeledValue("Updated", formatIstEventTime(objRow.updatedAt))
                + '<span class="fvg-detail-actions"><div class="rolling-demo-table-actions">'
                + '<button class="rolling-demo-icon-btn primary fvg-edit-open-position" type="button" data-import-id="' + escapeHtml(vImportId) + '" data-qty="' + escapeHtml(fmtNumber(objRow.qty, 0)) + '" title="Edit quantity" aria-label="Edit open position quantity">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>'
                + '</button>'
                + '<button class="rolling-demo-icon-btn primary fvg-close-open-position" type="button" data-import-id="' + escapeHtml(vImportId) + '" title="Close this option position (move to closed positions)" aria-label="Close this option position">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>'
                + '</button>'
                + '<button class="rolling-demo-icon-btn warn fvg-delete-open-position" type="button" data-import-id="' + escapeHtml(vImportId) + '" title="Remove this FVG Options Demo option position locally" aria-label="Remove this FVG Options Demo option position locally">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>'
                + '</button></div></span>'
                + '</div></td>'
                + '</tr>';
        }).join("") + '<tr class="rolling-demo-total-row">'
            + '<td colspan="7" class="fvg-total-summary">'
            + '<span class="fvg-cell-label">Total Brokerage</span><span class="fvg-total-brokerage">' + fmtNumber(vTotalBrokerage, 4) + '</span>'
            + '<span class="fvg-cell-label">Total PnL</span><span class="fvg-total-pnl">' + renderPositionPnl(vTotalPnl) + '</span>'
            + '</td>'
            + '</tr>';
        currentOpenPositions = arrRows;
        refreshLiveOptionSubscription();
        refreshOpenPositionsLive();
    }

    function renderClosedPositionsPage() {
        if (!closedPositionsBody) { return; }
        var vTotalPages = Math.max(1, Math.ceil(closedPositions.length / closedPositionsPageSize));
        closedPositionsPage = Math.min(Math.max(1, closedPositionsPage), vTotalPages);
        if (!closedPositions.length) {
            closedPositionsBody.innerHTML = '<tr><td colspan="7" class="rolling-demo-empty">No FVG Options Demo closed option history found for the selected date range.</td></tr>';
            if (closedPageInfo) { closedPageInfo.textContent = "Page 0 of 0"; }
            if (closedPageNumbers) { closedPageNumbers.innerHTML = ""; }
            return;
        }
        var vStart = (closedPositionsPage - 1) * closedPositionsPageSize;
        var arrPageRows = closedPositions.slice(vStart, vStart + closedPositionsPageSize);
        closedPositionsBody.innerHTML = arrPageRows.map(function (pRow) {
            var objRow = pRow && typeof pRow === "object" ? pRow : {};
            var vCloseId = String(objRow.closeId || "");
            var vExitReason = String(objRow.exitReason || "").trim().toUpperCase();
            var vExitBadge = vExitReason === "SL" || vExitReason === "TP"
                ? '<span class="fvg-exit-badge ' + vExitReason.toLowerCase() + '">' + vExitReason + '</span>'
                : "";
            return '<tr>'
                + '<td>' + escapeHtml(formatIstEventTime(objRow.endAt || objRow.startAt)) + vExitBadge + '</td>'
                + '<td>' + escapeHtml(objRow.symbol || "-") + '</td>'
                + '<td>' + renderPositionSide(objRow.side) + '</td>'
                + '<td>' + escapeHtml(fmtNumber(objRow.qty, 0)) + '</td>'
                + '<td>' + fmtPriceOrDash(objRow.buyPrice) + '</td>'
                + '<td>' + fmtPriceOrDash(objRow.sellPrice) + '</td>'
                + '<td>' + renderPositionPnl(objRow.pnl) + '</td>'
                + '</tr>'
                + '<tr class="fvg-detail-row">'
                + '<td colspan="7"><div class="fvg-detail-items">'
                + renderLabeledValue("Lot Sz", fmtNumber(getPositionLotSize(objRow.symbol), 3))
                + renderLabeledValue("SL", fmtPriceOrDash(objRow.slPrice))
                + renderLabeledValue("TP", fmtPriceOrDash(objRow.tpPrice))
                + renderLabeledValue("Brokerage", fmtNumber(getRowBrokerage(objRow), 4))
                + '<span class="fvg-detail-actions"><div class="rolling-demo-table-actions">'
                + '<button class="rolling-demo-icon-btn primary fvg-edit-closed-position" type="button" data-close-id="' + escapeHtml(vCloseId) + '" data-qty="' + escapeHtml(fmtNumber(objRow.qty, 0)) + '" title="Edit quantity" aria-label="Edit closed position quantity">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>'
                + '</button>'
                + '<button class="rolling-demo-icon-btn warn fvg-delete-closed-position" type="button" data-close-id="' + escapeHtml(vCloseId) + '" title="Delete this closed position permanently" aria-label="Delete this closed position permanently">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>'
                + '</button></div></span>'
                + '</div></td>'
                + '</tr>';
        }).join("");
        var vTotalBrokerage = closedPositions.reduce(function (pSum, pRow) { return pSum + getRowBrokerage(pRow); }, 0);
        var bHasPnl = closedPositions.some(function (pRow) { return Number.isFinite(Number(pRow && pRow.pnl)); });
        var vTotalPnl = bHasPnl ? closedPositions.reduce(function (pSum, pRow) { return pSum + Number(pRow && pRow.pnl || 0); }, 0) : null;
        closedPositionsBody.innerHTML += '<tr class="rolling-demo-total-row">'
            + '<td colspan="7" class="fvg-total-summary">'
            + renderLabeledValue("Total Brokerage", fmtNumber(vTotalBrokerage, 4))
            + renderLabeledPnl("Total PnL", vTotalPnl)
            + '</td>'
            + '</tr>';
        if (closedPageInfo) {
            closedPageInfo.textContent = "Page " + closedPositionsPage + " of " + vTotalPages + " | " + closedPositions.length + " records";
        }
        if (closedPageNumbers) {
            var arrButtons = [];
            for (var vPage = 1; vPage <= vTotalPages; vPage += 1) {
                arrButtons.push('<button class="rolling-demo-icon-btn ' + (vPage === closedPositionsPage ? "primary" : "warn") + ' fvg-closed-page-btn" type="button" data-page="' + vPage + '">' + vPage + '</button>');
            }
            closedPageNumbers.innerHTML = arrButtons.join("");
        }
    }

    function renderClosedPositions(pRows) {
        closedPositions = Array.isArray(pRows) ? pRows.slice() : [];
        renderClosedPositionsPage();
    }

    function renderLogEvents(pLogType, pRows) {
        var objElements = getLogElements(pLogType);
        if (!objElements.log) { return; }
        var arrRows = Array.isArray(pRows) ? pRows : [];
        if (!arrRows.length) {
            objElements.log.innerHTML = '<div class="rolling-demo-event-empty">'
                + (pLogType === "crossover" ? "No FVG crossover messages yet." : "No FVG messages yet.")
                + '</div>';
            return;
        }

        var vPercentField = pLogType === "crossover" ? "overlapPercent" : "gapPercent";
        var vBadgeLabel = pLogType === "crossover" ? "Overlap " : "Gap ";

        objElements.log.innerHTML = arrRows.map(function (objRow) {
            var objSafeRow = objRow && typeof objRow === "object" ? objRow : {};
            var objPayload = objSafeRow.payload && typeof objSafeRow.payload === "object" ? objSafeRow.payload : {};
            var vSeverity = String(objSafeRow.severity || "info").trim().toLowerCase();
            if (["success", "warning", "error", "info"].indexOf(vSeverity) < 0) {
                vSeverity = "info";
            }
            var vEventId = String(objSafeRow.eventId || "").trim();
            var vPercent = Number(objPayload[vPercentField]);
            var vPercentBadge = Number.isFinite(vPercent) && vPercent > 0
                ? '<span class="rolling-demo-event-badge engine">' + vBadgeLabel + vPercent.toFixed(3) + '%</span>'
                : "";
            var vTimeframeBadge = objPayload.timeframe
                ? '<span class="rolling-demo-event-badge">' + escapeHtml(String(objPayload.timeframe).toUpperCase()) + '</span>'
                : "";

            return '<article class="rolling-demo-event-item ' + vSeverity + '">'
                + '<div class="rolling-demo-event-head">'
                + '<div class="rolling-demo-event-title-stack">'
                + '<strong class="rolling-demo-event-title">' + escapeHtml(objSafeRow.title || "FVG Message") + '</strong>'
                + vPercentBadge
                + vTimeframeBadge
                + '</div>'
                + '<div style="display:flex; align-items:center; gap:10px;">'
                + '<span class="rolling-demo-event-time">' + escapeHtml(formatIstEventTime(objSafeRow.createdAt)) + '</span>'
                + '<button class="rolling-demo-icon-btn warn fvg-delete-event" type="button" data-log-type="' + escapeHtml(pLogType) + '" data-event-id="' + escapeHtml(vEventId) + '" title="Delete this message" aria-label="Delete this message">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>'
                + '</button>'
                + '</div>'
                + '</div>'
                + '<p class="rolling-demo-event-message">' + escapeHtml(objSafeRow.message || "") + '</p>'
                + '</article>';
        }).join("");
    }

    async function loadLogEvents(pLogType, pShowStatus) {
        var objElements = getLogElements(pLogType);
        try {
            var objResponse = await fetch("/api/fvg-options-demo/events?logType=" + encodeURIComponent(pLogType), { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to load " + objElements.name + ".");
            }
            renderLogEvents(pLogType, objJson.data || []);
            if (pShowStatus) {
                setLogStatus(pLogType, objElements.name + " refreshed.");
            }
        }
        catch (objError) {
            setLogStatus(pLogType, objError instanceof Error ? objError.message : "Unable to load " + objElements.name + ".", true);
        }
    }

    async function deleteLogEvent(pLogType, pEventId) {
        var objElements = getLogElements(pLogType);
        var objResponse = await fetch("/api/fvg-options-demo/events/delete", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ logType: pLogType, eventId: pEventId })
        });
        var objJson = await readJson(objResponse);
        if (!objResponse.ok || objJson.status !== "success") {
            throw new Error(objJson.message || "Unable to delete " + objElements.name + " entry.");
        }
        return objJson.message || objElements.name + " entry deleted.";
    }

    async function clearLogEvents(pLogType) {
        var objElements = getLogElements(pLogType);
        if (!window.confirm("Delete all messages from the " + objElements.name + "?")) {
            return;
        }
        try {
            var objResponse = await fetch("/api/fvg-options-demo/events/clear", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ logType: pLogType })
            });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to clear " + objElements.name + ".");
            }
            renderLogEvents(pLogType, []);
            setLogStatus(pLogType, objJson.message || objElements.name + " cleared.");
        }
        catch (objError) {
            setLogStatus(pLogType, objError instanceof Error ? objError.message : "Unable to clear " + objElements.name + ".", true);
        }
    }

    function setAutoTraderUi(pEnabled) {
        if (!autoTraderButton) { return; }
        autoTraderButton.textContent = pEnabled ? "Auto Trader - ON" : "Auto Trader - OFF";
        autoTraderButton.classList.toggle("primary", pEnabled);
        autoTraderButton.classList.toggle("warn", !pEnabled);
    }

    function renderMessages(pMessages) {
        if (!messagesBox) { return; }
        while (messagesBox.firstChild) {
            messagesBox.removeChild(messagesBox.firstChild);
        }
        (Array.isArray(pMessages) ? pMessages : []).forEach(function (pMessage) {
            var objLine = document.createElement("div");
            var vText = String(pMessage || "");
            objLine.className = "fvg-message-line" + (vText.indexOf("Auto Trader OFF") === 0 ? " is-paused" : "");
            objLine.textContent = vText;
            messagesBox.appendChild(objLine);
        });
    }

    function renderRange(pRange, pRangeEl, pMetaEl, pEmptyText) {
        if (pRange) {
            if (pRangeEl) { pRangeEl.textContent = pRange.rangeText || "--"; }
            if (pMetaEl) { pMetaEl.textContent = "Gap " + (pRange.gapText || "--") + " Â· " + (pRange.datetime || "--"); }
            return;
        }
        if (pRangeEl) { pRangeEl.textContent = "--"; }
        if (pMetaEl) { pMetaEl.textContent = pEmptyText; }
    }

    function renderSwing(pSwing, pPriceEl, pMetaEl) {
        if (pSwing) {
            if (pPriceEl) { pPriceEl.textContent = pSwing.priceText || "--"; }
            if (pMetaEl) { pMetaEl.textContent = pSwing.datetime || "--"; }
            return;
        }
        if (pPriceEl) { pPriceEl.textContent = "--"; }
        if (pMetaEl) { pMetaEl.textContent = "No confirmed swing in the last 20 completed candles"; }
    }

    function syncPaperTradeSettings(pData) {
        if (!pData) { return; }
        var vTp = normalizeTpMultipleValue(pData.paperTradeTpMultiple, null);
        if (vTp !== null) {
            tpMultiple = vTp;
            if (tpMultipleInput) { tpMultipleInput.value = String(tpMultiple); }
        }
        var vQty = Math.floor(Number(pData.paperTradeStartQty));
        if (Number.isFinite(vQty) && vQty > 0) {
            startQty = Math.min(1000, vQty);
            if (startQtyInput) { startQtyInput.value = String(startQty); }
        }
        if (pData.paperTradeMinFvgPoints !== undefined && pData.paperTradeMinFvgPoints !== null) {
            var vMinPoints = Math.floor(Number(pData.paperTradeMinFvgPoints));
            if (Number.isFinite(vMinPoints) && vMinPoints >= 0) {
                minFvgPoints = Math.min(1000000, vMinPoints);
                if (minFvgPointsInput) { minFvgPointsInput.value = String(minFvgPoints); }
            }
        }
        if (pData.paperTradeMaxFvgPoints !== undefined && pData.paperTradeMaxFvgPoints !== null) {
            var vMaxPoints = Math.floor(Number(pData.paperTradeMaxFvgPoints));
            if (Number.isFinite(vMaxPoints) && vMaxPoints >= 0) {
                maxFvgPoints = Math.min(1000000, vMaxPoints);
                if (maxFvgPointsInput) { maxFvgPointsInput.value = String(maxFvgPoints); }
            }
        }
        if (pData.paperTradeSideMode !== undefined && pData.paperTradeSideMode !== null) {
            var vModeText = String(pData.paperTradeSideMode).trim().toLowerCase().replace(/[\s_-]+/g, "");
            tradeSideMode = (vModeText === "opposite" || vModeText === "opp" || vModeText === "oppside") ? "opposite" : "same";
            if (tradeSideSelect) { tradeSideSelect.value = tradeSideMode; }
        }
        if (pData.paperTradeDirection !== undefined && pData.paperTradeDirection !== null) {
            directionMode = normalizeDirectionValue(pData.paperTradeDirection);
            if (directionSelect) { directionSelect.value = directionMode; }
        }
        if (pData.paperTradeMultiType !== undefined && pData.paperTradeMultiType !== null) {
            var vMultiText = String(pData.paperTradeMultiType).trim().toLowerCase();
            multiType = (vMultiText === "martingale" || vMultiText === "step") ? vMultiText : "flat";
            if (multiType === "flat") { bNextQtyManuallyEdited = false; }
            if (multiTypeSelect) { multiTypeSelect.value = multiType; }
        }
        if (pData.paperTradeNextQty !== undefined && pData.paperTradeNextQty !== null) {
            nextQty = normalizeNextQtyValue(pData.paperTradeNextQty, startQty);
            if (nextQtyInput) { nextQtyInput.value = String(nextQty); }
        }
        else if (multiType === "flat") {
            nextQty = startQty;
            if (nextQtyInput) { nextQtyInput.value = String(nextQty); }
        }
        if (pData.paperTradeLossAmount !== undefined && pData.paperTradeLossAmount !== null) {
            lossAmount = normalizeLossAmountValue(pData.paperTradeLossAmount, 0);
            if (lossAmountInput) { lossAmountInput.value = String(lossAmount); }
        }
        if (pData.paperTradeRecoveryMultiplier !== undefined && pData.paperTradeRecoveryMultiplier !== null) {
            recoveryMultiplier = normalizeRecoveryMultiplierValue(pData.paperTradeRecoveryMultiplier, 1.5);
            if (recoveryMultiplierInput) { recoveryMultiplierInput.value = String(recoveryMultiplier); }
        }
        if (pData.paperTradeMaxSlPercent !== undefined && pData.paperTradeMaxSlPercent !== null) {
            maxSlPercent = normalizeMaxSlPercentValue(pData.paperTradeMaxSlPercent, 0.1);
            setInputValueIfNotFocused(maxSlInput, maxSlPercent);
        }
        if (pData.paperTradeMaxSlPoints !== undefined && pData.paperTradeMaxSlPoints !== null) {
            maxSlPoints = normalizeMaxSlValue(pData.paperTradeMaxSlPoints, 50);
        }
        if (pData.maxSlPriceRef !== undefined && pData.maxSlPriceRef !== null && Number(pData.maxSlPriceRef) > 0) {
            demoFuturesPrice = Number(pData.maxSlPriceRef);
        }
        if (pData.maxSlHint) {
            if (maxSlPointsHint) { maxSlPointsHint.textContent = pData.maxSlHint; }
        }
        else {
            syncMaxSlHint(demoFuturesPrice);
        }
    }

    function setInputValueIfNotFocused(pInput, pValue) {
        if (!pInput) { return; }
        if (document.activeElement === pInput) { return; }
        pInput.value = String(pValue);
    }

    function syncMaxSlHint(pPrice) {
        var vPrice = Number(pPrice);
        if (Number.isFinite(vPrice) && vPrice > 0) {
            demoFuturesPrice = vPrice;
            maxSlPoints = calculateMaxSlPoints(maxSlPercent, vPrice);
        }
        if (maxSlPointsHint) {
            maxSlPointsHint.textContent = formatMaxSlHint(maxSlPercent, demoFuturesPrice);
        }
    }

    function buildSettingsPayload(pExtras) {
        return Object.assign({
            startQty: startQty,
            paperTradeTpMultiple: tpMultiple,
            minFvgPoints: minFvgPoints,
            maxFvgPoints: maxFvgPoints,
            paperTradeSideMode: tradeSideMode,
            paperTradeDirection: directionMode,
            paperTradeMultiType: multiType,
            paperTradeNextQty: multiType === "flat" ? startQty : nextQty,
            paperTradeLossAmount: lossAmount,
            paperTradeRecoveryMultiplier: recoveryMultiplier,
            paperTradeMaxSlPercent: maxSlPercent,
            paperTradeMaxSlPoints: maxSlPoints
        }, pExtras || {});
    }

    function renderPayload(pPayload) {
        if (!pPayload) { return; }
        latestPayload = pPayload;
        syncPaperTradeSettings(pPayload);
        renderRange(pPayload.bullish, bullishRange, bullishMeta, "No FVG in the last 20 completed candles");
        renderRange(pPayload.bearish, bearishRange, bearishMeta, "No FVG in the last 20 completed candles");
        renderSwing(pPayload.swingHigh, swingHighPrice, swingHighMeta);
        renderSwing(pPayload.swingLow, swingLowPrice, swingLowMeta);
        renderMessages(pPayload.messages || []);
        if (pPayload.statusText) {
            setPageStatus(pPayload.statusText);
        }
    }

    function clearDisplayedRanges() {
        if (bullishRange) { bullishRange.textContent = "--"; }
        if (bullishMeta) { bullishMeta.textContent = "Recalculating..."; }
        if (bearishRange) { bearishRange.textContent = "--"; }
        if (bearishMeta) { bearishMeta.textContent = "Recalculating..."; }
        if (swingHighPrice) { swingHighPrice.textContent = "--"; }
        if (swingHighMeta) { swingHighMeta.textContent = "Recalculating..."; }
        if (swingLowPrice) { swingLowPrice.textContent = "--"; }
        if (swingLowMeta) { swingLowMeta.textContent = "Recalculating..."; }
    }

    async function readJson(pResponse) {
        try {
            return await pResponse.json();
        }
        catch (_error) {
            return {};
        }
    }

    async function postJson(pUrl, pPayload) {
        var objResponse = await fetch(pUrl, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(pPayload || {})
        });
        var objJson = await readJson(objResponse);
        if (!objResponse.ok || objJson.status !== "success") {
            throw new Error(objJson.message || "Request failed.");
        }
        return objJson;
    }

    async function loadOpenPositions(pShowStatus) {
        try {
            var objResponse = await fetch("/api/fvg-options-demo/open-positions", { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to load FVG Options Demo option open positions.");
            }
            renderOpenPositions(objJson.data && objJson.data.positions);
            if (pShowStatus) { setPositionStatus(openPositionsStatus, "Options open positions refreshed."); }
            void checkPositionSync(false);
        }
        catch (objError) {
            setPositionStatus(openPositionsStatus, objError instanceof Error ? objError.message : "Unable to load FVG Options Demo option open positions.", true);
        }
    }

    async function loadClosedPositions(pShowStatus) {
        try {
            var objQuery = new URLSearchParams();
            if (closedFromDate instanceof HTMLInputElement && closedFromDate.value) {
                objQuery.set("fromDate", closedFromDate.value);
            }
            if (closedToDate instanceof HTMLInputElement && closedToDate.value) {
                objQuery.set("toDate", closedToDate.value);
            }
            var vQuery = objQuery.toString();
            var objResponse = await fetch("/api/fvg-options-demo/closed-positions" + (vQuery ? "?" + vQuery : ""), { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to load FVG Options Demo option closed positions.");
            }
            closedPositionsPage = 1;
            renderClosedPositions(objJson.data && objJson.data.positions);
            if (pShowStatus) { setPositionStatus(closedPositionsStatus, "Options closed positions refreshed."); }
            void checkPositionSync(false);
        }
        catch (objError) {
            setPositionStatus(closedPositionsStatus, objError instanceof Error ? objError.message : "Unable to load FVG Options Demo option closed positions.", true);
        }
    }

    async function checkPositionSync(pTriggerReload) {
        if (positionSyncInFlight) { return; }
        positionSyncInFlight = true;
        try {
            var objResponse = await fetch("/api/fvg-options-demo/position-sync", { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") { return; }
            var objData = objJson.data || {};
            var vOpenSignature = String(objData.openSignature || "");
            var vClosedSignature = String(objData.closedSignature || "");
            var bShouldTrigger = pTriggerReload !== false;
            var bRefreshOpen = bShouldTrigger && lastOpenPositionSignature !== null && lastOpenPositionSignature !== vOpenSignature;
            var bRefreshClosed = bShouldTrigger && lastClosedPositionSignature !== null && lastClosedPositionSignature !== vClosedSignature;
            lastOpenPositionSignature = vOpenSignature;
            lastClosedPositionSignature = vClosedSignature;
            if (bRefreshOpen) { void loadOpenPositions(true); }
            if (bRefreshClosed) { void loadClosedPositions(true); }
        }
        catch (_error) {
        }
        finally {
            positionSyncInFlight = false;
        }
    }

    async function saveSettings(pPatch) {
        var objResponse = await fetch("/api/fvg-options-demo/settings", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(pPatch || {})
        });
        var objJson = await readJson(objResponse);
        if (!objResponse.ok || objJson.status !== "success") {
            throw new Error(objJson.message || "Unable to save FVG Demo settings.");
        }
        return objJson.data || {};
    }

    function setTickerIdle(pText) {
        if (priceEl) { priceEl.textContent = "--"; }
        if (tickerStatusEl) { tickerStatusEl.textContent = pText || ""; }
        if (bidAskStatus) { bidAskStatus.textContent = "Bid -- Â· Ask --"; }
    }

    function clearTickerReconnect() {
        if (tickerReconnectTimer) {
            clearTimeout(tickerReconnectTimer);
            tickerReconnectTimer = null;
        }
    }

    function disconnectTicker() {
        clearTickerReconnect();
        if (tickerSocket) {
            try {
                tickerSocket.onopen = null;
                tickerSocket.onmessage = null;
                tickerSocket.onclose = null;
                tickerSocket.onerror = null;
                tickerSocket.close();
            }
            catch (_error) {
            }
        }
        tickerSocket = null;
    }

    function scheduleTickerReconnect() {
        if (tickerReconnectTimer || !autoTraderEnabled) { return; }
        tickerReconnectTimer = setTimeout(function () {
            tickerReconnectTimer = null;
            connectTicker();
        }, tickerReconnectDelay);
    }

    function connectTicker() {
        if (!autoTraderEnabled) { return; }
        if (tickerSocket && (tickerSocket.readyState === WebSocket.OPEN || tickerSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        disconnectTicker();

        var objSocket = new WebSocket("wss://public-socket.india.delta.exchange");
        tickerSocket = objSocket;
        if (tickerStatusEl) { tickerStatusEl.textContent = "Connecting..."; }

        objSocket.onopen = function () {
            if (tickerSocket !== objSocket) { return; }
            objSocket.send(JSON.stringify({
                type: "subscribe",
                payload: { channels: [{ name: "ticker", symbols: ["BTCUSD"] }] }
            }));
            objSocket.send(JSON.stringify({ type: "enable_heartbeat" }));
            if (tickerStatusEl) { tickerStatusEl.textContent = "Live"; }
        };

        objSocket.onmessage = function (objEvent) {
            try {
                var objMessage = JSON.parse(String(objEvent.data || ""));
                var vType = String((objMessage && objMessage.type) || "").trim().toLowerCase();
                if (vType === "heartbeat" || vType === "ping" || vType !== "ticker") { return; }
                var arrRows = Array.isArray(objMessage.d) ? objMessage.d : [];
                if (!arrRows.length && (objMessage.s || objMessage.symbol)) { arrRows.push(objMessage); }
                arrRows.forEach(function (objRow) {
                    var vSymbol = String((objRow && (objRow.s || objRow.symbol)) || "").trim().toUpperCase();
                    if (vSymbol !== "BTCUSD") { return; }
                    var vMarkPrice = Number(objRow && (objRow.m !== undefined ? objRow.m : objRow.mark_price));
                    if (Number.isFinite(vMarkPrice) && vMarkPrice > 0) {
                        if (priceEl) { priceEl.textContent = vMarkPrice.toFixed(2); }
                        syncMaxSlHint(vMarkPrice);
                    }
                    // Compact Delta ticker quote array: [best_ask, ask_size, best_bid, bid_size, impact_mid].
                    var arrQuotes = Array.isArray(objRow && objRow.q) ? objRow.q : [];
                    var vBestAsk = Number(arrQuotes[0]);
                    var vBestBid = Number(arrQuotes[2]);
                    if (bidAskStatus && Number.isFinite(vBestBid) && Number.isFinite(vBestAsk) && vBestBid > 0 && vBestAsk > 0) {
                        bidAskStatus.textContent = "Bid " + vBestBid.toFixed(2) + " Â· Ask " + vBestAsk.toFixed(2);
                    }
                });
            }
            catch (_error) {
            }
        };

        objSocket.onclose = function () {
            if (tickerSocket === objSocket) {
                tickerSocket = null;
                scheduleTickerReconnect();
            }
        };

        objSocket.onerror = function () {
            scheduleTickerReconnect();
        };
    }

    function disconnectLiveOptionSocket() {
        if (liveOptionReconnectTimer) {
            clearTimeout(liveOptionReconnectTimer);
            liveOptionReconnectTimer = null;
        }
        if (liveOptionSocket) {
            try {
                liveOptionSocket.onopen = null;
                liveOptionSocket.onmessage = null;
                liveOptionSocket.onclose = null;
                liveOptionSocket.onerror = null;
                liveOptionSocket.close();
            }
            catch (_error) {
            }
        }
        liveOptionSocket = null;
    }

    function scheduleLiveOptionReconnect() {
        if (liveOptionReconnectTimer || !liveOptionSymbols.length || !autoTraderEnabled) { return; }
        liveOptionReconnectTimer = setTimeout(function () {
            liveOptionReconnectTimer = null;
            connectLiveOptionSocket();
        }, liveOptionReconnectDelay);
    }

    function connectLiveOptionSocket() {
        if (!liveOptionSymbols.length || !autoTraderEnabled) { return; }
        disconnectLiveOptionSocket();
        var objSocket = new WebSocket("wss://public-socket.india.delta.exchange");
        liveOptionSocket = objSocket;

        objSocket.onopen = function () {
            if (liveOptionSocket !== objSocket) { return; }
            objSocket.send(JSON.stringify({
                type: "subscribe",
                payload: { channels: [{ name: "ticker", symbols: liveOptionSymbols }] }
            }));
            objSocket.send(JSON.stringify({ type: "enable_heartbeat" }));
        };

        objSocket.onmessage = function (objEvent) {
            try {
                var objMessage = JSON.parse(String(objEvent.data || ""));
                var vType = String((objMessage && objMessage.type) || "").trim().toLowerCase();
                if (vType === "heartbeat" || vType === "ping" || vType !== "ticker") { return; }
                var arrRows = Array.isArray(objMessage.d) ? objMessage.d : [];
                if (!arrRows.length && (objMessage.s || objMessage.symbol)) { arrRows.push(objMessage); }
                arrRows.forEach(function (objRow) {
                    var vSymbol = String((objRow && (objRow.s || objRow.symbol)) || "").trim().toUpperCase();
                    var vMarkPrice = Number(objRow && (objRow.m !== undefined ? objRow.m : objRow.mark_price));
                    var arrQuotes = Array.isArray(objRow && objRow.q) ? objRow.q : [];
                    var vAsk = Number(arrQuotes[0]);
                    var vBid = Number(arrQuotes[2]);
                    if (!vSymbol) { return; }
                    updateOpenPositionLive(vSymbol, vMarkPrice, vBid, vAsk);
                });
            }
            catch (_error) {
            }
        };

        objSocket.onclose = function () {
            if (liveOptionSocket === objSocket) {
                liveOptionSocket = null;
                scheduleLiveOptionReconnect();
            }
        };

        objSocket.onerror = function () {
            scheduleLiveOptionReconnect();
        };
    }

    function refreshLiveOptionSubscription() {
        var arrSeen = {};
        var arrSymbols = [];
        (currentOpenPositions || []).forEach(function (pRow) {
            var vSymbol = String((pRow && pRow.contractName) || "").trim().toUpperCase();
            if (vSymbol && !arrSeen[vSymbol]) {
                arrSeen[vSymbol] = true;
                arrSymbols.push(vSymbol);
            }
        });
        liveOptionSymbols = arrSymbols;
        if (!autoTraderEnabled) {
            disconnectLiveOptionSocket();
            return;
        }
        if (!arrSymbols.length) {
            disconnectLiveOptionSocket();
            return;
        }
        if (!liveOptionSocket) {
            connectLiveOptionSocket();
            return;
        }
        if (liveOptionSocket.readyState === WebSocket.OPEN) {
            try {
                liveOptionSocket.send(JSON.stringify({
                    type: "subscribe",
                    payload: { channels: [{ name: "ticker", symbols: arrSymbols }] }
                }));
            }
            catch (_error) {
            }
        }
    }

    function estimateOptionBrokerage(pQty, pPrice, pIsMarket, pLotSize) {
        var vQty = Math.max(0, Number(pQty || 0));
        var vPrice = Math.max(0, Number(pPrice || 0));
        var vLotSize = Number(pLotSize || 0.001);
        if (!(vQty > 0) || !(vPrice > 0) || !(vLotSize > 0)) { return 0; }
        var vFeePct = pIsMarket ? 0.05 : 0.02;
        var vNotional = vQty * vLotSize * vPrice;
        return Number((((vNotional * vFeePct) / 100) * 1.18).toFixed(4));
    }

    function findOpenPositionRow(pImportId) {
        var vImportId = String(pImportId || "");
        if (!vImportId || !openPositionsBody) { return null; }
        var arrRows = openPositionsBody.querySelectorAll("tr[data-import-id]");
        for (var i = 0; i < arrRows.length; i++) {
            if (String(arrRows[i].getAttribute("data-import-id") || "") === vImportId) {
                return arrRows[i];
            }
        }
        return null;
    }

    function computeOpenPositionMetrics(objPosition) {
        if (!objPosition) { return null; }
        var vSide = String(objPosition.side || "").trim().toUpperCase();
        var vQty = Number(objPosition.qty || 0);
        var vEntry = Number(objPosition.entryPrice || 0);
        var vLotSize = Number((objPosition.metadata && objPosition.metadata.lotSize) || 0.001);
        var vEntryBrokerage = Number((objPosition.metadata && objPosition.metadata.entryBrokerage) || objPosition.charges || 0);
        var vSymbol = String(objPosition.contractName || "").trim().toUpperCase();
        var objLive = liveOptionPrices[vSymbol] || {};
        var vExit = vSide === "SELL" ? Number(objLive.ask) : Number(objLive.bid);
        if (!(vQty > 0) || !(vEntry > 0) || !(vExit > 0) || !(vLotSize > 0)) { return null; }

        var vExitBrokerage = estimateOptionBrokerage(vQty, vExit, true, vLotSize);
        var vTotalBrokerage = Number((Number(vEntryBrokerage) + vExitBrokerage).toFixed(4));
        var vSignedMove = vSide === "SELL" ? (vEntry - vExit) : (vExit - vEntry);
        var vNetPnl = Number(((vSignedMove * vQty * vLotSize) - vTotalBrokerage).toFixed(4));
        return { brokerage: vTotalBrokerage, pnl: vNetPnl };
    }

    function updateOpenPositionsTotalRow(pBrokerage, pPnl) {
        if (!openPositionsBody) { return; }
        var objTotalRow = openPositionsBody.querySelector(".rolling-demo-total-row");
        if (!objTotalRow) { return; }
        var objTotalBrokerage = objTotalRow.querySelector(".fvg-total-brokerage");
        if (objTotalBrokerage) {
            objTotalBrokerage.textContent = fmtNumber(pBrokerage, 4);
        }
        var objTotalPnl = objTotalRow.querySelector(".fvg-total-pnl .fvg-pnl-value");
        if (objTotalPnl) {
            objTotalPnl.textContent = (pPnl > 0 ? "+" : "") + pPnl.toFixed(2);
            objTotalPnl.className = "fvg-pnl-value" + (pPnl > 0 ? " fvg-pnl-positive" : (pPnl < 0 ? " fvg-pnl-negative" : ""));
        }
    }

    function refreshOpenPositionsLive() {
        if (!openPositionsBody || !currentOpenPositions || !currentOpenPositions.length) { return; }
        var vTotalBrokerage = 0;
        var vTotalPnl = 0;
        currentOpenPositions.forEach(function (objPosition) {
            var vSymbol = String((objPosition && objPosition.contractName) || "").trim().toUpperCase();
            var vImportId = String((objPosition && (objPosition.importId || objPosition.contractName)) || "");
            var objLive = liveOptionPrices[vSymbol] || {};
            var vMark = Number(objLive.mark);
            var objMetrics = computeOpenPositionMetrics(objPosition);
            if (objMetrics) {
                vTotalBrokerage += objMetrics.brokerage;
                vTotalPnl += objMetrics.pnl;
            }
            var objRow = findOpenPositionRow(vImportId);
            if (!objRow) { return; }
            if (Number.isFinite(vMark) && vMark > 0) {
                var objMark = objRow.querySelector(".fvg-open-mark");
                if (objMark) { objMark.textContent = vMark.toFixed(2); }
            }
            var objDetailRow = objRow.nextElementSibling;
            if (objDetailRow && objMetrics) {
                var objBrokerage = objDetailRow.querySelector(".fvg-open-brokerage");
                if (objBrokerage) { objBrokerage.textContent = objMetrics.brokerage.toFixed(4); }
                var objPnl = objDetailRow.querySelector(".fvg-pnl-value");
                if (objPnl) {
                    objPnl.textContent = (objMetrics.pnl > 0 ? "+" : "") + objMetrics.pnl.toFixed(2);
                    objPnl.className = "fvg-pnl-value" + (objMetrics.pnl > 0 ? " fvg-pnl-positive" : (objMetrics.pnl < 0 ? " fvg-pnl-negative" : ""));
                }
            }
        });
        updateOpenPositionsTotalRow(vTotalBrokerage, vTotalPnl);
    }

    function updateOpenPositionLive(pSymbol, pMark, pBid, pAsk) {
        if (!openPositionsBody) { return; }
        var vSymbol = String(pSymbol || "").trim().toUpperCase();
        if (!vSymbol) { return; }
        liveOptionPrices[vSymbol] = {
            mark: Number.isFinite(pMark) ? pMark : 0,
            bid: Number.isFinite(pBid) ? pBid : 0,
            ask: Number.isFinite(pAsk) ? pAsk : 0
        };
        refreshOpenPositionsLive();
    }

    function getScanIntervalMs() {
        var vMap = { "1m": 15000, "2m": 20000, "3m": 25000, "5m": 30000, "15m": 30000, "30m": 45000, "1h": 60000, "2h": 60000, "4h": 60000 };
        return Number(vMap[timeframe] || 30000);
    }

    async function runFvgScan() {
        if (!autoTraderEnabled || scanInFlight) { return; }
        scanInFlight = true;
        scanAbortController = new AbortController();
        setPageStatus("Calculating...");
        try {
            var objResponse = await fetch("/api/fvg-options-demo/latest-fvgs", {
                credentials: "same-origin",
                signal: scanAbortController.signal
            });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to calculate FVG.");
            }
            renderPayload(objJson.data || {});
            void loadLogEvents("fvg", false);
            void loadLogEvents("crossover", false);
            void checkPositionSync(true);
        }
        catch (objError) {
            if (objError && objError.name === "AbortError") { return; }
            setPageStatus("FVG scan failed: " + (objError instanceof Error ? objError.message : "Unknown error"));
        }
        finally {
            scanInFlight = false;
            scanAbortController = null;
        }
    }

    function startFvgScanning() {
        if (scanTimer) { return; }
        void runFvgScan();
        scanTimer = setInterval(runFvgScan, getScanIntervalMs());
    }

    function stopFvgScanning(pSetPaused) {
        if (scanTimer) {
            clearInterval(scanTimer);
            scanTimer = null;
        }
        if (scanAbortController) {
            scanAbortController.abort();
            scanAbortController = null;
        }
        scanInFlight = false;
        if (pSetPaused !== false) {
            setPageStatus("Paused â€” Auto Trader OFF");
        }
    }

    if (autoTraderButton) {
        autoTraderButton.addEventListener("click", async function () {
            var bNext = !autoTraderEnabled;
            try {
                var objData = await saveSettings(buildSettingsPayload({ autoTraderEnabled: bNext }));
                autoTraderEnabled = bNext;
                syncPaperTradeSettings(objData);
                if (typeof objData.timeframe === "string") {
                    timeframe = objData.timeframe;
                    if (timeframeSelect) { timeframeSelect.value = timeframe; }
                }
                setAutoTraderUi(autoTraderEnabled);
                if (autoTraderEnabled) {
                    renderPayload(objData.payload || latestPayload);
                    connectTicker();
                    startFvgScanning();
                    refreshLiveOptionSubscription();
                }
                else {
                    stopFvgScanning();
                    disconnectTicker();
                    disconnectLiveOptionSocket();
                    setTickerIdle("Auto Trader OFF");
                    renderPayload(objData.payload || latestPayload);
                }
            }
            catch (objError) {
                setAutoTraderUi(autoTraderEnabled);
                setPageStatus("Unable to save Auto Trader state: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
        });
    }

    if (timeframeSelect) {
        timeframeSelect.addEventListener("change", async function () {
            var vNext = timeframeSelect.value;
            try {
                var objData = await saveSettings(buildSettingsPayload({ timeframe: vNext }));
                timeframe = vNext;
                syncPaperTradeSettings(objData);
                if (typeof objData.autoTraderEnabled === "boolean") {
                    autoTraderEnabled = objData.autoTraderEnabled;
                }
                setAutoTraderUi(autoTraderEnabled);
                clearDisplayedRanges();

                if (autoTraderEnabled) {
                    stopFvgScanning(false);
                    connectTicker();
                    startFvgScanning();
                }
                else {
                    disconnectTicker();
                    setTickerIdle("Auto Trader OFF");
                    renderPayload(objData.payload || {});
                }
            }
            catch (objError) {
                timeframeSelect.value = timeframe;
                setPageStatus("Unable to save time frame: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
        });
    }

    async function savePaperTradeSettings() {
        var vQty = Math.floor(Number(startQtyInput ? startQtyInput.value : startQty));
        if (!Number.isFinite(vQty) || vQty < 1) {
            vQty = startQty;
        }
        vQty = Math.min(1000, vQty);
        var vTp = normalizeTpMultipleValue(tpMultipleInput ? tpMultipleInput.value : tpMultiple, tpMultiple);
        var vSide = tradeSideSelect && tradeSideSelect.value === "opposite" ? "opposite" : "same";
        var vMinPointsRaw = minFvgPointsInput ? minFvgPointsInput.value : minFvgPoints;
        var vMinPoints = Math.floor(Number(vMinPointsRaw));
        if (!Number.isFinite(vMinPoints) || vMinPoints < 0) {
            vMinPoints = minFvgPoints;
        }
        vMinPoints = Math.min(1000000, vMinPoints);
        var vMaxPointsRaw = maxFvgPointsInput ? maxFvgPointsInput.value : maxFvgPoints;
        var vMaxPoints = Math.floor(Number(vMaxPointsRaw));
        if (!Number.isFinite(vMaxPoints) || vMaxPoints < 0) {
            vMaxPoints = maxFvgPoints;
        }
        vMaxPoints = Math.min(1000000, vMaxPoints);
        var vDirection = normalizeDirectionValue(directionSelect ? directionSelect.value : directionMode);
        var vMultiType = multiTypeSelect && (multiTypeSelect.value === "martingale" || multiTypeSelect.value === "step")
            ? multiTypeSelect.value : "flat";
        if (nextQtyInput && (vMultiType === "flat" || !bNextQtyManuallyEdited)) {
            nextQtyInput.value = String(vQty);
        }
        var vNextQty = vMultiType === "flat"
            ? vQty
            : normalizeNextQtyValue(nextQtyInput ? nextQtyInput.value : nextQty, vQty);
        var vLossAmount = normalizeLossAmountValue(lossAmountInput ? lossAmountInput.value : lossAmount, lossAmount);
        var vRecoveryMultiplier = normalizeRecoveryMultiplierValue(recoveryMultiplierInput ? recoveryMultiplierInput.value : recoveryMultiplier, recoveryMultiplier);
        var vMaxSlPercent = normalizeMaxSlPercentValue(maxSlInput ? maxSlInput.value : maxSlPercent, maxSlPercent);
        maxSlPercent = vMaxSlPercent;
        var vMaxSlPoints = demoFuturesPrice > 0
            ? calculateMaxSlPoints(vMaxSlPercent, demoFuturesPrice)
            : normalizeMaxSlValue(maxSlPoints, 50);
        syncMaxSlHint(demoFuturesPrice);
        try {
            var objData = await saveSettings({
                startQty: vQty,
                paperTradeTpMultiple: vTp,
                minFvgPoints: vMinPoints,
                maxFvgPoints: vMaxPoints,
                paperTradeSideMode: vSide,
                paperTradeDirection: vDirection,
                paperTradeMultiType: vMultiType,
                paperTradeNextQty: vNextQty,
                paperTradeLossAmount: vLossAmount,
                paperTradeRecoveryMultiplier: vRecoveryMultiplier,
                paperTradeMaxSlPercent: vMaxSlPercent,
                paperTradeMaxSlPoints: vMaxSlPoints
            });
            syncPaperTradeSettings(objData);
            setPageStatus("Paper Trade saved â€” TP " + tpMultiple + "X Â· Start Qty " + startQty + " Â· FVG Points " + minFvgPoints + "â€“" + maxFvgPoints + " Â· Trade Side " + (tradeSideMode === "opposite" ? "Opp Side" : "Same Side") + " Â· Direction " + (directionMode === "buy" ? "Buy Only" : directionMode === "sell" ? "Sell Only" : "Both") + " Â· Loss Amount " + lossAmount.toFixed(2) + " Â· Recovery " + recoveryMultiplier + "X Â· Max SL " + maxSlPercent + "% (â‰ˆ " + maxSlPoints + " pts).");
        }
        catch (objError) {
            syncPaperTradeSettings({ paperTradeTpMultiple: tpMultiple, paperTradeStartQty: startQty, paperTradeMinFvgPoints: minFvgPoints, paperTradeMaxFvgPoints: maxFvgPoints, paperTradeSideMode: tradeSideMode, paperTradeDirection: directionMode, paperTradeMultiType: multiType, paperTradeNextQty: nextQty, paperTradeLossAmount: lossAmount, paperTradeRecoveryMultiplier: recoveryMultiplier, paperTradeMaxSlPercent: maxSlPercent, paperTradeMaxSlPoints: maxSlPoints });
            setPageStatus("Unable to save paper trade settings: " + (objError instanceof Error ? objError.message : "Unknown error"));
        }
    }

    tpMultipleInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    tpMultipleInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (tpMultipleInput instanceof HTMLInputElement) { tpMultipleInput.blur(); }
        }
    });
    tradeSideSelect?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    startQtyInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    startQtyInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (startQtyInput instanceof HTMLInputElement) { startQtyInput.blur(); }
        }
    });
    minFvgPointsInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    minFvgPointsInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (minFvgPointsInput instanceof HTMLInputElement) { minFvgPointsInput.blur(); }
        }
    });
    maxFvgPointsInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    maxFvgPointsInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (maxFvgPointsInput instanceof HTMLInputElement) { maxFvgPointsInput.blur(); }
        }
    });
    directionSelect?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    multiTypeSelect?.addEventListener("change", function () {
        if (multiTypeSelect.value === "flat") { bNextQtyManuallyEdited = false; }
        void savePaperTradeSettings();
    });
    nextQtyInput?.addEventListener("input", function () {
        bNextQtyManuallyEdited = true;
    });
    nextQtyInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    nextQtyInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (nextQtyInput instanceof HTMLInputElement) { nextQtyInput.blur(); }
        }
    });
    lossAmountInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    lossAmountInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (lossAmountInput instanceof HTMLInputElement) { lossAmountInput.blur(); }
        }
    });
    recoveryMultiplierInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    recoveryMultiplierInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (recoveryMultiplierInput instanceof HTMLInputElement) { recoveryMultiplierInput.blur(); }
        }
    });
    maxSlInput?.addEventListener("input", function () {
        var vRaw = Number(String(maxSlInput.value || "").trim());
        if (Number.isFinite(vRaw) && vRaw > 0) {
            maxSlPercent = normalizeMaxSlPercentValue(vRaw, maxSlPercent);
        }
        syncMaxSlHint(demoFuturesPrice);
    });
    maxSlInput?.addEventListener("change", function () {
        void savePaperTradeSettings();
    });
    maxSlInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            if (maxSlInput instanceof HTMLInputElement) { maxSlInput.blur(); }
        }
    });

    function bindLogDeleteEvents(pLogType, pLogElement) {
        pLogElement?.addEventListener("click", function (objEvent) {
            var objTarget = objEvent.target instanceof Element ? objEvent.target : null;
            var objDeleteButton = objTarget ? objTarget.closest(".fvg-delete-event") : null;
            if (!(objDeleteButton instanceof HTMLButtonElement)) {
                return;
            }
            var vEventId = String(objDeleteButton.dataset.eventId || "").trim();
            if (!vEventId) {
                setLogStatus(pLogType, "Unable to find the selected message.", true);
                return;
            }
            void deleteLogEvent(pLogType, vEventId).then(function (strMessage) {
                setLogStatus(pLogType, strMessage);
                return loadLogEvents(pLogType, false);
            }).catch(function (objError) {
                setLogStatus(pLogType, objError instanceof Error ? objError.message : "Unable to delete log entry.", true);
            });
        });
    }

    refreshEventsButton?.addEventListener("click", function () {
        void loadLogEvents("fvg", true);
    });
    clearEventsButton?.addEventListener("click", function () {
        void clearLogEvents("fvg");
    });
    refreshCrossoversButton?.addEventListener("click", function () {
        void loadLogEvents("crossover", true);
    });
    clearCrossoversButton?.addEventListener("click", function () {
        void clearLogEvents("crossover");
    });
    bindLogDeleteEvents("fvg", eventLog);
    bindLogDeleteEvents("crossover", crossoverEventLog);

    refreshOpenPositionsButton?.addEventListener("click", function () {
        void loadOpenPositions(true);
    });
    clearOpenPositionsButton?.addEventListener("click", function () {
        if (!window.confirm("Clear all FVG Options Demo option open positions locally? No Delta Exchange order will be placed.")) {
            return;
        }
        void postJson("/api/fvg-options-demo/open-positions/clear", {}).then(function (objJson) {
            renderOpenPositions([]);
            setPositionStatus(openPositionsStatus, objJson.message || "Options open positions cleared locally.");
            void checkPositionSync(false);
        }).catch(function (objError) {
            setPositionStatus(openPositionsStatus, objError instanceof Error ? objError.message : "Unable to clear option open positions.", true);
        });
    });
    openPositionsBody?.addEventListener("click", function (objEvent) {
        var objTarget = objEvent.target instanceof Element ? objEvent.target : null;
        var objEditButton = objTarget ? objTarget.closest(".fvg-edit-open-position") : null;
        if (objEditButton instanceof HTMLButtonElement) {
            openQtyEditModal("open", String(objEditButton.dataset.importId || "").trim(), objEditButton.dataset.qty);
            return;
        }
        var objCloseButton = objTarget ? objTarget.closest(".fvg-close-open-position") : null;
        if (objCloseButton instanceof HTMLButtonElement) {
            var vCloseImportId = String(objCloseButton.dataset.importId || "").trim();
            if (vCloseImportId && window.confirm("Close this option position? It will be moved to Options Closed Positions.")) {
                void postJson("/api/fvg-options-demo/open-positions/close", { importId: vCloseImportId }).then(function (objJson) {
                    setPositionStatus(openPositionsStatus, objJson.message || "Options position closed.");
                    return Promise.all([loadOpenPositions(false), loadClosedPositions(false)]);
                }).catch(function (objError) {
                    setPositionStatus(openPositionsStatus, objError instanceof Error ? objError.message : "Unable to close option position.", true);
                });
            }
            return;
        }
        var objDeleteButton = objTarget ? objTarget.closest(".fvg-delete-open-position") : null;
        if (!(objDeleteButton instanceof HTMLButtonElement)) { return; }
        var vImportId = String(objDeleteButton.dataset.importId || "").trim();
        if (!vImportId || !window.confirm("Remove this option position locally? No Delta Exchange order will be placed.")) {
            return;
        }
        void postJson("/api/fvg-options-demo/open-positions/delete", { importId: vImportId }).then(function (objJson) {
            setPositionStatus(openPositionsStatus, objJson.message || "Options open position removed locally.");
            return loadOpenPositions(false);
        }).catch(function (objError) {
            setPositionStatus(openPositionsStatus, objError instanceof Error ? objError.message : "Unable to remove option open position.", true);
        });
    });

    closedClearFiltersButton?.addEventListener("click", function () {
        if (closedFromDate instanceof HTMLInputElement) { closedFromDate.value = ""; }
        if (closedToDate instanceof HTMLInputElement) { closedToDate.value = ""; }
    });
    closedRefreshButton?.addEventListener("click", function () {
        void loadClosedPositions(true);
    });
    closedClearButton?.addEventListener("click", function () {
        if (!window.confirm("Clear all FVG Options Demo option closed positions locally?")) {
            return;
        }
        void postJson("/api/fvg-options-demo/closed-positions/clear", {}).then(function (objJson) {
            renderClosedPositions([]);
            setPositionStatus(closedPositionsStatus, objJson.message || "Options closed positions cleared locally.");
            void checkPositionSync(false);
        }).catch(function (objError) {
            setPositionStatus(closedPositionsStatus, objError instanceof Error ? objError.message : "Unable to clear option closed positions.", true);
        });
    });
    closedPrevPageButton?.addEventListener("click", function () {
        if (closedPositionsPage <= 1) { return; }
        closedPositionsPage -= 1;
        renderClosedPositionsPage();
    });
    closedNextPageButton?.addEventListener("click", function () {
        var vTotalPages = Math.max(1, Math.ceil(closedPositions.length / closedPositionsPageSize));
        if (closedPositionsPage >= vTotalPages) { return; }
        closedPositionsPage += 1;
        renderClosedPositionsPage();
    });
    closedPageNumbers?.addEventListener("click", function (objEvent) {
        var objTarget = objEvent.target instanceof Element ? objEvent.target : null;
        var objPageButton = objTarget ? objTarget.closest(".fvg-closed-page-btn") : null;
        if (!(objPageButton instanceof HTMLButtonElement)) { return; }
        var vPage = Number(objPageButton.dataset.page || 0);
        if (!Number.isFinite(vPage) || vPage <= 0) { return; }
        closedPositionsPage = vPage;
        renderClosedPositionsPage();
    });
    closedPositionsBody?.addEventListener("click", function (objEvent) {
        var objTarget = objEvent.target instanceof Element ? objEvent.target : null;
        var objEditButton = objTarget ? objTarget.closest(".fvg-edit-closed-position") : null;
        if (objEditButton instanceof HTMLButtonElement) {
            openQtyEditModal("closed", String(objEditButton.dataset.closeId || "").trim(), objEditButton.dataset.qty);
            return;
        }
        var objDeleteButton = objTarget ? objTarget.closest(".fvg-delete-closed-position") : null;
        if (!(objDeleteButton instanceof HTMLButtonElement)) { return; }
        var vCloseId = String(objDeleteButton.dataset.closeId || "").trim();
        if (!vCloseId || !window.confirm("Delete this closed position permanently?")) {
            return;
        }
        void postJson("/api/fvg-options-demo/closed-positions/delete", { closeId: vCloseId }).then(function (objJson) {
            setPositionStatus(closedPositionsStatus, objJson.message || "Options closed position deleted.");
            return loadClosedPositions(false);
        }).catch(function (objError) {
            setPositionStatus(closedPositionsStatus, objError instanceof Error ? objError.message : "Unable to delete closed position.", true);
        });
    });

    function openQtyEditModal(pType, pId, pCurrentQty) {
        if (!qtyEditModal || !pId) { return; }
        qtyEditContext = { type: pType, id: pId };
        if (qtyEditTitle) {
            qtyEditTitle.textContent = pType === "open" ? "Edit Open Position Qty" : "Edit Closed Position Qty";
        }
        if (qtyEditHint) {
            qtyEditHint.textContent = "Brokerage and P&L will be recalculated when saved.";
        }
        if (qtyEditStatus) { qtyEditStatus.textContent = ""; }
        if (qtyEditInput) { qtyEditInput.value = String(pCurrentQty || "1"); }
        qtyEditOverlay?.classList.add("show");
        qtyEditOverlay?.setAttribute("aria-hidden", "false");
        qtyEditModal.classList.add("show");
        qtyEditModal.setAttribute("aria-hidden", "false");
        if (qtyEditInput instanceof HTMLInputElement) { qtyEditInput.focus(); qtyEditInput.select(); }
    }

    function closeQtyEditModal() {
        qtyEditContext = null;
        qtyEditOverlay?.classList.remove("show");
        qtyEditOverlay?.setAttribute("aria-hidden", "true");
        qtyEditModal?.classList.remove("show");
        qtyEditModal?.setAttribute("aria-hidden", "true");
        if (qtyEditStatus) { qtyEditStatus.textContent = ""; }
    }

    async function saveQtyEdit() {
        if (!qtyEditContext) { return; }
        var vQty = Math.floor(Number(qtyEditInput ? qtyEditInput.value : 0));
        if (!Number.isFinite(vQty) || vQty < 1 || vQty > 100000) {
            if (qtyEditStatus) { qtyEditStatus.textContent = "Enter a whole quantity between 1 and 100000."; }
            return;
        }
        var objContext = qtyEditContext;
        var vUrl = objContext.type === "open"
            ? "/api/fvg-options-demo/open-positions/edit"
            : "/api/fvg-options-demo/closed-positions/edit";
        var objBody = objContext.type === "open"
            ? { importId: objContext.id, qty: vQty }
            : { closeId: objContext.id, qty: vQty };
        if (qtyEditSaveButton instanceof HTMLButtonElement) { qtyEditSaveButton.disabled = true; }
        try {
            var objJson = await postJson(vUrl, objBody);
            closeQtyEditModal();
            var vMessage = objJson.message || "Quantity updated; brokerage and P&L recalculated.";
            setPositionStatus(objContext.type === "open" ? openPositionsStatus : closedPositionsStatus, vMessage);
        }
        catch (objError) {
            if (qtyEditStatus) {
                qtyEditStatus.textContent = objError instanceof Error ? objError.message : "Unable to save quantity.";
            }
        }
        finally {
            if (qtyEditSaveButton instanceof HTMLButtonElement) { qtyEditSaveButton.disabled = false; }
        }
    }

    qtyEditOverlay?.addEventListener("click", closeQtyEditModal);
    qtyEditCloseButton?.addEventListener("click", closeQtyEditModal);
    qtyEditCancelButton?.addEventListener("click", closeQtyEditModal);
    qtyEditSaveButton?.addEventListener("click", function () { void saveQtyEdit(); });
    qtyEditInput?.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Enter") {
            objEvent.preventDefault();
            void saveQtyEdit();
        }
        else if (objEvent.key === "Escape") {
            objEvent.preventDefault();
            closeQtyEditModal();
        }
    });
    document.addEventListener("keydown", function (objEvent) {
        if (objEvent.key === "Escape" && qtyEditModal?.classList.contains("show")) {
            closeQtyEditModal();
        }
    });

    if (collapseButton) {
        collapseButton.addEventListener("click", function () {
            var bWasCollapsed = manualSettingsBody && manualSettingsBody.classList.contains("is-collapsed");
            var bNowCollapsed = !bWasCollapsed;
            if (manualSettingsBody) { manualSettingsBody.classList.toggle("is-collapsed", bNowCollapsed); }
            collapseButton.classList.toggle("is-collapsed", bNowCollapsed);
            collapseButton.setAttribute("aria-expanded", bNowCollapsed ? "false" : "true");
            collapseButton.setAttribute("title", bNowCollapsed ? "Expand Manual Settings" : "Collapse Manual Settings");
            collapseButton.setAttribute("aria-label", bNowCollapsed ? "Expand Manual Settings" : "Collapse Manual Settings");
        });
    }

    function applyFvgOptionsDemoExpiryDefaults(force) {
        if (!(optionExpiryModeSelect instanceof HTMLSelectElement) || !(optionExpiryDateInput instanceof HTMLInputElement)) {
            return;
        }
        var resolvedDate = resolveExpiryDateByMode(optionExpiryModeSelect.value);
        var formattedDate = formatDateInputValue(resolvedDate);
        if ((force || !String(optionExpiryDateInput.value || "").trim()) && formattedDate) {
            optionExpiryDateInput.value = formattedDate;
        }
    }

    async function placeFvgOptionsDemoPaperOption(pAction, pLegSide) {
        applyFvgOptionsDemoExpiryDefaults(true);
        var vExpiryMode = String((optionExpiryModeSelect && optionExpiryModeSelect.value) || "6").trim();
        var vExpiryDate = String((optionExpiryDateInput && optionExpiryDateInput.value) || "").trim();
        var vTargetDelta = Math.max(0, Number((optionNewDInput && optionNewDInput.value) || 0));
        var vQty = Math.max(1, Math.floor(Number((nextQtyInput && nextQtyInput.value) || 1)));
        if (!vExpiryDate) {
            throw new Error("Select an expiry date before placing a paper option order.");
        }
        if (!(vTargetDelta > 0)) {
            throw new Error("Enter a valid New D before placing a paper option order.");
        }
        return await postJson("/api/fvg-options-demo/manual/option", {
            action: String(pAction || "").trim().toLowerCase(),
            legSide: String(pLegSide || "").trim().toLowerCase(),
            expiryMode: vExpiryMode,
            expiryDate: vExpiryDate,
            targetDelta: vTargetDelta,
            slPct: optionSlPctInput ? optionSlPctInput.value : "20",
            tpPct: optionTpPctInput ? optionTpPctInput.value : "10",
            qty: vQty
        });
    }

    function bindFvgOptionsDemoOptionButton(pButton, pAction, pLegSide) {
        if (!pButton) { return; }
        pButton.addEventListener("click", function () {
            var vLabel = String(pAction || "").toUpperCase() + " " + String(pLegSide || "").toUpperCase();
            setLogStatus("fvg", "Placing " + vLabel + " paper option...", false);
            void placeFvgOptionsDemoPaperOption(pAction, pLegSide).then(function (objJson) {
                setLogStatus("fvg", objJson.message || (vLabel + " paper option opened."), false);
                void loadOpenPositions(true);
                return loadLogEvents("fvg", false);
            }).catch(function (objError) {
                setLogStatus("fvg", objError instanceof Error ? objError.message : ("Unable to place " + vLabel + " paper option order."), true);
            });
        });
    }

    bindFvgOptionsDemoOptionButton(buyCeButton, "buy", "ce");
    bindFvgOptionsDemoOptionButton(buyPeButton, "buy", "pe");
    bindFvgOptionsDemoOptionButton(sellCeButton, "sell", "ce");
    bindFvgOptionsDemoOptionButton(sellPeButton, "sell", "pe");

    function collectManualOptionValues() {
        return {
            manualOptionAction: optionActionSelect ? optionActionSelect.value : "sell",
            manualOptionLegs: optionLegsSelect ? optionLegsSelect.value : "both",
            manualOptionExpiryType: optionExpiryModeSelect ? optionExpiryModeSelect.value : "6",
            manualOptionExpiry: optionExpiryDateInput ? optionExpiryDateInput.value : "",
            manualOptionNewD: optionNewDInput ? optionNewDInput.value : "0.33",
            manualOptionSlPct: optionSlPctInput ? optionSlPctInput.value : "20",
            manualOptionTpPct: optionTpPctInput ? optionTpPctInput.value : "10"
        };
    }

    function saveManualOptionSettings() {
        void postJson("/api/fvg-options-demo/manual-settings", collectManualOptionValues()).catch(function (objError) {
            setLogStatus("fvg", "Unable to save manual option settings: " + (objError instanceof Error ? objError.message : "Unknown error"), true);
        });
    }

    if (optionActionSelect) {
        optionActionSelect.addEventListener("change", saveManualOptionSettings);
    }
    if (optionLegsSelect) {
        optionLegsSelect.addEventListener("change", saveManualOptionSettings);
    }
    if (optionExpiryModeSelect) {
        optionExpiryModeSelect.addEventListener("change", function () {
            applyFvgOptionsDemoExpiryDefaults(true);
            saveManualOptionSettings();
        });
    }
    if (optionExpiryDateInput) {
        optionExpiryDateInput.addEventListener("change", saveManualOptionSettings);
    }
    if (optionNewDInput) {
        optionNewDInput.addEventListener("change", saveManualOptionSettings);
    }
    if (optionSlPctInput) {
        optionSlPctInput.addEventListener("change", saveManualOptionSettings);
    }
    if (optionTpPctInput) {
        optionTpPctInput.addEventListener("change", saveManualOptionSettings);
    }

    applyFvgOptionsDemoExpiryDefaults(false);

    setAutoTraderUi(autoTraderEnabled);
    if (timeframeSelect) { timeframeSelect.value = timeframe; }
    syncPaperTradeSettings({ paperTradeTpMultiple: tpMultiple, paperTradeStartQty: startQty, paperTradeMinFvgPoints: minFvgPoints, paperTradeMaxFvgPoints: maxFvgPoints, paperTradeSideMode: tradeSideMode, paperTradeDirection: directionMode, paperTradeMultiType: multiType, paperTradeNextQty: nextQty, paperTradeLossAmount: lossAmount, paperTradeRecoveryMultiplier: recoveryMultiplier, paperTradeMaxSlPercent: maxSlPercent, paperTradeMaxSlPoints: maxSlPoints });
    void loadLogEvents("fvg", false);
    void loadLogEvents("crossover", false);
    void loadOpenPositions(false);
    void loadClosedPositions(false);
    setInterval(function () { void checkPositionSync(true); }, 3000);
    if (autoTraderEnabled) {
        connectTicker();
        startFvgScanning();
    }
    else {
        setPageStatus("Paused â€” Auto Trader OFF");
    }
})();

