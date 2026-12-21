/**
 * Safe diagnostic script: attempt a Shark options order through the documented
 * authenticated trading API. With no funds, the order is expected to be
 * rejected; the returned error still tells us whether the API accepts the
 * options symbol/request.
 *
 * Usage (PowerShell):
 *   $env:SHARK_API_KEY="your-api-key"
 *   $env:SHARK_API_SECRET="your-api-secret"
 *   node scripts/test-shark-options-order.mjs
 *
 * Optional env vars:
 *   SHARK_TEST_UNDERLYING=BTC|ETH        (default BTC)
 *   SHARK_TEST_SIDE=CE|PE                (default CE)
 *   SHARK_TEST_QUANTITY=0.01             (default 0.01)
 *   SHARK_TEST_PRICE=5                   (default 5; must satisfy the option priceFilter.minPrice)
 *   SHARK_TEST_MARGIN_ASSET=INR|USDT     (default INR; options settleCoin is INR for these contracts)
 *   SHARK_TEST_PLACE_TYPE=ORDER_FORM     (default ORDER_FORM)
 *   SHARK_TEST_ORDER_TYPE=LIMIT          (default LIMIT)
 *   SHARK_TEST_SYMBOL=...                (skip symbol lookup and use exact Shark option symbol)
 *   SHARK_TEST_AUTO_CANCEL=1             (default 1; auto-cancel if the order is unexpectedly accepted)
 *   SHARK_TEST_EXTRA_FIELDS=0            (set 1 to add deviceType/userCategory from Shark's Python example)
 */

import crypto from "node:crypto";

const SHARK_TRADING_API_BASE = (process.env.SHARK_TRADING_API_BASE || "https://api.sharkexchange.in").replace(/\/$/, "");
const SHARK_OPTIONS_API_BASE = (process.env.SHARK_OPTIONS_API_BASE || "https://api-options.sharkexchange.in/v1").replace(/\/$/, "");
const API_KEY = String(process.env.SHARK_API_KEY || "").trim();
const API_SECRET = String(process.env.SHARK_API_SECRET || "").trim();

const UNDERLYING = String(process.env.SHARK_TEST_UNDERLYING || "BTC").trim().toUpperCase();
const SIDE = String(process.env.SHARK_TEST_SIDE || "CE").trim().toUpperCase();
const QUANTITY = Number(process.env.SHARK_TEST_QUANTITY || 0.01);
const PRICE = Number(process.env.SHARK_TEST_PRICE || 5);
const MARGIN_ASSET = String(process.env.SHARK_TEST_MARGIN_ASSET || "INR").trim().toUpperCase();
const PLACE_TYPE = String(process.env.SHARK_TEST_PLACE_TYPE || "ORDER_FORM").trim().toUpperCase();
const ORDER_TYPE = String(process.env.SHARK_TEST_ORDER_TYPE || "LIMIT").trim().toUpperCase();
const OVERRIDE_SYMBOL = String(process.env.SHARK_TEST_SYMBOL || "").trim().toUpperCase();
const AUTO_CANCEL = !["0", "false", "no"].includes(String(process.env.SHARK_TEST_AUTO_CANCEL || "1").trim().toLowerCase());
const INCLUDE_EXTRA_FIELDS = ["1", "true", "yes"].includes(String(process.env.SHARK_TEST_EXTRA_FIELDS || "0").trim().toLowerCase());

function signBody(pBody) {
    const vData = JSON.stringify(pBody);
    return crypto.createHmac("sha256", API_SECRET).update(vData).digest("hex");
}

async function fetchJson(pUrl, pInit) {
    const objResponse = await fetch(pUrl, pInit);
    const vText = await objResponse.text();
    let objJson = null;
    try {
        objJson = vText ? JSON.parse(vText) : null;
    } catch (_e) {
        // keep raw text
    }
    return {
        ok: objResponse.ok,
        status: objResponse.status,
        headers: objResponse.headers,
        body: objJson ?? vText
    };
}

function findClientOrderId(pValue) {
    if (!pValue || typeof pValue !== "object") {
        return "";
    }
    if (Array.isArray(pValue)) {
        for (const objItem of pValue) {
            const vFound = findClientOrderId(objItem);
            if (vFound) {
                return vFound;
            }
        }
        return "";
    }
    const vDirect = String(pValue.clientOrderId || pValue.clientOrderID || "").trim();
    if (vDirect) {
        return vDirect;
    }
    for (const objItem of Object.values(pValue)) {
        const vFound = findClientOrderId(objItem);
        if (vFound) {
            return vFound;
        }
    }
    return "";
}

async function cancelOrder(pClientOrderId) {
    const objBody = {
        clientOrderId: pClientOrderId,
        timestamp: String(Date.now())
    };
    const vSignature = signBody(objBody);
    const objResult = await fetchJson(`${SHARK_TRADING_API_BASE}/v1/order/delete-order`, {
        method: "DELETE",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "api-key": API_KEY,
            "signature": vSignature
        },
        body: JSON.stringify(objBody)
    });
    console.log("\nDELETE /v1/order/delete-order");
    console.log(JSON.stringify({ body: objBody }, null, 2));
    console.log("Cancel response:");
    console.log(JSON.stringify({ status: objResult.status, body: objResult.body }, null, 2));
}

