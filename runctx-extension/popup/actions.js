// ============================================================
// ACTION HANDLERS: automation state, roles, pin, reset tokens
// ============================================================
//
// Manual controls (copy/paste/send/clear) -> actions-manual.js
// Inject context + toasts toggle -> actions-inject.js

async function sendStateToTab() {
  const automationInput = document.getElementById("automation");
  const tab = await getActiveTab();
  const enabled = automationInput.checked;
  await chrome.storage.local.set({ enabled });

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "RUNCTX_SET_STATE",
      enabled,
    });
  } catch {
    // Tab chua co content script — bo qua. Header #statusEl do
    // renderWatchStatus quan ly.
  }

  renderBadge();
}

// ============================================================
// WATCHCTX STATUS (header #statusEl)
// ============================================================
// Hien thi "watchctx @ <pwd>" khi bridge song, hoac "chua co watchctx".
// Poll moi lan render() duoc goi (setInterval 1s trong popup.js).
//
async function fetchWatchState() {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_GET_STATE" }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) {
          resolve(null);
          return;
        }
        resolve(res.data?.data || null);
      });
    } catch {
      resolve(null);
    }
  });
}

async function renderWatchStatus() {
  const statusEl = document.getElementById("statusEl");
  if (!statusEl) return;

  // PERF GATE: when no tab is pinned, do NOT hit the bridge /state endpoint
  // at all (render() runs every 1s via setInterval in popup.js). The header
  // shows "not pinned" instead. As soon as a tab is pinned, the next render
  // tick fetches /state again and the header behaves exactly like before.
  let pinnedTabId = null;
  try {
    const st = await chrome.storage.local.get(["pinnedTabId"]);
    pinnedTabId = st?.pinnedTabId ?? null;
  } catch {
    pinnedTabId = null;
  }
  if (!pinnedTabId) {
    statusEl.textContent = "not pinned";
    statusEl.classList.add("warn");
    return;
  }

  const state = await fetchWatchState();
  if (!state) {
    statusEl.textContent = "no watchctx";
    statusEl.classList.add("warn");
    return;
  }

  statusEl.classList.remove("warn");
  const effective = state.active_root || state.pwd;
  statusEl.textContent = effective ? "watchctx @ " + effective : "watchctx @ (unknown pwd)";
}

// Set role buttons (ONLY set role, no context injection)
function setupRoleButtons() {
  const setDevBtn = document.getElementById("setDevBtn");
  const setReviewerBtn = document.getElementById("setReviewerBtn");

  setDevBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    // Check current role (supports both legacy string and new {role, sessionUrl})
    const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
    const roles = state.tabRoles || {};
    const urls = state.tabUrls || {};
    const entry =
      typeof window.__RUNCTX_POPUP__?.normalizeRole === "function"
        ? window.__RUNCTX_POPUP__.normalizeRole(roles[tab.id])
        : roles[tab.id]
          ? { role: roles[tab.id], sessionUrl: null }
          : null;
    const currentRole = entry?.role || null;

    if (currentRole === "dev") {
      // Unset role + clean matching tabUrls entry
      if (entry?.sessionUrl && urls.dev === entry.sessionUrl) {
        delete urls.dev;
      }
      delete roles[tab.id];
      await chrome.storage.local.set({ tabRoles: roles, tabUrls: urls });
      await renderRoleStatus();
      toastInTab("Unset Dev role", "info");
    } else {
      // Set role
      const result = await setTabRole("dev");
      if (result?.success) {
        toastInTab("Set Dev role", "success");
      } else {
        toastInTab("Failed to set role", "error");
      }
    }
  });

  setReviewerBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    // Check current role (supports both legacy string and new {role, sessionUrl})
    const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
    const roles = state.tabRoles || {};
    const urls = state.tabUrls || {};
    const entry =
      typeof window.__RUNCTX_POPUP__?.normalizeRole === "function"
        ? window.__RUNCTX_POPUP__.normalizeRole(roles[tab.id])
        : roles[tab.id]
          ? { role: roles[tab.id], sessionUrl: null }
          : null;
    const currentRole = entry?.role || null;

    if (currentRole === "reviewer") {
      // Unset role + clean matching tabUrls entry
      if (entry?.sessionUrl && urls.reviewer === entry.sessionUrl) {
        delete urls.reviewer;
      }
      delete roles[tab.id];
      await chrome.storage.local.set({ tabRoles: roles, tabUrls: urls });
      await renderRoleStatus();
      toastInTab("Unset Reviewer role", "info");
    } else {
      // Set role
      const result = await setTabRole("reviewer");
      if (result?.success) {
        toastInTab("Set Reviewer role", "success");
      } else {
        toastInTab("Failed to set role", "error");
      }
    }
  });
}

// Manual switch: jump to the tab currently holding the OTHER role.
// Reuses the existing RUNCTX_SWITCH_TAB pipeline. No message is injected -
// this is a plain tab jump so the user can continue manually.
// The target is derived from the current role on this tab (set in renderRoleStatus):
//   current=dev      -> target=reviewer
//   current=reviewer -> target=dev
function setupSwitchRoleButton() {
  const switchRoleBtn = document.getElementById("switchRoleBtn");
  if (!switchRoleBtn) return;

  switchRoleBtn.addEventListener("click", async () => {
    const target = switchRoleBtn.dataset.target;
    if (!target) return;
    const result = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "RUNCTX_SWITCH_TAB", target, message: "" }, (res) =>
        resolve(res)
      );
    });
    if (result?.ok) {
      toastInTab(`Switched to ${target}`, "success");
    } else {
      toastInTab(`${result?.error || "Switch failed"}`, "error");
    }
  });
}

// Manual retry: ask the content script to grab the LAST switch payload in the
// chat and send it to the other tab. Used when a switch payload was lost due to
// side panel reload / service worker restart.
function setupRefreshSwitchButton() {
  const refreshSwitchBtn = document.getElementById("refreshSwitchBtn");
  if (!refreshSwitchBtn) return;

  refreshSwitchBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }
    const result = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: "RUNCTX_REFRESH_SWITCH" }, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(res || { ok: false, error: "no response" });
        }
      });
    });
    if (result?.ok) {
      toastInTab("Retrying switch...", "info");
    } else {
      toastInTab(`${result?.error || "Refresh failed"}`, "error");
    }
  });
}

function setupPinButton() {
  const pinTabBtn = document.getElementById("pinTabBtn");
  pinTabBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) return;
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    const pinnedTabId = state.pinnedTabId || null;
    if (pinnedTabId === tab.id) {
      // Unpin
      await chrome.storage.local.set({ pinnedTabId: null });
      toastInTab("Tab unpinned. All tabs will run automation.", "info");
    } else {
      // Pin to this tab
      await chrome.storage.local.set({ pinnedTabId: tab.id });
      toastInTab("Pinned to this tab!", "success");
    }
    renderPinBtn();
  });
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.sendStateToTab = sendStateToTab;
window.__RUNCTX_POPUP__.setupRoleButtons = setupRoleButtons;
window.__RUNCTX_POPUP__.setupSwitchRoleButton = setupSwitchRoleButton;
window.__RUNCTX_POPUP__.setupRefreshSwitchButton = setupRefreshSwitchButton;
window.__RUNCTX_POPUP__.setupPinButton = setupPinButton;
window.__RUNCTX_POPUP__.renderWatchStatus = renderWatchStatus;
