# UI Overview — Sonsery Flow

> Mô tả **diện mạo** tổng thể của side panel extension. Nguồn sự thật duy nhất — không còn bản gốc tách riêng.

---

## 1. Định hướng

- Bỏ cảm giác "extension demo màu xanh": nền xanh-đen + cyan glow → **near-black trung tính + accent indigo**.
- Bỏ emoji rải rác trong heading section → dùng **icon đơn sắc 14px** hoặc **label text uppercase**.
- Bỏ bo góc lớn 14–16px → **8–12px** cho cảm giác "tool kỹ thuật".
- Bỏ font weight 800 → **600 tối đa**.
- Panel vẫn **Side Panel**, width mặc định của Chrome (~360–400px).

---

## 2. Cấu trúc layout mới

```
┌───────────────────────────────────────────┐
│ HEADER (sticky, bg-1, border-bottom)      │
│  Sonsery Flow            ● ON / ○ OFF     │
│  statusEl (mono 11px, text-mute)          │
├───────────────────────────────────────────┤
│ TABS — segmented control full width       │
│  [ Flow ][ Project ][ Terminal ][ Chat ]  │
│  [ Skills ][ Stats ][ History ][ Settings ]│
│  (active = accent-soft + text sáng)       │
├───────────────────────────────────────────┤
│ TAB CONTENT (scroll riêng)                │
│  #tab-flow / #tab-project / #tab-terminal │
│  #tab-chat / #tab-skills / #tab-stats /   │
│  #tab-history / #tab-settings             │
└───────────────────────────────────────────┘
```

### 2.1 Header

- Cao 56px, `background: var(--bg-1)`, `border-bottom: 1px solid var(--border)`.
- Title: `--fs-lg` / 600 / `--text`, tracking -0.01em.
- Subtitle: `--fs-xs` / `--text-mute`.
- Badge `#badge`: **dot + text** thay vì pill màu:
  - ON: `●` `--success` + text "ON" (`--fs-xs`, mono).
  - OFF: `○` `--text-mute` + text "OFF".
- `#statusEl`: mono `--fs-xs`, `--text-mute`, max 2 dòng, ellipsis.

### 2.2 Tabs

- Container là **segmented control**: 1 khối `--bg-2`, radius `--r-md`, padding 2px, 4 nút chia đều.
- `.tab-btn`:
  - Nền trong suốt, text `--text-dim`, `--fs-sm` / 500.
  - `.active`: nền `--bg-1`, text `--text`, radius `--r-sm`, shadow `--shadow-1`.
- **Bỏ emoji** trong tab label (⚡🧠📊⚙️) → chỉ chữ, hoặc icon 14px bên trái.
- Không gạch chân, không màu cyan.

### 2.3 Tab content

- Padding `--sp-4`. `gap` dọc `--sp-4`.
- Section chia bằng `border-top: 1px solid var(--border)` + padding-top `--sp-4`.
- Section header: `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em, margin-bottom `--sp-2`.

---

## 3. Bảng đối chiếu cảm giác cũ → mới

| Khía cạnh | Cũ | Mới |
|---|---|---|
| Nền | xanh-đen (slate) | zinc/near-black |
| Accent | cyan `#38bdf8` | indigo `#6366f1` |
| Viền | `--border` mờ | `--border` rõ hơn, 1px |
| Bo góc | 12–16px | 6–12px |
| Font weight | 800 | 600 |
| Heading | emoji + text | uppercase micro-label hoặc icon mono |
| Nút | pill lớn, glow | phẳng, viền mảnh, không glow |
| Hover | cyan bg | `--bg-3` |

---

## 4. Thứ tự CSS load (đề xuất)

`base.css → common.css → tabs.css → skills.css → stats.css → roles.css → buttons.css → project.css → terminal.css → chat.css → history.css`

> Thứ tự này **KHÔNG đổi**; file CSS mới của tab mới chèn **cuối** (sau `history.css`). Chi tiết xem `ui-0-checklist.md` §3.1.
>
> **Tab hiện có (8):** Flow · Project · Terminal · Chat · Skills · Stats · History · Settings.
> Prefix class theo tab: `.proj-*`, `.term-*`, `.chat-*`, `.hist-*`, `.skill-*`, `.stat-*` (các tab cũ dùng class global — legacy, không nhân rộng).

---

## 5. Không đổi

- Toàn bộ ID/class/data-tab/option value/storage key/message type/script order — xem `ui-0-checklist.md`.
- Hành vi ẩn/hiện `#manualControls`, active role, badge ON/OFF.

---

## 6. Tài liệu liên quan

- Component style guide: `ui-9-component-library.md`.
- Sub-tab pattern: `ui-10-subtab-pattern.md`.
- Tab Terminal: `ui-8-terminal-tab.md`.
- Tab Project: `ui-7-project.md`.
- Tab Chat: `ui-11-chat-tab.md`.
- Hợp đồng UI ↔ Logic: `ui-0-checklist.md`.
