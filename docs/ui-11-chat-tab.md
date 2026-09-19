# UI — Tab Chat

> Tab mirror DOM chat của DeepSeek (view-only) trong side panel.
> Cùng pipeline tinh thần với tab Terminal, nhưng render **HTML messages** thay vì log lines.

---

## 1. Vị trí trong panel

Tab Chat nằm giữa **Terminal** và **Skills**:

```
┌───────────────────────────────────────────────────────┐
│ TABS — segmented control full width                   │
│ [Flow][Project][Terminal][Chat][Skills][Stats][Settings]│
└───────────────────────────────────────────────────────┘
```

- `data-tab="chat"`, content `#tab-chat`.
- Prefix class riêng: `.chat-*` (không dùng global class ngoài `.action-btn`, `.section-header`).

---

## 2. Cấu trúc thị giác (top → bottom)

```
┌────────────────────────────────────────┐
│ DEEPSEEK CHAT           ● LIVE / ○ IDLE│  ← .chat-header
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ [You] user message bubble          │ │  ← .chat-viewport
│ │ [DeepSeek] markdown response       │ │     (nền --bg-0)
│ │ ...                                │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│ [ Refresh ][ Bottom ][ Clear view ]    │  ← .chat-actions
└────────────────────────────────────────┘
```

---

## 3. Chi tiết khối

### 3.1 `#tab-chat`

- `padding: var(--sp-3)`, `gap: var(--sp-2)` — dày hơn tab Flow/Skills, đồng bộ Terminal.
- `.active`: `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden`.

### 3.2 `.chat-header`

- Row flex, space-between.
- Trái: `.section-header` — text `DEEPSEEK CHAT` (uppercase, `--fs-xs`, `--text-mute`).
- Phải: `.chat-live` — indicator:
  - Font mono, `--fs-xs`, `--text-dim`.
  - Text `LIVE` / `IDLE` / `OFFLINE`.
  - Dot 7px `.chat-live-dot` — `.on` dùng `--success` + glow nhẹ (kế thừa ngoại lệ `.term-live-dot.on`; chỉ dùng cho tab Chat).

### 3.3 `.chat-viewport`

- `flex: 1`, `min-height: 0`, `overflow-y: auto`.
- Nền `--bg-0` (tối hơn card `--bg-1`, đồng bộ Terminal — tạo "vùng viewer riêng").
- Border 1px `--border`, radius `--r-md`.

### 3.4 `#chatOutput`

- `flex column`, gap `--sp-3`, font `--fs-sm`, line-height 1.55.
- Chứa các `.chat-msg` (bubble).

### 3.5 Message bubble `.chat-msg`

- `.user`: align phải, body bg `--accent-soft`, border `--accent`.
- `.assistant`: align trái, body bg `--bg-2`, border `--border`.
- `.chat-msg-role`: label nhỏ uppercase mono (`YOU` / `DEEPSEEK`).
- `.chat-msg-body`: padding `--sp-2 --sp-3`, radius `--r-md`, chứa HTML đã sanitize.

### 3.6 Markdown elements bên trong bubble

- `code`: mono, `--fs-xs`, bg `--code-num-bg`, radius `--r-sm`.
- `pre`: bg `--bg-0`, border `--border`, `overflow-x: auto`.
- `ul/ol`: padding-left 20px.
- `a`: `--accent-fg-soft`, underline.
- `blockquote`: border-left 2px `--border-strong`, text `--text-dim`.
- `table`: border 1px, `--fs-xs`, width 100%.
- `img`: `max-width: 100%`, radius `--r-sm`.

### 3.7 `.chat-actions`

- Row flex, gap `--sp-1`, `flex-shrink: 0`.
- 3 nút secondary: `Refresh`, `Bottom`, `Clear view`.
- Đồng bộ style với `.term-actions`.

---

## 4. Pipeline kỹ thuật

