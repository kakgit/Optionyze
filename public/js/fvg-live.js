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
            return pFallback || 3;
        }
        return Math.min(1000, vQty);
    }

    function normalizeNextQtyValue(pRaw, pStartQty) {
        var vQty = Math.floor(Number(pRaw));
        var vStart = normalizeStartQtyValue(pStartQty, 3);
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
            return vPercentText + "% · awaiting futures price";
        }
        return "≈ " + vPoints + " pts @ " + vPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function normalizeBufferPointsValue(pRaw, pFallback) {
        var vRaw = Math.floor(Number(String(pRaw == null ? "" : pRaw).trim()));
        if (!Number.isFinite(vRaw) || vRaw < 0) {
            return pFallback === null ? 10 : pFallback;
        }
        return Math.min(1000, vRaw);
    }

    function normalizeDirectionValue(pRaw) {
        var vText = String(pRaw == null ? "" : pRaw).trim().toLowerCase().replace(/[\s_-]+/g, "");
        return vText === "buy" || vText === "buyonly" ? "buy"
            : vText === "sell" || vText === "sellonly" ? "sell"
                : "both";
    }

    var body = document.body;
    var autoTraderEnabled = body.getAttribute("data-fvg-auto-trader-enabled") === "true";
    var timeframe = body.getAttribute("data-fvg-timeframe") || "5m";
    var tpMultiple = normalizeTpMultipleValue(body.getAttribute("data-fvg-tp-multiple"), 2);
    var startQty = normalizeStartQtyValue(body.getAttribute("data-fvg-start-qty"), 3);
    var vInitialMinPoints = Math.floor(Number(body.getAttribute("data-fvg-min-points")));
    var minFvgPoints = Number.isFinite(vInitialMinPoints) && vInitialMinPoints >= 0 ? Math.min(1000000, vInitialMinPoints) : 30;
    var vInitialMaxPoints = Math.floor(Number(body.getAttribute("data-fvg-max-points")));
    var maxFvgPoints = Number.isFinite(vInitialMaxPoints) && vInitialMaxPoints >= 0 ? Math.min(1000000, vInitialMaxPoints) : 60;
    var tradeSideMode = body.getAttribute("data-fvg-trade-side") === "opposite" ? "opposite" : "same";
    var directionMode = normalizeDirectionValue(body.getAttribute("data-fvg-direction"));
    var vMultiTypeAttr = String(body.getAttribute("data-fvg-multi-type") || "flat").trim().toLowerCase().replace(/[\s_-]+/g, "");
    var multiType = (vMultiTypeAttr === "martingale2step" || vMultiTypeAttr === "martingale2") ? "martingale_2step"
        : (vMultiTypeAttr === "martingale" || vMultiTypeAttr === "step") ? vMultiTypeAttr : "flat";
    var lossStreak = Math.floor(Number(body.getAttribute("data-fvg-loss-streak") || 0));
    if (!Number.isFinite(lossStreak) || lossStreak < 0) { lossStreak = 0; }
    var nextQty = normalizeNextQtyValue(body.getAttribute("data-fvg-next-qty"), startQty);
    var lossAmount = normalizeLossAmountValue(body.getAttribute("data-fvg-loss-amount"), 0);
    var recoveryMultiplier = normalizeRecoveryMultiplierValue(body.getAttribute("data-fvg-recovery-multiplier"), 1.5);
    var maxSlPercent = normalizeMaxSlPercentValue(body.getAttribute("data-fvg-max-sl-percent"), 0.1);
    var maxSlPoints = normalizeMaxSlValue(body.getAttribute("data-fvg-max-sl"), 50);
    var bufferPoints = normalizeBufferPointsValue(body.getAttribute("data-fvg-buffer-points"), 10);
    var selectedApiProfileId = String(body.getAttribute("data-fvg-selected-api-profile-id") || "").trim();
    var liveOrdersArmed = body.getAttribute("data-fvg-live-orders-armed") === "true";
    var bNextQtyManuallyEdited = false;
    var bConnectionActionInFlight = false;

    var autoTraderButton = document.getElementById("btnFvgLiveAutoTrader");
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
    var bufferInput = document.getElementById("txtFvgStopLimitBuffer");
    var openPositionsBody = document.getElementById("fvgLiveOpenPositionsBody");
    var closedPositionsBody = document.getElementById("fvgLiveClosedPositionsBody");
    var positionsStatus = document.getElementById("fvgLivePositionsStatus");
    var closedPositionsStatus = document.getElementById("fvgLiveClosedPositionsStatus");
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
    var eventLog = document.getElementById("fvgLiveEventLog");
    var logStatus = document.getElementById("fvgLogStatus");
    var refreshEventsButton = document.getElementById("btnFvgLiveRefreshEvents");
    var clearEventsButton = document.getElementById("btnFvgLiveClearEvents");
    var crossoverEventLog = document.getElementById("fvgLiveCrossoverLog");
    var crossoverLogStatus = document.getElementById("fvgCrossoverLogStatus");
    var refreshCrossoversButton = document.getElementById("btnFvgLiveRefreshCrossovers");
    var clearCrossoversButton = document.getElementById("btnFvgLiveClearCrossovers");
    var sharkProfileSelect = document.getElementById("ddlFvgSharkApiProfile");
    var sharkTestConnectionButton = document.getElementById("btnFvgSharkTestConnection");
    var liveOrdersArmedButton = document.getElementById("btnFvgLiveOrdersArmed");
    var sharkConnectionBadge = document.getElementById("fvgSharkConnectionBadge");
    var sharkConnectionMessage = document.getElementById("fvgSharkConnectionMessage");

    var priceEl = document.querySelector("#fvgLiveTicker [data-pos-trg-ticker-price]");
    var bidAskTickerEl = document.querySelector("#fvgLiveTicker [data-pos-trg-ticker-bidask]");
    var tickerStatusEl = document.querySelector("#fvgLiveTicker [data-pos-trg-ticker-vs]");

    var scanTimer = null;
    var scanAbortController = null;
    var scanInFlight = false;
    var quoteTimer = null;
    var quoteInFlight = false;
    var latestPayload = null;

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
            var objResponse = await fetch("/api/fvg-live/events?logType=" + encodeURIComponent(pLogType), { credentials: "same-origin" });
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
        var objResponse = await fetch("/api/fvg-live/events/delete", {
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
            var objResponse = await fetch("/api/fvg-live/events/clear", {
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

    function setLiveOrdersArmedUi(pArmed) {
        liveOrdersArmed = pArmed === true;
        body.setAttribute("data-fvg-live-orders-armed", liveOrdersArmed ? "true" : "false");
        if (!liveOrdersArmedButton) { return; }
        liveOrdersArmedButton.textContent = liveOrdersArmed ? "Live Orders Armed - ON" : "Live Orders Armed - OFF";
        liveOrdersArmedButton.classList.toggle("is-armed", liveOrdersArmed);
        liveOrdersArmedButton.classList.toggle("warn", !liveOrdersArmed);
    }

    function setConnectionControlsDisabled(pDisabled) {
        if (sharkProfileSelect) { sharkProfileSelect.disabled = pDisabled; }
        if (sharkTestConnectionButton) { sharkTestConnectionButton.disabled = pDisabled; }
        if (liveOrdersArmedButton) { liveOrdersArmedButton.disabled = pDisabled; }
    }

    function getConnectionStateLabel(pState) {
        var vMap = {
            not_selected: "Not Connected",
            checking: "Checking...",
            connected: "Connected",
            warning: "Warning",
            disconnected: "Disconnected",
            auth_failed: "Auth Failed",
            rate_limited: "Rate Limited"
        };
        return vMap[pState] || "Not Connected";
    }

    function setConnectionStatusUi(pState, pMessage, pOutboundIp) {
        var vState = String(pState || "not_selected");
        if (sharkConnectionBadge) {
            sharkConnectionBadge.setAttribute("data-state", vState);
            sharkConnectionBadge.textContent = getConnectionStateLabel(vState);
        }
        if (sharkConnectionMessage) {
            var vText = String(pMessage || "Select a Shark Exchange API profile to connect.");
            var vIp = String(pOutboundIp || "").trim();
            if (vIp && vText.indexOf(vIp) < 0 && (vState === "auth_failed" || vState === "warning")) {
                vText += " Server public IP: " + vIp + ".";
            }
            sharkConnectionMessage.textContent = vText;
        }
    }

    function renderSharkProfileOptions(pProfiles) {
        if (!sharkProfileSelect || !Array.isArray(pProfiles)) { return; }
        var vCurrentValue = sharkProfileSelect.value;
        while (sharkProfileSelect.firstChild) {
            sharkProfileSelect.removeChild(sharkProfileSelect.firstChild);
        }
        var objDefaultOpt = document.createElement("option");
        objDefaultOpt.value = "";
        objDefaultOpt.textContent = "— Select Shark API Profile —";
        sharkProfileSelect.appendChild(objDefaultOpt);
        pProfiles.forEach(function (objProfile) {
            if (!objProfile || !objProfile.profileId) { return; }
            var objOpt = document.createElement("option");
            objOpt.value = String(objProfile.profileId);
            objOpt.textContent = String(objProfile.referenceName || "Shark Profile")
                + (objProfile.maskedApiKey ? " (" + String(objProfile.maskedApiKey) + ")" : "");
            sharkProfileSelect.appendChild(objOpt);
        });
        var bHasCurrent = Array.prototype.some.call(sharkProfileSelect.options, function (o) { return o.value === vCurrentValue; });
        sharkProfileSelect.value = bHasCurrent ? vCurrentValue : (selectedApiProfileId || "");
    }

    function applyConnectionUi(pData) {
        if (!pData) { return; }
        if (pData.sharkApiProfiles !== undefined) {
            renderSharkProfileOptions(pData.sharkApiProfiles);
        }
        if (pData.selectedApiProfileId !== undefined) {
            selectedApiProfileId = String(pData.selectedApiProfileId || "").trim();
            body.setAttribute("data-fvg-selected-api-profile-id", selectedApiProfileId);
            if (sharkProfileSelect && document.activeElement !== sharkProfileSelect) {
                sharkProfileSelect.value = selectedApiProfileId;
            }
        }
        if (pData.liveOrdersArmed !== undefined) {
            setLiveOrdersArmedUi(pData.liveOrdersArmed === true);
        }
        var objStatus = pData.connectionStatus && typeof pData.connectionStatus === "object" ? pData.connectionStatus : null;
        if (objStatus) {
            setConnectionStatusUi(objStatus.state, objStatus.message, objStatus.outboundIp);
        }
        else if (pData.connectionState !== undefined || pData.connectionMessage !== undefined) {
            setConnectionStatusUi(pData.connectionState, pData.connectionMessage, "");
        }
    }

    async function loadInitialConnectionSettings() {
        try {
            var objResponse = await fetch("/api/fvg-live/settings", { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to load Shark connection settings.");
            }
            applyConnectionUi(objJson.data || {});
        }
        catch (objError) {
            if (sharkConnectionMessage) {
                sharkConnectionMessage.textContent = objError instanceof Error ? objError.message : "Unable to load Shark connection settings.";
            }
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
            if (pMetaEl) { pMetaEl.textContent = "Gap " + (pRange.gapText || "--") + " · " + (pRange.datetime || "--"); }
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

    function formatNum(pValue, pDecimals) {
        var vNum = Number(pValue);
        if (!Number.isFinite(vNum)) { return "--"; }
        return vNum.toLocaleString("en-IN", {
            minimumFractionDigits: pDecimals === undefined ? 2 : pDecimals,
            maximumFractionDigits: pDecimals === undefined ? 2 : pDecimals
        });
    }

    function formatIstShort(pValue) {
        var objDate = new Date(String(pValue || ""));
        if (Number.isNaN(objDate.getTime())) { return "--"; }
        var arrParts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kolkata",
            day: "2-digit", month: "2-digit", year: "numeric",
            hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        }).formatToParts(objDate);
        var objParts = {};
        arrParts.forEach(function (objPart) {
            if (objPart.type !== "literal") { objParts[objPart.type] = objPart.value; }
        });
        return (objParts.day || "--") + "-" + (objParts.month || "--") + "-" + (objParts.year || "----")
            + " " + (objParts.hour || "--") + ":" + (objParts.minute || "--") + " IST";
    }

    function renderTradeState(pPayload) {
        if (positionsStatus && typeof pPayload.leverage === "number") {
            positionsStatus.textContent = pPayload.leverage + "x " + String(pPayload.marginMode || "ISOLATED")
                + " · " + String(pPayload.marginAsset || "INR") + " wallet · "
                + (pPayload.stopLimitBufferPoints === undefined ? 10 : pPayload.stopLimitBufferPoints)
                + " pts buffer · no unfilled timeout";
        }
        if (closedPositionsStatus) {
            closedPositionsStatus.textContent = "Realized P&L minus fees from Shark trade history";
        }
        var objTrade = pPayload.tradeState && typeof pPayload.tradeState === "object" ? pPayload.tradeState : {};
        var objPending = objTrade.pendingOrder;
        var objOpen = objTrade.openPosition;
        var vMark = pPayload.quote ? Number(pPayload.quote.lastPrice || pPayload.quote.midPrice) : 0;
        var arrRows = [];

        if (objPending) {
            arrRows.push("<tr>"
                + "<td>" + escapeHtml("BTCUSDT · PENDING") + "</td>"
                + "<td>LIMIT PENDING</td>"
                + "<td>" + escapeHtml(String(objPending.side || "--")) + "</td>"
                + "<td>" + escapeHtml(formatNum(objPending.qtyLots, 0) + " lots (" + objPending.quantityBtc + " BTC)") + "</td>"
                + "<td>" + escapeHtml(formatNum(objPending.limitPrice)) + "</td>"
                + "<td>" + escapeHtml(formatNum(objPending.slPrice) + " → " + formatNum(objPending.slTrigger)) + "</td>"
                + "<td>" + escapeHtml(formatNum(objPending.tpPrice) + " (" + (objPending.tpBasis || "multiple") + ") → " + formatNum(objPending.tpTrigger)) + "</td>"
                + "<td>--</td>"
                + "</tr>");
        }
        if (objOpen) {
            arrRows.push("<tr>"
                + "<td>" + escapeHtml("BTCUSDT · LIVE") + "</td>"
                + "<td>OPEN</td>"
                + "<td>" + escapeHtml(String(objOpen.side || "--")) + "</td>"
                + "<td>" + escapeHtml(formatNum(objOpen.quantityBtc, 4) + " BTC") + "</td>"
                + "<td>" + escapeHtml(formatNum(objOpen.entryPrice)) + "</td>"
                + "<td>" + escapeHtml(formatNum(objOpen.slPrice) + " → " + formatNum(objOpen.slTrigger)) + "</td>"
                + "<td>" + escapeHtml(formatNum(objOpen.tpPrice) + " (" + (objOpen.tpBasis || "multiple") + ") → " + formatNum(objOpen.tpTrigger)) + "</td>"
                + "<td>" + escapeHtml(vMark > 0 ? formatNum(vMark) : "--") + "</td>"
                + "</tr>");
        }
        if (openPositionsBody) {
            openPositionsBody.innerHTML = arrRows.length ? arrRows.join("")
                : '<tr><td colspan="8" class="rolling-demo-empty">No live position or pending entry order yet. Enable Auto Trader + Live Orders Armed with a connected Shark profile to place FVG strategy orders.</td></tr>';
        }

        var arrClosed = Array.isArray(objTrade.closedPositions) ? objTrade.closedPositions : [];
        if (closedPositionsBody) {
            closedPositionsBody.innerHTML = arrClosed.length ? arrClosed.slice(-20).reverse().map(function (objRow) {
                var vSide = String(objRow.side || "BUY");
                var vBuy = vSide === "BUY" ? Number(objRow.entryPrice) : Number(objRow.exitPrice);
                var vSell = vSide === "BUY" ? Number(objRow.exitPrice) : Number(objRow.entryPrice);
                var vPnl = Number(objRow.netPnlUsdt || 0);
                return "<tr>"
                    + "<td>" + escapeHtml(formatIstShort(objRow.closedAt)) + "</td>"
                    + "<td>" + escapeHtml("BTCUSDT · " + String(objRow.exitReason || "UNKNOWN")) + "</td>"
                    + "<td>" + escapeHtml(vSide) + "</td>"
                    + "<td>" + escapeHtml(formatNum(objRow.quantityBtc, 4) + " BTC") + "</td>"
                    + "<td>" + escapeHtml(formatNum(vBuy)) + "</td>"
                    + "<td>" + escapeHtml(formatNum(vSell)) + "</td>"
                    + "<td style=\"color:" + (vPnl >= 0 ? "#86efac" : "#f87171") + "\">" + escapeHtml((vPnl >= 0 ? "+" : "") + formatNum(vPnl, 4) + " USDT") + "</td>"
                    + "</tr>";
            }).join("")
                : '<tr><td colspan="7" class="rolling-demo-empty">No live closed positions yet. Reconciled Shark strategy trades with exact net P&amp;L (including fees) appear here.</td></tr>';
        }
    }

    function setInputValueIfNotFocused(pInput, pValue) {
        if (!pInput) { return; }
        if (document.activeElement === pInput) { return; }
        pInput.value = String(pValue);
    }

    function syncMaxSlHint(pQuoteOrPrice) {
        var vLast = typeof pQuoteOrPrice === "number" ? 0 : Number(pQuoteOrPrice && pQuoteOrPrice.lastPrice);
        var vMid = typeof pQuoteOrPrice === "number" ? 0 : Number(pQuoteOrPrice && pQuoteOrPrice.midPrice);
        var vDirect = typeof pQuoteOrPrice === "number" ? pQuoteOrPrice : 0;
        var vPrice = Number.isFinite(vDirect) && vDirect > 0 ? vDirect
            : (Number.isFinite(vLast) && vLast > 0 ? vLast : (Number.isFinite(vMid) && vMid > 0 ? vMid : 0));
        if (vPrice > 0) {
            maxSlPoints = calculateMaxSlPoints(maxSlPercent, vPrice);
        }
        if (maxSlPointsHint) {
            maxSlPointsHint.textContent = formatMaxSlHint(maxSlPercent, vPrice);
        }
    }

    function syncTradeSettings(pData) {
        if (!pData) { return; }
        var vTp = normalizeTpMultipleValue(pData.paperTradeTpMultiple, null);
        if (vTp !== null) {
            tpMultiple = vTp;
            setInputValueIfNotFocused(tpMultipleInput, tpMultiple);
        }
        var vQty = Math.floor(Number(pData.paperTradeStartQty));
        if (Number.isFinite(vQty) && vQty > 0) {
            startQty = Math.min(1000, vQty);
            setInputValueIfNotFocused(startQtyInput, startQty);
        }
        if (pData.paperTradeMinFvgPoints !== undefined && pData.paperTradeMinFvgPoints !== null) {
            var vMinPoints = Math.floor(Number(pData.paperTradeMinFvgPoints));
            if (Number.isFinite(vMinPoints) && vMinPoints >= 0) {
                minFvgPoints = Math.min(1000000, vMinPoints);
                setInputValueIfNotFocused(minFvgPointsInput, minFvgPoints);
            }
        }
        if (pData.paperTradeMaxFvgPoints !== undefined && pData.paperTradeMaxFvgPoints !== null) {
            var vMaxPoints = Math.floor(Number(pData.paperTradeMaxFvgPoints));
            if (Number.isFinite(vMaxPoints) && vMaxPoints >= 0) {
                maxFvgPoints = Math.min(1000000, vMaxPoints);
                setInputValueIfNotFocused(maxFvgPointsInput, maxFvgPoints);
            }
        }
        if (pData.paperTradeSideMode !== undefined && pData.paperTradeSideMode !== null) {
            var vModeText = String(pData.paperTradeSideMode).trim().toLowerCase().replace(/[\s_-]+/g, "");
            tradeSideMode = (vModeText === "opposite" || vModeText === "opp" || vModeText === "oppside") ? "opposite" : "same";
            if (tradeSideSelect && document.activeElement !== tradeSideSelect) { tradeSideSelect.value = tradeSideMode; }
        }
        if (pData.paperTradeDirection !== undefined && pData.paperTradeDirection !== null) {
            directionMode = normalizeDirectionValue(pData.paperTradeDirection);
            if (directionSelect && document.activeElement !== directionSelect) { directionSelect.value = directionMode; }
        }
        if (pData.paperTradeMultiType !== undefined && pData.paperTradeMultiType !== null) {
            var vMultiText = String(pData.paperTradeMultiType).trim().toLowerCase().replace(/[\s_-]+/g, "");
            multiType = (vMultiText === "martingale2step" || vMultiText === "martingale2") ? "martingale_2step"
                : (vMultiText === "martingale" || vMultiText === "step") ? vMultiText : "flat";
            if (multiType === "flat") { bNextQtyManuallyEdited = false; }
            if (multiTypeSelect && document.activeElement !== multiTypeSelect) { multiTypeSelect.value = multiType; }
        }
        if (pData.paperTradeLossStreak !== undefined && pData.paperTradeLossStreak !== null) {
            var vStreak = Math.floor(Number(pData.paperTradeLossStreak));
            if (Number.isFinite(vStreak) && vStreak >= 0) { lossStreak = vStreak; }
        }
        if (pData.paperTradeNextQty !== undefined && pData.paperTradeNextQty !== null) {
            nextQty = normalizeNextQtyValue(pData.paperTradeNextQty, startQty);
            setInputValueIfNotFocused(nextQtyInput, nextQty);
        }
        else if (multiType === "flat") {
            nextQty = startQty;
            setInputValueIfNotFocused(nextQtyInput, nextQty);
        }
        if (pData.paperTradeLossAmount !== undefined && pData.paperTradeLossAmount !== null) {
            lossAmount = normalizeLossAmountValue(pData.paperTradeLossAmount, 0);
            setInputValueIfNotFocused(lossAmountInput, lossAmount);
        }
        if (pData.paperTradeRecoveryMultiplier !== undefined && pData.paperTradeRecoveryMultiplier !== null) {
            recoveryMultiplier = normalizeRecoveryMultiplierValue(pData.paperTradeRecoveryMultiplier, 1.5);
            setInputValueIfNotFocused(recoveryMultiplierInput, recoveryMultiplier);
        }
        if (pData.paperTradeMaxSlPercent !== undefined && pData.paperTradeMaxSlPercent !== null) {
            maxSlPercent = normalizeMaxSlPercentValue(pData.paperTradeMaxSlPercent, 0.1);
            setInputValueIfNotFocused(maxSlInput, maxSlPercent);
        }
        if (pData.paperTradeMaxSlPoints !== undefined && pData.paperTradeMaxSlPoints !== null) {
            maxSlPoints = normalizeMaxSlValue(pData.paperTradeMaxSlPoints, 50);
        }
        if (pData.stopLimitBufferPoints !== undefined && pData.stopLimitBufferPoints !== null) {
            bufferPoints = normalizeBufferPointsValue(pData.stopLimitBufferPoints, 10);
            setInputValueIfNotFocused(bufferInput, bufferPoints);
        }
        var vQuote = pData.quote || (latestPayload && latestPayload.quote);
        var vHintPrice = vQuote ? null : (Number(pData.maxSlPriceRef) > 0 ? Number(pData.maxSlPriceRef) : 0);
        if (pData.maxSlHint && !vQuote) {
            if (maxSlPointsHint) { maxSlPointsHint.textContent = pData.maxSlHint; }
        }
        else {
            syncMaxSlHint(vQuote || vHintPrice);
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
            paperTradeMaxSlPoints: maxSlPoints,
            paperTradeLossStreak: lossStreak,
            stopLimitBufferPoints: bufferPoints
        }, pExtras || {});
    }

    function applyQuote(pQuote) {
        if (!pQuote) { return; }
        var vLast = Number(pQuote.lastPrice);
        var vMid = Number(pQuote.midPrice);
        var vPrice = Number.isFinite(vLast) && vLast > 0 ? vLast : vMid;
        if (priceEl && Number.isFinite(vPrice) && vPrice > 0) {
            priceEl.textContent = vPrice.toFixed(2);
        }
        var vBestBid = Number(pQuote.bestBid);
        var vBestAsk = Number(pQuote.bestAsk);
        if (Number.isFinite(vBestBid) && Number.isFinite(vBestAsk) && vBestBid > 0 && vBestAsk > 0) {
            var vText = "Bid " + vBestBid.toFixed(2) + " · Ask " + vBestAsk.toFixed(2);
            if (bidAskTickerEl) { bidAskTickerEl.textContent = vText; }
            if (bidAskStatus) { bidAskStatus.textContent = vText; }
        }
        syncMaxSlHint(pQuote);
    }

    function renderPayload(pPayload) {
        if (!pPayload) { return; }
        latestPayload = pPayload;
        syncTradeSettings(pPayload);
        if (typeof pPayload.liveOrdersArmed === "boolean") {
            setLiveOrdersArmedUi(pPayload.liveOrdersArmed);
        }
        if (pPayload.connectionState || pPayload.connectionMessage) {
            setConnectionStatusUi(pPayload.connectionState, pPayload.connectionMessage, "");
        }
        renderRange(pPayload.bullish, bullishRange, bullishMeta, "No FVG in the last 20 completed candles");
        renderRange(pPayload.bearish, bearishRange, bearishMeta, "No FVG in the last 20 completed candles");
        renderSwing(pPayload.swingHigh, swingHighPrice, swingHighMeta);
        renderSwing(pPayload.swingLow, swingLowPrice, swingLowMeta);
        renderMessages(pPayload.messages || []);
        renderTradeState(pPayload);
        if (pPayload.quote) {
            applyQuote(pPayload.quote);
        }
        if (pPayload.statusText) {
            setPageStatus(autoTraderEnabled ? pPayload.statusText : "Paused — Auto Trader OFF");
        }
        if (tickerStatusEl) {
            tickerStatusEl.textContent = autoTraderEnabled ? "Live" : "Auto Trader OFF";
        }
    }

    function clearDisplayedRanges() {
        if (bullishRange) { bullishRange.textContent = "--"; }
        if (bullishMeta) { bullishMeta.textContent = "Waiting for first scan..."; }
        if (bearishRange) { bearishRange.textContent = "--"; }
        if (bearishMeta) { bearishMeta.textContent = "Waiting for first scan..."; }
        if (swingHighPrice) { swingHighPrice.textContent = "--"; }
        if (swingHighMeta) { swingHighMeta.textContent = "Waiting for first scan..."; }
        if (swingLowPrice) { swingLowPrice.textContent = "--"; }
        if (swingLowMeta) { swingLowMeta.textContent = "Waiting for first scan..."; }
    }

    async function readJson(pResponse) {
        try {
            return await pResponse.json();
        }
        catch (_error) {
            return {};
        }
    }

    async function saveSettings(pPatch) {
        var objResponse = await fetch("/api/fvg-live/settings", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(pPatch || {})
        });
        var objJson = await readJson(objResponse);
        if (!objResponse.ok || objJson.status !== "success") {
            throw new Error(objJson.message || "Unable to save FVG Live settings.");
        }
        return objJson.data || {};
    }

    // Bid/Ask quote polling is independent of FVG scanning: it keeps the Shark
    // ticker fresh while Auto Trader is OFF without touching FVG values or logs.
    async function fetchQuoteOnce() {
        if (quoteInFlight) { return; }
        quoteInFlight = true;
        try {
            var objResponse = await fetch("/api/fvg-live/quote", { credentials: "same-origin" });
            var objJson = await readJson(objResponse);
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Quote unavailable");
            }
            applyQuote(objJson.data || {});
            if (tickerStatusEl) { tickerStatusEl.textContent = autoTraderEnabled ? "Live" : "Auto Trader OFF"; }
        }
        catch (_objError) {
            if (tickerStatusEl) {
                tickerStatusEl.textContent = autoTraderEnabled ? "Reconnecting..." : "Auto Trader OFF";
            }
        }
        finally {
            quoteInFlight = false;
        }
    }

    function startQuotePolling() {
        if (quoteTimer) { return; }
        void fetchQuoteOnce();
        quoteTimer = setInterval(function () { void fetchQuoteOnce(); }, 3000);
    }

    function getScanIntervalMs() {
        var vMap = { "1m": 15000, "2m": 20000, "3m": 25000, "5m": 30000, "15m": 30000, "30m": 45000, "1h": 60000, "2h": 60000, "4h": 60000 };
        return Number(vMap[timeframe] || 30000);
    }

    async function runFvgScan() {
        if (!autoTraderEnabled || scanInFlight) { return; }
        scanInFlight = true;
        scanAbortController = new AbortController();
        if (pageStatus) { pageStatus.textContent = "Calculating..."; }
        try {
            var objResponse = await fetch("/api/fvg-live/latest-fvgs", {
                credentials: "same-origin",
                signal: scanAbortController.signal
            });
            var objJson = await readJson(objResponse);
            if (!autoTraderEnabled) { return; }
            if (!objResponse.ok || objJson.status !== "success") {
                throw new Error(objJson.message || "Unable to calculate FVG.");
            }
            renderPayload(objJson.data || {});
            void loadLogEvents("fvg", false);
            void loadLogEvents("crossover", false);
        }
        catch (objError) {
            if (objError && objError.name === "AbortError") { return; }
            if (autoTraderEnabled) {
                setPageStatus("FVG scan failed: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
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
            setPageStatus("Paused — Auto Trader OFF");
        }
    }

    if (autoTraderButton) {
        autoTraderButton.addEventListener("click", async function () {
            var bNext = !autoTraderEnabled;
            autoTraderButton.disabled = true;
            try {
                var objData = await saveSettings(buildSettingsPayload({ autoTraderEnabled: bNext }));
                autoTraderEnabled = typeof objData.autoTraderEnabled === "boolean" ? objData.autoTraderEnabled : bNext;
                syncTradeSettings(objData);
                if (typeof objData.timeframe === "string") {
                    timeframe = objData.timeframe;
                    if (timeframeSelect) { timeframeSelect.value = timeframe; }
                }
                setAutoTraderUi(autoTraderEnabled);
                if (autoTraderEnabled) {
                    renderPayload(objData.payload || latestPayload);
                    startFvgScanning();
                }
                else {
                    stopFvgScanning(false);
                    renderPayload(objData.payload || latestPayload);
                    setPageStatus("Paused — Auto Trader OFF");
                    if (tickerStatusEl) { tickerStatusEl.textContent = "Auto Trader OFF"; }
                }
            }
            catch (objError) {
                setAutoTraderUi(autoTraderEnabled);
                setPageStatus("Unable to save Auto Trader state: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
            finally {
                autoTraderButton.disabled = false;
            }
        });
    }

    if (timeframeSelect) {
        timeframeSelect.addEventListener("change", async function () {
            var vNext = timeframeSelect.value;
            try {
                var objData = await saveSettings(buildSettingsPayload({ timeframe: vNext }));
                timeframe = vNext;
                syncTradeSettings(objData);
                if (typeof objData.autoTraderEnabled === "boolean") {
                    autoTraderEnabled = objData.autoTraderEnabled;
                }
                setAutoTraderUi(autoTraderEnabled);
                clearDisplayedRanges();

                if (autoTraderEnabled) {
                    stopFvgScanning(false);
                    renderPayload(objData.payload || {});
                    startFvgScanning();
                }
                else {
                    stopFvgScanning(false);
                    renderPayload(objData.payload || {});
                    setPageStatus("Paused — Auto Trader OFF");
                    if (tickerStatusEl) { tickerStatusEl.textContent = "Auto Trader OFF"; }
                }
            }
            catch (objError) {
                timeframeSelect.value = timeframe;
                setPageStatus("Unable to save time frame: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
        });
    }

    async function saveTradeSettingsForm() {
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
        var vQuote = (latestPayload && latestPayload.quote) || null;
        var vQuotePrice = vQuote ? (Number(vQuote.lastPrice) > 0 ? Number(vQuote.lastPrice) : Number(vQuote.midPrice)) : 0;
        var vMaxSlPoints = vQuotePrice > 0
            ? calculateMaxSlPoints(vMaxSlPercent, vQuotePrice)
            : normalizeMaxSlValue(maxSlPoints, 50);
        syncMaxSlHint(vQuote);
        var vBuffer = normalizeBufferPointsValue(bufferInput ? bufferInput.value : bufferPoints, bufferPoints);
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
                paperTradeMaxSlPoints: vMaxSlPoints,
                stopLimitBufferPoints: vBuffer
            });
            syncTradeSettings(objData);
            if (objData.payload) {
                renderRange(objData.payload.bullish, bullishRange, bullishMeta, "No FVG in the last 20 completed candles");
                renderRange(objData.payload.bearish, bearishRange, bearishMeta, "No FVG in the last 20 completed candles");
                renderSwing(objData.payload.swingHigh, swingHighPrice, swingHighMeta);
                renderSwing(objData.payload.swingLow, swingLowPrice, swingLowMeta);
                renderMessages(objData.payload.messages || []);
                renderTradeState(objData.payload);
            }
            if (autoTraderEnabled) {
                setPageStatus("Settings saved — TP " + tpMultiple + "X · Start Qty " + startQty + " · FVG Points " + minFvgPoints + "–" + maxFvgPoints + " · Max SL " + maxSlPercent + "% (≈ " + maxSlPoints + " pts) · Stop-Limit Buffer " + bufferPoints + " pts.");
            }
            else {
                setPageStatus("Paused — Auto Trader OFF");
            }
        }
        catch (objError) {
            syncTradeSettings({ paperTradeTpMultiple: tpMultiple, paperTradeStartQty: startQty, paperTradeMinFvgPoints: minFvgPoints, paperTradeMaxFvgPoints: maxFvgPoints, paperTradeSideMode: tradeSideMode, paperTradeDirection: directionMode, paperTradeMultiType: multiType, paperTradeNextQty: nextQty, paperTradeLossAmount: lossAmount, paperTradeRecoveryMultiplier: recoveryMultiplier, paperTradeMaxSlPercent: maxSlPercent, paperTradeMaxSlPoints: maxSlPoints, paperTradeLossStreak: lossStreak, stopLimitBufferPoints: bufferPoints });
            setPageStatus("Unable to save settings: " + (objError instanceof Error ? objError.message : "Unknown error"));
        }
    }

    function bindTextSettingInput(pInput) {
        pInput?.addEventListener("change", function () {
            void saveTradeSettingsForm();
        });
        pInput?.addEventListener("keydown", function (objEvent) {
            if (objEvent.key === "Enter") {
                objEvent.preventDefault();
                if (pInput instanceof HTMLInputElement) { pInput.blur(); }
            }
        });
    }

    bindTextSettingInput(tpMultipleInput);
    bindTextSettingInput(startQtyInput);
    bindTextSettingInput(minFvgPointsInput);
    bindTextSettingInput(maxFvgPointsInput);
    bindTextSettingInput(nextQtyInput);
    bindTextSettingInput(lossAmountInput);
    bindTextSettingInput(recoveryMultiplierInput);
    bindTextSettingInput(maxSlInput);
    maxSlInput?.addEventListener("input", function () {
        var vRaw = Number(String(maxSlInput.value || "").trim());
        if (Number.isFinite(vRaw) && vRaw > 0) {
            maxSlPercent = normalizeMaxSlPercentValue(vRaw, maxSlPercent);
        }
        var vQuote = latestPayload && latestPayload.quote;
        var vPrice = vQuote ? (Number(vQuote.lastPrice) > 0 ? Number(vQuote.lastPrice) : Number(vQuote.midPrice)) : 0;
        syncMaxSlHint(vPrice > 0 ? vQuote : null);
    });
    bindTextSettingInput(bufferInput);

    tradeSideSelect?.addEventListener("change", function () {
        void saveTradeSettingsForm();
    });
    directionSelect?.addEventListener("change", function () {
        void saveTradeSettingsForm();
    });
    multiTypeSelect?.addEventListener("change", function () {
        if (multiTypeSelect.value === "flat") { bNextQtyManuallyEdited = false; }
        void saveTradeSettingsForm();
    });
    nextQtyInput?.addEventListener("input", function () {
        bNextQtyManuallyEdited = true;
    });

    if (sharkProfileSelect) {
        sharkProfileSelect.addEventListener("change", async function () {
            if (bConnectionActionInFlight) { return; }
            var vNextProfileId = String(sharkProfileSelect.value || "").trim();
            var bWasArmed = liveOrdersArmed;
            bConnectionActionInFlight = true;
            setConnectionControlsDisabled(true);
            setConnectionStatusUi("checking", vNextProfileId ? "Saving Shark API profile and running read-only wallet check..." : "Clearing selected Shark API profile...", "");
            try {
                var objData = await saveSettings({ selectedApiProfileId: vNextProfileId });
                applyConnectionUi(objData);
                if (objData.payload) {
                    renderPayload(Object.assign({}, latestPayload || {}, objData.payload));
                    applyConnectionUi(objData);
                }
                var vConnState = objData.connectionStatus ? objData.connectionStatus.state : "not_selected";
                var vMsg = vNextProfileId
                    ? (vConnState === "connected"
                        ? "Shark API profile saved and connected. Live Orders Armed is OFF; no strategy orders are placed until you arm it."
                        : "Shark API profile saved, but connection check did not pass: " + (objData.connectionStatus ? objData.connectionStatus.message : ""))
                    : "Shark API profile cleared. Live Orders Armed is OFF.";
                if (bWasArmed) { vMsg += " (Live Orders Armed was switched OFF.)"; }
                setPageStatus(vMsg);
            }
            catch (objError) {
                sharkProfileSelect.value = selectedApiProfileId;
                var vErrText = objError instanceof Error ? objError.message : "Unknown error";
                setConnectionStatusUi("warning", vErrText, "");
                setPageStatus("Unable to save Shark API profile: " + vErrText);
            }
            finally {
                bConnectionActionInFlight = false;
                setConnectionControlsDisabled(false);
            }
        });
    }

    if (sharkTestConnectionButton) {
        sharkTestConnectionButton.addEventListener("click", async function () {
            if (bConnectionActionInFlight) { return; }
            var vProfileId = sharkProfileSelect ? String(sharkProfileSelect.value || "").trim() : selectedApiProfileId;
            bConnectionActionInFlight = true;
            setConnectionControlsDisabled(true);
            sharkTestConnectionButton.textContent = "Testing...";
            setConnectionStatusUi("checking", vProfileId ? "Testing Shark futures wallet connection (read-only)..." : "No Shark API profile selected.", "");
            try {
                var objResponse = await fetch("/api/fvg-live/connection/test", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ profileId: vProfileId })
                });
                var objJson = await readJson(objResponse);
                if (!objResponse.ok || objJson.status === "danger") {
                    throw new Error(objJson.message || "Unable to test Shark futures connection.");
                }
                var objData = objJson.data || {};
                applyConnectionUi(objData);
                if (objData.payload) {
                    renderPayload(Object.assign({}, latestPayload || {}, objData.payload));
                    applyConnectionUi(objData);
                }
                setPageStatus(objJson.message || (objJson.status === "success" ? "Shark connection succeeded." : "Shark connection warning."));
            }
            catch (objError) {
                var vErrText = objError instanceof Error ? objError.message : "Unknown error";
                setConnectionStatusUi("warning", "Connection test error: " + vErrText, "");
                setPageStatus("Shark connection test failed: " + vErrText);
            }
            finally {
                bConnectionActionInFlight = false;
                sharkTestConnectionButton.textContent = "Test Connection";
                setConnectionControlsDisabled(false);
            }
        });
    }

    if (liveOrdersArmedButton) {
        liveOrdersArmedButton.addEventListener("click", async function () {
            if (bConnectionActionInFlight) { return; }
            var bNext = !liveOrdersArmed;
            var vProfileId = sharkProfileSelect ? String(sharkProfileSelect.value || "").trim() : selectedApiProfileId;
            if (bNext && !vProfileId) {
                setPageStatus("Select a Shark Exchange API profile before turning Live Orders Armed ON.");
                if (sharkConnectionMessage) {
                    sharkConnectionMessage.textContent = "Select a Shark Exchange API profile first — Live Orders Armed requires a selected Shark profile.";
                }
                return;
            }
            if (bNext) {
                var vProfileLabel = "selected Shark profile";
                if (sharkProfileSelect && sharkProfileSelect.selectedIndex >= 0 && sharkProfileSelect.options[sharkProfileSelect.selectedIndex]) {
                    vProfileLabel = sharkProfileSelect.options[sharkProfileSelect.selectedIndex].textContent || vProfileLabel;
                }
                if (!window.confirm("Turn Live Orders Armed ON for " + vProfileLabel + "?\n\nREAL MONEY: With Auto Trader ON, FVG Live will place real Shark BTCUSDT LIMIT orders at 150x ISOLATED using your INR futures wallet, with attached STOP_MARKET TP/SL buffered by " + bufferPoints + " pts. Pending LIMITs have no expiry.")) {
                    return;
                }
            }
            bConnectionActionInFlight = true;
            setConnectionControlsDisabled(true);
            try {
                var objData = await saveSettings({ liveOrdersArmed: bNext, selectedApiProfileId: vProfileId });
                applyConnectionUi(objData);
                if (objData.payload) {
                    renderPayload(Object.assign({}, latestPayload || {}, objData.payload));
                    applyConnectionUi(objData);
                }
                setPageStatus(liveOrdersArmed
                    ? "Live Orders Armed is ON — real Shark BTCUSDT strategy orders enabled with Auto Trader ON."
                    : "Live Orders Armed is OFF.");
            }
            catch (objError) {
                setLiveOrdersArmedUi(liveOrdersArmed);
                setPageStatus("Unable to update Live Orders Armed: " + (objError instanceof Error ? objError.message : "Unknown error"));
            }
            finally {
                bConnectionActionInFlight = false;
                setConnectionControlsDisabled(false);
            }
        });
    }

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

    setAutoTraderUi(autoTraderEnabled);
    setLiveOrdersArmedUi(liveOrdersArmed);
    if (sharkProfileSelect) { sharkProfileSelect.value = selectedApiProfileId; }
    void loadInitialConnectionSettings();
    if (timeframeSelect) { timeframeSelect.value = timeframe; }
    syncTradeSettings({ paperTradeTpMultiple: tpMultiple, paperTradeStartQty: startQty, paperTradeMinFvgPoints: minFvgPoints, paperTradeMaxFvgPoints: maxFvgPoints, paperTradeSideMode: tradeSideMode, paperTradeDirection: directionMode, paperTradeMultiType: multiType, paperTradeNextQty: nextQty, paperTradeLossAmount: lossAmount, paperTradeRecoveryMultiplier: recoveryMultiplier, paperTradeMaxSlPercent: maxSlPercent, paperTradeMaxSlPoints: maxSlPoints, stopLimitBufferPoints: bufferPoints });
    void loadLogEvents("fvg", false);
    void loadLogEvents("crossover", false);
    startQuotePolling();
    if (autoTraderEnabled) {
        setPageStatus("Live");
        if (tickerStatusEl) { tickerStatusEl.textContent = "Live"; }
        startFvgScanning();
    }
    else {
        setPageStatus("Paused — Auto Trader OFF");
        if (tickerStatusEl) { tickerStatusEl.textContent = "Auto Trader OFF"; }
    }
})();
