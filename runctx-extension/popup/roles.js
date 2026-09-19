// ============================================================
// ROLE STATUS
// ============================================================
//
// Role is bound to a TAB (tabId), not to a URL/session.
// Each entry: { role: "dev"|"reviewer", sessionUrl: "<url at set time>" }
// When the tab navigates (e.g. user opens "New chat"), background.js
// detects the URL change and auto-unsets the role.
// Backward compat: legacy format was a plain string ("dev"/"reviewer").

function normalizeRole(entry) {
  if (!entry) return null;
  if (typeof entry === "string") return { role: entry, sessionUrl: null };
  return { role: entry.role || null, sessionUrl: entry.sessionUrl || null };
}

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
  const roles = state.tabRoles || {};
  const entry = normalizeRole(roles[tab.id]);
  const role = entry?.role || null;

  const roleStatus = document.getElementById("roleStatus");
  const setDevBtn = document.getElementById("setDevBtn");
  const setReviewerBtn = document.getElementById("setReviewerBtn");
  const switchRoleBtn = document.getElementById("switchRoleBtn");
  const refreshSwitchBtn = document.getElementById("refreshSwitchBtn");

  // Refresh (retry switch tracking) only makes sense when a role is set.
  const hasRole = role === "dev" || role === "reviewer";
  if (refreshSwitchBtn) {
    refreshSwitchBtn.disabled = !hasRole;
    refreshSwitchBtn.title = hasRole ? "Retry tracking switch payload" : "Set a role first";
  }

  // Clear existing content
  roleStatus.innerHTML = "";

  const indicator = document.createElement("span");
  indicator.className = "role-indicator";
  roleStatus.appendChild(indicator);

  const textSpan = document.createElement("span");
  textSpan.className = "role-text";
  roleStatus.appendChild(textSpan);

  // Extract session ID from URL (DeepSeek format: /chat/s/{uuid})
  const url = tab.url || "";
  let sessionId = "";

  // DeepSeek pattern: /chat/s/[uuid]
  const deepseekMatch = url.match(/\/chat\/s\/([a-f0-9-]+)/i);
  if (deepseekMatch) {
    sessionId = deepseekMatch[1].slice(-4); // Last 4 chars of UUID
  } else {
    // Fallback: use tab ID last 4 digits
    sessionId = tab.id.toString().slice(-4);
  }

  if (role === "dev") {
    indicator.className = "role-indicator dev";
    textSpan.textContent = `Dev (ID: ${sessionId})`;
    setDevBtn.classList.add("active");
    setReviewerBtn.classList.remove("active");
    if (switchRoleBtn) {
      const label = switchRoleBtn.querySelector(".switch-role-label");
      if (label) label.textContent = "To Reviewer";
      switchRoleBtn.dataset.target = "reviewer";
      switchRoleBtn.disabled = false;
      switchRoleBtn.title = "Switch to Reviewer tab";
    }
  } else if (role === "reviewer") {
    indicator.className = "role-indicator reviewer";
    textSpan.textContent = `Reviewer (ID: ${sessionId})`;
    setReviewerBtn.classList.add("active");
    setDevBtn.classList.remove("active");
    if (switchRoleBtn) {
      const label = switchRoleBtn.querySelector(".switch-role-label");
      if (label) label.textContent = "To Dev";
      switchRoleBtn.dataset.target = "dev";
      switchRoleBtn.disabled = false;
      switchRoleBtn.title = "Switch to Dev tab";
    }
  } else {
    indicator.className = "role-indicator none";
    textSpan.textContent = `Not set (ID: ${sessionId})`;
    setDevBtn.classList.remove("active");
    setReviewerBtn.classList.remove("active");
    if (switchRoleBtn) {
      const label = switchRoleBtn.querySelector(".switch-role-label");
      if (label) label.textContent = "Switch";
      switchRoleBtn.dataset.target = "";
      switchRoleBtn.disabled = true;
      switchRoleBtn.title = "Set a role first";
    }
  }
}

async function setTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab("No active tab", "error");
    return;
  }

  // Get current state
  const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};

  // Save role for this tab, with the session URL captured at set time.
  // background.js compares tab.url against sessionUrl on navigation;
  // if they differ (e.g. "New chat"), the role is auto-unset.
  roles[tab.id] = { role, sessionUrl: tab.url };

  // Also store the URL under tabUrls for handleSwitchTab (fast lookup by role).
  // Keep the ENTIRE URL - do not strip anything.
  const urlPattern = tab.url;
  urls[role] = urlPattern;

  await chrome.storage.local.set({
    tabRoles: roles,
    tabUrls: urls,
  });

  await renderRoleStatus();
  return { success: true, tabId: tab.id, role, urlPattern };
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.renderRoleStatus = renderRoleStatus;
window.__RUNCTX_POPUP__.setTabRole = setTabRole;
window.__RUNCTX_POPUP__.normalizeRole = normalizeRole;
