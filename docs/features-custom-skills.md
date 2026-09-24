# Custom Skills — User tự định nghĩa skill

> Cho user thêm/sửa/xoá skill riêng, inject nhanh vào composer qua tab Skills + `@@<name>` trong mention. Ngày tạo: 2026-09-24 · Trạng thái: DESIGN (chưa code)

---

## 1. Vấn đề

Tab Skills hiện có 6 skill **hardcode** trong `runctx-extension/popup/skills.js`:

- `todo-task`, `dev-skill`, `reviewer-skill`, `payload-skill`, `e2e-crud-skill`, `e2e-switch-agents`.

Content lấy từ biến global (`TODO_TASK_CONTENT`, `DEV_SKILL_CONTENT`, ...) do `sync-prompts.py` bơm từ `prompts/*.txt`.

**Hệ quả:**

- Muốn thêm skill mới → phải sửa code `skills.js` + `sync-prompts.py` + `prompts/` → rebuild extension.
- User không thể tự thêm prompt cá nhân (vd "quy ước code của team", "template PR description").
- Không tái dùng được workflow đã refine.

---

## 2. Mục tiêu

1. **Cho user tự thêm skill** qua UI tab Skills (không cần đụng code).
2. **Sửa / xoá / duplicate skill** dễ dàng.
3. **Phân biệt rõ** skill built-in (không sửa được, có thể disable) vs skill user (sửa/xoá được).
4. **Sync vào mention** — gõ `@@<skill-name>` chèn content, cùng cơ chế `@@prompt` hiện có.
5. **Import / export** JSON để share giữa máy / với team.

---

## 3. Nguyên tắc thiết kế

1. **Backward compatible** — 6 skill built-in giữ nguyên, không mất.
2. **Storage là single source** — user skill lưu trong `chrome.storage.local.customSkills` (array).
3. **Additive** — thêm nút "+ New skill" và Edit/Delete trên item user; skill built-in không có nút Edit.
4. **Không sync qua file** — dùng Chrome storage (extension đã có quyền). Không cần đụng `prompts/` folder.
5. **ID ổn định** — user skill có `id: 'user:<slug>'`; slug từ label, dedup với built-in.

---

## 4. Data model

```js
// chrome.storage.local.customSkills
[
  {
    "id": "user:team-conventions",
    "label": "Team Conventions",
    "description": "Quy ước code của team X",
    "content": "# Team Conventions\n\n- ...",
    "source": "user",
    "createdAt": 1790208053903,
    "updatedAt": 1790208053903
  }
]
```

- `id`: luôn prefix `user:` để phân biệt với built-in.
- `source`: `user` | `builtin` (builtin chỉ có trong code, không lưu storage).
- `content`: markdown/text thuần, giới hạn 8KB (đồng bộ với mention file cap).

---

## 5. UI — Tab Skills mở rộng