async function findOptionSymbol() {
    // Pick the nearest available delivery time for the underlying/quote pair.
    const vDeliveryUrl = `${SHARK_OPTIONS_API_BASE}/exchange/delivery-times?baseCoin=${encodeURIComponent(UNDERLYING)}&quoteCoin=USDT`;
    const objDelivery = await fetchJson(vDeliveryUrl);
    if (!objDelivery.ok) {
        throw new Error(`delivery-times failed (${objDelivery.status}): ${JSON.stringify(objDelivery.body)}`);
    }
    const arrTimes = Array.isArray(objDelivery.body)
        ? objDelivery.body.map((p) => Number(p)).filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b)
        : [];
    if (arrTimes.length === 0) {
        throw new Error(`no delivery times returned for ${UNDERLYING}: ${JSON.stringify(objDelivery.body)}`);
    }
    const vDeliveryTime = arrTimes[0];
    const vInstrumentUrl = `${SHARK_OPTIONS_API_BASE}/exchange/instrument-info?baseCoin=${encodeURIComponent(UNDERLYING)}&quoteCoin=USDT&deliveryTime=${vDeliveryTime}`;
    const objInstruments = await fetchJson(vInstrumentUrl);
    if (!objInstruments.ok) {
        throw new Error(`instrument-info failed (${objInstruments.status}): ${JSON.stringify(objInstruments.body)}`);
    }
    const arrRows = Array.isArray(objInstruments.body) ? objInstruments.body : [];
    const arrMatches = arrRows.filter((pRow) => {
        const vType = String(pRow.optionsType || "").trim().toUpperCase();
        const vOkSide = SIDE === "CE" ? (vType === "CALL" || vType === "CE" || vType === "C") : (vType === "PUT" || vType === "PE" || vType === "P");
        return vOkSide && String(pRow.symbol || "").trim();
    });
    if (arrMatches.length === 0) {
        throw new Error(`no ${SIDE} instruments found for ${UNDERLYING} at deliveryTime=${vDeliveryTime}`);
    }
    const objPick = arrMatches[Math.floor(arrMatches.length / 2)];
    return {
        symbol: String(objPick.symbol).trim().toUpperCase(),
        deliveryTime: vDeliveryTime,
        preview: objPick
    };
}

async function main() {
    if (!API_KEY || !API_SECRET) {
        console.error("Missing SHARK_API_KEY / SHARK_API_SECRET environment variables.");
        process.exitCode = 1;
        return;
    }
    if (!Number.isFinite(QUANTITY) || QUANTITY <= 0) {
        console.error("SHARK_TEST_QUANTITY must be a positive number.");
        process.exitCode = 1;
        return;
    }
    if (ORDER_TYPE === "LIMIT" && (!Number.isFinite(PRICE) || PRICE <= 0)) {
        console.error("SHARK_TEST_PRICE must be a positive number for LIMIT orders.");
        process.exitCode = 1;
        return;
    }

    let vSymbol = OVERRIDE_SYMBOL;
    if (!vSymbol) {
        const objPicked = await findOptionSymbol();
        vSymbol = objPicked.symbol;
        console.log("Picked option instrument:");
        console.log(JSON.stringify(objPicked.preview, null, 2));
    }

    const objBody = {
        timestamp: String(Date.now()),
        placeType: PLACE_TYPE,
        quantity: QUANTITY,
        side: "BUY",
        symbol: vSymbol,
        reduceOnly: false,
        marginAsset: MARGIN_ASSET,
        type: ORDER_TYPE
    };
    if (ORDER_TYPE === "LIMIT" || ORDER_TYPE === "STOP_LIMIT") {
        objBody.price = PRICE;
    }
    if (ORDER_TYPE === "STOP_MARKET" || ORDER_TYPE === "STOP_LIMIT") {
        const vStopPrice = Number(process.env.SHARK_TEST_STOP_PRICE || PRICE);
        objBody.stopPrice = vStopPrice;
    }
    if (INCLUDE_EXTRA_FIELDS) {
        objBody.deviceType = "WEB";
        objBody.userCategory = "EXTERNAL";
    }

    const vSignature = signBody(objBody);
    console.log("\nPOST /v1/order/place-order");
    console.log(JSON.stringify({ url: `${SHARK_TRADING_API_BASE}/v1/order/place-order`, body: objBody }, null, 2));

    const objResult = await fetchJson(`${SHARK_TRADING_API_BASE}/v1/order/place-order`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "api-key": API_KEY,
            "signature": vSignature
        },
        body: JSON.stringify(objBody)
    });

    console.log("\nResponse:");
    console.log(JSON.stringify({ status: objResult.status, body: objResult.body }, null, 2));

    if (objResult.ok && AUTO_CANCEL) {
        const vClientOrderId = findClientOrderId(objResult.body);
        if (!vClientOrderId) {
            console.log("\nWARNING: place-order succeeded but no clientOrderId was returned. Check the account manually.");
            return;
        }
        console.log(`\nWARNING: place-order unexpectedly succeeded. Cancelling ${vClientOrderId} now.`);
        try {
            await cancelOrder(vClientOrderId);
        } catch (objError) {
            console.error(`Cancel request failed: ${objError instanceof Error ? objError.message : String(objError)}`);
            console.error(`Manually cancel clientOrderId ${vClientOrderId} if it is still open.`);
            process.exitCode = 1;
        }
    }
}

main().catch((objError) => {
    console.error("Test failed:", objError instanceof Error ? objError.message : String(objError));
    process.exitCode = 1;
});
