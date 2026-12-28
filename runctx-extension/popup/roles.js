// ============================================================
// ROLE STATUS
// ============================================================
// Each tab entry: { role, teamId, seat, sessionUrl }. The popup only READS
// tabRoles; all writes go through services/role-manager.js. The list of
// roles comes from services/role-registry.js (window.__RUNCTX_ROLES__).

function rolesRegistry() {
  return window.__RUNCTX_ROLES__ || null;
}

function normalizeRole(entry) {
  const api = rolesRegistry();
  if (api?.normalizeRoleEntry) return api.normalizeRoleEntry(entry);
  if (!entry) return null;
  if (typeof entry === "string") {
    return { role: entry, teamId: null, seat: null, sessionUrl: null };
  }
  return {
    role: entry.role || null,
    teamId: entry.teamId ?? entry.pairId ?? null,
    seat: entry.seat ?? null,
    sessionUrl: entry.sessionUrl || null,
  };
}

function shortTabId(tab) {
  const match = (tab.url || "").match(/\/chat\/s\/([a-f0-9-]+)/i);
  return (match ? match[1] : String(tab.id)).slice(-4);
}

function roleLabel(roleId) {
  return rolesRegistry()?.getRole?.(roleId)?.label || roleId || "";
}

function roleColor(roleId) {
  return rolesRegistry()?.getRole?.(roleId)?.color || "var(--text-mute)";
}

// All roles from the registry, in registry order.
function allRoles() {
  return rolesRegistry()?.roles || [];
}

function formatAddress(roleId, seat) {
  const api = rolesRegistry();
  if (api?.formatAddress) return api.formatAddress(roleId, seat);
  return seat ? `${roleId}#${seat}` : roleId;
}

// Group tabRoles by teamId and resolve each member's tab title.
// Returns [{ teamId, members: [{tabId, role, seat, title}] }].
async function groupTeams(roles) {
  const byTeam = new Map();
  for (const [id, raw] of Object.entries(roles)) {
    const entry = normalizeRole(raw);
    if (!entry?.role || entry.teamId == null) continue;
    if (!byTeam.has(entry.teamId)) byTeam.set(entry.teamId, []);
    byTeam.get(entry.teamId).push({ tabId: Number(id), ...entry });
  }
  const groups = [...byTeam.entries()].sort((a, b) => a[0] - b[0]);
  for (const [, members] of groups) {
    const tabs = await Promise.all(members.map((m) => chrome.tabs.get(m.tabId).catch(() => null)));
    members.forEach((m, i) => {
      const tab = tabs[i];
      m.title = tab?.title || "";
      m.shortId = tab ? shortTabId(tab) : String(m.tabId);
    });
  }
  return groups.map(([teamId, members]) => ({ teamId, members }));
}

// 'Dev #2' when the team holds more than one tab of that role, else 'Dev'.
function memberDisplay(member, members) {
  const sameRole = members.filter((m) => m.role === member.role).length;
  const label = roleLabel(member.role);
  return sameRole > 1 ? `${label} #${member.seat}` : label;
}

function teamSelectSignature(teams, currentEntry) {
  return [
    currentEntry?.teamId ?? "",
    ...teams.map(
      (t) =>
        `${t.teamId}:` +
        t.members.map((m) => `${m.tabId}:${m.role}:${m.seat}:${m.title || ""}`).join(",")
    ),
  ].join("|");
}

async function renderRoleButtons(activeRole) {
  const container = document.getElementById("roleButtons");
  if (!container) return;
  const signature = allRoles()
    .map((r) => `${r.id}:${r.label}:${r.color}`)
    .join("|");
  if (container.dataset.signature !== signature) {
    container.dataset.signature = signature;
    const buttons = allRoles().map((r) => {
      const button = document.createElement("button");
      button.className = "role-btn";
      button.dataset.role = r.id;
      button.textContent = r.label;
      button.style.setProperty("--role-color", r.color);
      button.addEventListener("click", () => window.__RUNCTX_POPUP__.toggleTabRole?.(r.id));
      return button;
    });
    container.replaceChildren(...buttons);
  }
  for (const button of container.querySelectorAll(".role-btn")) {
    button.classList.toggle("active", button.dataset.role === activeRole);
  }
}

async function renderTeamSelect(teams, currentEntry) {
  const select = document.getElementById("teamSelect");
  if (!select) return;
  const signature = teamSelectSignature(teams, currentEntry);
  if (select.dataset.signature !== signature) {
    select.dataset.signature = signature;
    const options = teams.map((team) => {
      const option = document.createElement("option");
      option.value = String(team.teamId);
      const members = team.members
        .map((m) => {
          const label = `${roleLabel(m.role)}${m.seat ? " #" + m.seat : ""}`;
          const tag = m.title || m.shortId;
          return tag ? `${label} (${tag})` : label;
        })
        .join(", ");
      option.textContent = `Team ${team.teamId}: ${members}`;
      return option;
    });
    const fresh = document.createElement("option");
    fresh.value = "new";
    fresh.textContent = "Team mới";
    options.push(fresh);
    select.replaceChildren(...options);
  }
  const wanted = currentEntry?.role
    ? currentEntry?.teamId != null
      ? String(currentEntry.teamId)
      : "new"
    : "new";
  if (select.value !== wanted) select.value = wanted;
  select.disabled = !currentEntry?.role;
}

