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

// Helper to check if payload uses new tool format
function isToolBasedPayload(payload) {
    try {
        const parsed = JSON.parse(payload);
        return parsed.tool && ['shell', 'read', 'replace', 'write'].includes(parsed.tool);
    } catch {
        return false;
    }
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

// Constants
const PAYLOAD_INTERVAL_MS = 700;
const RESULT_INTERVAL_MS = 1000;

// Track interval IDs for cleanup
let payloadIntervalId = null;
let resultIntervalId = null;
let isContextValidFlag = true;

function isContextValid() {
    try {
        // Check if chrome.runtime is still accessible
        if (!chrome?.runtime?.id) return false;
        // Try to send a test message to verify context
        return true;
    } catch {
        return false;
    }
}

function stopAllIntervals() {
    if (payloadIntervalId) {
        clearInterval(payloadIntervalId);
        payloadIntervalId = null;
    }
    if (resultIntervalId) {
        clearInterval(resultIntervalId);
        resultIntervalId = null;
    }
}

// Listen for context restoration
chrome.runtime.onConnect.addListener((port) => {
    if (port.name === 'contextRestored') {
        isContextValidFlag = true;
        startIntervals();
    }
});

function startIntervals() {
    if (payloadIntervalId) clearInterval(payloadIntervalId);
    if (resultIntervalId) clearInterval(resultIntervalId);
    
    payloadIntervalId = setInterval(() => {
        if (!isContextValid()) {
            console.warn('⚠️ Extension context invalidated, stopping checks');
            isContextValidFlag = false;
            stopAllIntervals();
            return;
        }
        if (payloadTickRunning) return;
        payloadTickRunning = true;
        isPinnedToThisTab().then((pinned) => {
            if (!pinned) {
                payloadTickRunning = false;
                return;
            }
            return RunctxBridge.PayloadWatcher.copyPayloadIfNeeded({
                getState: getRuntimeState,
                setState: setRuntimeState,
                onSwitch: handleSwitchPayload,
            });
        })
            .catch((err) => {
                console.error('Payload tick error:', err);
            })
            .finally(() => {
                payloadTickRunning = false;
            });
    }, PAYLOAD_INTERVAL_MS);
    
    resultIntervalId = setInterval(() => {
        if (!isContextValid()) {
            console.warn('⚠️ Extension context invalidated, stopping checks');
            isContextValidFlag = false;
            stopAllIntervals();
            return;
        }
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
    }, RESULT_INTERVAL_MS);
    
}

// Modified isPinnedToThisTab to check context
async function isPinnedToThisTab() {
    if (!isContextValidFlag || !isContextValid()) {
        isContextValidFlag = false;
        stopAllIntervals();
        return false;
    }
    try {
        const state = await chrome.storage.local.get(["pinnedTabId"]);
        if (!state.pinnedTabId) return false;
        return ownTabId !== null && state.pinnedTabId === ownTabId;
    } catch (e) {
        console.warn('⚠️ isPinnedToThisTab error:', e.message);
        if (e.message?.includes('context')) {
            isContextValidFlag = false;
            stopAllIntervals();
        }
        return false;
    }
}

async function handleSwitchPayload(payload) {
    try {
        const parsed = JSON.parse(payload);
        if (parsed.type !== 'switch' && parsed.tool !== 'switch') return false;
        
        const target = parsed.target;
        const message = parsed.message || '';
        
        const showToastsState = await chrome.storage.local.get(['showToasts']);
        const showToasts = showToastsState.showToasts !== false;
        if (showToasts) {
            window.RunctxBridge.showToast(`🔄 Switching to ${target}...`, 'info');
        }
        
        const result = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                type: 'RUNCTX_SWITCH_TAB',
                target: target,
                message: message,
            }, (res) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve(res);
                }
            });
        });
        
        if (result?.ok) {
            const showToastsState = await chrome.storage.local.get(['showToasts']);
            const showToasts = showToastsState.showToasts !== false;
            if (showToasts) {
                window.RunctxBridge.showToast(`✅ Switched to ${target}`, 'success');
            }
            // Hash phải dùng id giống payload-watcher để dedup đúng
            let hash;
            try {
                if (parsed.id) {
                    hash = window.RunctxBridge.HashUtils.hashText(String(parsed.id));
                } else {
                    hash = window.RunctxBridge.HashUtils.hashText(payload);
                }
            } catch {
                hash = window.RunctxBridge.HashUtils.hashText(payload);
            }
            setRuntimeState({ lastCodeHash: hash });
            await chrome.storage.local.set({ lastCodeHash: hash });
            return true;
        } else {
            const showToastsState = await chrome.storage.local.get(['showToasts']);
            const showToasts = showToastsState.showToasts !== false;
            if (showToasts) {
                window.RunctxBridge.showToast(`❌ Switch failed: ${result?.error || 'unknown'}`, 'error');
            }
            window.RunctxBridge.Logger?.error('Switch failed', { error: result?.error });
            return false;
        }
    } catch (e) {
        window.RunctxBridge.Logger?.error('Switch payload parse error', e);
        return false;
    }
}

// ============================================================
// TOKEN TRACKING - Send payload/result to background
// ============================================================

function trackPayload(payload, label) {
    try {
        chrome.runtime.sendMessage({
            type: 'RUNCTX_TRACK_PAYLOAD',
            payload: payload,
            label: label || 'Payload sent'
        }, (response) => {
            if (chrome.runtime.lastError) {
                console.warn('Track payload error:', chrome.runtime.lastError);
            }
        });
    } catch (e) {
        console.warn('Track payload failed:', e);
    }
}

function trackResult(result, label) {
    try {
        chrome.runtime.sendMessage({
            type: 'RUNCTX_TRACK_RESULT',
            result: result,
            label: label || 'Result received'
        }, (response) => {
            if (chrome.runtime.lastError) {
                console.warn('Track result error:', chrome.runtime.lastError);
            }
        });
    } catch (e) {
        console.warn('Track result failed:', e);
    }
}

// Intervals are started via startIntervals() above
// These duplicate intervals have been removed to prevent race conditions

// Start intervals on load
startIntervals();
