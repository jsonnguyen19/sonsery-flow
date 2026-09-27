// ============================================================
// FEATURE FLAGS
// ============================================================
// Central place to "unplug" features without deleting code.
// Flip a flag to true to re-enable the feature fully.
//
// PLAN GATE
// ---------
// `window.__RUNCTX_PLAN__` is the single source of truth for Community/Pro.
// It is set by the license check running in background.js (injected via
// chrome.storage.local.currentPlan) before any plan-gated UI is rendered.
//
// Default is 'pro' so a fresh install (no license stored yet) keeps the
// current behaviour (full UI + all adapters). When license-check resolves
// a non-Pro state it will downgrade the plan and the popup re-renders.
// To force the Community gate at build time for the public MIT repo, set
// the default to 'community' below.
//
// ─── SWITCH PLAN FOR DEV/TEST (no code change needed) ────────────────
// Priority: storage > this default.
//   popup/plan-init.js reads chrome.storage.local.currentPlan and OVERRIDES
//   the default below WHENEVER it holds a value. That override is what makes
//   the Pro license flow work (activate -> setPlan('pro') -> storage wins).
//   Consequence: editing this default alone has no effect until the stored
//   value is cleared. To test with this file's default, clear storage once:
//     chrome.storage.local.remove("currentPlan", () => location.reload());
//
//   // DevTools console of the popup (right-click popup -> Inspect)
//   chrome.storage.local.set({ currentPlan: "community" }, () => location.reload());
//   chrome.storage.local.set({ currentPlan: "pro"       }, () => location.reload());
//   chrome.storage.local.remove("currentPlan",             () => location.reload()); // back to default
//
// A valid Pro license key activated via Settings also sets currentPlan to
// 'pro' automatically. Deactivate in Settings flips it back to 'community'.
// --------------------------------------------------------------------

window.__RUNCTX_PLAN__ = window.__RUNCTX_PLAN__ || "pro";

window.__RUNCTX_FLAGS__ = {
  // Chat tab (DeepSeek chat mirror). Unplugged: the tab button and its
  // content are removed from the DOM at startup, and chat polling never
  // starts. Set to true to restore the tab and its background polling.
  // Only meaningful when plan === 'pro'.
  chatTab: false,
};
