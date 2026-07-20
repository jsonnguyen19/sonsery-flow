const RunctxBridge = window.RunctxBridge;

let enabled = false;
let payloadCount = 0;
let resultCount = 0;
let lastCodeHash = "";
let lastResultHash = "";

async function loadState() {
    const state = await chrome.storage.local.get([
        "enabled",
        "payloadCount",
        "resultCount",
        "lastCodeHash",
        "lastResultHash",
    ]);

    enabled = Boolean(state.enabled);
    payloadCount = Number(state.payloadCount || 0);
    resultCount = Number(state.resultCount || 0);
    lastCodeHash = String(state.lastCodeHash || "");
    lastResultHash = String(state.lastResultHash || "");
}

function getRuntimeState() {
    return {
        enabled,
        payloadCount,
        resultCount,
        lastCodeHash,
        lastResultHash,
    };
}

function setRuntimeState(patch) {
    if (Object.prototype.hasOwnProperty.call(patch, "enabled"))
        enabled = Boolean(patch.enabled);
    if (Object.prototype.hasOwnProperty.call(patch, "payloadCount"))
        payloadCount = Number(patch.payloadCount || 0);
    if (Object.prototype.hasOwnProperty.call(patch, "resultCount"))
        resultCount = Number(patch.resultCount || 0);
    if (Object.prototype.hasOwnProperty.call(patch, "lastCodeHash"))
        lastCodeHash = String(patch.lastCodeHash || "");
    if (Object.prototype.hasOwnProperty.call(patch, "lastResultHash"))
        lastResultHash = String(patch.lastResultHash || "");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "RUNCTX_SET_STATE") {
        enabled = Boolean(message.enabled);
        chrome.storage.local.set({ enabled });
        sendResponse({ ok: true, enabled });
        return true;
    }

    if (message?.type === "RUNCTX_GET_STATE") {
        sendResponse({ ok: true, enabled, payloadCount, resultCount });
        return true;
    }

    return false;
});

loadState();

let payloadTickRunning = false;
let resultTickRunning = false;

// Cache own tabId once via background
let ownTabId = null;
chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, (res) => {
    ownTabId = res?.tabId ?? null;
});

async function isPinnedToThisTab() {
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    if (!state.pinnedTabId) return false; // No pin → no tab runs
    return ownTabId !== null && state.pinnedTabId === ownTabId;
}

setInterval(() => {
    if (payloadTickRunning) return;
    payloadTickRunning = true;
    isPinnedToThisTab().then((pinned) => {
        if (!pinned) return;
        return RunctxBridge.PayloadWatcher.copyPayloadIfNeeded({
            getState: getRuntimeState,
            setState: setRuntimeState,
        });
    })
        .catch(() => {})
        .finally(() => {
            payloadTickRunning = false;
        });
}, 700);

setInterval(() => {
    if (resultTickRunning) return;
    resultTickRunning = true;
    isPinnedToThisTab().then((pinned) => {
        if (!pinned) return;
        return RunctxBridge.ResultWatcher.pasteResultIfNeeded({
            getState: getRuntimeState,
            setState: setRuntimeState,
        });
    })
        .catch(() => {})
        .finally(() => {
            resultTickRunning = false;
        });
}, 1000);
