// ============================================================
// ROLE STATUS
// ============================================================

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  const role = roles[tab.id] || null;

  const roleStatus = document.getElementById('roleStatus');
  const setDevBtn = document.getElementById('setDevBtn');
  const setReviewerBtn = document.getElementById('setReviewerBtn');

  // Clear existing content
  roleStatus.innerHTML = '';

  const indicator = document.createElement('span');
  indicator.className = 'role-indicator';
  roleStatus.appendChild(indicator);

  const textSpan = document.createElement('span');
  textSpan.className = 'role-text';
  roleStatus.appendChild(textSpan);

  // Extract session ID from URL (DeepSeek format: /chat/s/{uuid})
  const url = tab.url || '';
  let sessionId = '';

  // DeepSeek pattern: /chat/s/[uuid]
  const deepseekMatch = url.match(/\/chat\/s\/([a-f0-9-]+)/i);
  if (deepseekMatch) {
    sessionId = deepseekMatch[1].slice(-4); // Last 4 chars of UUID
  } else {
    // Fallback: use tab ID last 4 digits
    sessionId = tab.id.toString().slice(-4);
  }

  if (role === 'dev') {
    indicator.className = 'role-indicator dev';
    textSpan.textContent = `Dev (ID: ${sessionId})`;
    setDevBtn.classList.add('active');
    setReviewerBtn.classList.remove('active');
  } else if (role === 'reviewer') {
    indicator.className = 'role-indicator reviewer';
    textSpan.textContent = `Reviewer (ID: ${sessionId})`;
    setReviewerBtn.classList.add('active');
    setDevBtn.classList.remove('active');
  } else {
    indicator.className = 'role-indicator none';
    textSpan.textContent = `Not set (ID: ${sessionId})`;
    setDevBtn.classList.remove('active');
    setReviewerBtn.classList.remove('active');
  }
}

async function setTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }

  // Get current state
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};

  // Save role for this tab
  roles[tab.id] = role;

  // Save FULL URL pattern for this role (including session ID)
  // This ensures exact match when switching tabs
  // Keep the ENTIRE URL - do not remove anything
  const urlPattern = tab.url;
  urls[role] = urlPattern;

  await chrome.storage.local.set({
    tabRoles: roles,
    tabUrls: urls
  });

  await renderRoleStatus();
  return { success: true, tabId: tab.id, role, urlPattern };
}

// Expose to window for other scripts
window.renderRoleStatus = renderRoleStatus;
window.setTabRole = setTabRole;
