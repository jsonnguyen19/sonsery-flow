// ============================================================
// ROLE MANAGER — multi-agent Dev/Reviewer role subsystem (Pro-only)
// ============================================================
// Loaded by background.js via importScripts. This file is the ONLY writer of
// chrome.storage.local.tabRoles:
//   { [tabId]: { role: 'dev'|'reviewer', pairId: number|null, sessionUrl } }
// A switch only ever goes to the tab sharing the sender's pairId.
// The Community split removes this file.

const FRESH_CHAT_PATH = /^\/(app|new|chat|c\/new-chat|prompts\/new_chat)?\/?$/;

function normalizeRoleEntry(entry) {
  if (!entry) return null;
  if (typeof entry === "string") return { role: entry, pairId: null, sessionUrl: null };
  return {
    role: entry.role || null,
    pairId: entry.pairId || null,
    sessionUrl: entry.sessionUrl || null,
  };
}

// ---------- Serialized storage writes ------------------------------------
let writeChain = Promise.resolve();

function mutateRoles(mutate) {
  const run = writeChain.then(async () => {
    const state = await chrome.storage.local.get(["tabRoles"]);
    const roles = {};
    for (const [id, raw] of Object.entries(state.tabRoles || {})) {
      roles[id] = normalizeRoleEntry(raw);
    }
    // Sort keys before comparing so a delete+re-add of the same key (same
    // content, different insertion order) does not trigger a redundant write
    // and a spurious RUNCTX_ROLE_CHANGED broadcast (which would re-render
    // the popup).
    const snapshot = (obj) =>
      JSON.stringify(
        Object.keys(obj)
          .sort()
          .map((k) => [k, obj[k]])
      );
    const before = snapshot(roles);
    const result = await mutate(roles);
    if (snapshot(roles) !== before) {
      await chrome.storage.local.set({ tabRoles: roles });
      try {
        await chrome.runtime.sendMessage({ type: "RUNCTX_ROLE_CHANGED" });
      } catch {
        // No popup open
      }
    }
    return result;
  });
  writeChain = run.catch(() => {});
  return run;
}

// ---------- Pairing ------------------------------------------------------
function removeEntry(roles, tabId) {
  const entry = roles[tabId];
  if (!entry) return;
  delete roles[tabId];
  if (!entry.pairId) return;
  for (const other of Object.values(roles)) {
    if (other.pairId === entry.pairId) other.pairId = null;
  }
}

function loneCandidates(roles, role) {
  return Object.keys(roles)
    .filter((id) => roles[id].role !== role && !roles[id].pairId)
    .map(Number);
}

function nextPairId(roles) {
  const used = new Set(Object.values(roles).map((e) => e.pairId));
  let id = 1;
  while (used.has(id)) id += 1;
  return id;
}

function link(roles, tabId, partnerId) {
  const pairId = nextPairId(roles);
  roles[tabId].pairId = pairId;
  roles[partnerId].pairId = pairId;
  return pairId;
}

async function setRole(tabId, role) {
  if (role !== "dev" && role !== "reviewer") return { ok: false, error: "Invalid role" };
  const tab = await chrome.tabs.get(tabId);
  return mutateRoles(async (roles) => {
    // Drop entries left behind by tabs that no longer exist.
    for (const id of Object.keys(roles)) {
      const alive = await chrome.tabs.get(Number(id)).catch(() => null);
      if (!alive) removeEntry(roles, id);
    }
    removeEntry(roles, tabId);
    roles[tabId] = { role, pairId: null, sessionUrl: tab.url || null };
    const candidates = loneCandidates(roles, role);
    // Auto-pair only when there is no ambiguity.
    const pairId = candidates.length === 1 ? link(roles, tabId, candidates[0]) : null;
    return { ok: true, pairId, candidates: pairId ? [] : candidates };
  });
}

function unsetRole(tabId) {
  return mutateRoles((roles) => {
    removeEntry(roles, tabId);
    return { ok: true };
  });
}

function pairTabs(tabId, partnerId) {
  return mutateRoles((roles) => {
    const a = roles[tabId];
    const b = roles[partnerId];
    if (!a || !b || a.role === b.role || a.pairId || b.pairId) {
      return { ok: false, error: "These tabs cannot be paired" };
    }
    return { ok: true, pairId: link(roles, tabId, partnerId) };
  });
}

// ---------- Tab lifecycle ------------------------------------------------
function isFirstMessageNavigation(oldUrl, newUrl) {
  try {
    const from = new URL(oldUrl);
    const to = new URL(newUrl);
    return (
      from.origin === to.origin &&
      FRESH_CHAT_PATH.test(from.pathname) &&
      !FRESH_CHAT_PATH.test(to.pathname)
    );
  } catch {
    return false;
  }
}

function handleTabUrlChange(tabId, newUrl) {
  return mutateRoles((roles) => {
    const entry = roles[tabId];
    if (!entry?.sessionUrl || entry.sessionUrl === newUrl) return;
    // A fresh chat gets its conversation URL after the first message.
    if (isFirstMessageNavigation(entry.sessionUrl, newUrl)) entry.sessionUrl = newUrl;
    else removeEntry(roles, tabId);
  });
}

