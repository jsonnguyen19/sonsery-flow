// ============================================================
// LICENSE — content script API
// ============================================================
// Thin wrapper over chrome.runtime.sendMessage so content scripts and
// popup scripts have a stable API to query / activate / deactivate the
// license. All actual validation and storage lives in background.js
// (services/license-check.js is copy-imported there).

window.__RUNCTX__ = window.__RUNCTX__ || {};

window.__RUNCTX__.License = {
  // Ask the background worker for the current plan. Returns 'community' or
  // 'pro'. Falls back to 'community' on any error so callers never have to
  // null-check. Legacy value 'free' (from older installs) is normalized to
  // 'community' here as a safety net.
  async getPlan() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: "RUNCTX_GET_PLAN" });
      const plan = resp?.plan || "community";
      return plan === "free" ? "community" : plan;
    } catch {
      return "community";
    }
  },

  // Activate a license key on this machine. Returns { success, error? }.
  async activate(key) {
    return chrome.runtime.sendMessage({ type: "RUNCTX_LICENSE_ACTIVATE", key });
  },

  // Deactivate the current license on this machine.
  async deactivate() {
    return chrome.runtime.sendMessage({ type: "RUNCTX_LICENSE_DEACTIVATE" });
  },
};
