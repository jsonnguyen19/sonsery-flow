// ============================================================
// SKILL EDITOR — modal CRUD cho user custom skills (toi gian)
// ============================================================
// Chi 2 field: Label + Content. Description suy ra tu 40 ky tu dau cua content.
// Dung: SkillEditor.open({ mode: 'create'|'edit', skill?, onSaved? })

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  let _modalEl = null;
  let _opts = null;

  function _buildModal() {
    const overlay = document.createElement("div");
    overlay.className = "skill-modal-overlay";
    overlay.hidden = true;

    overlay.innerHTML = `
      <div class="skill-modal" role="dialog" aria-modal="true" aria-labelledby="skillModalTitle">
        <div class="skill-modal-header">
          <strong id="skillModalTitle">New skill</strong>
          <button class="skill-modal-close" type="button" aria-label="Close">✕</button>
        </div>
        <div class="skill-modal-body">
          <div class="skill-field">
            <label for="skillLabelInput">Label</label>
            <input id="skillLabelInput" type="text" maxlength="40" placeholder="Team Conventions" />
          </div>
          <div class="skill-field">
            <label for="skillContentInput">Content</label>
            <textarea id="skillContentInput" rows="12" placeholder="# Skill content..."></textarea>
          </div>
          <div id="skillError" class="skill-error" hidden></div>
        </div>
        <div class="skill-modal-footer">
          <button class="action-btn" data-action="cancel" type="button">Cancel</button>
          <button class="action-btn primary" data-action="save" type="button">Save</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    return overlay;
  }

  function _ensureModal() {
    if (_modalEl && document.body.contains(_modalEl)) return _modalEl;
    _modalEl = _buildModal();

    const closeBtn = _modalEl.querySelector(".skill-modal-close");
    const cancelBtn = _modalEl.querySelector('[data-action="cancel"]');
    const saveBtn = _modalEl.querySelector('[data-action="save"]');
    const labelInput = _modalEl.querySelector("#skillLabelInput");
    const contentInput = _modalEl.querySelector("#skillContentInput");
    const errorEl = _modalEl.querySelector("#skillError");

    function close() {
      _modalEl.hidden = true;
      errorEl.hidden = true;
      _opts = null;
    }

    closeBtn.addEventListener("click", close);
    cancelBtn.addEventListener("click", close);
    _modalEl.addEventListener("mousedown", (e) => {
      if (e.target === _modalEl) close();
    });
    document.addEventListener("keydown", (e) => {
      if (!_modalEl || _modalEl.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    });

    saveBtn.addEventListener("click", async () => {
      if (!_opts) return;
      const content = contentInput.value;
      const input = {
        label: labelInput.value,
        // Description suy ra tu content (40 ky tu dau, 1 dong).
        description: String(content || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 40),
        content,
      };

      const store = window.__RUNCTX_POPUP__.SkillStore;
      const res =
        _opts.mode === "edit" && _opts.skill?.id
          ? await store.update(_opts.skill.id, input)
          : await store.create(input);

      if (!res.ok) {
        errorEl.textContent = res.error || "Save failed";
        errorEl.hidden = false;
        return;
      }
      const cb = _opts?.onSaved;
      close();
      cb?.(res.skill);
    });

    return _modalEl;
  }

  function open(opts) {
    const modal = _ensureModal();
    _opts = opts || {};

    const labelInput = modal.querySelector("#skillLabelInput");
    const contentInput = modal.querySelector("#skillContentInput");
    const titleEl = modal.querySelector("#skillModalTitle");
    const errorEl = modal.querySelector("#skillError");
    const saveBtn = modal.querySelector('[data-action="save"]');

    errorEl.hidden = true;

    if (_opts.mode === "edit" && _opts.skill) {
      titleEl.textContent = "Edit skill";
      labelInput.value = _opts.skill.label || "";
      contentInput.value = _opts.skill.content || "";
      saveBtn.textContent = "Save";
    } else {
      titleEl.textContent = "New skill";
      labelInput.value = "";
      contentInput.value = "";
      saveBtn.textContent = "Create";
    }

    modal.hidden = false;
    setTimeout(() => labelInput.focus(), 0);
  }

  window.__RUNCTX_POPUP__.SkillEditor = { open };
})();