async function renderTeamMembers(teams, currentEntry, currentTabId) {
  const container = document.getElementById("teamMembers");
  if (!container) return;
  const team =
    currentEntry?.teamId != null ? teams.find((t) => t.teamId === currentEntry.teamId) : null;
  const members = team ? team.members : [];
  // currentTabId must be in the signature: two tabs of the same team share
  // the same member list, so without it switching tabs would keep the old
  // 'current' button disabled and stale sourceTabId handlers.
  const signature = [
    currentTabId,
    ...members.map((m) => `${m.tabId}:${m.role}:${m.seat}:${m.title || ""}`),
  ].join("|");
  if (container.dataset.signature === signature) return;
  container.dataset.signature = signature;
  const buttons = members.map((m) => {
    const button = document.createElement("button");
    button.className = "role-btn team-member";
    button.style.setProperty("--role-color", roleColor(m.role));
    button.textContent = memberDisplay(m, members);
    button.title = m.title || `Tab ${m.tabId}`;
    if (m.tabId === currentTabId) {
      button.classList.add("current");
      button.disabled = true;
    } else {
      button.addEventListener("click", async () => {
        const target = formatAddress(m.role, m.seat);
        const result = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: "RUNCTX_SWITCH_TAB", target, message: "", sourceTabId: currentTabId },
            (res) => resolve(res)
          );
        });
        if (!result?.ok) {
          toastInTab(result?.error || "Switch failed", "error");
        }
      });
    }
    return button;
  });
  container.replaceChildren(...buttons);
}

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(["tabRoles"]);
  const roles = state.tabRoles || {};
  const entry = normalizeRole(roles[tab.id]);
  const role = entry?.role || null;
  const teams = await groupTeams(roles);
  const currentTeam = entry?.teamId != null ? teams.find((t) => t.teamId === entry.teamId) : null;
  const members = currentTeam ? currentTeam.members : [];

  const roleStatus = document.getElementById("roleStatus");
  // render() runs every second: rebuild only on change so clicks are not lost.
  // Include team membership, seat and title in the signature.
  const signature = [
    tab.id,
    shortTabId(tab),
    role,
    entry?.teamId ?? "",
    entry?.seat ?? "",
    ...teams.map(
      (t) =>
        `${t.teamId}:` +
        t.members.map((m) => `${m.tabId}:${m.role}:${m.seat}:${m.title || ""}`).join(",")
    ),
  ].join("|");
  if (roleStatus.dataset.signature !== signature) {
    roleStatus.dataset.signature = signature;

    const indicator = document.createElement("span");
    indicator.className = "role-indicator";
    indicator.style.background = role ? roleColor(role) : "var(--text-mute)";
    const text = document.createElement("span");
    text.className = "role-text";
    const name = role ? roleLabel(role) : null;
    const seatSuffix =
      role && members.filter((m) => m.role === role).length > 1 && entry?.seat
        ? ` #${entry.seat}`
        : "";
    const status = name
      ? `${name}${seatSuffix} · ${entry?.teamId != null ? `Team ${entry.teamId}` : "no team"}`
      : "Not set";
    text.textContent = `${status} (ID: ${shortTabId(tab)})`;
    roleStatus.replaceChildren(indicator, text);
  }

  await renderRoleButtons(role);
  await renderTeamSelect(teams, entry);
  await renderTeamMembers(teams, entry, tab.id);

  const refreshSwitchBtn = document.getElementById("refreshSwitchBtn");
  if (refreshSwitchBtn) {
    const hasTeamMembers = members.length > 1;
    refreshSwitchBtn.disabled = !hasTeamMembers;
    refreshSwitchBtn.title = hasTeamMembers
      ? "Retry tracking switch payload"
      : "Team needs another member first";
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
  return {
    success: Boolean(result?.ok),
    teamId: result?.teamId,
    seat: result?.seat,
    error: result?.error,
  };
}

async function toggleTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab("No active tab", "error");
    return;
  }
  const state = await chrome.storage.local.get(["tabRoles"]);
  const entry = normalizeRole(state.tabRoles?.[tab.id]);
  if (entry?.role === role) {
    await chrome.runtime.sendMessage({ type: "RUNCTX_UNSET_ROLE", tabId: tab.id });
    await renderRoleStatus();
    toastInTab(`Unset ${roleLabel(role)} role`, "info");
    return;
  }
  const result = await setTabRole(role);
  if (!result.success) {
    toastInTab(result.error || "Failed to set role", "error");
    return;
  }
  toastInTab(`Set ${roleLabel(role)} role (Team ${result.teamId})`, "success");
}

async function moveCurrentTabToTeam(team) {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  let result = null;
  try {
    result = await chrome.runtime.sendMessage({
      type: "RUNCTX_MOVE_TO_TEAM",
      tabId: tab.id,
      team,
    });
  } catch (err) {
    result = { ok: false, error: err?.message || "No response" };
  }
  if (!result?.ok) {
    toastInTab(result?.error || "Move failed", "error");
  }
  await renderRoleStatus();
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.renderRoleStatus = renderRoleStatus;
window.__RUNCTX_POPUP__.renderTeamMembers = renderTeamMembers;
window.__RUNCTX_POPUP__.setTabRole = setTabRole;
window.__RUNCTX_POPUP__.toggleTabRole = toggleTabRole;
window.__RUNCTX_POPUP__.moveCurrentTabToTeam = moveCurrentTabToTeam;
window.__RUNCTX_POPUP__.normalizeRole = normalizeRole;
