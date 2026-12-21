// ============================================================
// SKILL STORE — user-defined custom skills
// ============================================================
// Data model (chrome.storage.local.customSkills):
// [
//   {
//     id: 'user:<slug>',
//     label: string,
//     handle: string,        // lowercase handle used for @@ trigger (no spaces)
//     kind: 'skill'|'context', // 'context' = chat transcript, handle must be 'context-*'
//     description: string,
//     content: string,
//     source: 'user',
//     createdAt: number,
//     updatedAt: number
//   }
// ]
//
// Contexts are stored in the same list as skills so @@ works uniformly.
// A context is distinguished by kind:'context' and its handle starting with
// 'context-' (e.g. 'context-abc123'). This keeps contexts out of the plain
// skill namespace and lets the UI color them differently (green tag).
// Built-in skills are NOT stored — always present in code (skills.js).

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const STORAGE_KEY = "customSkills";
  const MAX_SKILLS = 50;
  const MAX_CONTENT_BYTES = 8 * 1024; // 8KB
  const MAX_TOTAL_BYTES = 500 * 1024; // 500KB
  const MAX_LABEL_LEN = 40;
  const MAX_HANDLE_LEN = 32;
  const MAX_DESC_LEN = 120;
  // Context handles must start with this prefix so they are easy to spot in @@
  // and never collide with regular skill handles.
  const CONTEXT_HANDLE_PREFIX = "context-";
  const CONTEXT_CONTENT_LIMIT_BYTES = 8 * 1024; // reuse MAX_CONTENT_BYTES

  function isContextKind(kind) {
    return kind === "context";
  }

  function normalizeKind(kind) {
    return isContextKind(kind) ? "context" : "skill";
  }

  function byteLength(str) {
    try {
      return new TextEncoder().encode(String(str)).length;
    } catch {
      return String(str).length;
    }
  }

  function slugify(label) {
    const s = String(label || "")
      .toLowerCase()
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return s || "skill";
  }

  /**
   * Derive a @@ handle from a label: lowercase, accent-stripped, kebab-case.
   * Keeps only [a-z0-9-]. Empty input -> "skill".
   * When kind === 'context', the result is prefixed with 'context-'.
   */
  function deriveHandle(label, kind) {
    const s = String(label || "")
      .toLowerCase()
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const base = s || (isContextKind(kind) ? "ctx" : "skill");
    if (isContextKind(kind)) {
      const room = MAX_HANDLE_LEN - CONTEXT_HANDLE_PREFIX.length;
      return (CONTEXT_HANDLE_PREFIX + base.slice(0, room)).slice(0, MAX_HANDLE_LEN);
    }
    return base.slice(0, MAX_HANDLE_LEN);
  }

  /**
   * Validate a user-provided handle. Returns {ok, error?, value?}.
   */
  function validateHandle(raw) {
    const h = String(raw == null ? "" : raw)
      .trim()
      .toLowerCase();
    if (!h) return { ok: false, error: "Handle is required" };
    if (h.length > MAX_HANDLE_LEN) {
      return { ok: false, error: `Handle too long (max ${MAX_HANDLE_LEN})` };
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(h)) {
      return { ok: false, error: "Handle must be lowercase a-z, 0-9 and '-' only" };
    }
    return { ok: true, value: h };
  }

  /**
   * Pick a unique handle within the user scope (ignore editingId).
   * kind === 'context' -> handle is prefixed with 'context-'.
   */
  function makeHandle(label, existing, editingId, kind) {
    const base = deriveHandle(label, kind);
    const taken = new Set(
      (Array.isArray(existing) ? existing : [])
        .filter((s) => s && s.id !== editingId)
        .map((s) => String(s.handle || "").toLowerCase())
    );
    if (!taken.has(base)) return base;
    let n = 2;
    while (taken.has(`${base}-${n}`)) n++;
    return `${base}-${n}`.slice(0, MAX_HANDLE_LEN);
  }

  function makeId(label, existingIds) {
    const base = `user:${slugify(label)}`;
    const ids = new Set(existingIds || []);
    if (!ids.has(base)) return base;
    let n = 2;
    while (ids.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
  }

  async function getAll() {
    try {
      const data = await chrome.storage.local.get([STORAGE_KEY]);
      const arr = data[STORAGE_KEY];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  async function _setAll(list) {
    await chrome.storage.local.set({ [STORAGE_KEY]: list });
  }

  /**
   * Validate input before save. Returns {ok, error?, normalized?}.
   * @param {{label:string, description:string, content:string}} input
   * @param {{existing?: Array, editingId?: string|null}} opts
   */
  function validate(input, opts = {}) {
    const label = String(input?.label || "").trim();
    const description = String(input?.description || "").trim();
    const content = String(input?.content ?? "");

    if (!label) return { ok: false, error: "Label is required" };
    if (label.length > MAX_LABEL_LEN) {
      return { ok: false, error: `Label too long (max ${MAX_LABEL_LEN})` };
    }

    // Handle: if provided, validate it; if omitted/empty, derive from label.
    const existingList = Array.isArray(opts.existing) ? opts.existing : [];
    const editingId = opts.editingId || null;
    const kind = normalizeKind(input?.kind);
    let handle;
    const rawHandle = input?.handle == null ? "" : String(input.handle).trim();
    if (rawHandle) {
      const hv = validateHandle(rawHandle);
      if (!hv.ok) return hv;
      handle = hv.value;
    } else {
      handle = makeHandle(label, existingList, editingId, kind);
    }

    // Context handles must live in the 'context-' namespace so the UI and @@
    // dropdown can color/style them separately from regular skills.
    if (isContextKind(kind) && !handle.startsWith(CONTEXT_HANDLE_PREFIX)) {
      return {
        ok: false,
        error: `Context handle must start with "${CONTEXT_HANDLE_PREFIX}"`,
      };
    }
    if (!isContextKind(kind) && handle.startsWith(CONTEXT_HANDLE_PREFIX)) {
      return {
        ok: false,
        error: `Handle prefix "${CONTEXT_HANDLE_PREFIX}" is reserved for contexts`,
      };
    }

    // Handle must be unique within user scope (ignore editingId).
    const hClash = existingList.find(
      (s) =>
        s && s.id !== editingId && String(s.handle || "").toLowerCase() === handle.toLowerCase()
    );
    if (hClash) return { ok: false, error: `Handle already exists: "${handle}"` };
    if (description.length > MAX_DESC_LEN) {
      return { ok: false, error: `Description too long (max ${MAX_DESC_LEN})` };
    }
    if (!content.trim()) return { ok: false, error: "Content is required" };
    const bytes = byteLength(content);
    if (bytes > MAX_CONTENT_BYTES) {
      return {
        ok: false,
        error: `Content too large (${Math.round(bytes / 1024)}KB > 8KB)`,
      };
    }
    if (isContextKind(kind) && bytes > CONTEXT_CONTENT_LIMIT_BYTES) {
      return { ok: false, error: "Context content is too large" };
    }

    // Label must be unique within user scope (ignore editingId).
    const clash = existingList.find(
      (s) => s && s.id !== editingId && String(s.label).toLowerCase() === label.toLowerCase()
    );
    if (clash) return { ok: false, error: `Label already exists: "${label}"` };

    return { ok: true, normalized: { label, handle, description, content, kind } };
  }

  /**
   * Create a new skill. Returns {ok, skill?, error?}.
   */
  async function create(input) {
    const list = await getAll();
    if (list.length >= MAX_SKILLS) {
      return { ok: false, error: `Max ${MAX_SKILLS} skills reached` };
    }

    const v = validate(input, { existing: list });
    if (!v.ok) return v;

    const now = Date.now();
    const id = makeId(
      v.normalized.label,
      list.map((s) => s.id)
    );
    const skill = {
      id,
      label: v.normalized.label,
      handle: v.normalized.handle,
      kind: v.normalized.kind,
      description: v.normalized.description,
      content: v.normalized.content,
      source: "user",
      createdAt: now,
      updatedAt: now,
    };

    const total =
      list.reduce((acc, s) => acc + byteLength(s?.content || ""), 0) + byteLength(skill.content);
    if (total > MAX_TOTAL_BYTES) {
      return { ok: false, error: "Total skills size exceeds 500KB" };
    }

    list.push(skill);
    await _setAll(list);
    return { ok: true, skill };
  }

  /**
   * Update a skill by id. Returns {ok, skill?, error?}.
   */
  async function update(id, input) {
    const list = await getAll();
    const idx = list.findIndex((s) => s && s.id === id);
    if (idx < 0) return { ok: false, error: "Skill not found" };
    if (list[idx].source !== "user") {
      return { ok: false, error: "Built-in skills cannot be edited" };
    }

    const v = validate(input, { existing: list, editingId: id });
    if (!v.ok) return v;

    const updated = {
      ...list[idx],
      label: v.normalized.label,
      handle: v.normalized.handle,
      kind: v.normalized.kind,
      description: v.normalized.description,
      content: v.normalized.content,
      updatedAt: Date.now(),
    };

    list[idx] = updated;
    await _setAll(list);
    return { ok: true, skill: updated };
  }

  /**
   * Delete a skill by id. Returns {ok, error?}.
   */
  async function remove(id) {
    const list = await getAll();
    const target = list.find((s) => s && s.id === id);
    if (!target) return { ok: false, error: "Skill not found" };
    if (target.source !== "user") {
      return { ok: false, error: "Built-in skills cannot be deleted" };
    }
    const next = list.filter((s) => s && s.id !== id);
    await _setAll(next);
    return { ok: true };
  }

  /**
   * Import a JSON array. Returns {ok, imported, skipped, error?}.
   * - Validate schema per item.
   * - Dedup by id: on collision -> overwrite (by design, UI confirms before calling).
   * - Never overwrites built-ins (built-ins are not in storage).
   */
  async function importSkills(rawArray, { overwrite = true } = {}) {
    if (!Array.isArray(rawArray)) {
      return { ok: false, error: "Import must be a JSON array" };
    }
    const list = await getAll();
    const byId = new Map(list.map((s) => [s.id, s]));
    let imported = 0;
    let skipped = 0;

    for (const raw of rawArray) {
      if (!raw || typeof raw !== "object") {
        skipped++;
        continue;
      }
      const label = String(raw.label || "").trim();
      const content = String(raw.content || "");
      if (!label || !content.trim()) {
        skipped++;
        continue;
      }
      if (byteLength(content) > MAX_CONTENT_BYTES) {
        skipped++;
        continue;
      }

      // Normalize id: prefer original id, otherwise generate a new one.
      let id = typeof raw.id === "string" && raw.id.startsWith("user:") ? raw.id : null;
      if (!id) id = makeId(label, Array.from(byId.keys()));

      const now = Date.now();
      const existing = byId.get(id);
      if (existing && !overwrite) {
        skipped++;
        continue;
      }

      // Kind: 'context' when explicitly flagged or handle carries the context- prefix.
      const kind = normalizeKind(raw.kind);
      // Handle: use the raw handle when valid, otherwise derive from label.
      let handle;
      const hv = validateHandle(raw.handle);
      if (hv.ok) handle = hv.value;
      else handle = makeHandle(label, Array.from(byId.values()), null, kind);

      const skill = {
        id,
        label,
        handle,
        kind,
        description: String(raw.description || "").slice(0, MAX_DESC_LEN),
        content,
        source: "user",
        createdAt: existing?.createdAt || raw.createdAt || now,
        updatedAt: now,
      };
      byId.set(id, skill);
      imported++;
    }

    const next = Array.from(byId.values());
    if (next.length > MAX_SKILLS) {
      return { ok: false, error: `Import would exceed ${MAX_SKILLS} skills` };
    }
    const total = next.reduce((acc, s) => acc + byteLength(s?.content || ""), 0);
    if (total > MAX_TOTAL_BYTES) {
      return { ok: false, error: "Import would exceed 500KB total" };
    }

    await _setAll(next);
    return { ok: true, imported, skipped };
  }

  function exportPayload() {
    return getAll().then((list) => ({
      version: 1,
      exportedAt: Date.now(),
      skills: list,
    }));
  }

  window.__RUNCTX_POPUP__.SkillStore = {
    STORAGE_KEY,
    MAX_SKILLS,
    MAX_CONTENT_BYTES,
    MAX_LABEL_LEN,
    MAX_HANDLE_LEN,
    MAX_DESC_LEN,
    CONTEXT_HANDLE_PREFIX,
    isContextKind,
    normalizeKind,
    slugify,
    deriveHandle,
    validateHandle,
    makeHandle,
    getAll,
    create,
    update,
    remove,
    validate,
    importSkills,
    exportPayload,
    byteLength,
  };
})();
