// ============================================================
// POPUP ENTRY POINT
// ============================================================
//
// All logic has been split into files under popup/:
//   - popup/prompts.js   (auto-generated from prompts/*.txt via sync-prompts.py)
//   - popup/tokens.js    (token tracking)
//   - popup/settings.js  (env settings)
//   - popup/helpers.js   (getActiveTab, toastInTab, runInTab, injectContext, ...)
//   - popup/skills.js    (renderSkills)
//   - popup/roles.js     (renderRoleStatus, setTabRole)
//   - popup/tabs.js      (setupTabs, render, renderBadge, renderPinBtn, ...)
//   - popup/actions.js   (all action handlers)
//
// This file only does init: setup listeners + intervals + initial render.

// ============================================================
// INIT
// ============================================================

// Setup tabs.
setupTabs();

// Init theme (system/dark/light) — register the OS listener when mode=system
if (window.__RUNCTX_POPUP__?.initTheme) {
  window.__RUNCTX_POPUP__.initTheme();
}

// Setup settings auto-save
setupSettingsAutoSave();
if (window.__RUNCTX_POPUP__?.setupPayloadQueueControls)
  window.__RUNCTX_POPUP__.setupPayloadQueueControls();

// Setup Automation Speed details modal
if (window.__RUNCTX_POPUP__?.setupSpeedDetails) {
  window.__RUNCTX_POPUP__.setupSpeedDetails();
}

// Setup role buttons
setupRoleButtons();

// Setup refresh-switch button (retry tracking a pending switch payload)
setupRefreshSwitchButton();

// Setup pin button
setupPinButton();

// Setup manual controls (copy/paste/send/clear)
setupManualControls();

// Setup inject button (combined dropdown)
setupInjectButton();

// Setup UI mode toggle (side panel <-> popup window)
if (window.__RUNCTX_POPUP__?.setupUiModeToggle) {
  window.__RUNCTX_POPUP__.setupUiModeToggle();
}

// Setup showToasts toggle
setupShowToastsToggle();

// Setup play-result-sound toggle
setupPlayResultSoundToggle();

// Setup diff-preview toggle
setupDiffPreviewToggle();

// Setup history tab (refresh/clear/settings cap)
if (window.__RUNCTX_POPUP__?.setupHistoryTab) {
  window.__RUNCTX_POPUP__.setupHistoryTab();
}

// Setup Project tab (Bridge RPC)
if (window.__RUNCTX_POPUP__?.setupProjectTab) {
  window.__RUNCTX_POPUP__.setupProjectTab();
}

// Automation toggle
const automationInput = document.getElementById("automation");
automationInput.addEventListener("change", sendStateToTab);

// Load UI mode state (side panel <-> popup window)
if (window.__RUNCTX_POPUP__?.loadUiModeState) {
  window.__RUNCTX_POPUP__.loadUiModeState();
}

// Load showToasts state
loadShowToastsState();

// Load play-result-sound state
loadPlayResultSoundState();

// Load diff-preview state
loadDiffPreviewState();

// Load settings after DOM is ready
setTimeout(() => {
  loadSettingsToUI();
}, 100);

// Render initial state
render();

// Initial skills render (if the skills tab is default - rare, but safe)
window.__RUNCTX_POPUP__?.renderSkills?.();

// Refresh stats/history periodically
setInterval(async () => {
  const activeTab = document.querySelector(".tab-btn.active");
  if (activeTab) {
    const tabName = activeTab.dataset.tab;
    if (tabName === "stats") {
      await renderTokenStats();
      window.__RUNCTX_POPUP__?.refreshAnalytics?.();
    }
  }
}, 5000);

// Also refresh when the popup opens
setInterval(render, 1000);

// Init Stats analytics sub-tab (event binding). Safe to call early:
// the DOM is already parsed when popup.js runs (script at the end of body).
window.__RUNCTX_POPUP__?.initStatsAnalytics?.();

// Initial token render — ensures the panel is populated on open even if
// storage.onChanged skipped an early update before the DOM was ready.
if (typeof renderTokenStats === "function") {
  renderTokenStats();
}
