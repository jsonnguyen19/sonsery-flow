// ============================================================
// ROLE MANAGER — multi-agent Dev/Reviewer role subsystem
// ============================================================
// Loaded by background.js via importScripts. Owns the tab-role model:
//
//   - Role is bound to a tabId, stored in chrome.storage.local.tabRoles as
//     { role: "dev"|"reviewer", sessionUrl: "<url at set time>" }.
//   - When the tab navigates (e.g. user hits "New chat"), the URL differs
//     from sessionUrl -> auto-unset the role and clean up tabUrls[role].
//   - handleSwitchTab(target, message) jumps to the tab that holds the other
//     role and optionally injects + auto-sends a message there.
//
// This file is Pro-only: the Community split removes it entirely plus the
// importScripts line in background.js, plus the RUNCTX_SWITCH_TAB message
// branch that background.js keeps as a thin call site into handleSwitchTab.

// ---------- URL-change auto-unset ----------------------------------------
// Legacy entries (plain string "dev"/"reviewer") had no sessionUrl; treat
// them as untracked and leave them alone. New entries carry the URL captured
// at set time so we can detect a session change reliably.

function normalizeRoleEntry(entry) {
  if (!entry) return null;
  if (typeof entry === "string") return { role: entry, sessionUrl: null };
  return { role: entry.role || null, sessionUrl: entry.sessionUrl || null };
}

async function handleTabUrlChange(tabId, newUrl) {
  if (!tabId || !newUrl) return;
  const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  const entry = normalizeRoleEntry(roles[tabId]);
  if (!entry || !entry.role) return;

  // Legacy entries (no sessionUrl) cannot be compared - leave them alone.
  if (!entry.sessionUrl) return;

  // URL unchanged -> nothing to do
  if (entry.sessionUrl === newUrl) return;

  // Session changed -> unset role for this tab
  if (urls[entry.role] === entry.sessionUrl) {
    delete urls[entry.role];
  }
  delete roles[tabId];
  await chrome.storage.local.set({ tabRoles: roles, tabUrls: urls });
  console.log(`🔓 Auto-unset ${entry.role} role on tab ${tabId} (session changed)`);

  // Notify any open popup/side panel to re-render role status.
  // Wrap in try/catch AND await: Chrome MV3 sendMessage is Promise-based,
  // a rejected promise when no receiver exists won't be caught by sync try/catch alone.
  try {
    await chrome.runtime.sendMessage({ type: "RUNCTX_ROLE_CHANGED", tabId, role: null });
  } catch {
    // No listener - ignore
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, _tab) => {
  if (!changeInfo.url) return;
  handleTabUrlChange(tabId, changeInfo.url).catch((err) =>
    console.error("handleTabUrlChange failed:", err)
  );
});

// ---------- Tab-close cleanup --------------------------------------------
// handleTabUrlChange only fires on navigation (chrome.tabs.onUpdated), so
// without this the tabRoles[tabId] entry and the matching tabUrls[role]
// pointer would leak forever when the user closes a tab. Called by
// background.js's chrome.tabs.onRemoved listener (shared with the pinned-tab
// cleanup) via self.__RUNCTX_ROLE__.handleTabRemoved.
async function handleTabRemoved(tabId) {
  const state = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  const entry = normalizeRoleEntry(roles[tabId]);
  if (!entry || !entry.role) return;

  // Only clear tabUrls[role] when it still points at the closed tab's session
  // URL — otherwise another live tab may legitimately own that role.
  if (entry.sessionUrl && urls[entry.role] === entry.sessionUrl) {
    delete urls[entry.role];
  }
  delete roles[tabId];
  await chrome.storage.local.set({ tabRoles: roles, tabUrls: urls });
  console.log(`🔓 Cleared ${entry.role} role on tab ${tabId} (tab closed)`);
}

// ---------- Switch-tab (multi-agent hand-off) ----------------------------
// Jump to the tab that holds the OTHER role, pin it as the automation target,
// and optionally inject + auto-send a message into its composer.

