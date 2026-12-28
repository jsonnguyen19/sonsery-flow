// ============================================================
// ROLE MANAGER — multi-agent role subsystem (Pro-only)
// ============================================================
// Loaded by background.js via importScripts (after role-registry.js). This
// file is the ONLY writer of chrome.storage.local.tabRoles:
//   { [tabId]: { role, teamId, seat, sessionUrl } }
// Every tab that has a role belongs to a team. A switch only ever goes to a
// tab in the sender's team, addressed by role or role#seat. The Community
// split removes this file.

const FRESH_CHAT_PATH = /^\/(app|new|chat|c\/new-chat|prompts\/new_chat)?\/?$/;

function rolesApi() {
  return globalThis.__RUNCTX_ROLES__ || self.__RUNCTX_ROLES__ || null;
}

function normalizeRoleEntry(entry) {
  const api = rolesApi();
  if (api?.normalizeRoleEntry) return api.normalizeRoleEntry(entry);
  if (!entry) return null;
  if (typeof entry === "string") return { role: entry, teamId: null, seat: null, sessionUrl: null };
  return {
    role: entry.role || null,
    teamId: entry.teamId ?? entry.pairId ?? null,
    seat: entry.seat ?? null,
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

// ---------- Team helpers ------------------------------------------------
function teamIds(roles) {
  const ids = new Set();
  for (const entry of Object.values(roles)) {
    if (entry?.teamId != null) ids.add(entry.teamId);
  }
  return [...ids].sort((a, b) => a - b);
}

function teamMembers(roles, teamId) {
  return Object.keys(roles)
    .filter((id) => roles[id]?.teamId === teamId)
    .map((id) => ({ tabId: Number(id), ...roles[id] }));
}

function nextTeamId(roles) {
  const used = new Set(teamIds(roles));
  let id = 1;
  while (used.has(id)) id += 1;
  return id;
}

function seatsTaken(roles, teamId, role) {
  const taken = new Set();
  for (const entry of Object.values(roles)) {
    if (entry?.teamId === teamId && entry?.role === role && entry.seat != null) {
      taken.add(entry.seat);
    }
  }
  return taken;
}

// Smallest positive seat for (teamId, role) that is not currently taken.
// Seats are never renumbered when another tab leaves.
function nextSeat(roles, teamId, role) {
  const taken = seatsTaken(roles, teamId, role);
  let seat = 1;
  while (taken.has(seat)) seat += 1;
  return seat;
}

// A team is missing a role when no current member holds it.
function teamsMissingRole(roles, role) {
  const all = teamIds(roles);
  const have = new Set(
    Object.values(roles)
      .filter((e) => e?.role === role && e?.teamId != null)
      .map((e) => e.teamId)
  );
  return all.filter((id) => !have.has(id));
}

// ---------- Entry removal ------------------------------------------------
function removeEntry(roles, tabId) {
  if (!roles[tabId]) return;
  delete roles[tabId];
}

// ---------- Role assignment ----------------------------------------------
async function setRole(tabId, role) {
  const api = rolesApi();
  const def = api?.getRole?.(role);
  if (!def) return { ok: false, error: "Invalid role" };
  const tab = await chrome.tabs.get(tabId);
  return mutateRoles(async (roles) => {
    // Drop entries left behind by tabs that no longer exist.
    for (const id of Object.keys(roles)) {
      const alive = await chrome.tabs.get(Number(id)).catch(() => null);
      if (!alive) removeEntry(roles, id);
    }
    removeEntry(roles, tabId);

    // Join the single team that still needs this role; otherwise create one.
    const missing = teamsMissingRole(roles, def.id);
    const teamId = missing.length === 1 ? missing[0] : nextTeamId(roles);
    const seat = nextSeat(roles, teamId, def.id);
    roles[tabId] = { role: def.id, teamId, seat, sessionUrl: tab.url || null };
    return { ok: true, teamId, seat };
  });
}

function unsetRole(tabId) {
  return mutateRoles((roles) => {
    removeEntry(roles, tabId);
    return { ok: true };
  });
}

// Move a tab to another team (or to a brand new team) and re-seat it.
function moveToTeam(tabId, target) {
  return mutateRoles((roles) => {
    const entry = roles[tabId];
    if (!entry) return { ok: false, error: "This tab has no role" };
    let teamId;
    if (target === "new") {
      teamId = nextTeamId(roles);
    } else {
      teamId = Number(target);
      if (!Number.isInteger(teamId) || !teamIds(roles).includes(teamId)) {
        return { ok: false, error: "Unknown team" };
      }
    }
    if (entry.teamId === teamId) {
      return { ok: true, teamId, seat: entry.seat };
    }
    entry.teamId = teamId;
    entry.seat = nextSeat(roles, teamId, entry.role);
    return { ok: true, teamId, seat: entry.seat };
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
// `tabUrls` is a legacy key from the pre-team role model. No code writes it
// anymore, but we still remove it on startup so users who upgraded from the
// old model get the dead key cleaned out once.
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.remove(["tabRoles", "tabUrls"]);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  let job = null;
  if (message?.type === "RUNCTX_SET_ROLE") job = setRole(message.tabId, message.role);
  if (message?.type === "RUNCTX_UNSET_ROLE") job = unsetRole(message.tabId);
  if (message?.type === "RUNCTX_MOVE_TO_TEAM") job = moveToTeam(message.tabId, message.team);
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

function formatTeamList(roles, teamId) {
  const api = rolesApi();
  return teamMembers(roles, teamId)
    .map((m) => api.formatAddress(m.role, m.seat))
    .join(", ");
}

async function handleSwitchTab(target, message, sourceTabId) {
  const resolved = await mutateRoles((roles) => {
    const source = roles[sourceTabId];
    if (!source?.teamId) return { error: "This tab has no role. Set the role again." };

    const api = rolesApi();
    const parsed = api?.parseAddress?.(target);
    if (!parsed) return { error: `Unknown role: ${target}` };

    const members = teamMembers(roles, source.teamId).filter(
      (m) => m.tabId !== Number(sourceTabId)
    );
    const sameRole = members.filter((m) => m.role === parsed.role);
    if (sameRole.length === 0) {
      return { error: `No ${parsed.role} tab in this team. Set the role again.` };
    }

    let match;
    if (parsed.seat != null) {
      match = sameRole.find((m) => m.seat === parsed.seat);
      if (!match) return { error: `No ${target} tab in this team.` };
    } else if (sameRole.length === 1) {
      match = sameRole[0];
    } else {
      const addresses = sameRole.map((m) => api.formatAddress(m.role, m.seat)).join(", ");
      return { error: `Multiple ${parsed.role} tabs in this team: ${addresses}. Use role#n.` };
    }

    return {
      partnerId: match.tabId,
      senderAddress: api.formatAddress(source.role, source.seat),
      recipientAddress: api.formatAddress(match.role, match.seat),
      teamList: formatTeamList(roles, source.teamId),
    };
  });

  if (resolved.error) return { ok: false, error: resolved.error };

  const partnerId = resolved.partnerId;
  let tab;
  try {
    tab = await chrome.tabs.update(partnerId, { active: true });
  } catch {
    await handleTabRemoved(partnerId);
    return { ok: false, error: "The target tab was closed" };
  }
  await chrome.windows?.update(tab.windowId, { focused: true });

  if (!message) {
    await chrome.storage.local.set({ pinnedTabId: partnerId });
    return { ok: true, tabId: partnerId };
  }

  const text = `Đây là tin nhắn từ ${resolved.senderAddress} chuyển sang cho ${resolved.recipientAddress}, bạn đọc rồi xử lý theo vai trò của mình nhé.\nTeam: ${resolved.teamList}\n\n${message}`;
  const delivered = await deliverMessage(partnerId, text);
  return { ...delivered, tabId: partnerId };
}

// ---------- Legacy entry migration ---------------------------------------
// Entries written by the old pair model (string role, or {role, pairId}) are
// normalized by normalizeRoleEntry. This helper fixes up teamId/seat the
// first time the storage is read after an upgrade.
async function migrateLegacyEntries() {
  return mutateRoles((roles) => {
    // normalizeRoleEntry already copied legacy pairId -> teamId, so any entry
    // still missing teamId has no pair and gets its own fresh team. Allocate
    // each id from the current state so new teams never collide with an
    // existing teamId (or with each other).
    for (const entry of Object.values(roles)) {
      if (entry.teamId == null) entry.teamId = nextTeamId(roles);
    }
    for (const entry of Object.values(roles)) {
      if (entry.seat == null && entry.teamId != null) {
        entry.seat = nextSeat(roles, entry.teamId, entry.role);
      }
    }
    return { ok: true };
  });
}

// Run the migration once when the service worker starts.
migrateLegacyEntries().catch((err) => console.error("migrateLegacyEntries failed:", err));

self.__RUNCTX_ROLE__ = {
  handleSwitchTab,
  normalizeRoleEntry,
  handleTabRemoved,
  handleTabUrlChange,
  setRole,
  unsetRole,
  moveToTeam,
  migrateLegacyEntries,
};
