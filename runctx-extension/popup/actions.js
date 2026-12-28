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

// Set role buttons (ONLY set role, no context injection)
function setupRoleButtons() {
  for (const [buttonId, role, name] of [
    ["setDevBtn", "dev", "Dev"],
    ["setReviewerBtn", "reviewer", "Reviewer"],
  ]) {
    document.getElementById(buttonId).addEventListener("click", async () => {
      const tab = await getActiveTab();
      if (!tab?.id) {
        toastInTab("No active tab", "error");
        return;
      }
      const state = await chrome.storage.local.get(["tabRoles"]);
      // Guard: roles.js may not have loaded yet (script order) or may be absent
      // in a Community build. Fall back to an inline normalizer.
      const normalize =
        typeof window.__RUNCTX_POPUP__?.normalizeRole === "function"
          ? window.__RUNCTX_POPUP__.normalizeRole
          : (entry) => {
              if (!entry) return null;
              if (typeof entry === "string") return { role: entry, pairId: null };
              return { role: entry.role || null, pairId: entry.pairId || null };
            };
      const entry = normalize(state.tabRoles?.[tab.id]);
      if (entry?.role === role) {
        await chrome.runtime.sendMessage({ type: "RUNCTX_UNSET_ROLE", tabId: tab.id });
        await renderRoleStatus();
        toastInTab(`Unset ${name} role`, "info");
        return;
      }
      const result = await setTabRole(role);
      if (!result.success) {
        toastInTab("Failed to set role", "error");
        return;
      }
      const suffix = result.pairId ? ` (Pair ${result.pairId})` : " (not paired)";
      toastInTab(`Set ${name} role${suffix}`, "success");
    });
  }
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
    const tab = await getActiveTab();
    const result = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "RUNCTX_SWITCH_TAB", target, message: "", sourceTabId: tab?.id },
        (res) => resolve(res)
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
