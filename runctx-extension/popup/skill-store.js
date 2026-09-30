// ============================================================
// SKILL STORE — user-defined custom skills
// ============================================================
// Data model (chrome.storage.local.customSkills):
// [
//   {
//     id: 'user:<slug>',
//     label: string,
//     description: string,
//     content: string,
//     source: 'user',
//     createdAt: number,
//     updatedAt: number
//   }
// ]
// Built-in skills are NOT stored — always present in code (skills.js).

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const STORAGE_KEY = "customSkills";
  const MAX_SKILLS = 50;
  const MAX_CONTENT_BYTES = 8 * 1024; // 8KB
  const MAX_TOTAL_BYTES = 500 * 1024; // 500KB
  const MAX_LABEL_LEN = 40;
  const MAX_DESC_LEN = 120;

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

    // Label must be unique within user scope (ignore editingId).
    const existing = Array.isArray(opts.existing) ? opts.existing : [];
    const editingId = opts.editingId || null;
    const clash = existing.find(
      (s) => s && s.id !== editingId && String(s.label).toLowerCase() === label.toLowerCase()
    );
    if (clash) return { ok: false, error: `Label already exists: "${label}"` };

    return { ok: true, normalized: { label, description, content } };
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

      const skill = {
        id,
        label,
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
    MAX_DESC_LEN,
    slugify,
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