```
popup/chat.js
  └─ chrome.runtime.sendMessage({type: "RUNCTX_CHAT_FETCH"})
        │
        └─ background.js → findDeepSeekTab()
             (pinnedTabId → active tab → bất kỳ tab DeepSeek cùng window)
                │
                └─ chrome.tabs.sendMessage(tabId, {type: "RUNCTX_SCRAPE_CHAT"})
                      │
                      └─ content.js → scrapeDeepSeekChat()
                           ├─ querySelectorAll('.ds-message')
                           ├─ phân loại user vs assistant
                           ├─ sanitizeChatHtml() (whitelist tag/attr)
                           └─ hash nội dung để dedup
```

- **Polling LUÔN chạy nền** khi popup mở (giống Terminal).
  - `POLL_INTERVAL_MS = 1200` khi tab Chat active.
  - `POLL_INTERVAL_HIDDEN_MS = 2500` khi tab khác active.
- Khi tab Chat ẩn: kết quả gom vào `pendingSnapshot` (1 snapshot mới nhất), không chạm DOM.
- Quay lại tab: `flushPending()` render snapshot ngay + cuộn xuống đáy.
- Dedup theo `hash` (`content.js` sinh từ role+html của mỗi message). Hash không đổi → bỏ qua render.
- `Refresh` reset `lastHash` để bypass dedup, ép fetch lại.
- `lastHash` persist qua `chrome.storage.local` (key `runctx_chat_last_hash`) để tránh flash lại khi reload extension.

---

## 5. Selector DeepSeek (2026)

Dựa trên DOM thực tế:

| Node | Selector | Vai trò |
|---|---|---|
| Message wrapper | `.ds-message` | 1 turn (user hoặc assistant) |
| Assistant body | `.ds-assistant-message-main-content` | Content markdown assistant |
| Markdown container | `.ds-markdown` | Cả user và assistant |
| Action bar | `.ds-flex._0a3d93b` | Nút copy/regenerate/like/share — **loại bỏ** |

Phân loại role: wrapper có `.ds-assistant-message-main-content` → **assistant**; ngược lại → **user**.

> ⚠️ DeepSeek có thể đổi class (React). Khi DOM đổi, chỉ cần cập nhật selector trong `scrapeDeepSeekChat()` — không đụng popup/background.

---

## 6. Ràng buộc bảo mật

- **Sanitize whitelist** ở content script trước khi gửi popup:
  - Tags cho phép: `p, br, hr, strong/b, em/i, u, s/del/ins, mark, code, pre, ul/ol/li, blockquote, h1..h6, table/thead/tbody/tr/th/td, a, img, span, div`.
  - Attrs cho phép: `a[href,title,target,rel]`, `img[src,alt,title,width,height]`. Còn lại **strip**.
  - **Luôn loại** `script, style, iframe, svg, button, [role=button], [role=toolbar]` trước khi walk.
  - `href` bị chặn nếu `javascript:`; `target=_blank` + `rel=noopener noreferrer` luôn được set cho link.
  - `src` img chỉ cho `http(s):` hoặc `data:image/*`.
- Popup render bằng `innerHTML` — **chấp nhận** vì HTML đã qua sanitize.

---

## 7. Files liên quan

| File | Vai trò |
|---|---|
| `popup.html` | `#tab-chat`, `#chatOutput`, `#chatViewport`, `#chatEmpty`, nút actions |
| `popup/chat.js` | Poll `RUNCTX_CHAT_FETCH`, render bubble, dedup hash |
| `popup/chat.css` | Toàn bộ visual `.chat-*` |
| `popup/tabs.js` | Gọi `setChatTabActive` khi đổi tab |
| `background.js` | `handleChatFetch()` + `findDeepSeekTab()` |
| `content.js` | `scrapeDeepSeekChat()` + `sanitizeChatHtml()` |
| `adapters/deepseek.js` | Adapter chung cho DeepSeek (mention, send, sidebar) |
