// ============================================================
// POPUP ENTRY POINT
// ============================================================
//
// Toan bo logic da duoc tach sang cac file trong popup/:
//   - popup/prompts.js   (auto-gen tu prompts/*.txt qua sync-prompts.py)
//   - popup/tokens.js    (token tracking)
//   - popup/settings.js  (env settings)
//   - popup/helpers.js   (getActiveTab, toastInTab, runInTab, injectContext, ...)
//   - popup/skills.js    (renderSkills)
//   - popup/roles.js     (renderRoleStatus, setTabRole)
//   - popup/tabs.js      (setupTabs, render, renderBadge, renderPinBtn, ...)
//   - popup/actions.js   (tat ca action handlers)
//
// File nay chi con init: setup listeners + intervals + initial render.

// ============================================================
// INIT
// ============================================================

// Setup tabs AFTER the plan is hydrated from chrome.storage.local.
// The inline script in popup.html sets window.__RUNCTX_PLAN_READY__ so that
// _applyPlanGate() sees the real plan on first render (no flash of Pro UI
// on a Free install, and no wrong removal on Pro).
(async function initTabs() {
  try {
    if (window.__RUNCTX_PLAN_READY__) {
      await window.__RUNCTX_PLAN_READY__;
    }
  } catch {
    // fall through with default plan
  }
  setupTabs();
})();

// Init theme (system/dark/light) — đăng ký listener OS khi mode=system
if (window.__RUNCTX_POPUP__?.initTheme) {
  window.__RUNCTX_POPUP__.initTheme();
}

// Setup settings auto-save
setupSettingsAutoSave();
if (window.__RUNCTX_POPUP__?.setupPayloadQueueControls)
  window.__RUNCTX_POPUP__.setupPayloadQueueControls();

// Setup License UI (Activate / Deactivate license key)
if (window.__RUNCTX_POPUP__?.setupLicenseUI) {
  window.__RUNCTX_POPUP__.setupLicenseUI();
}

// Setup Automation Speed details modal
if (window.__RUNCTX_POPUP__?.setupSpeedDetails) {
  window.__RUNCTX_POPUP__.setupSpeedDetails();
}

// Setup role buttons
setupRoleButtons();

// Setup switch-role button (jump to the other role's tab)
setupSwitchRoleButton();

// Setup refresh-switch button (retry tracking a pending switch payload)
setupRefreshSwitchButton();

// Setup pin button
setupPinButton();

// Setup manual controls (copy/paste/send/clear)
setupManualControls();

// Setup inject button (combined dropdown)
setupInjectButton();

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

// Setup reset tokens button
setupResetTokensButton();

// Setup Project tab (Bridge RPC)
if (window.__RUNCTX_POPUP__?.setupProjectTab) {
  window.__RUNCTX_POPUP__.setupProjectTab();
}

// Automation toggle
const automationInput = document.getElementById("automation");
automationInput.addEventListener("change", sendStateToTab);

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

// Initial skills render (neu tab skills la default - hiem khi, nhung an toan)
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

// Also refresh when popup opens
setInterval(render, 1000);

// Init Stats analytics sub-tab (event binding). Safe to call early:
// DOM da parse xong khi popup.js chay (script cuoi body).
window.__RUNCTX_POPUP__?.initStatsAnalytics?.();
