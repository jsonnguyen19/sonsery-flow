// ============================================================
// PLAN INIT — hydrate window.__RUNCTX_PLAN__ from chrome.storage
// ============================================================
// MV3 forbids inline <script> in extension pages (CSP script-src 'self'),
// so this hydration logic lives in its own file loaded via <script src>
// right after popup/features.js and BEFORE any plan-gated script.
//
// The async chrome.storage.local.get is kicked off here and stashed as
// window.__RUNCTX_PLAN_READY__ — a Promise that popup.js awaits before
// calling setupTabs() so _applyPlanGate() sees the real plan on the first
// render (no flash of Pro UI on Community, no wrong removal on Pro).

(function () {
  // Normalize the plan value read from storage. Historical installs used
  // 'free' as the non-Pro value; the current schema uses 'community'. Treat
  // both as equivalent so users who upgrade do not need to re-toggle.
  function normalizePlan(raw) {
    if (!raw) return null;
    if (raw === "free") return "community";
    return raw;
  }

  window.__RUNCTX_PLAN_READY__ = new Promise(function (resolve) {
    try {
      if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
        resolve(window.__RUNCTX_PLAN__);
        return;
      }
      chrome.storage.local.get("currentPlan", function (res) {
        // No stored plan: default to 'community' for this render. The default
        // in popup/features.js is a build-time hint (Pro repo = 'pro',
        // Community repo = 'community'), but for the popup we always prefer
        // the safer 'community' until a plan is explicitly set (license
        // activate or manual toggle) — this avoids a flash of Pro UI on a
        // fresh install before the license check runs. See
        // docs/split-4-rules.md rule 8.
        const stored = res && res.currentPlan;
        const normalized = normalizePlan(stored);
        window.__RUNCTX_PLAN__ = normalized || "community";
        // Migrate legacy 'free' value in storage to 'community' on the fly
        // (fire-and-forget; the in-memory value above is already correct).
        if (stored === "free") {
          try {
            chrome.storage.local.set({ currentPlan: "community" });
          } catch {}
        }
        // Re-derive flags that depend on the plan.
        window.__RUNCTX_FLAGS__ = window.__RUNCTX_FLAGS__ || {};
        if (window.__RUNCTX_PLAN__ !== "pro") {
          window.__RUNCTX_FLAGS__.chatTab = false;
        }
        resolve(window.__RUNCTX_PLAN__);
      });
    } catch {
      resolve(window.__RUNCTX_PLAN__);
    }
  });
})();
