// ============================================================
// ROLE STATUS
// ============================================================
// Each tab entry: { role, pairId, sessionUrl }. The popup only READS
// tabRoles; all writes go through services/role-manager.js.

function normalizeRole(entry) {
  if (!entry) return null;
  if (typeof entry === "string") return { role: entry, pairId: null };
  return { role: entry.role || null, pairId: entry.pairId || null };
}

function shortTabId(tab) {
  const match = (tab.url || "").match(/\/chat\/s\/([a-f0-9-]+)/i);
  return (match ? match[1] : String(tab.id)).slice(-4);
}

async function getLoneTabs(roles, role) {
  const ids = Object.keys(roles).filter((id) => {
    const other = normalizeRole(roles[id]);
    return other?.role && other.role !== role && !other.pairId;
  });
  const found = await Promise.all(ids.map((id) => chrome.tabs.get(Number(id)).catch(() => null)));
  return found.filter(Boolean);
}

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(["tabRoles"]);
  const roles = state.tabRoles || {};
  const entry = normalizeRole(roles[tab.id]);
  const role = entry?.role || null;
  const pairId = entry?.pairId || null;
  const candidates = role && !pairId ? await getLoneTabs(roles, role) : [];

  const roleStatus = document.getElementById("roleStatus");
  // render() runs every second: rebuild only on change so clicks are not lost.
  // Include each candidate's title in the signature so the 'Pair with …'
  // tooltip refreshes when a tab changes title (title changes do not alter
  // tab.id).
  const signature = [
    tab.id,
    shortTabId(tab),
    role,
    pairId,
    ...candidates.map((t) => `${t.id}:${t.title || ""}`),
  ].join("|");
  if (roleStatus.dataset.signature === signature) return;
  roleStatus.dataset.signature = signature;

  const name = role === "dev" ? "Dev" : role === "reviewer" ? "Reviewer" : null;
  const target = role === "dev" ? "reviewer" : role === "reviewer" ? "dev" : "";
  const targetName = target === "dev" ? "Dev" : "Reviewer";

  document.getElementById("setDevBtn").classList.toggle("active", role === "dev");
  document.getElementById("setReviewerBtn").classList.toggle("active", role === "reviewer");

  const refreshSwitchBtn = document.getElementById("refreshSwitchBtn");
  if (refreshSwitchBtn) {
    refreshSwitchBtn.disabled = !pairId;
    refreshSwitchBtn.title = pairId ? "Retry tracking switch payload" : "Pair this tab first";
  }

  const switchRoleBtn = document.getElementById("switchRoleBtn");
  if (switchRoleBtn) {
    const label = switchRoleBtn.querySelector(".switch-role-label");
    if (label) label.textContent = pairId ? `To ${targetName}` : "Switch";
    switchRoleBtn.dataset.target = pairId ? target : "";
    switchRoleBtn.disabled = !pairId;
    switchRoleBtn.title = pairId ? `Switch to ${targetName} tab` : "Pair this tab first";
  }

  const indicator = document.createElement("span");
  indicator.className = `role-indicator ${role || "none"}`;
  const text = document.createElement("span");
  text.className = "role-text";
  const status = name ? `${name} · ${pairId ? `Pair ${pairId}` : "not paired"}` : "Not set";
  text.textContent = `${status} (ID: ${shortTabId(tab)})`;
  roleStatus.replaceChildren(indicator, text);

  for (const other of candidates) {
    const button = document.createElement("button");
    button.className = `role-btn ${target}`;
    button.textContent = `Pair with ${targetName} ${shortTabId(other)}`;
    button.title = other.title || "";
    button.addEventListener("click", async () => {
      let result = null;
      try {
        result = await chrome.runtime.sendMessage({
          type: "RUNCTX_PAIR_TABS",
          tabId: tab.id,
          partnerId: other.id,
        });
      } catch (err) {
        // Community build: role-manager is stripped, so there is no receiver
        // and sendMessage rejects with 'Could not establish connection'.
        result = { ok: false, error: err?.message || "No response" };
      }
      if (!result?.ok) toastInTab(result?.error || "Pairing failed", "error");
      await renderRoleStatus();
    });
    roleStatus.appendChild(button);
  }
}

async function setTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) return { success: false };
  let result = null;
  try {
    result = await chrome.runtime.sendMessage({
      type: "RUNCTX_SET_ROLE",
      tabId: tab.id,
      role,
    });
  } catch (err) {
    // Community build: no role-manager receiver -> sendMessage rejects.
    result = { ok: false, error: err?.message || "No response" };
  }
  await renderRoleStatus();
  return { success: Boolean(result?.ok), pairId: result?.pairId, error: result?.error };
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.renderRoleStatus = renderRoleStatus;
window.__RUNCTX_POPUP__.setTabRole = setTabRole;
window.__RUNCTX_POPUP__.normalizeRole = normalizeRole;
