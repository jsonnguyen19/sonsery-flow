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

  // "not pinned" (warn) and "no watchctx" (info) are independent, so both are
  // shown when both apply. /state is therefore fetched even with no pinned tab.
  let pinnedTabId = null;
  try {
    const st = await chrome.storage.local.get(["pinnedTabId"]);
    pinnedTabId = st?.pinnedTabId ?? null;
  } catch {
    pinnedTabId = null;
  }

  const state = await fetchWatchState();
  const part = (text, className) => {
    const span = document.createElement("span");
    span.textContent = text;
    span.className = className;
    return span;
  };

  const parts = [];
  if (!pinnedTabId) parts.push(part("not pinned", "warn"));
  if (!state) parts.push(part("no watchctx", "info"));

  if (!parts.length) {
    const effective = state.active_root || state.pwd;
    statusEl.textContent = effective ? "watchctx @ " + effective : "watchctx @ (unknown pwd)";
    return;
  }

  if (parts.length > 1) parts.splice(1, 0, " · ");
  statusEl.replaceChildren(...parts);
}

// Role buttons are generated from the registry by roles.js; this wires the
// team selector only (the buttons bind their own click handlers there).
function setupRoleButtons() {
  const teamSelect = document.getElementById("teamSelect");
  if (!teamSelect) return;
  teamSelect.addEventListener("change", async () => {
    const value = teamSelect.value;
    if (!value) return;
    await window.__RUNCTX_POPUP__?.moveCurrentTabToTeam?.(value);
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
window.__RUNCTX_POPUP__.setupRefreshSwitchButton = setupRefreshSwitchButton;
window.__RUNCTX_POPUP__.setupPinButton = setupPinButton;
window.__RUNCTX_POPUP__.renderWatchStatus = renderWatchStatus;
