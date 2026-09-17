// ============================================================
// MENTION RPC BRIDGE
// ============================================================
// Wrapper Promise quanh chrome.runtime.sendMessage RUNCTX_BRIDGE_RPC.
// Tach rieng khoi core.js de core khong biet chrome.runtime (testable).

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