async function handleSwitchTab(target, message) {
  // Get all tabs
  const tabs = await chrome.tabs.query({});

  // Get tab URLs from storage
  const state = await chrome.storage.local.get(["tabUrls"]);
  const urls = state.tabUrls || {};

  // Get URL pattern for target role
  const targetUrlPattern = urls[target];
  if (!targetUrlPattern) {
    return {
      ok: false,
      error: `No URL pattern found for role: ${target}. Please set up the tab role first.`,
    };
  }

  // Find tab with matching URL pattern
  let targetTab = null;
  for (const tab of tabs) {
    if (tab.url && tab.url.includes(targetUrlPattern)) {
      targetTab = tab;
      break;
    }
  }

  if (!targetTab) {
    return {
      ok: false,
      error: `No tab found matching URL: ${targetUrlPattern}. Please open the ${target} tab.`,
    };
  }

  const targetTabId = targetTab.id;

  // Switch to the tab
  await chrome.tabs.update(targetTabId, { active: true });

  // Save pinned tab id (extension's own pin, not Chrome's native pin)
  // Note: We don't use chrome.tabs.update({ pinned: true/false }) because:
  // - Chrome's native pin shrinks the tab, user doesn't want that
  // - Extension's pin is just a marker in storage for automation targeting
  await chrome.storage.local.set({ pinnedTabId: targetTabId });

  // Refresh the target tab's URL *right before persisting*.
  // Rationale: between chrome.tabs.query() at the top and this point we have
  // awaited chrome.tabs.update() and chrome.storage.local.set(). If the tab
  // navigated in the meantime (e.g. user hit "New chat"), onUpdated ->
  // handleTabUrlChange may have already auto-unset the role. Persisting the
  // stale snapshot would resurrect a role for a session that no longer exists.
  let currentTab = null;
  try {
    currentTab = await chrome.tabs.get(targetTabId);
  } catch {
    // Tab closed between switch and persist -> abort silently, role stays unset.
    return {
      ok: false,
      error: `Target tab ${targetTabId} no longer exists.`,
    };
  }
  const currentUrl = currentTab?.url || "";
  if (!currentUrl || !currentUrl.includes(targetUrlPattern)) {
    // URL no longer matches the role's pattern (navigated away / new chat).
    // Do not reassign role — leave whatever state auto-unset produced.
    return {
      ok: false,
      error: `Target tab URL changed (${currentUrl}); role not re-assigned.`,
    };
  }

  // Update tabRoles with new tabId for consistency.
  // IMPORTANT: entries may be legacy strings or new {role, sessionUrl} objects.
  // We must normalize before comparing, and when re-assigning we must keep
  // the object shape with the sessionUrl captured at switch time, otherwise
  // auto-unset on URL change would break for this tab.
  const roleState = await chrome.storage.local.get(["tabRoles", "tabUrls"]);
  const roles = roleState.tabRoles || {};
  const urls2 = roleState.tabUrls || {};

  // Final race-hardening: re-check the tab URL immediately before persisting.
  // chrome.storage.local is non-transactional; between the earlier
  // chrome.tabs.get() and this write the tab could navigate, letting
  // handleTabUrlChange auto-unset the role just before we resurrect it.
  // A second tabs.get() narrows the window to a practical minimum.
  // (A theoretical check-to-write race remains; acceptable for this project.)
  let finalTab = null;
  try {
    finalTab = await chrome.tabs.get(targetTabId);
  } catch {
    return {
      ok: false,
      error: `Target tab ${targetTabId} no longer exists (pre-persist check).`,
    };
  }
  const finalUrl = finalTab?.url || "";
  if (!finalUrl || finalUrl !== currentUrl || !finalUrl.includes(targetUrlPattern)) {
    return {
      ok: false,
      error: `Target tab URL changed (${finalUrl}); role not re-assigned.`,
    };
  }

  // Remove old entries for this role (any format)
  for (const [tabId, rawEntry] of Object.entries(roles)) {
    const e = normalizeRoleEntry(rawEntry);
    if (e && e.role === target) {
      delete roles[tabId];
    }
  }
  // Re-assign with object shape + sessionUrl matching the freshly validated URL
  roles[targetTabId] = { role: target, sessionUrl: finalUrl };
  // Keep tabUrls[target] in sync with the session URL of the tab we just switched to
  urls2[target] = finalUrl;
  await chrome.storage.local.set({ tabRoles: roles, tabUrls: urls2 });

  console.log(`Switched to ${target} tab:`, targetTabId);

  // If there's a message, inject it into the chat
  if (message) {
    try {
      // Delay AFTER the tab is active + storage is set, BEFORE injecting the
      // message. Rationale:
      //   - chrome.tabs.update({active:true}) only brings the tab forward, it
      //     does NOT wait for that tab's DOM to finish rendering the composer.
      //   - Right after focus, the site (DeepSeek/ChatGPT/...) may still be
      //     re-rendering and the composer may not be ready -> DomTransport.inject
      //     fails silently -> the message is never sent -> the switch is silent.
      //   - This delay scales with speedMode; veryFast (factor 0) -> 0 ->
      //     legacy fast behavior (backward compatible).
      const postSwitchInjectDelayMs = await self.getSpeedScaledMs(800);
      if (postSwitchInjectDelayMs > 0) {
        await new Promise((r) => setTimeout(r, postSwitchInjectDelayMs));
      }

      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: (msg) => {
          // Prefer DomTransport -> goes through AdapterRegistry.getChatInput()
          // + native setter + beforeinput/input/change/keyup.
          // Required for React controlled composers (Qwen, ChatGPT, Claude...).
          const transport = window.__RUNCTX__?.DomTransport;
          if (transport?.inject) {
            const ok = transport.inject(msg);
            if (ok) return true;
          }

          // Fallback: generic selectors (old behavior preserved).
          const selectors = [
            'div[contenteditable="true"]',
            "textarea",
            '[contenteditable="true"]',
            "#prompt-textarea",
            '[data-testid="prompt-textarea"]',
          ];

          let target = null;
          for (const selector of selectors) {
            target = document.querySelector(selector);
            if (target) break;
          }

          if (!target) {
            console.warn("No chat input found for message injection");
            return false;
          }

          target.focus();

          if (target.tagName === "TEXTAREA") {
            target.value = msg;
            target.dispatchEvent(new Event("input", { bubbles: true }));
          } else {
            target.textContent = msg;
            target.dispatchEvent(
              new InputEvent("input", {
                bubbles: true,
                inputType: "insertText",
                data: msg,
              })
            );
          }

          return true;
        },
        args: [
          `Đây là tin nhắn từ ${target === "dev" ? "Reviewer" : "Dev"} chuyển sang cho bạn, bạn đọc rồi xử lý theo vai trò của mình nhé.\n\n${message}`,
        ],
      });

      // Auto-send after message injection
      // Scale the delay with the speed setting (normal = 500ms).
      const switchSendDelayMs = await self.getSpeedScaledMs(500);
      setTimeout(async () => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            func: async () => {
              const sent = await window.__RUNCTX__?.AdapterRegistry?.clickSendButtonWhenReady?.();
              console.log("Auto-send after switch:", sent);
              return sent;
            },
          });
        } catch (e) {
          console.warn("Auto-send after switch failed:", e);
        }
      }, switchSendDelayMs);
    } catch (e) {
      console.warn("Message injection failed:", e);
    }
  }

  return { ok: true, tabId: targetTabId };
}

// Expose the switch handler + tab-removed cleanup so background.js can
// delegate to them without re-declaring the role logic.
self.__RUNCTX_ROLE__ = { handleSwitchTab, normalizeRoleEntry, handleTabRemoved };
