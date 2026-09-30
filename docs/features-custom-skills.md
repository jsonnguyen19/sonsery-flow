# Custom Skills — Users define their own skills

> Let users add/edit/delete their own skills, quickly inject them into the composer via the Skills tab + `@@<name>` mention. Created: 2026-09-24 · Status: DESIGN (not coded yet)

---

## 1. Problem

The Skills tab currently has 6 skills **hard-coded** in `runctx-extension/popup/skills.js`:

- `todo-task`, `dev-skill`, `reviewer-skill`, `payload-skill`, `e2e-crud-skill`, `e2e-switch-agents`.

Content comes from global variables (`TODO_TASK_CONTENT`, `DEV_SKILL_CONTENT`, ...) injected by `sync-prompts.py` from `prompts/*.txt`.

**Consequences:**

- Adding a new skill → must edit `skills.js` + `sync-prompts.py` + `prompts/` → rebuild extension.
- Users can't add their own personal prompts (e.g. "team code conventions", "PR description template").
- Can't reuse a refined workflow.

---

## 2. Goals

1. **Let users add their own skill** via the Skills tab UI (no code changes).
2. **Edit / delete / duplicate skills** easily.
3. **Clearly distinguish** built-in skills (non-editable, can be disabled) vs user skills (editable/deletable).
4. **Sync into mention** — typing `@@<skill-name>` inserts the content, using the same `@@prompt` mechanism.
5. **Import / export** JSON to share between machines / with a team.

---

## 3. Design principles

1. **Backward compatible** — the 6 built-in skills stay as-is, nothing lost.
2. **Storage is the single source** — user skills stored in `chrome.storage.local.customSkills` (array).
3. **Additive** — add a "+ New skill" button and Edit/Delete on user items; built-in skills have no Edit button.
4. **No file sync** — use Chrome storage (the extension already has permission). No need to touch the `prompts/` folder.
5. **Stable IDs** — user skills have `id: 'user:<slug>'`; slug from label, deduped against built-ins.

---

## 4. Data model

```js
// chrome.storage.local.customSkills
[
  {
    "id": "user:team-conventions",
    "label": "Team Conventions",
    "description": "Code conventions of team X",
    "content": "# Team Conventions\n\n- ...",
    "source": "user",
    "createdAt": 1790208053903,
    "updatedAt": 1790208053903
  }
]
```

- `id`: always prefixed with `user:` to distinguish from built-ins.
- `source`: `user` | `builtin` (builtin only exists in code, not stored).
- `content`: plain markdown/text, capped at 8KB (consistent with the mention file cap).

---

## 5. UI — Extended Skills tab

### 5.1 New layout

```
┌──────────────────────────────────────────────┐
│ SKILLS                       [+ New skill]   │  ← section header + button
│                                              │
│ ┌─ Built-in ───────────────────────────────┐ │
│ │ Dev Agent                     INJECT →   │ │
│ │ Switch to Dev mode — implementation      │ │
│ │                                          │ │
│ │ Reviewer Agent                INJECT →   │ │
│ │ ...                                      │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ ┌─ My Skills ──────────────────────────────┐ │
│ │ Team Conventions          INJECT →  ✎  ✕ │ │  ← has edit/delete
│ │ Code conventions of team X               │ │
│ │                                          │ │
│ │ (No custom skills yet)                   │ │  ← empty state
│ └──────────────────────────────────────────┘ │
│                                              │
│ [ Import JSON ]  [ Export JSON ]             │
└──────────────────────────────────────────────┘
```

### 5.2 Details

- `Built-in` section: the old list, no Edit/Delete buttons.
- `My Skills` section: user skill list, each item shows 2 icon buttons on hover `✎` (edit) + `✕` (delete).
- `[+ New skill]` button → opens the editor.
- Editor = inline panel or modal:
  - Input: Label (max 40 chars).
  - Input: Description (max 120 chars).
  - Textarea: Content (max 8KB, char counter).
  - Preview: simple markdown rendering.
  - Save / Cancel button.
