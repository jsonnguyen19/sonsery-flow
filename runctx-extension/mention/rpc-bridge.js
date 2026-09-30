// ============================================================
// MENTION RPC BRIDGE
// ============================================================
// Promise wrapper around chrome.runtime.sendMessage RUNCTX_BRIDGE_RPC.
// Kept separate from core.js so core does not depend on chrome.runtime (testable).

window.__RUNCTX__ = window.__RUNCTX__ || {};

window.__RUNCTX__.MentionRpcBridge = function mentionRpcBridge(tool, params = {}) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(
        { type: "RUNCTX_BRIDGE_RPC", tool, params, id: Date.now() },
        (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res || { ok: false, error: "no response" });
          }
        }
      );
    } catch (e) {
      resolve({ ok: false, error: e.message });
    }
  });
};
