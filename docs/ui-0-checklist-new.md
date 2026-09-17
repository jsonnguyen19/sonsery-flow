# UI Redesign Checklist (NEW) — Hợp đồng UI ↔ Logic

> Bản đề xuất redesign. **Vẫn giữ nguyên 100% hợp đồng kỹ thuật** ở bản gốc (`ui-0-checklist.md`); file này chỉ bổ sung **quy ước visual mới** và **component tokens** để dev/designer bám theo.

---

## 0. Triết lý thiết kế mới

- **Technical, không "game màu".** Nền tối trung tính (near-black/zinc), không dùng cyan `rgba(56,189,248,…)` tràn lan.
- **Accent có chủ đích.** Chỉ 1 accent chính (indigo/violet dịu) + 1 accent phụ cho trạng thái (emerald cho success, amber cho warning, rose cho danger).
- **Phân cấp bằng typography + spacing**, không bằng viền/màu.
- **Component rõ vai trò**: switch ≠ button ≠ segmented ≠ select. Không dùng chung 1 kiểu nút cho mọi thứ.
- **Premium = restraint**: bo góc vừa (8–12px), border 1px mảnh, shadow rất nhẹ, hover tinh tế, không glow.

---

## 1. Design tokens (định nghĩa trong `base.css`)

### 1.1 Màu — Surfaces (neutral scale)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--bg-0` | `#0a0a0b` | Nền ngoài cùng của panel |
| `--bg-1` | `#111113` | Card/section chính |
| `--bg-2` | `#18181b` | Ô con, input, item |
| `--bg-3` | `#1f1f23` | Hover surface |

### 1.2 Màu — Text & Border

| Token | Giá trị |
|---|---|
| `--text` | `#f4f4f5` |
| `--text-dim` | `#a1a1aa` |
| `--text-mute` | `#71717a` |
| `--border` | `#27272a` |
| `--border-strong` | `#3f3f46` |

### 1.3 Màu — Accent & trạng thái

| Token | Giá trị | Vai trò |
|---|---|---|
| `--accent` | `#6366f1` | Primary action, active tab, focus |
| `--accent-soft` | `rgba(99,102,241,0.14)` | Nền nhấn nhẹ |
| `--success` | `#10b981` | Output, ON, pin |
| `--warning` | `#f59e0b` | Cảnh báo |
| `--danger` | `#f43f5e` | Clear/Reset |
| `--info` | `#0ea5e9` | Inject / context |

> **Bỏ hoàn toàn** `rgba(56,189,248,…)` (cyan cũ). Mọi nơi trước dùng cyan → chuyển sang `--accent` hoặc `--info` tuỳ ngữ nghĩa.

### 1.4 Spacing (thang 4px)

`--sp-1:4px` `--sp-2:8px` `--sp-3:12px` `--sp-4:16px` `--sp-5:20px` `--sp-6:24px`

### 1.5 Radius

`--r-sm:6px` `--r-md:8px` `--r-lg:12px` `--r-full:999px`

### 1.6 Typography

- Font stack: `ui-sans-serif, -apple-system, "Segoe UI", Inter, sans-serif`
- Mono (ID, token, payload): `ui-monospace, "JetBrains Mono", SFMono-Regular, monospace`
- Scale: `--fs-xs:11px` `--fs-sm:12px` `--fs-md:13px` `--fs-lg:15px` `--fs-xl:18px`
- Weight: 400 / 500 / 600 (không dùng 800 nữa — nặng nề).

### 1.7 Shadow / focus

- `--shadow-1: 0 1px 2px rgba(0,0,0,0.4)`
- `--shadow-2: 0 4px 12px rgba(0,0,0,0.35)`
- Focus ring: `0 0 0 2px var(--bg-1), 0 0 0 3px var(--accent)`

---

## 2. Quy ước component mới

| Thành phần | Kiểu mới | Ghi chú |
|---|---|---|
| Primary action | Button phẳng, `--accent` nền, radius `--r-md` | Inject, Send |
| Secondary action | Button viền `--border-strong`, nền trong suốt | Copy, Paste, Pin |
| Danger action | Button viền `--danger` mờ, text `--danger` | Clear, Reset |
| Role button | Segmented control 2 nút dính liền | Set Dev / Set Reviewer |
| Automation toggle | Switch chuẩn iOS (track `--accent` khi ON) | `#automation` |
| Select | Select native style hoá: nền `--bg-2`, border `--border`, radius `--r-md` | 5 select trong Settings |
| Stat card | Card `--bg-2`, label `--text-mute` uppercase tracking nhẹ, số dùng mono | Tab Stats |
| Skill item | Row list (không phải card rời), chia bằng `--border`, hover `--bg-3` | Tab Skills |
| Section header | `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em | Thay heading emoji cũ |

---

## 3. Ràng buộc kỹ thuật (KHÔNG được đổi)

Toàn bộ mục 1→11 trong `ui-0-checklist.md` gốc vẫn hiệu lực:

- Tab: `.tab-btn[data-tab]`, `.tab-content`, `#tab-{flow,skills,stats,settings}`.
- Header: `#badge`, `#statusEl`.
- Flow: `#manualControls`, `#copyBtn`, `#pasteBtn`, `#sendBtn`, `#automation`, `#clearToolsBtn`, `#setDevBtn`, `#setReviewerBtn`, `#roleStatus`, `.role-indicator.{dev,reviewer,none}`, `#injectSelect` (value `agentctx|dev|reviewer`), `#injectBtn`, `#pinTabBtn`.
- Skills: `#skillsList`, `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`.
- Stats: `.stats-grid`, `.stat`, `#sessionTokens`, `#inputTokens`, `#outputTokens`, `#inputBar`, `#outputBar`, `#opCount`, `#avgTokens`, `#resetTokensBtn`; giữ class `.fill.input/.output/.zero`.
- Settings: `#showToasts`, `#speedModeSelect`, `#shellSelect`, `#techStackSelect`, `#pmSelect`, `#maxResponseLength` — **option value giữ nguyên**.
- Storage keys & message types: giữ nguyên.
- Thứ tự load script: giữ nguyên, **trừ ngoại lệ có kiểm soát**: `popup/terminal.js` (tính năng Terminal Logs) chèn **sau `popup/tabs.js`, trước `popup.js`** — vì `tabs.js` cần gọi `window.__RUNCTX_POPUP__.startTerminalPolling()` / `.stopTerminalPolling()` do `terminal.js` expose. CSS mới `popup/terminal.css` chèn sau `popup/project.css`. Xem `docs/ui-terminal-logs.md` §4.

---

## 4. Nguyên tắc áp dụng

1. Chỉ sửa CSS/markup tĩnh, **không sửa JS logic**. Ngoại lệ: bỏ event hover trong `skills.js` (chuyển sang CSS) — optional.
2. Mọi màu mới phải đi qua token, **không hard-code hex** trong component.
3. Inline style do JS set (`#pinTabBtn`, `.fill` width, badge) vẫn giữ, nhưng giá trị màu sẽ map sang token mới — cập nhật ở JS tương ứng khi cần.
4. Giữ dark-only (panel extension vốn dark). Không thêm light theme.
