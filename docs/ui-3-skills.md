# UI — Tab Skills

> Danh sách skill/prompt có thể inject nhanh vào input AI.

---

## 1. Vị trí & container

- Wrapper: `<div id="tab-skills" class="tab-content">`.
- Trong: `<div id="skillsList" style="display: flex; flex-direction: column; gap: 8px">` — nơi `renderSkills()` render động.
- `renderSkills()` chỉ chạy khi tab Skills được click (xem `popup/tabs.js` → case `tabName === "skills"`).

---

## 2. Skill items

Mỗi skill là 1 `<div class="skill-item">` (style inline trong `skills.js`):

- Layout: padding 10px 14px, border 1px `var(--border)`, radius 12px, background `rgba(15,23,42,0.6)`, cursor pointer, transition 160ms.
- **Hover** (JS gắn event): border `rgba(56,189,248,0.6)`, background `rgba(56,189,248,0.08)`.
- Bên trong:
  - `.skill-label` (row flex, space-between):
    - `<span>` — tên skill (kèm emoji).
    - `.skill-badge` — text "click to inject" (10px, muted, opacity 0.5).
  - `.skill-desc` — mô tả ngắn (11px, muted).

---

## 3. Danh sách skill hiện có

Sắp xếp alphabet theo label (đã bỏ emoji/ký tự đặc biệt). Hiện tại gồm 7 skill:

| ID | Label | Mô tả | Nguồn content |
|---|---|---|---|
| `dev-skill` | 👨‍💻 Dev Agent | Switch to Dev mode - code implementation | `DEV_SKILL_CONTENT` |
| `reviewer-skill` | 🔍 Reviewer Agent | Switch to Reviewer mode - code review | `REVIEWER_SKILL_CONTENT` |
| `payload-skill` | 📦 Payload Generator | Remind how to generate correct payloads | `PAYLOAD_SKILL_CONTENT` |
| `project-check-skill` | 🔧 Project Check | How to check projects by tech stack (JS, Python, .NET, Go, Rust, Java) | `PROJECT_CHECK_SKILL_CONTENT` |
| `test-writing-skill` | 🧪 Test Writing | Write tests, run single file, coverage > 90% | `TEST_WRITING_SKILL_CONTENT` |
| `refactor-skill` | 🔄 Refactor | Safe refactoring with scope analysis and verification | `REFACTOR_SKILL_CONTENT` |
| `debugging-skill` | 🐛 Debugging | Debug with logs, read stack trace, fix errors | `DEBUGGING_SKILL_CONTENT` |

- Mọi constant được expose qua `window.__RUNCTX_POPUP__` trong `prompts.js`.
- Nếu constant `undefined` → fallback string ngắn (xem code `skills.js`).

---

## 4. Hành vi click

Khi click 1 skill item:

1. Lấy tab active. Nếu không có → toast "No active tab".
2. Lấy `skill.content`; nếu rỗng → tạo prompt fallback.
3. Đảm bảo kết thúc bằng `\n`.
4. Đọc nội dung hiện tại của input AI (`getCurrentInputContent`).
   - Nếu input đang có text → nối thêm: `current + "\n\n" + skill.content`.
   - Nếu trống → chỉ dùng skill content.
5. `estimateTokens(finalText)`.
6. Gửi `RUNCTX_TRACK_PAYLOAD` để cộng vào Stats (label = `Skill: <label>`).
7. Gọi `injectContext(tab.id, finalText)`:
   - Thành công → toast success "✅ <label> added (N tokens)".
   - Thất bại → toast info "📋 <label> copied (N tokens)".

---

## 5. Ràng buộc cho redesign

- Container phải giữ id `skillsList`.
- JS render dựa vào class `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`. Nếu đổi tên phải update `skills.js`.
- Hover effect đang set bằng JS (không phải CSS thuần) — có thể chuyển sang CSS nếu cập nhật `skills.js` bỏ event listener.
- Không hard-code số lượng skill — list render động từ mảng trong `skills.js`.
