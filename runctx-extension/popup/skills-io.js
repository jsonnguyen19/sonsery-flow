// ============================================================
// SKILLS IMPORT / EXPORT (JSON)
// ============================================================
// Shared by the Skills tab:
// - Export: SkillStore.exportPayload() -> download a JSON file.
// - Import: file picker -> parse -> SkillStore.importSkills().

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  function _today() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  async function exportSkills() {
    const store = window.__RUNCTX_POPUP__.SkillStore;
    const toast = window.__RUNCTX_POPUP__.toastInTab;
    try {
      const payload = await store.exportPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sonsery-custom-skills-${_today()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast?.(`✅ Exported ${payload.skills.length} skill(s)`, "success");
    } catch (e) {
      toast?.(`Export failed: ${e?.message || e}`, "error");
    }
  }

  function _pickFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.style.display = "none";
      input.addEventListener("change", () => {
        const file = input.files?.[0] || null;
        input.remove();
        resolve(file);
      });
      document.body.appendChild(input);
      input.click();
    });
  }

  /**
   * Import from a JSON file. Overwrite is confirmed at the UI layer (confirm dialog).
   */
  async function importSkills() {
    const store = window.__RUNCTX_POPUP__.SkillStore;
    const toast = window.__RUNCTX_POPUP__.toastInTab;
    const file = await _pickFile();
    if (!file) return;

    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (e) {
      toast?.(`Invalid JSON: ${e?.message || e}`, "error");
      return;
    }

    // Support 2 formats: {version, skills:[...]} or a raw array.
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.skills)
        ? parsed.skills
        : null;
    if (!arr) {
      toast?.("Invalid schema: expected {skills:[...]} or [...]", "error");
      return;
    }

    // Ask about overwrite when ids collide.
    const existing = await store.getAll();
    const existingIds = new Set(existing.map((s) => s.id));
    const hasConflict = arr.some((s) => s && typeof s.id === "string" && existingIds.has(s.id));
    let overwrite = true;
    if (hasConflict) {
      overwrite = window.confirm(
        "Some skills already exist with the same id. Overwrite them?\n\nOK = overwrite, Cancel = skip duplicates."
      );
    }

    const res = await store.importSkills(arr, { overwrite });
    if (!res.ok) {
      toast?.(`Import failed: ${res.error}`, "error");
      return;
    }
    toast?.(`✅ Imported ${res.imported}, skipped ${res.skipped}`, "success");
    return res;
  }

  window.__RUNCTX_POPUP__.SkillsIO = { exportSkills, importSkills };
})();
