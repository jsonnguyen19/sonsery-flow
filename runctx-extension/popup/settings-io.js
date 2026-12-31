// ============================================================
// SETTINGS IMPORT / EXPORT (JSON)
// ============================================================
// Sync all user-facing settings across machines via a single JSON file.
//
// Included keys (safe to sync):
//   - envSettings        (shell, techStack, packageManager, maxLines)
//   - theme              (system / dark / light)
//   - speedMode          (slow / normal / fast / veryFast)
//   - showToasts         (bool)
//   - playResultSound    (bool)
//   - diffPreviewMode    (bool)
//   - customSkills       (user skills, via SkillStore)
//   - aiAccounts         (usage tracker, via AccountStore; contains emails)
//
// NOT included (machine-specific / secret / runtime):
//   - mobile_ext_token, pinnedTabId, tabRoles,
//     processedPayloadKeys_*, enabled, historyCap (backend).

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const SYNCABLE_KEYS = [
    "envSettings",
    "theme",
    "speedMode",
    "showToasts",
    "playResultSound",
    "diffPreviewMode",
  ];

  // Effective defaults. Used ONLY when a key has never been written to
  // chrome.storage.local, so the export file is never empty on a fresh install.
  const KEY_DEFAULTS = {
    envSettings: {
      shell: "auto",
      techStack: "auto",
      packageManager: "auto",
      autoInject: true,
    },
    theme: "system",
    speedMode: "normal",
    showToasts: true,
    playResultSound: false,
    diffPreviewMode: true,
  };

  function _today() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function _toast(msg, kind) {
    const t = window.__RUNCTX_POPUP__.toastInTab;
    if (typeof t === "function") t(msg, kind);
    else console.log("[settings-io]", kind || "info", msg);
  }

  async function _collectPayload() {
    const data = await chrome.storage.local.get(SYNCABLE_KEYS);
    const payload = {
      type: "sonsery-settings",
      version: 1,
      exportedAt: Date.now(),
      settings: {},
    };
    for (const k of SYNCABLE_KEYS) {
      // Prefer stored value. If the key was never written, fall back to the
      // effective default so the file always carries a usable snapshot.
      if (k in data && data[k] !== undefined) {
        payload.settings[k] = data[k];
      } else if (k in KEY_DEFAULTS) {
        payload.settings[k] = KEY_DEFAULTS[k];
      }
    }
    // Merge envSettings over defaults field-by-field (user may have only
    // touched a subset of fields since defaults are partial).
    if (payload.settings.envSettings && typeof payload.settings.envSettings === "object") {
      payload.settings.envSettings = {
        ...KEY_DEFAULTS.envSettings,
        ...payload.settings.envSettings,
      };
    }
    // Bundle user custom skills (nice-to-have, syncs skill library too).
    try {
      const store = window.__RUNCTX_POPUP__.SkillStore;
      if (store) {
        const skills = await store.getAll();
        if (Array.isArray(skills) && skills.length) payload.customSkills = skills;
      }
    } catch {
      /* non-fatal */
    }
    try {
      const accounts = await window.__RUNCTX_POPUP__.AccountStore?.getAll();
      if (accounts?.length) payload.aiAccounts = accounts;
    } catch {
      /* non-fatal */
    }
    return payload;
  }

  async function exportSettings() {
    try {
      const payload = await _collectPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sonsery-settings-${_today()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const n = Object.keys(payload.settings || {}).length;
      _toast(`Exported settings (${n} key(s))`, "success");
    } catch (e) {
      _toast(`Export failed: ${e?.message || e}`, "error");
    }
  }

  function _pickFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.style.display = "none";
      // Reset value so picking the SAME file twice still fires 'change'.
      input.value = "";
      input.addEventListener("change", () => {
        const file = input.files?.[0] || null;
        input.remove();
        resolve(file);
      });
      document.body.appendChild(input);
      input.click();
    });
  }

  // Returns { settings, droppedKeys } or null when the schema is unusable.
  //   - settings: only SYNCABLE_KEYS present in the input (validated).
  //   - droppedKeys: keys in the input that we intentionally ignore
  //     (unknown to SYNCABLE_KEYS) so import can warn the user.
  function _normalizeSettingsBlock(parsed) {
    // Accept either {type:"sonsery-settings", settings:{...}}
    // or a raw flat object {envSettings:..., theme:...}.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const source =
      parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings)
        ? parsed.settings
        : parsed;
    const picked = {};
    const dropped = [];
    const known = new Set(SYNCABLE_KEYS);
    for (const k of Object.keys(source)) {
      if (known.has(k)) picked[k] = source[k];
      else dropped.push(k);
    }
    if (!Object.keys(picked).length && !dropped.length) return null;
    return { settings: picked, droppedKeys: dropped };
  }

  async function importSettings() {
    const file = await _pickFile();
    if (!file) return;

    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (e) {
      _toast(`Invalid JSON: ${e?.message || e}`, "error");
      return;
    }

    const normalized = _normalizeSettingsBlock(parsed);
    if (!normalized) {
      _toast("Invalid schema: expected {settings:{...}} or flat object", "error");
      return;
    }
    const { settings: settingsBlock, droppedKeys } = normalized;

    const incoming = Object.keys(settingsBlock);
    if (!incoming.length) {
      _toast("No syncable settings found in file", "error");
      return;
    }

    const droppedMsg =
      droppedKeys.length > 0
        ? `\n\nNote: ${droppedKeys.length} unknown key(s) will be ignored: ${droppedKeys.slice(0, 8).join(", ")}${droppedKeys.length > 8 ? "…" : ""}`
        : "";
    const ok = window.confirm(
      `Import ${incoming.length} setting(s)?\n\n` +
        `Merge mode: only keys listed below are overwritten; all other current settings are kept as-is.\n\n` +
        `Keys to overwrite:\n${incoming.join(", ")}` +
        droppedMsg +
        `\n\nThe panel will reload after import.`
    );
    if (!ok) return;

    // Merge: only overwrite keys present in the file (do not wipe others).
    const toWrite = {};
    for (const k of SYNCABLE_KEYS) {
      if (k in settingsBlock && settingsBlock[k] !== undefined) toWrite[k] = settingsBlock[k];
    }
    await chrome.storage.local.set(toWrite);

    // Custom skills (optional) — reuse SkillStore.importSkills for validation.
    let skillsMsg = "";
    const arrSkills = Array.isArray(parsed.customSkills)
      ? parsed.customSkills
      : Array.isArray(parsed.skills)
        ? parsed.skills
        : null;
    if (arrSkills && arrSkills.length) {
      // Shape check: importSkills expects an array of {label, content, ...}.
      // Drop non-objects up-front so a corrupted file cannot inject junk.
      const safeSkills = arrSkills.filter((s) => s && typeof s === "object" && !Array.isArray(s));
      const droppedShape = arrSkills.length - safeSkills.length;
      const store = window.__RUNCTX_POPUP__.SkillStore;
      if (safeSkills.length && store && typeof store.importSkills === "function") {
        try {
          const res = await store.importSkills(safeSkills, { overwrite: true });
          const imp = res?.imported ?? 0;
          const skip = res?.skipped ?? 0;
          if (res?.ok) skillsMsg = `, skills +${imp}/skip ${skip}`;
          else if (res?.error) skillsMsg = `, skills failed: ${res.error}`;
        } catch (e) {
          skillsMsg = `, skills failed: ${e?.message || e}`;
        }
      } else if (safeSkills.length && !store) {
        skillsMsg = `, skills skipped (SkillStore not loaded)`;
      }
      if (droppedShape > 0) skillsMsg += `, ${droppedShape} malformed skill(s) ignored`;
    }

    const accountStore = window.__RUNCTX_POPUP__.AccountStore;
    if (accountStore && Array.isArray(parsed.aiAccounts)) {
      try {
        const count = await accountStore.importAccounts(parsed.aiAccounts);
        skillsMsg += `, accounts +${count}`;
      } catch (e) {
        skillsMsg += `, accounts failed: ${e?.message || e}`;
      }
    }

    _toast(
      `Imported ${Object.keys(toWrite).length} setting(s)${skillsMsg} — reloading…`,
      "success"
    );
    setTimeout(() => location.reload(), 600);
  }

  function bindUI() {
    const exportBtn = document.getElementById("settingsExportBtn");
    const importBtn = document.getElementById("settingsImportBtn");
    if (exportBtn) exportBtn.addEventListener("click", exportSettings);
    if (importBtn) importBtn.addEventListener("click", importSettings);
  }

  function init() {
    if (!document.getElementById("settingsExportBtn")) return;
    bindUI();
  }

  window.__RUNCTX_POPUP__.SettingsIO = { exportSettings, importSettings };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
