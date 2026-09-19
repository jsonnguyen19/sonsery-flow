const __RUNCTX__ = window.__RUNCTX__;

let enabled = false;
let payloadCount = 0;
let resultCount = 0;
let lastCodeHash = "";
let lastSwitchHash = "";
let lastResultHash = "";

async function loadState() {
  const state = await chrome.storage.local.get([
    "enabled",
    "payloadCount",
    "resultCount",
    "lastCodeHash",
    "lastSwitchHash",
    "lastResultHash",
  ]);

  enabled = Boolean(state.enabled);
  payloadCount = Number(state.payloadCount || 0);
  resultCount = Number(state.resultCount || 0);
  lastCodeHash = String(state.lastCodeHash || "");
  lastSwitchHash = String(state.lastSwitchHash || "");
  lastResultHash = String(state.lastResultHash || "");
}

function getRuntimeState() {
  return {
    enabled,
    payloadCount,
    resultCount,
    lastCodeHash,
    lastSwitchHash,
    lastResultHash,
  };
}

function setRuntimeState(patch) {
  if (Object.prototype.hasOwnProperty.call(patch, "enabled")) enabled = Boolean(patch.enabled);
  if (Object.prototype.hasOwnProperty.call(patch, "payloadCount"))
    payloadCount = Number(patch.payloadCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, "resultCount"))
    resultCount = Number(patch.resultCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, "lastCodeHash"))
    lastCodeHash = String(patch.lastCodeHash || "");
  if (Object.prototype.hasOwnProperty.call(patch, "lastSwitchHash"))
    lastSwitchHash = String(patch.lastSwitchHash || "");
  if (Object.prototype.hasOwnProperty.call(patch, "lastResultHash"))
    lastResultHash = String(patch.lastResultHash || "");
}

// Guard for the manual switch-retry tick (RUNCTX_REFRESH_SWITCH).
// Declared before the listener so it is initialized when the handler runs.
let pendingSwitchTick = false;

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

  if (message?.type === "RUNCTX_REFRESH_SWITCH") {
    if (pendingSwitchTick) {
      sendResponse({ ok: true, skipped: true });
      return true;
    }
    pendingSwitchTick = true;
    (async () => {
      try {
        await chrome.storage.local.remove("lastSwitchHash");
        setRuntimeState({ lastSwitchHash: "" });
        window.__RUNCTX__.PayloadStability.resetPendingPayload();
        const tickResult = await __RUNCTX__.PayloadWatcher.copyPayloadIfNeeded({
          getState: getRuntimeState,
          setState: setRuntimeState,
          onSwitch: handleSwitchPayload,
        });
        // tickResult.handled === true  -> switch fired successfully
        // tickResult.handled === false -> switch payload found but not handled
        // undefined                     -> no switch payload found at all
        const handled = tickResult?.handled === true;
        sendResponse({
          ok: handled,
          error: handled ? undefined : "No switch payload detected",
        });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      } finally {
        pendingSwitchTick = false;
      }
    })();
    return true;
  }

  return false;
});

loadState();

let payloadTickRunning = false;
let resultTickRunning = false;

// Cache own tabId once via background
let ownTabId = null;
try {
  chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, (res) => {
    // When the extension has just been reloaded this callback can fire with
    // chrome.runtime.lastError set and res === undefined. Swallow it silently:
    // the orphaned script will be torn down by handleContextInvalidated().
    void chrome.runtime.lastError;
    ownTabId = res?.tabId ?? null;
  });
} catch {
  // chrome.runtime already gone — nothing to do here.
}

// Constants (base values, scaled at runtime by Speed factor)
const PAYLOAD_INTERVAL_MS = 700;
const RESULT_INTERVAL_MS = 1000;

function scaledPayloadInterval() {
  return window.__RUNCTX__.Speed?.scale(PAYLOAD_INTERVAL_MS) ?? PAYLOAD_INTERVAL_MS;
}
function scaledResultInterval() {
  return window.__RUNCTX__.Speed?.scale(RESULT_INTERVAL_MS) ?? RESULT_INTERVAL_MS;
}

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

