// ============================================================
// TABS + RENDER
// ============================================================

function setupTabs() {
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabContents = {
    flow: document.getElementById("tab-flow"),
    project: document.getElementById("tab-project"),
    terminal: document.getElementById("tab-terminal"),
    chat: document.getElementById("tab-chat"),
    skills: document.getElementById("tab-skills"),
    stats: document.getElementById("tab-stats"),
    settings: document.getElementById("tab-settings"),
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      // Update active tab button
      tabBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      // Update content
      const tabName = btn.dataset.tab;
      Object.entries(tabContents).forEach(([name, el]) => {
        if (el) {
          el.classList.toggle("active", name === tabName);
        }
      });

      // Refresh data when switching to stats/history
      if (tabName === "stats") {
        await renderTokenStats();
      }

      // Render skills when switching to skills tab
      if (tabName === "skills") {
        await renderSkills();
      }

      // Auto-load project status when opening project tab
      if (tabName === "project") {
        window.__RUNCTX_POPUP__?.onProjectTabActivated?.();
      }

      // Terminal: polling LUON chay nen. Chi doi che do render khi vao/roi tab.
      // Vao tab terminal -> flush pending + poll ngay (hien logs moi ngay).
      // Roi tab -> gom lines vao pending (khong dung DOM) de tranh flood.
      window.__RUNCTX_POPUP__?.setTerminalTabActive?.(tabName === "terminal");

      // Chat: polling LUON chay nen. Chi doi che do render khi vao/roi tab.
      window.__RUNCTX_POPUP__?.setChatTabActive?.(tabName === "chat");
    });
  });
}

async function renderPinBtn() {
  const tab = await getActiveTab();
  const state = await chrome.storage.local.get(["pinnedTabId"]);
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;
  const pinTabBtn = document.getElementById("pinTabBtn");
  pinTabBtn.textContent = isPinned ? "Unpin this tab" : "Pin this tab";
  pinTabBtn.classList.toggle("pinned", isPinned);
  pinTabBtn.style.background = "";
  pinTabBtn.style.borderColor = "";
  pinTabBtn.style.color = "";
}

function updateManualControls() {
  const manualControls = document.getElementById("manualControls");
  // Quick Actions luôn hiển thị, kể cả khi automation ON
  manualControls.style.display = "block";
}

function renderBadge() {
  const automationInput = document.getElementById("automation");
  const badgeEl = document.getElementById("badge");
  const isOn = automationInput.checked;
  badgeEl.textContent = isOn ? "ON" : "OFF";
  badgeEl.className = isOn ? "badge on" : "badge off";
  badgeEl.style.background = "";
  badgeEl.style.color = "";
  // Keep manual controls visibility in sync with badge state
  updateManualControls();
}

async function render() {
  const state = await chrome.storage.local.get([
    "enabled",
    "payloadCount",
    "resultCount",
    "lastPayloadAt",
    "lastResultAt",
    "pinnedTabId",
    "tabRoles",
  ]);

  const automationInput = document.getElementById("automation");
  automationInput.checked = Boolean(state.enabled);

  renderBadge();
  renderPinBtn();
  renderRoleStatus();

  // Load settings into UI
  await loadSettingsToUI();

  // Render token stats if stats tab is active
  const activeTab = document.querySelector(".tab-btn.active");
  if (activeTab) {
    const tabName = activeTab.dataset.tab;
    if (tabName === "stats") {
      await renderTokenStats();
    }
  }
}

// ============================================================
// ROLE CHANGE NOTIFICATION
// ============================================================
// background.js broadcasts RUNCTX_ROLE_CHANGED when it auto-unsets
// a role (e.g. user clicked "New chat" -> session URL changed).
// Re-render role status so the UI reflects reality.
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "RUNCTX_ROLE_CHANGED") {
      renderRoleStatus();
    }
  });
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.setupTabs = setupTabs;
window.__RUNCTX_POPUP__.renderPinBtn = renderPinBtn;
window.__RUNCTX_POPUP__.updateManualControls = updateManualControls;
window.__RUNCTX_POPUP__.renderBadge = renderBadge;
window.__RUNCTX_POPUP__.render = render;
