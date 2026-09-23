// ============================================================
// FEATURE FLAGS
// ============================================================
// Chat tab is currently unplugged. Code/UI kept intact so it can be
// re-enabled by flipping window.__RUNCTX_FLAGS__.chatTab back to true.
const CHAT_TAB_ENABLED = window.__RUNCTX_FLAGS__?.chatTab === true;

// Tabs that stay visible when the popup is narrow (<300px).
const PRIMARY_TABS = ["flow", "project", "terminal"];

// ============================================================
// TABS + RENDER
// ============================================================

let _tabsOverflowSetup = false;

function _applyChatFeatureFlag() {
  if (CHAT_TAB_ENABLED) return;
  const btn = document.querySelector('.tab-btn[data-tab="chat"]');
  const content = document.getElementById("tab-chat");
  if (btn) btn.remove();
  if (content) content.remove();
}

// Build the ⋯ overflow menu with tabs hidden by the narrow-width media query,
// and keep the menu's active state in sync with the visible tab bar.
function _setupTabsOverflow() {
  if (_tabsOverflowSetup) return;
  const overflow = document.getElementById("tabsOverflow");
  const overflowBtn = document.getElementById("tabsOverflowBtn");
  const menu = document.getElementById("tabsOverflowMenu");
  const bar = overflow?.closest(".tabs");
  if (!overflow || !overflowBtn || !menu || !bar) return;
  _tabsOverflowSetup = true;

  const closeMenu = () => {
    menu.hidden = true;
    overflowBtn.setAttribute("aria-expanded", "false");
  };

  const getHiddenTabs = () =>
    Array.from(document.querySelectorAll(".tabs > .tab-btn[data-tab]")).filter(
      (b) => !PRIMARY_TABS.includes(b.dataset.tab)
    );

  // Fixed breakpoint: when the popup is narrower than this, collapse the
  // non-primary tabs into the ⋯ menu. Keep this number in sync with the
  // `--bp-narrow` token in base.css so the whole popup shares one threshold.
  const COLLAPSE_WIDTH = 450;

  // Collapse the tab bar once the viewport is narrower than the breakpoint.
  const updateCollapsed = () => {
    const overflows = window.innerWidth < COLLAPSE_WIDTH;
    bar.classList.toggle("tabs--collapsed", overflows);
    if (!overflows) {
      closeMenu();
    } else if (!menu.hidden) {
      // Keep an open menu anchored to the ⋯ button across resizes.
      positionMenu();
    }
  };

  const renderMenu = () => {
    menu.innerHTML = "";
    getHiddenTabs().forEach((src) => {
      const item = document.createElement("button");
      item.className = "tab-btn";
      item.dataset.tab = src.dataset.tab;
      item.textContent = src.textContent;
      if (src.classList.contains("active")) item.classList.add("active");
      item.addEventListener("click", () => {
        src.click();
        closeMenu();
        // Re-render so the menu reflects the new active tab (the source button
        // is hidden in narrow layout, so it can't show feedback itself).
        renderMenu();
      });
      menu.appendChild(item);
    });
  };

  // Menu is position:fixed to escape the card's overflow clipping; place it
  // just below the ⋯ button, right-aligned.
  const positionMenu = () => {
    const r = overflowBtn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.right = `${window.innerWidth - r.right}px`;
  };

  overflowBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = menu.hidden;
    if (willOpen) {
      renderMenu();
      menu.hidden = false;
      positionMenu();
      overflowBtn.setAttribute("aria-expanded", "true");
    } else {
      closeMenu();
    }
  });

  document.addEventListener("click", (e) => {
    if (!overflow.contains(e.target)) closeMenu();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });

  // Re-evaluate on any width change (popup resize / zoom).
  updateCollapsed();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(updateCollapsed);
    ro.observe(bar);
  } else {
    window.addEventListener("resize", updateCollapsed);
  }
}

function setupTabs() {
  _applyChatFeatureFlag();
  _setupTabsOverflow();

  // Only real tab buttons (with data-tab); excludes the ⋯ overflow button.
  const tabBtns = document.querySelectorAll(".tab-btn[data-tab]");
  const tabContents = {
    flow: document.getElementById("tab-flow"),
    project: document.getElementById("tab-project"),
    terminal: document.getElementById("tab-terminal"),
    skills: document.getElementById("tab-skills"),
    stats: document.getElementById("tab-stats"),
    history: document.getElementById("tab-history"),
    settings: document.getElementById("tab-settings"),
  };
  if (CHAT_TAB_ENABLED) {
    tabContents.chat = document.getElementById("tab-chat");
  }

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

      // Load history when switching to history tab
      if (tabName === "history") {
        window.__RUNCTX_POPUP__?.loadHistory?.();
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
      if (CHAT_TAB_ENABLED) {
        window.__RUNCTX_POPUP__?.setChatTabActive?.(tabName === "chat");
      }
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

  // NOTE: loadSettingsToUI() da duoc goi 1 lan khi popup mo (popup.js).
  // KHONG goi lai o day: render() chay moi giay qua setInterval, se
  // gay RPC get_global_access lien tuc + ghi de checkbox khi user dang
  // tuong tac (race voi debounce setGlobalAccess).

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
