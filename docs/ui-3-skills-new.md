# UI (NEW) — Tab Skills

> Danh sách skill chuyển từ "card rời" sang **row list phẳng**, cảm giác technical.

---

## 1. Cấu trúc mới

- `#skillsList` giữ nguyên là container flex column, gap = 0.
- **Bọc trong 1 khối** `--bg-2`, border `--border`, radius `--r-md`, `overflow: hidden`.
- Mỗi `.skill-item` là **row** (không phải card):
  - Padding: 10px 12px.
  - `border-bottom: 1px solid var(--border)` — item cuối bỏ border.
  - Radius: 0 (khối cha bo).
  - Background: trong suốt → hover `--bg-3`.
  - **Bỏ transition 160ms + hover do JS** → chuyển sang CSS thuần (`:hover`). Cần xoá event listener trong `skills.js` (optional).

---

## 2. Bên trong mỗi item

```
┌──────────────────────────────────────────┐
│  Dev Agent                    INJECT →   │
│  Switch to Dev mode - implementation     │
└──────────────────────────────────────────┘
```

- `.skill-label` (row, space-between):
  - Left: tên skill — `--fs-sm` / 500 / `--text`. **Bỏ emoji** ở đầu.
  - Right: `.skill-badge` — text `INJECT` (`--fs-xs`, uppercase, `--text-mute`, letter-spacing 0.06em). Opacity 1 (không mờ 0.5 như cũ). Khi hover item → badge chuyển `--accent`.
- `.skill-desc`: `--fs-xs`, `--text-mute`, line-height 1.4.

---

## 3. Icon (tuỳ chọn)

- Nếu muốn giữ phân loại: dùng **icon đơn sắc 14px** bên trái tên (không emoji màu).
- Icon theo skill:
  - `dev-skill` → code icon
  - `reviewer-skill` → eye/search icon
  - `payload-skill` → box icon
  - `project-check-skill` → folder icon
  - `test-writing-skill` → flask icon
  - `refactor-skill` → refresh icon
  - `debugging-skill` → bug icon
- Nếu không có icon set sẵn → bỏ hẳn, chỉ dùng text.

---

## 4. Danh sách skill (giữ nguyên)

7 skill như bản gốc; **chỉ đổi label hiển thị bỏ emoji**:

| ID | Label mới | Mô tả |
|---|---|---|
| `dev-skill` | Dev Agent | Switch to Dev mode — code implementation |
| `reviewer-skill` | Reviewer Agent | Switch to Reviewer mode — code review |
| `payload-skill` | Payload Generator | Remind how to generate correct payloads |
| `project-check-skill` | Project Check | How to check projects by tech stack |
| `test-writing-skill` | Test Writing | Write tests, run single file, coverage > 90% |
| `refactor-skill` | Refactor | Safe refactoring with scope analysis |
| `debugging-skill` | Debugging | Debug with logs, read stack trace, fix errors |

> ⚠️ Nếu đổi label trong `skills.js`, cần cập nhật cả nơi khác nếu có reference (thực tế label chỉ dùng để hiển thị + toast).

---

## 5. Ràng buộc giữ nguyên

- Container `#skillsList`.
- Class `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`.
- Render động — không hard-code trong HTML.
- Hover: nếu chuyển sang CSS, phải xoá event `mouseenter/mouseleave` trong `skills.js` để tránh chồng.
