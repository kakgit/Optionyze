(function () {
    const gBodyId = "arbitrageResultsBody";
    const gStatusId = "arbitrageStatusPill";
    const gUpdatedId = "arbitrageLastUpdated";
    const gCountId = "arbitrageRowCount";
    const gWarningsId = "arbitrageWarnings";
    const gStartBtnId = "arbitrageStartBtn";
    const gStopBtnId = "arbitrageStopBtn";
    const gReloadBtnId = "arbitrageReloadBtn";
    const gHideItmId = "arbitrageHideItm";
    const gBucketDailyId = "arbitrageBucketDaily";
    const gBucketNextDayId = "arbitrageBucketNextDay";
    const gBucketWeeklyId = "arbitrageBucketWeekly";
    const gBucketNextWeekId = "arbitrageBucketNextWeek";
    const gAutoRefreshPointsId = "arbitrageAutoRefreshPoints";
    const gBtcUsdPriceId = "arbitrageBtcUsdPrice";
    const gEthUsdPriceId = "arbitrageEthUsdPrice";
    const gSettingsStorageKey = "optionyze.arbitrage.querySettings.v1";

    let gSocket = null;
    let gReconnectTimer = null;
    let gReconnectDelayMs = 2000;
    let gClosedByUser = false;
    let gIsRunning = false;
    let gPriceTimer = null;
    let gLastBtcUsdPrice = null;
    let gLastTriggerBtcUsdPrice = null;
    let gPriceRefreshInFlight = false;

    function byId(pId) {
        return document.getElementById(pId);
    }

    function setStatus(pText, pClassName) {
        const objEl = byId(gStatusId);
        if (!objEl) return;
        objEl.textContent = pText;
        objEl.className = "arbitrage-status-pill " + (pClassName || "");
    }

    function formatNum(pValue) {
        const v = Number(pValue);
        if (!Number.isFinite(v)) return "-";
        if (Math.abs(v) >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
        return v.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }

    function formatPct(pValue) {
        const v = Number(pValue);
        if (!Number.isFinite(v)) return "-";
        return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
    }

    function calcBidAskPct(pBid, pAsk) {
        const vBid = Number(pBid);
        const vAsk = Number(pAsk);
        if (!Number.isFinite(vBid) || !Number.isFinite(vAsk) || vAsk === 0) return null;
        return (vBid / vAsk) * 100;
    }

    function formatTime(pIso) {
        const d = new Date(String(pIso || ""));
        if (Number.isNaN(d.getTime())) return "--";
        return d.toLocaleTimeString();
    }

    function formatTickerPrice(pValue) {
        const v = Number(pValue);
        if (!Number.isFinite(v)) return "--";
        return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
    }

    function updateActionButtons() {
        const objStart = byId(gStartBtnId);
        const objStop = byId(gStopBtnId);
        const objReload = byId(gReloadBtnId);
        if (objStart) objStart.disabled = gIsRunning;
        if (objStop) objStop.disabled = !gIsRunning;
        if (objReload) objReload.disabled = !gIsRunning;
    }

    function escapeHtml(pValue) {
        return String(pValue ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function getCheckboxValue(pId, pFallback) {
        const objInput = byId(pId);
        if (!objInput) return Boolean(pFallback);
        return Boolean(objInput.checked);
    }

    function getAutoRefreshPointsValue() {
        const objInput = byId(gAutoRefreshPointsId);
        const v = Number(objInput ? objInput.value : 100);
        if (!Number.isFinite(v) || v <= 0) return 100;
        return Math.floor(v);
    }

    function getQuerySettings() {
        return {
            daily: getCheckboxValue(gBucketDailyId, true),
            nextDay: getCheckboxValue(gBucketNextDayId, true),
            weekly: getCheckboxValue(gBucketWeeklyId, true),
            nextWeek: getCheckboxValue(gBucketNextWeekId, true),
            hideItm: getCheckboxValue(gHideItmId, true),
            autoRefreshPoints: getAutoRefreshPointsValue()
        };
    }

    function applyQuerySettings(pSettings) {
        const obj = pSettings && typeof pSettings === "object" ? pSettings : {};
        const arrMap = [
            [gBucketDailyId, "daily"],
            [gBucketNextDayId, "nextDay"],
            [gBucketWeeklyId, "weekly"],
            [gBucketNextWeekId, "nextWeek"],
            [gHideItmId, "hideItm"]
        ];
        for (const arrPair of arrMap) {
            const objInput = byId(arrPair[0]);
            if (!objInput) continue;
            objInput.checked = typeof obj[arrPair[1]] === "boolean" ? obj[arrPair[1]] : true;
        }
        const objAuto = byId(gAutoRefreshPointsId);
        if (objAuto) {
            const v = Number(obj.autoRefreshPoints);
            objAuto.value = String(Number.isFinite(v) && v > 0 ? Math.floor(v) : 100);
        }
    }

    function loadSavedQuerySettings() {
        try {
            const vRaw = window.localStorage.getItem(gSettingsStorageKey);
            if (!vRaw) return;
            const objParsed = JSON.parse(vRaw);
            applyQuerySettings(objParsed);
        } catch (_e) {
            // ignore invalid storage
        }
    }

    function saveQuerySettings() {
        try {
            window.localStorage.setItem(gSettingsStorageKey, JSON.stringify(getQuerySettings()));
        } catch (_e) {
            // ignore storage failures
        }
    }

    function renderPrices(pData) {
        const objBtc = byId(gBtcUsdPriceId);
        const objEth = byId(gEthUsdPriceId);
        const vBtc = pData && Number(pData.btcUsd);
        const vEth = pData && Number(pData.ethUsd);
        if (objBtc) objBtc.textContent = formatTickerPrice(vBtc);
        if (objEth) objEth.textContent = formatTickerPrice(vEth);
    }

    async function refreshResultsFromCurrentMode(pReason) {
        // Refresh snapshot (latest option records) only while running.
        if (!gIsRunning) return;
        if (pReason === "auto") {
            setStatus("Auto refreshing...", "is-live");
        }
        await loadInitialSnapshot({ fresh: true });
        if (gIsRunning) {
            closeSocket(true);
            gClosedByUser = false;
            gReconnectDelayMs = 2000;
            connect();
        }
    }

    async function fetchPrices() {
        if (!gIsRunning || gPriceRefreshInFlight) return;
        gPriceRefreshInFlight = true;
        try {
            const objResponse = await fetch("/api/arbitrage/prices", { credentials: "same-origin" });
            const objJson = await objResponse.json();
            if (!objResponse.ok || !objJson || objJson.status !== "success" || !objJson.data) {
                return;
            }
            const objData = objJson.data;
            renderPrices(objData);

            const vBtc = Number(objData.btcUsd);
            if (!Number.isFinite(vBtc) || vBtc <= 0) {
                return;
            }

            gLastBtcUsdPrice = vBtc;
            if (gLastTriggerBtcUsdPrice === null) {
                gLastTriggerBtcUsdPrice = vBtc;
                return;
            }

            const vThreshold = getAutoRefreshPointsValue();
            const vDelta = Math.abs(vBtc - gLastTriggerBtcUsdPrice);
            if (vDelta >= vThreshold) {
                gLastTriggerBtcUsdPrice = vBtc;
                await refreshResultsFromCurrentMode("auto");
            }
        } catch (_e) {
            // ignore transient price fetch errors
        } finally {
            gPriceRefreshInFlight = false;
        }
    }

    function startPricePolling() {
        if (gPriceTimer) return;
        fetchPrices();
        gPriceTimer = window.setInterval(fetchPrices, 5000);
    }

    function stopPricePolling() {
        if (gPriceTimer) {
            window.clearInterval(gPriceTimer);
            gPriceTimer = null;
        }
        gPriceRefreshInFlight = false;
    }

    function renderSnapshot(pSnapshot) {
        const arrRows = Array.isArray(pSnapshot && pSnapshot.rows) ? pSnapshot.rows : [];
        const objBody = byId(gBodyId);
        const objCount = byId(gCountId);
        const objUpdated = byId(gUpdatedId);
        const objWarnings = byId(gWarningsId);

        if (objUpdated) objUpdated.textContent = "Last update: " + formatTime(pSnapshot && pSnapshot.generatedAt);

        if (objWarnings) {
            const arrWarnings = Array.isArray(pSnapshot && pSnapshot.warnings) ? pSnapshot.warnings : [];
            objWarnings.textContent = arrWarnings.length ? ("Warnings:\n" + arrWarnings.slice(0, 8).join("\n")) : "";
        }

        if (!objBody) return;

        const arrHtml = [];
        for (const objRow of arrRows) {
            const vBybitBidNum = Number(objRow.bybitBid);
            const vBybitAskNum = Number(objRow.bybitAsk);
            const vDeltaBidNum = Number(objRow.deltaBid);
            // Defensive filter: keep only valid quotes with bids of at least $1.
            if (
                !Number.isFinite(vBybitBidNum) || vBybitBidNum < 1 ||
                !Number.isFinite(vBybitAskNum) || vBybitAskNum <= 0 ||
                !Number.isFinite(vDeltaBidNum) || vDeltaBidNum < 1
            ) {
                continue;
            }
            const vSide = String(objRow.side || "");
            const vSideClass = vSide === "CE" ? "arbitrage-side-ce" : (vSide === "PE" ? "arbitrage-side-pe" : "");
            const vExpiry = `${escapeHtml(objRow.expiryBucketLabel || "")} (${escapeHtml(objRow.expiryLabel || objRow.expiryDateKey || "")})`;
            const vSBidAskPct = calcBidAskPct(objRow.bybitBid, objRow.deltaAsk);
            const vDBidAskPct = calcBidAskPct(objRow.deltaBid, objRow.bybitAsk);
            const vSPctClass = (vSBidAskPct !== null && vSBidAskPct > 150) ? " arbitrage-pct-good" : "";
            const vDPctClass = (vDBidAskPct !== null && vDBidAskPct > 250) ? " arbitrage-pct-good" : "";
            arrHtml.push(
                "<tr>" +
                    `<td>${escapeHtml(objRow.underlying || "")}</td>` +
                    `<td class="${vSideClass}">${escapeHtml(vSide)}</td>` +
                    `<td>${vExpiry}</td>` +
                    `<td class="arbitrage-num">${escapeHtml(formatNum(objRow.strike))}</td>` +
                    `<td class="arbitrage-num">${escapeHtml(formatNum(objRow.bybitBid))}</td>` +
                    `<td class="arbitrage-num">${escapeHtml(formatNum(objRow.bybitAsk))}</td>` +
                    `<td class="arbitrage-num">${escapeHtml(formatNum(objRow.deltaBid))}</td>` +
                    `<td class="arbitrage-num">${escapeHtml(formatNum(objRow.deltaAsk))}</td>` +
                    `<td class="arbitrage-num${vSPctClass}">${escapeHtml(formatPct(vSBidAskPct))}</td>` +
                    `<td class="arbitrage-num${vDPctClass}">${escapeHtml(formatPct(vDBidAskPct))}</td>` +
                "</tr>"
            );
        }

        if (objCount) objCount.textContent = "Rows: " + arrHtml.length;
        if (arrHtml.length === 0) {
            objBody.innerHTML = '<tr><td colspan="10" class="arbitrage-placeholder">No common strikes found for selected expiry buckets.</td></tr>';
            return;
        }
        objBody.innerHTML = arrHtml.join("");
    }

    function applyQueryParams(pUrl) {
        const objSettings = getQuerySettings();
        pUrl.searchParams.set("daily", objSettings.daily ? "1" : "0");
        pUrl.searchParams.set("nextDay", objSettings.nextDay ? "1" : "0");
        pUrl.searchParams.set("weekly", objSettings.weekly ? "1" : "0");
        pUrl.searchParams.set("nextWeek", objSettings.nextWeek ? "1" : "0");
        pUrl.searchParams.set("hideItm", objSettings.hideItm ? "1" : "0");
        return pUrl;
    }

    function buildWsUrl() {
        const vProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const objUrl = new URL(`${vProtocol}//${window.location.host}/ws/arbitrage/stream`);
        return applyQueryParams(objUrl).toString();
    }

    async function loadInitialSnapshot(pOptions) {
        if (!gIsRunning) return;
        try {
            const objOptions = pOptions && typeof pOptions === "object" ? pOptions : {};
            const objUrl = applyQueryParams(new URL("/api/arbitrage/snapshot", window.location.origin));
            if (objOptions.fresh) {
                objUrl.searchParams.set("fresh", "1");
            }
            const objResponse = await fetch(objUrl.toString(), { credentials: "same-origin" });
            const objJson = await objResponse.json();
            if (!gIsRunning) return;
            if (objResponse.ok && objJson && objJson.status === "success" && objJson.data) {
                renderSnapshot(objJson.data);
            }
        } catch (_objError) {
            // WS will retry; initial snapshot is best-effort.
        }
    }

    function clearReconnectTimer() {
        if (gReconnectTimer) {
            window.clearTimeout(gReconnectTimer);
            gReconnectTimer = null;
        }
    }

    function closeSocket(pByUser) {
        gClosedByUser = Boolean(pByUser);
        clearReconnectTimer();
        if (gSocket) {
            try {
                gSocket.onclose = null;
                gSocket.onerror = null;
                gSocket.onmessage = null;
                gSocket.onopen = null;
                gSocket.close();
            } catch (_e) {}
            gSocket = null;
        }
    }

    function scheduleReconnect() {
        if (gClosedByUser || !gIsRunning || gReconnectTimer) return;
        gReconnectTimer = window.setTimeout(() => {
            gReconnectTimer = null;
            connect();
        }, gReconnectDelayMs);
        gReconnectDelayMs = Math.min(15000, gReconnectDelayMs * 2);
    }

    function connect() {
        if (!gIsRunning) {
            return;
        }
        if (gSocket && (gSocket.readyState === WebSocket.OPEN || gSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        gClosedByUser = false;
        setStatus("Connecting...", "");
        try {
            gSocket = new WebSocket(buildWsUrl());
        } catch (_objError) {
            setStatus("Offline", "is-error");
            scheduleReconnect();
            return;
        }

        gSocket.onopen = function () {
            gReconnectDelayMs = 2000;
            setStatus("Live", "is-live");
        };

        gSocket.onmessage = function (evt) {
            try {
                const objMsg = JSON.parse(String(evt.data || "{}"));
                if (objMsg.type === "arbitrage_snapshot" && objMsg.data) {
                    renderSnapshot(objMsg.data);
                    setStatus(gIsRunning ? "Live" : "Stopped", gIsRunning ? "is-live" : "");
                } else if (objMsg.type === "arbitrage_error") {
                    setStatus("Error", "is-error");
                    const objWarnings = byId(gWarningsId);
                    if (objWarnings) {
                        objWarnings.textContent = "Error: " + String(objMsg.message || "Unknown error");
                    }
                }
            } catch (_objError) {
                // ignore malformed frame
            }
        };

        gSocket.onclose = function () {
            gSocket = null;
            if (!gIsRunning || gClosedByUser) {
                return;
            }
            setStatus("Reconnecting...", "is-error");
            scheduleReconnect();
        };

        gSocket.onerror = function () {
            // onclose will handle reconnect
        };
    }

    function startStream() {
        if (gIsRunning) return;
        gIsRunning = true;
        gClosedByUser = false;
        gReconnectDelayMs = 2000;
        updateActionButtons();
        setStatus("Starting...", "");
        loadInitialSnapshot({ fresh: true });
        startPricePolling();
        connect();
    }

    function stopStream() {
        gIsRunning = false;
        updateActionButtons();
        stopPricePolling();
        closeSocket(true);
        setStatus("Stopped", "");
    }

    function bindActions() {
        const objStart = byId(gStartBtnId);
        const objStop = byId(gStopBtnId);
        const objReload = byId(gReloadBtnId);
        const objHideItm = byId(gHideItmId);
        const objDaily = byId(gBucketDailyId);
        const objNextDay = byId(gBucketNextDayId);
        const objWeekly = byId(gBucketWeeklyId);
        const objNextWeek = byId(gBucketNextWeekId);

        if (objStart) objStart.addEventListener("click", function () {
            startStream();
        });

        if (objStop) objStop.addEventListener("click", function () {
            stopStream();
        });

        if (objReload) objReload.addEventListener("click", async function () {
            if (!gIsRunning) return;
            setStatus("Reloading...", "is-live");
            await loadInitialSnapshot({ fresh: true });
            closeSocket(true);
            gClosedByUser = false;
            gReconnectDelayMs = 2000;
            connect();
        });

        function onFilterChange() {
            saveQuerySettings();
            // Apply only while running. When stopped, settings are persisted and used on next Start/Reload.
            if (!gIsRunning) return;
            loadInitialSnapshot({ fresh: true });
            closeSocket(true);
            gClosedByUser = false;
            gReconnectDelayMs = 2000;
            connect();
        }

        [objDaily, objNextDay, objWeekly, objNextWeek, objHideItm].forEach((objEl) => {
            if (objEl) objEl.addEventListener("change", onFilterChange);
        });

        const objAutoRefresh = byId(gAutoRefreshPointsId);
        if (objAutoRefresh) {
            objAutoRefresh.addEventListener("change", function () {
                const v = getAutoRefreshPointsValue();
                objAutoRefresh.value = String(v);
                saveQuerySettings();
                // Reset anchor so the new threshold applies from current price.
                gLastTriggerBtcUsdPrice = gLastBtcUsdPrice;
            });
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        loadSavedQuerySettings();
        bindActions();
        updateActionButtons();
        setStatus("Stopped", "");
    });

    window.addEventListener("beforeunload", function () {
        gIsRunning = false;
        gClosedByUser = true;
        clearReconnectTimer();
        stopPricePolling();
        if (gSocket) {
            try { gSocket.close(); } catch (_e) {}
        }
    });
})();
