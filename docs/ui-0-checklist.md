# UI Checklist — Hợp đồng UI ↔ Logic

> Hợp đồng kỹ thuật giữa UI và logic, kèm **quy ước visual** và **component tokens** để dev/designer bám theo. Đây là nguồn sự thật duy nhất — không còn bản gốc tách riêng.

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

Token font (dùng qua `var(--font-sans)` / `var(--font-mono)`, **không hard-code font stack** trong component):

| Token | Giá trị |
|---|---|
| `--font-sans` | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif` |
| `--font-mono` | `ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace` |

- Mono dùng cho: ID, token, payload, số liệu Stats, log Terminal, role status, badge text, select-arrow, viewer title.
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

## 3. Quy ước class & prefix (BẮT BUỘC)

- **Mỗi tab mới PHẢI có prefix class riêng** `<tab>-*` cho mọi class riêng của tab đó (không đụng global).
  - Tab Project: `.proj-*` ✅
  - Tab Terminal: `.term-*` ✅
  - Tab Flow / Skills / Stats: dùng class global từ trước (`.skill-item`, `.stat`, `.row`) — **legacy, không nhân rộng** cho tab mới.
- **Class global chỉ thêm mới khi dùng ở ≥2 tab.** Ví dụ `.action-btn`, `.section-header`, `.row`, `.label` là global hợp lệ.
- **Không hard-code hex** trong component — luôn qua token (ngoại lệ duy nhất: `#ffffff` cho thumb switch, `rgba(0,0,0,*)` cho shadow).

### 3.1 Thứ tự load CSS (popup.html)

```
base.css → common.css → tabs.css → skills.css → stats.css → roles.css → buttons.css → project.css → terminal.css → chat.css → history.css
```

- `project.css` và `terminal.css` load **sau** `buttons.css` để có thể override `.action-btn` khi cần (như `.proj-btn-group .action-btn`).
- File CSS mới của tab mới → chèn **cuối danh sách** (sau `terminal.css`/`chat.css`).
- **Không** chèn CSS mới vào giữa — tránh phá cascade hiện có.

### 3.2 Thứ tự load JS (content_scripts trong manifest.json)

Xem `manifest.json` — thứ tự JS trong content_scripts là contract. Khi thêm tab mới:
- Script JS mới (dạng `popup/<name>.js` không thuộc content script) chèn **sau `tabs.js`, trước `popup.js`** trong `popup.html`.
- Xem `ui-9-component-library.md` §10 checklist đầy đủ.

---

## 3.3 Ràng buộc kỹ thuật (KHÔNG được đổi)

Toàn bộ mục 1→11 trong `ui-0-checklist.md` gốc vẫn hiệu lực:

- Tab: `.tab-btn[data-tab]`, `.tab-content`, `#tab-{flow,skills,stats,settings}`.
- Header: `#badge`, `#statusEl`.
- Flow: `#manualControls`, `#copyBtn`, `#pasteBtn`, `#sendBtn`, `#automation`, `#clearToolsBtn`, `#setDevBtn`, `#setReviewerBtn`, `#roleStatus`, `.role-indicator.{dev,reviewer,none}`, `#injectSelect` (value `agentctx|dev|reviewer`), `#injectBtn`, `#pinTabBtn`.
- Skills: `#skillsList`, `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`.
- Stats: `.stats-grid`, `.stat`, `#sessionTokens`, `#inputTokens`, `#outputTokens`, `#inputBar`, `#outputBar`, `#opCount`, `#avgTokens`, `#resetTokensBtn`; giữ class `.fill.input/.output/.zero`.
- Settings: `#showToasts`, `#speedModeSelect`, `#shellSelect`, `#techStackSelect`, `#pmSelect`, `#maxResponseLength` — **option value giữ nguyên**.
- Storage keys & message types: giữ nguyên.
- Thứ tự load script: xem §3.1 (CSS) và §3.2 (JS). Ngoại lệ có kiểm soát: `popup/terminal.js` chèn **sau `popup/tabs.js`, trước `popup.js`** — vì `tabs.js` cần gọi `window.__RUNCTX_POPUP__.startTerminalPolling()` / `.stopTerminalPolling()` do `terminal.js` expose. CSS `popup/terminal.css` chèn sau `popup/project.css`.
- Ngoại lệ **glow**: `.term-live-dot.on` và `.chat-live-dot.on` được phép `box-shadow: 0 0 6px var(--success)` vì là liveness indicator. Không nhân rộng. Xem `ui-8-terminal-tab.md` §3.2 và `ui-11-chat-tab.md` §3.2.
- Ngoại lệ load order JS: `popup/chat.js` chèn **sau `popup/terminal.js`, trước `popup.js`** — vì `tabs.js` cần gọi `window.__RUNCTX_POPUP__.setChatTabActive()` do `chat.js` expose. CSS `popup/chat.css` chèn sau `popup/terminal.css`.
- `popup/history.js` chèn **sau `popup/chat.js`, trước `popup/mobile-token.js`** — expose `loadHistory()` cho `tabs.js`. CSS `popup/history.css` chèn sau `popup/chat.css`, trước `popup/mobile-token.css`. Tab History là **secondary**, tự động rơi vào overflow menu `⋯` khi popup <450px.

---

## 4. Tài liệu liên quan

| Doc | Nội dung |
|---|---|
| `ui-1-overview.md` | Layout tổng, header, tabs |
| `ui-2-flow.md` | Tab Flow (automation, role, inject) |
| `ui-3-skills.md` | Tab Skills (row list) |
| `ui-4-stats.md` | Tab Stats (stat card, bar) |
| `ui-5-settings.md` | Tab Settings (select, switch) |
| `ui-6-toast.md` | Toast system (in-tab) |
| `ui-7-project.md` | Tab Project (git, tree, search, viewer) |
| `ui-8-terminal-tab.md` | Tab Terminal (log viewer, semantic line) |
| `ui-11-chat-tab.md` | Tab Chat (mirror DeepSeek chat DOM, HTML viewer) |
| **`ui-9-component-library.md`** | **Style guide thực hành — code snippet cho mọi component + checklist thêm tab mới** |
| **`ui-10-subtab-pattern.md`** | **Sub-tab vs tab chính vs segmented — khi nào dùng cái nào** |
| `ui-terminal-logs.md` | Pipeline backend log (ring buffer, hook, endpoint) |

---

## 5. Nguyên tắc áp dụng

1. Chỉ sửa CSS/markup tĩnh, **không sửa JS logic**. Ngoại lệ: bỏ event hover trong `skills.js` (chuyển sang CSS) — optional.
2. Mọi màu mới phải đi qua token, **không hard-code hex** trong component.
3. Inline style do JS set (`#pinTabBtn`, `.fill` width, badge) vẫn giữ, nhưng giá trị màu sẽ map sang token mới — cập nhật ở JS tương ứng khi cần.
4. Giữ dark-only (panel extension vốn dark). Không thêm light theme.
5. Khi thêm component/tab mới → **bắt buộc** đọc `ui-9-component-library.md` và tuân theo checklist §10 ở đó.