### 5.1 Layout mới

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
│ │ Team Conventions          INJECT →  ✎  ✕ │ │  ← có edit/delete
│ │ Quy ước code của team X                  │ │
│ │                                          │ │
│ │ (No custom skills yet)                   │ │  ← empty state
│ └──────────────────────────────────────────┘ │
│                                              │
│ [ Import JSON ]  [ Export JSON ]             │
└──────────────────────────────────────────────┘
```

### 5.2 Chi tiết

- Section `Built-in`: list cũ, không có nút Edit/Delete.
- Section `My Skills`: list user skill, mỗi item hover hiện 2 nút icon `✎` (edit) + `✕` (delete).
- Nút `[+ New skill]` → mở editor.
- Editor = inline panel hoặc modal:
  - Input: Label (max 40 char).
  - Input: Description (max 120 char).
  - Textarea: Content (max 8KB, đếm ký tự).
  - Preview: render markdown đơn giản.
  - Nút Save / Cancel.
- Delete: confirm 2 bước inline ("Delete 'Team Conventions'? [Cancel] [Delete]").
- Import JSON: chọn file → validate schema → merge (dedup theo id, hỏi overwrite nếu trùng).
- Export JSON: download `sonsery-custom-skills-<date>.json`.

### 5.3 Style

- Tuân theo `ui-3-skills.md` (row list, `.skill-item`).
- Nút icon: 24×24, ghost, hover `--bg-3`.
- Editor: card `--bg-2`, border `--border`, radius `--r-md`, padding `--sp-3`.
- Tái dùng `.action-btn` cho Save/Cancel/Import/Export.

---

## 6. Tích hợp với mention `@@`

Đã có cơ chế `@@prompt` (đọc `prompts/*.txt`). Mở rộng:

- `MentionPromptIndex` load thêm user skill từ `chrome.storage.local.customSkills`.
- Item hiển thị trong dropdown khi gõ `@@`: gộp built-in prompt + user skill, phân nhóm "Prompts" / "My Skills".
- Khi chọn:
  - Built-in `@@dev` → RPC `read` file `prompts/dev.txt`.
  - User skill `@@team-conventions` → đọc trực tiếp từ storage (không RPC).
- Không bọc fence, chèn raw (giống `@@prompt`).

---

## 7. Bất biến

- Skill built-in luôn tồn tại, không xoá được, chỉ có thể ẩn (setting `hiddenSkills` optional — Phase 2).
- Content không được rỗng (validate khi save).
- Label phải unique trong scope user (không so với built-in để tránh confusion; nhưng khi hiển thị ghi rõ "(user)" nếu trùng label built-in).
- Import không overwrite built-in.
- Storage cap: max 50 user skill, tổng content ≤ 500KB (tránh phình storage).
- `chrome.storage.local` sync giữa các tab cùng máy — không sync giữa máy (đó là scope Pro cloud sync, chưa làm).

---

## 8. File sẽ chạm

| File | Thay đổi |
|---|---|
| `runctx-extension/popup/skills.js` | Load built-in + user; render section; handler Edit/Delete/New |
| `runctx-extension/popup/skills.css` | Style section + icon buttons + editor |
| `runctx-extension/popup/skill-editor.js` | **Mới** — modal/panel editor + validate |
| `runctx-extension/popup/skills-io.js` | **Mới** — import/export JSON |
| `runctx-extension/popup.html` | Thêm `<script>` cho 2 file mới + section header |
| `runctx-extension/mention/core.js` | `MentionPromptIndex` load user skill |
| `runctx-extension/manifest.json` | (không đổi nếu không dùng web_accessible) |

---

## 9. Test plan

**UI:**
- New skill → save → item xuất hiện trong "My Skills" → click inject đúng content.
- Edit skill → content cũ giữ, content mới inject được.
- Delete → confirm → item biến mất + xoá storage.
- Import file hợp lệ → merge đúng.
- Import file trùng id → hỏi overwrite.
- Import file sai schema → toast error, không crash.
- Export → download đúng format, import lại được.

**Mention:**
- Gõ `@@team` → dropdown hiện user skill khớp.
- Chọn → chèn raw content.
- Xung đột label với built-in → hiện cả 2, ghi rõ "(user)".

**Storage:**
- Reload extension → user skill còn nguyên.
- Vượt cap 50 skill → toast warn, không save.
- Content > 8KB → reject khi save.

---

## 10. Việc cần làm

- [ ] Data model + storage helper
- [ ] UI section "My Skills" + editor
- [ ] Import/export
- [ ] Sync mention index
- [ ] Test + docs

---

## 11. Không nằm trong scope (Phase 2+)

- Ẩn/hiện built-in skill.
- Multi-user / team shared skill (cloud sync).
- Version history skill.
- Skill trigger tự động theo context (vd auto-inject khi mở file `.py`).
- Template variable trong skill (`{{file}}`, `{{branch}}`).

---

## 12. Link chéo

- `ui-3-skills.md` — UI tab Skills hiện tại.
- `features-mention.md` §14 — `@@prompt` mechanism.
- `prompts/*.txt` — built-in prompt source.
- `sync-prompts.py` — build script (không đổi).
