// ============================================================
// FEATURE FLAGS
// ============================================================
// Chat tab is currently unplugged. Code/UI kept intact so it can be
// re-enabled by flipping window.__RUNCTX_FLAGS__.chatTab back to true.
// This is a dev-only flag — it is independent from the Community/Pro
// split, which is handled at build time by scripts/split-community.sh.
const CHAT_TAB_ENABLED = window.__RUNCTX_FLAGS__?.chatTab === true;

// ============================================================
// TABS + RENDER
// ============================================================

let _tabsOverflowSetup = false;

// Apply dev feature flags to the tab bar. Currently only the chatTab flag
// exists: when it is off, the Chat tab button and its content are removed
// from the DOM. All other tabs are always shown — the Pro repo ships every
// feature, and the Community split is produced at build time by
// scripts/split-community.sh, not by any runtime plan gate.
function _applyChatFeatureFlag() {
  if (CHAT_TAB_ENABLED) return;

  document.querySelectorAll('.tab-btn[data-tab="chat"]').forEach((btn) => btn.remove());
  document.querySelectorAll(".tab-content").forEach((el) => {
    if (el.id === "tab-chat") el.remove();
  });
}

// Build the ⋯ overflow menu from tabs flagged with data-overflow="true",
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

  // Tabs are flagged directly in the DOM (data-overflow="true") so the
  // decision no longer depends on window width. Add the marker to any new
  // tab that should live inside the ⋯ menu instead of the bar.
  const getHiddenTabs = () =>
    Array.from(document.querySelectorAll(".tabs > .tab-btn[data-tab][data-overflow='true']"));

  // Overflow is always on when at least one tab is flagged; the CSS class
  // still drives visibility so the layout stays declarative.
  const updateCollapsed = () => {
    const hasOverflow = getHiddenTabs().length > 0;
    bar.classList.toggle("tabs--collapsed", hasOverflow);
    if (!hasOverflow) {
      closeMenu();
    } else if (!menu.hidden) {
      // Keep an open menu anchored to the ⋯ button across resizes.
      positionMenu();
    }
  };

  // Reflect whether one of the hidden tabs is currently active by tinting the
  // ⋯ button. Without this, an active tab inside the menu is invisible to the
  // user whenever the menu is closed.
  const syncOverflowIndicator = () => {
    const hasActiveHidden = getHiddenTabs().some((src) => src.classList.contains("active"));
    overflowBtn.classList.toggle("has-active", hasActiveHidden);
  };

  const renderMenu = () => {
    menu.innerHTML = "";
    getHiddenTabs().forEach((src) => {
      const item = document.createElement("button");
      item.className = "tab-btn";
      item.dataset.tab = src.dataset.tab;
      // Icon-only tabs have no textContent; fall back to aria-label/title so
      // the overflow menu still shows a readable label next to the icon.
      const label =
        src.getAttribute("aria-label") || src.getAttribute("title") || src.textContent.trim();
      // Clone the source icon (if any) so the menu item matches the bar tab.
      const icon = src.querySelector("svg.tab-icon");
      if (icon) {
        const iconClone = icon.cloneNode(true);
        iconClone.classList.remove("tab-icon");
        iconClone.classList.add("tab-icon-menu");
        item.appendChild(iconClone);
      }
      const labelEl = document.createElement("span");
      labelEl.className = "tab-label";
      labelEl.textContent = label;
      item.appendChild(labelEl);
      if (src.classList.contains("active")) item.classList.add("active");
      item.addEventListener("click", () => {
        src.click();
        closeMenu();
        // Re-render so the menu reflects the new active tab (the source button
        // is hidden from the bar, so it can't show feedback itself).
        renderMenu();
      });
      menu.appendChild(item);
    });
    syncOverflowIndicator();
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

  // Keep the ⋯ button indicator in sync whenever the active tab changes —
  // including changes triggered from the bar (e.g. user clicks Flow) so the
  // indicator disappears when no overflow tab is active anymore.
  const activeObserver = new MutationObserver(syncOverflowIndicator);
  getHiddenTabs().forEach((src) => {
    activeObserver.observe(src, { attributes: true, attributeFilter: ["class"] });
  });

  // Overflow state is purely data-driven now; run once and keep the menu
  // anchored if the popup is resized while it's open.
  updateCollapsed();
  syncOverflowIndicator();
  window.addEventListener("resize", () => {
    if (!menu.hidden) positionMenu();
  });
}

function setupTabs() {
  _applyChatFeatureFlag();
  _setupTabsOverflow();

  // Only real tab buttons (with data-tab); excludes the ⋯ overflow button.
  const tabBtns = document.querySelectorAll(".tab-btn[data-tab]");
  // Every tab is looked up unconditionally — the chatTab flag already
  // removed the Chat nodes above when it was off.
  const tabContents = {
    flow: document.getElementById("tab-flow"),
    stats: document.getElementById("tab-stats"),
    history: document.getElementById("tab-history"),
    settings: document.getElementById("tab-settings"),
    project: document.getElementById("tab-project"),
    terminal: document.getElementById("tab-terminal"),
    skills: document.getElementById("tab-skills"),
    chat: document.getElementById("tab-chat"),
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

      // Load history when switching to history tab
      if (tabName === "history") {
        window.__RUNCTX_POPUP__?.loadHistory?.();
      }

      // Render skills when switching to skills tab
      if (tabName === "skills") {
        await window.__RUNCTX_POPUP__?.renderSkills?.();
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
  const label = isPinned ? "Unpin this tab" : "Pin this tab";
  // Preserve the icon node; only update the text label + a11y strings.
  const labelEl = pinTabBtn.querySelector(".pin-tab-label");
  if (labelEl) {
    labelEl.textContent = label;
  } else {
    // Fallback if markup is ever changed to a plain text button.
    pinTabBtn.textContent = label;
  }
  pinTabBtn.title = label;
  pinTabBtn.setAttribute("aria-label", label);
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