// Called once when the content script detects that its extension context has
// been invalidated (e.g. the user reloaded the extension). The old content
// script becomes "orphaned": chrome.runtime is gone, so it can never receive
// messages or storage events again. The only clean recovery is to reload the
// page so the freshly reloaded extension re-injects a new content script.
let contextInvalidatedHandled = false;
function handleContextInvalidated() {
  if (contextInvalidatedHandled) return;
  contextInvalidatedHandled = true;
  isContextValidFlag = false;
  stopAllIntervals();
  // Use debug level to avoid noisy console spam on every reload.
  window.__RUNCTX__?.Logger?.debug?.(
    "[content] Extension context invalidated — reloading page to re-init"
  );
  // Auto-reload so the new content script from the reloaded extension kicks in.
  // Guard with a session flag to avoid reload loops if injection itself fails.
  try {
    const KEY = "__runctx_ctx_reload_at";
    const last = Number(sessionStorage.getItem(KEY) || 0);
    const now = Date.now();
    // Only auto-reload at most once every 5s to prevent tight loops.
    if (now - last > 5000) {
      sessionStorage.setItem(KEY, String(now));
      window.location.reload();
    }
  } catch {
    // sessionStorage may be unavailable on some pages; fall back to no-op.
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

// setInterval keeps the legacy wall-clock semantics: ticks fire on a fixed
// cadence independent of how long the async watcher takes. The interval is
// scaled by the current speed factor when the interval is created (normal =
// 1.0 -> identical to legacy). Changing speed restarts the intervals with the
// new scaled value.
function startPayloadInterval() {
  payloadIntervalId = setInterval(async () => {
    if (!isContextValid()) {
      handleContextInvalidated();
      return;
    }
    if (payloadTickRunning) return;
    payloadTickRunning = true;
    try {
      const pinned = await isPinnedToThisTab();
      if (pinned) {
        await __RUNCTX__.PayloadWatcher.copyPayloadIfNeeded({
          getState: getRuntimeState,
          setState: setRuntimeState,
          onSwitch: handleSwitchPayload,
        });
      }
    } catch (err) {
      console.error("Payload tick error:", err);
    } finally {
      payloadTickRunning = false;
    }
  }, scaledPayloadInterval());
}

function startResultInterval() {
  resultIntervalId = setInterval(async () => {
    if (!isContextValid()) {
      handleContextInvalidated();
      return;
    }
    if (resultTickRunning) return;
    resultTickRunning = true;
    try {
      const pinned = await isPinnedToThisTab();
      if (pinned) {
        await __RUNCTX__.ResultWatcher.pasteResultIfNeeded({
          getState: getRuntimeState,
          setState: setRuntimeState,
        });
      }
    } catch {
    } finally {
      resultTickRunning = false;
    }
  }, scaledResultInterval());
}

function startIntervals() {
  stopAllIntervals();
  startPayloadInterval();
  startResultInterval();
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
    if (e.message?.includes("context") || e.message?.includes("Extension context")) {
      handleContextInvalidated();
    } else {
      window.__RUNCTX__?.Logger?.warn?.("isPinnedToThisTab error:", e.message);
    }
    return false;
  }
}

async function handleSwitchPayload(payload) {
  try {
    const parsed = JSON.parse(payload);
    if (parsed.type !== "switch" && parsed.tool !== "switch") return false;

    const target = parsed.target;
    const message = parsed.message || "";

    const showToastsState = await chrome.storage.local.get(["showToasts"]);
    const showToasts = showToastsState.showToasts !== false;
    if (showToasts) {
      window.__RUNCTX__.showToast(`🔄 Switching to ${target}...`, "info");
    }

    const result = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "RUNCTX_SWITCH_TAB",
          target: target,
          message: message,
        },
        (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(res);
          }
        }
      );
    });

    if (result?.ok) {
      if (showToasts) {
        window.__RUNCTX__.showToast(`✅ Switched to ${target}`, "success");
      }
      // Hash phải dùng id giống payload-watcher để dedup đúng
      let hash;
      try {
        if (parsed.id) {
          hash = window.__RUNCTX__.HashUtils.hashText(String(parsed.id));
        } else {
          hash = window.__RUNCTX__.HashUtils.hashText(payload);
        }
      } catch {
        hash = window.__RUNCTX__.HashUtils.hashText(payload);
      }
      setRuntimeState({ lastSwitchHash: hash });
      await chrome.storage.local.set({ lastSwitchHash: hash });
      return true;
    } else {
      if (showToasts) {
        window.__RUNCTX__.showToast(`❌ Switch failed: ${result?.error || "unknown"}`, "error");
      }
      window.__RUNCTX__.Logger?.error("Switch failed", { error: result?.error });
      return false;
    }
  } catch (e) {
    window.__RUNCTX__.Logger?.error("Switch payload parse error", e);
    return false;
  }
}

