# UI — Tab Terminal

> Tab xem log (view-only) stdout/stderr của `watchctx` ngay trong side panel.
> Tài liệu này mô tả **visual spec**; pipeline backend xem `ui-terminal-logs.md`.

---

## 1. Vị trí trong panel

Tab Terminal nằm giữa **Project** và **Skills**:

```
┌───────────────────────────────────────────────────────┐
│ TABS — segmented control full width                   │
│  [Flow][Project][Terminal][Skills][Stats][Settings]   │
└───────────────────────────────────────────────────────┘
```

- `data-tab="terminal"`, content `#tab-terminal`.
- Prefix class riêng: `.term-*` (không dùng global class ngoài `.action-btn`, `.section-header`).

---

## 2. Cấu trúc thị giác (top → bottom)

```
┌────────────────────────────────────────┐
│ LOGS                    ● LIVE / ○ IDLE│  ← .term-header
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ [INFO] payload received            │ │  ← .term-viewport
│ │ [SUCCESS] shell exit 0             │ │     (nền --bg-0)
│ │ [ERROR] read: file not found       │ │
│ │ ...                                │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│ [ Clear ][ Copy ][ Auto-scroll ]       │  ← .term-actions
└────────────────────────────────────────┘
```

---

## 3. Chi tiết từng khối

### 3.1 `#tab-terminal`

- `padding: var(--sp-3)`, `gap: var(--sp-2)` (mật độ dày hơn tab Flow/Skills).
- `.active`: `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden`.

### 3.2 `.term-header`

- Row flex, space-between, `align-items: center`.
- Trái: `.section-header` — text `LOGS` (uppercase, `--fs-xs`, `--text-mute`).
- Phải: `.term-live` — indicator trạng thái:
  - Font mono, `--fs-xs`, `--text-dim`.
  - Text `LIVE` (khi đang poll) / `IDLE` (khi dừng).
  - Dot 7px `.term-live-dot`:
    - `.on`: `background: var(--success)` + `box-shadow: 0 0 6px var(--success)`.
    - `.off`: `background: var(--text-mute)`.

> ⚠️ **Ngoại lệ glow có kiểm soát.** `ui-0-checklist.md` §0 quy định "không glow". Nhưng `.term-live-dot.on` **được phép** glow nhẹ vì đây là **trạng thái sống (liveness indicator)** — ngữ nghĩa khác với "trang trí". Glow chỉ áp dụng cho dot này, KHÔNG lan sang thành phần khác.

### 3.3 `.term-viewport`

- `flex: 1`, `min-height: 0`, `overflow-y: auto`.
- Nền `--bg-0` (tối hơn các tab khác — tạo cảm giác "terminal riêng", tách khỏi card `--bg-1`).
- Border 1px `--border`, radius `--r-md`.
- Padding `var(--sp-2) var(--sp-3)`.

### 3.4 `#termOutput`

- `<pre>` (giữ whitespace gốc từ log).
- Font mono `--font-mono`, `--fs-xs`, line-height 1.5.
- Màu mặc định `--text-dim`.
- `white-space: pre-wrap`, `word-break: break-word`.

### 3.5 Semantic line classes

Backend (`runctx/ui.py`) in sẵn prefix; `terminal.js` map prefix → class:

| Class | Màu | Ý nghĩa |
|---|---|---|
| `.term-line-error` | `--danger` | dòng `[ERROR]` |
| `.term-line-warn` | `--warning` | dòng `[WARN]` |
| `.term-line-info` | `--info` | dòng `[INFO]` |
| `.term-line-success` | `--success` | dòng `[SUCCESS]` |
| `.term-line-box` | `--text-mute` | viền box ASCII |
| `.term-line-payload` | `--accent` / weight 600 | dòng payload header |
| `.term-line-result-ok` | `--success` / weight 600 | result success header |
| `.term-line-result-fail` | `--danger` / weight 600 | result fail header |
| `.term-line-status` | `--text` | dòng status thường |
| `.term-line-dropped` | `--warning` + italic | dòng thông báo bị ring buffer drop |

- `#termEmpty`: `--text-mute`, italic, `--fs-xs`, căn giữa, padding `--sp-5` (khi chưa có log).

### 3.6 `.term-actions`

- Row flex, gap `--sp-1`, `flex-shrink: 0`.
- Chứa 2-3 `.action-btn` (Clear / Copy / Auto-scroll) — tất cả **secondary** (không primary vì không có action chính).
- Mỗi `.action-btn`: `flex: 1`, padding 5px 10px, `--fs-xs`.

---

## 4. Ràng buộc kỹ thuật

- **View-only**: KHÔNG có input, KHÔNG Ctrl+C, KHÔNG gửi lệnh.
- Poll qua `window.__RUNCTX__.startTerminalPolling()` / `.stopTerminalPolling()` (do `popup/terminal.js` expose).
- CSS load order: `terminal.css` **sau** `project.css`.
- JS load order: `terminal.js` **sau** `tabs.js`, **trước** `popup.js` (vì `tabs.js` cần gọi `startTerminalPolling`).

---

## 5. Files liên quan

| File | Vai trò |
|---|---|
| `popup.html` | `#tab-terminal`, `#termOutput`, `#termEmpty` |
| `popup/terminal.js` | Poll `/log`, render line + class map |
| `popup/tabs.css` | `.tab-btn`, `.tab-content` |
| `popup/terminal.css` | Toàn bộ visual `.term-*` |
| `runctx/ui.py` | In log với prefix `[INFO]/[WARN]/[ERROR]/...` |
| `runctx/state.py` | Ring buffer `append_log` / `get_log_since` |
| `runctx/bridge.py` | `GET /log?since=N&limit=M` |
| `docs/ui-terminal-logs.md` | Pipeline backend chi tiết |