function handleTabRemoved(tabId) {
  return mutateRoles((roles) => removeEntry(roles, tabId));
}

async function handleTabReplaced(addedTabId, removedTabId) {
  await mutateRoles((roles) => {
    if (!roles[removedTabId]) return;
    if (roles[addedTabId]) {
      // Edge case: the replacement tab id already has a role entry. Overwriting
      // silently would drop that role; log so it is visible if it ever happens.
      console.warn(
        `handleTabReplaced: addedTabId=${addedTabId} already has a role entry; overwriting with ${removedTabId}`
      );
    }
    roles[addedTabId] = roles[removedTabId];
    delete roles[removedTabId];
  });
  const state = await chrome.storage.local.get(["pinnedTabId"]);
  if (state.pinnedTabId === removedTabId) {
    await chrome.storage.local.set({ pinnedTabId: addedTabId });
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  handleTabUrlChange(tabId, changeInfo.url).catch((err) =>
    console.error("handleTabUrlChange failed:", err)
  );
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  handleTabReplaced(addedTabId, removedTabId).catch((err) =>
    console.error("handleTabReplaced failed:", err)
  );
});

// Tab ids are not stable across browser restarts.
// `tabUrls` is a legacy key from the pre-pairId role model. No code writes it
// anymore (grep confirms), but we still remove it on startup so users who
// upgraded from the old model get the dead key cleaned out once.
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.remove(["tabRoles", "tabUrls"]);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  let job = null;
  if (message?.type === "RUNCTX_SET_ROLE") job = setRole(message.tabId, message.role);
  if (message?.type === "RUNCTX_UNSET_ROLE") job = unsetRole(message.tabId);
  if (message?.type === "RUNCTX_PAIR_TABS") job = pairTabs(message.tabId, message.partnerId);
  if (!job) return false;
  job.then(sendResponse).catch((err) => sendResponse({ ok: false, error: err.message }));
  return true;
});

// ---------- Switch-tab (multi-agent hand-off) ----------------------------
function injectIntoComposer(msg) {
  const transport = window.__RUNCTX__?.DomTransport;
  if (transport?.inject && transport.inject(msg)) return true;

  const selectors = [
    'div[contenteditable="true"]',
    "textarea",
    '[contenteditable="true"]',
    "#prompt-textarea",
    '[data-testid="prompt-textarea"]',
  ];
  let input = null;
  for (const selector of selectors) {
    input = document.querySelector(selector);
    if (input) break;
  }
  if (!input) return false;

  input.focus();
  if (input.tagName === "TEXTAREA") {
    input.value = msg;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    input.textContent = msg;
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: msg })
    );
  }
  return true;
}

async function pause(baseMs) {
  const ms = await self.getSpeedScaledMs(baseMs);
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
}

async function deliverMessage(tabId, text) {
  await pause(800);
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId },
    func: injectIntoComposer,
    args: [text],
  });
  if (!injected?.result) return { ok: false, error: "Could not insert the message" };

  await chrome.storage.local.set({ pinnedTabId: tabId });
  await pause(500);
  const [sent] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async () => window.__RUNCTX__?.AdapterRegistry?.clickSendButtonWhenReady?.(),
  });
  if (sent?.result === false) {
    return { ok: false, error: "Message inserted but not sent, press Send in that tab" };
  }
  return { ok: true };
}

async function handleSwitchTab(target, message, sourceTabId) {
  const partnerId = await mutateRoles((roles) => {
    const source = roles[sourceTabId];
    if (!source?.pairId || source.role === target) return null;
    const found = Object.keys(roles).find(
      (id) => roles[id].pairId === source.pairId && roles[id].role === target
    );
    return found ? Number(found) : null;
  });
  if (!partnerId) {
    return { ok: false, error: `This tab has no paired ${target} tab. Set the role again.` };
  }

  let tab;
  try {
    tab = await chrome.tabs.update(partnerId, { active: true });
  } catch {
    await handleTabRemoved(partnerId);
    return { ok: false, error: `The paired ${target} tab was closed` };
  }
  await chrome.windows?.update(tab.windowId, { focused: true });

  if (!message) {
    await chrome.storage.local.set({ pinnedTabId: partnerId });
    return { ok: true, tabId: partnerId };
  }

  const from = target === "dev" ? "Reviewer" : "Dev";
  const text = `Đây là tin nhắn từ ${from} chuyển sang cho bạn, bạn đọc rồi xử lý theo vai trò của mình nhé.\n\n${message}`;
  const delivered = await deliverMessage(partnerId, text);
  return { ...delivered, tabId: partnerId };
}

self.__RUNCTX_ROLE__ = {
  handleSwitchTab,
  normalizeRoleEntry,
  handleTabRemoved,
  handleTabUrlChange,
  setRole,
  unsetRole,
  pairTabs,
};
