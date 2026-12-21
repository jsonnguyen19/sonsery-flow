// ============================================================
// SKILL EDITOR — modal CRUD for user custom skills (minimal)
// ============================================================
// Fields: Label + Handle (@@ key) + Content. Description derived from first 40 chars of content.
// The Handle auto-follows Label (lowercase kebab) until the user edits it manually.
// Usage: SkillEditor.open({ mode: 'create'|'edit', skill?, kind?, prefillContent?, onSaved? })
// kind === 'context' -> handle is prefixed with 'context-' and the modal is
// labelled accordingly. prefillContent is used by the "+ New context" flow.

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
            <label for="skillHandleInput">Handle (@@)</label>
            <input id="skillHandleInput" type="text" maxlength="32" placeholder="team-conventions" />
            <div class="skill-field-hint">Used as @@handle in chat. Lowercase a-z, 0-9 and '-' only. Auto-follows Label until you edit it.</div>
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
    const handleInput = _modalEl.querySelector("#skillHandleInput");
    const contentInput = _modalEl.querySelector("#skillContentInput");
    const errorEl = _modalEl.querySelector("#skillError");

    // Auto-follow: keep handle in sync with label until the user edits the handle.
    let _handleTouched = false;
    // The kind is captured on each open() call; it drives deriveHandle so
    // context handles always get the 'context-' prefix.
    let _kind = "skill";
    labelInput.addEventListener("input", () => {
      if (_handleTouched) return;
      const store = window.__RUNCTX_POPUP__.SkillStore;
      handleInput.value = store?.deriveHandle ? store.deriveHandle(labelInput.value, _kind) : "";
    });
    _modalEl.__setKind = (k) => {
      _kind = k === "context" ? "context" : "skill";
    };
    handleInput.addEventListener("input", () => {
      _handleTouched = handleInput.value.trim() !== "";
    });
    // Expose a reset hook so open() can clear the touched flag.
    _modalEl.__resetHandleTouched = () => {
      _handleTouched = false;
    };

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
        handle: handleInput.value,
        kind: _kind,
        // Description derived from content (first 40 chars, single line).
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
    const handleInput = modal.querySelector("#skillHandleInput");
    const contentInput = modal.querySelector("#skillContentInput");
    const titleEl = modal.querySelector("#skillModalTitle");
    const errorEl = modal.querySelector("#skillError");
    const saveBtn = modal.querySelector('[data-action="save"]');

    errorEl.hidden = true;
    modal.__resetHandleTouched?.();

    const isContext = _opts.kind === "context" || _opts.skill?.kind === "context";
    modal.__setKind?.(isContext ? "context" : "skill");

    if (_opts.mode === "edit" && _opts.skill) {
      titleEl.textContent = isContext ? "Edit context" : "Edit skill";
      labelInput.value = _opts.skill.label || "";
      handleInput.value = _opts.skill.handle || "";
      contentInput.value = _opts.skill.content || "";
      saveBtn.textContent = "Save";
    } else {
      titleEl.textContent = isContext ? "New context" : "New skill";
      labelInput.value = "";
      handleInput.value = "";
      contentInput.value = _opts.prefillContent || "";
      saveBtn.textContent = "Create";
    }

    modal.hidden = false;
    setTimeout(() => labelInput.focus(), 0);
  }

  window.__RUNCTX_POPUP__.SkillEditor = { open };
})();