- Delete: 2-step inline confirmation ("Delete 'Team Conventions'? [Cancel] [Delete]").
- Import JSON: choose file → validate schema → merge (dedup by id, ask to overwrite if duplicated).
- Export JSON: download `sonsery-custom-skills-<date>.json`.

### 5.3 Style

- Follows `ui-3-skills.md` (row list, `.skill-item`).
- Icon button: 24×24, ghost, hover `--bg-3`.
- Editor: `--bg-2` card, `--border` border, `--r-md` radius, `--sp-3` padding.
- Reuse `.action-btn` for Save/Cancel/Import/Export.

---

## 6. Integration with the `@@` mention

The `@@prompt` mechanism already exists (reads `prompts/*.txt`). Extension:

- `MentionPromptIndex` also loads user skills from `chrome.storage.local.customSkills`.
- Items shown in the dropdown when typing `@@`: combines built-in prompts + user skills, grouped as "Prompts" / "My Skills".
- When selected:
  - Built-in `@@dev` → RPC `read` file `prompts/dev.txt`.
  - User skill `@@team-conventions` → reads directly from storage (no RPC).
- No fence wrapping, insert raw (same as `@@prompt`).

---

## 7. Invariants

- Built-in skills always exist, can't be deleted, only hidden (setting `hiddenSkills` optional — Phase 2).
- Content must not be empty (validate on save).
- Label must be unique within the user scope (not compared against built-ins to avoid confusion; but when displayed, mark "(user)" if the label duplicates a built-in).
- Import doesn't overwrite built-ins.
- Storage cap: max 50 user skills, total content ≤ 500KB (avoid storage bloat).
- `chrome.storage.local` syncs across tabs on the same machine — not across machines (that's the Pro cloud sync scope, not done yet).

---

## 8. Files to touch

| File | Change |
|---|---|
| `runctx-extension/popup/skills.js` | Load built-in + user; render sections; handle Edit/Delete/New |
| `runctx-extension/popup/skills.css` | Style sections + icon buttons + editor |
| `runctx-extension/popup/skill-editor.js` | **New** — modal/panel editor + validate |
| `runctx-extension/popup/skills-io.js` | **New** — import/export JSON |
| `runctx-extension/popup.html` | Add `<script>` for the 2 new files + section header |
| `runctx-extension/mention/core.js` | `MentionPromptIndex` loads user skills |
| `runctx-extension/manifest.json` | (unchanged if web_accessible is not used) |

---

## 9. Test plan

**UI:**
- New skill → save → item appears in "My Skills" → click injects the correct content.
- Edit skill → old content preserved, new content injected.
- Delete → confirm → item disappears + storage cleared.
- Import valid file → merge correctly.
- Import duplicate id → ask to overwrite.
- Import invalid schema → toast error, doesn't crash.
- Export → downloads correct format, re-importable.

**Mention:**
- Type `@@team` → dropdown shows the matching user skill.
- Select → insert raw content.
- Label conflict with built-in → show both, mark "(user)".

**Storage:**
- Reload extension → user skills intact.
- Exceed 50-skill cap → toast warn, don't save.
- Content > 8KB → reject on save.

---

## 10. To do

- [ ] Data model + storage helper
- [ ] "My Skills" UI section + editor
- [ ] Import/export
- [ ] Sync mention index
- [ ] Test + docs

---

## 11. Out of scope (Phase 2+)

- Hide/show built-in skills.
- Multi-user / team shared skill (cloud sync).
- Skill version history.
- Automatic skill trigger by context (e.g. auto-inject when opening a `.py` file).
- Template variables in skills (`{{file}}`, `{{branch}}`).

---

## 12. Cross links

- `ui-3-skills.md` — current Skills tab UI.
- `features-mention.md` §14 — `@@prompt` mechanism.
- `prompts/*.txt` — built-in prompt source.
- `sync-prompts.py` — build script (unchanged).