// Start intervals immediately on load to preserve the legacy timing exactly
// (first tick scheduled at T0). The speed factor may still be loading here,
// but normal is 1.0 by default so its timing is identical to legacy.
startIntervals();

// Restart intervals when the speed setting changes so slow/fast take effect
// without a page reload. Normal users never change this, so their intervals
// are created once exactly like legacy.
if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.speedMode) {
      startIntervals();
    }
  });
}

// ============================================================
// @MENTION — init + SPA lifecycle
// ============================================================
// Bind mention khi DOM ready KHONG du cho SPA (ChatGPT/DeepSeek... composer
// bi REPLACE khi doi chat). MutationObserver watch body, debounce 200ms,
// composer moi -> destroy + re-init.

(function initMention() {
  let mentionController = null;
  let boundComposer = null;
  let mentionDebounceId = null;

  function getAdapter() {
    return window.__RUNCTX__.AdapterRegistry?.getCurrentAdapter?.() || null;
  }

  function getComposer() {
    const adapter = getAdapter();
    if (!adapter || !adapter.supportsMention) return null;
    return adapter.getChatInput?.() || null;
  }

  function teardownMention() {
    if (mentionController) {
      try {
        mentionController.destroy();
      } catch (e) {
        window.__RUNCTX__.Logger?.warn?.("[mention] destroy failed:", e);
      }
      mentionController = null;
    }
    boundComposer = null;
  }

  async function setupMention() {
    if (!window.__RUNCTX__.Mention?.MentionController) {
      window.__RUNCTX__.Logger?.warn?.("[mention] core.js not loaded — check manifest");
      return;
    }
    const adapter = getAdapter();
    if (!adapter || !adapter.supportsMention) {
      window.__RUNCTX__.Logger?.debug?.(
        "[mention] adapter has no supportsMention:",
        adapter?.constructor?.name || typeof adapter
      );
      teardownMention();
      return;
    }
    const composer = getComposer();
    if (!composer) {
      window.__RUNCTX__.Logger?.debug?.("[mention] composer not found yet (waiting)");
      teardownMention();
      return;
    }
    // Composer chua doi -> khong lam gi.
    if (mentionController && boundComposer === composer) return;

    teardownMention();
    boundComposer = composer;

    const controller = new window.__RUNCTX__.Mention.MentionController();
    mentionController = controller;
    window.__RUNCTX__.Logger?.info?.("[mention] controller init");

    const cssUrl = chrome.runtime.getURL?.("mention/mention.css");
    await controller.init({
      adapter,
      rpcFn: window.__RUNCTX__.MentionRpcBridge,
      cssUrl,
    });
  }

  function scheduleSetup() {
    if (mentionDebounceId) clearTimeout(mentionDebounceId);
    mentionDebounceId = setTimeout(() => {
      mentionDebounceId = null;
      setupMention();
    }, 200);
  }

  setupMention();

  const observer = new MutationObserver(scheduleSetup);
  observer.observe(document.body, { childList: true, subtree: true });
})();
