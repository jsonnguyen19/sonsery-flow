// ============================================================
// ROLE REGISTRY — single source of truth for multi-agent roles (Pro-only)
// ============================================================
// Every role in the extension is declared here. Adding a role means:
//   1. add an entry below
//   2. add its prompt file(s) under prompts/
//   3. add the prompt name(s) to sync-prompts.py + eslint.config.mjs
//   4. (Pro only) nothing else — UI and switch logic read this registry.
//
// Loaded by background.js via importScripts BEFORE role-manager.js, by
// popup.html before roles.js / actions-inject.js, and by the content script
// (manifest content_scripts) before mention/*. The Community split deletes
// this file and every reference to it.

(function () {
  "use strict";

  // Order matters: it is the button order in the popup and the order used by
  // helpers that enumerate roles. Colors must be CSS variables/tokens defined
  // in popup/base.css (never hardcoded hex).
  const ROLES = [
    { id: "ba", label: "BA", color: "var(--purple)", prompts: ["ba"] },
    { id: "dev", label: "Dev", color: "var(--accent)", prompts: ["dev", "chat-dev"] },
    {
      id: "reviewer",
      label: "Reviewer",
      color: "var(--info)",
      prompts: ["reviewer", "chat-reviewer"],
    },
  ];

  function getRole(id) {
    if (!id) return null;
    const key = String(id).toLowerCase();
    return ROLES.find((r) => r.id === key) || null;
  }

  function roleForPrompt(name) {
    if (!name) return null;
    const key = String(name)
      .replace(/\.txt$/, "")
      .toLowerCase();
    return ROLES.find((r) => r.prompts.includes(key)) || null;
  }

  // Parse an address like 'dev', 'dev#2', 'DEV#2'. Returns null when the role
  // part is not a known role or the seat part is not a positive integer.
  function parseAddress(text) {
    if (!text) return null;
    const raw = String(text).trim().toLowerCase();
    const match = raw.match(/^([a-z0-9_-]+)(?:#(\d+))?$/);
    if (!match) return null;
    const role = getRole(match[1]);
    if (!role) return null;
    const seat = match[2] ? Number(match[2]) : null;
    if (match[2] && (!Number.isInteger(seat) || seat < 1)) return null;
    return { role: role.id, seat };
  }

  function formatAddress(role, seat) {
    const r = getRole(role);
    const id = r ? r.id : String(role || "");
    return seat ? `${id}#${seat}` : id;
  }

  // Entry shape written by role-manager.js:
  //   { role, teamId, seat, sessionUrl }
  // Older storage entries may be a bare string or use pairId; migrate them
  // here so every reader sees the same shape.
  function normalizeRoleEntry(entry) {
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

  const api = {
    roles: ROLES,
    getRole,
    roleForPrompt,
    parseAddress,
    formatAddress,
    normalizeRoleEntry,
  };

  if (typeof self !== "undefined") self.__RUNCTX_ROLES__ = api;
  if (typeof window !== "undefined") window.__RUNCTX_ROLES__ = api;
  if (typeof globalThis !== "undefined") globalThis.__RUNCTX_ROLES__ = api;
})();
