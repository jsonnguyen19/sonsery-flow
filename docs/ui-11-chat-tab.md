# UI — Chat tab

> A tab mirroring the DeepSeek chat DOM (view-only) in the side panel.
> Same pipeline spirit as the Terminal tab, but renders **HTML messages** instead of log lines.

---

## 1. Position in the panel

The Chat tab sits between **Terminal** and **Skills**:

```
┌───────────────────────────────────────────────────────┐
│ TABS — segmented control full width                   │
│ [Flow][Project][Terminal][Chat][Skills][Stats][Settings]│
└───────────────────────────────────────────────────────┘
```

- `data-tab="chat"`, content `#tab-chat`.
- Own class prefix: `.chat-*` (no global classes other than `.action-btn`, `.section-header`).

---

## 2. Visual structure (top → bottom)

```
┌────────────────────────────────────────┐
│ DEEPSEEK CHAT           ● LIVE / ○ IDLE│  ← .chat-header
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ [You] user message bubble          │ │  ← .chat-viewport
│ │ [DeepSeek] markdown response       │ │     (--bg-0 background)
│ │ ...                                │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│ [ Refresh ][ Bottom ][ Clear view ]    │  ← .chat-actions
└────────────────────────────────────────┘
```

---

## 3. Block details

### 3.1 `#tab-chat`

- `padding: var(--sp-3)`, `gap: var(--sp-2)` — denser than Flow/Skills tabs, synced with Terminal.
- `.active`: `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden`.

### 3.2 `.chat-header`

- Flex row, space-between.
- Left: `.section-header` — text `DEEPSEEK CHAT` (uppercase, `--fs-xs`, `--text-mute`).
- Right: `.chat-live` — indicator:
  - Mono font, `--fs-xs`, `--text-dim`.
  - Text `LIVE` / `IDLE` / `OFFLINE`.
  - 7px dot `.chat-live-dot` — `.on` uses `--success` + light glow (inherits the `.term-live-dot.on` exception; only used for the Chat tab).

### 3.3 `.chat-viewport`

- `flex: 1`, `min-height: 0`, `overflow-y: auto`.
- `--bg-0` background (darker than the `--bg-1` card, synced with Terminal — creating a "separate viewer zone").
- 1px `--border` border, `--r-md` radius.

### 3.4 `#chatOutput`

- `flex column`, gap `--sp-3`, font `--fs-sm`, line-height 1.55.
- Contains `.chat-msg` items (bubbles).

### 3.5 Message bubble `.chat-msg`

- `.user`: right-aligned, body bg `--accent-soft`, border `--accent`.
- `.assistant`: left-aligned, body bg `--bg-2`, border `--border`.
- `.chat-msg-role`: small uppercase mono label (`YOU` / `DEEPSEEK`).
- `.chat-msg-body`: padding `--sp-2 --sp-3`, `--r-md` radius, contains sanitized HTML.

### 3.6 Markdown elements inside bubbles

- `code`: mono, `--fs-xs`, bg `--code-num-bg`, `--r-sm` radius.
- `pre`: bg `--bg-0`, border `--border`, `overflow-x: auto`.
- `ul/ol`: padding-left 20px.
- `a`: `--accent-fg-soft`, underline.
- `blockquote`: border-left 2px `--border-strong`, text `--text-dim`.
- `table`: 1px border, `--fs-xs`, width 100%.
- `img`: `max-width: 100%`, `--r-sm` radius.

### 3.7 `.chat-actions`

- Flex row, gap `--sp-1`, `flex-shrink: 0`.
- 3 secondary buttons: `Refresh`, `Bottom`, `Clear view`.
- Style synced with `.term-actions`.

---

## 4. Technical pipeline

```
popup/chat.js
  └─ chrome.runtime.sendMessage({type: "RUNCTX_CHAT_FETCH"})
        │
        └─ background.js → findDeepSeekTab()
             (pinnedTabId → active tab → any DeepSeek tab in the same window)
                │
                └─ chrome.tabs.sendMessage(tabId, {type: "RUNCTX_SCRAPE_CHAT"})
                      │
                      └─ content.js → scrapeDeepSeekChat()
                           ├─ querySelectorAll('.ds-message')
                           ├─ classify user vs assistant
                           ├─ sanitizeChatHtml() (whitelist tags/attrs)
                           └─ hash content for dedup
```

- **Polling ALWAYS runs in the background** while the popup is open (like Terminal).
  - `POLL_INTERVAL_MS = 1200` when the Chat tab is active.
  - `POLL_INTERVAL_HIDDEN_MS = 2500` when another tab is active.
- When the Chat tab is hidden: results go into `pendingSnapshot` (1 latest snapshot), no DOM touch.
- Returning to the tab: `flushPending()` renders the snapshot immediately + scrolls to the bottom.
- Dedup by `hash` (`content.js` generates it from role+html of each message). Hash unchanged → skip render.
- `Refresh` resets `lastHash` to bypass dedup, force a re-fetch.
- `lastHash` persists via `chrome.storage.local` (key `runctx_chat_last_hash`) to avoid flashing again on extension reload.

---

## 5. DeepSeek selectors (2026)

Based on the actual DOM:

| Node | Selector | Role |
|---|---|---|
| Message wrapper | `.ds-message` | 1 turn (user or assistant) |
| Assistant body | `.ds-assistant-message-main-content` | Assistant markdown content |
| Markdown container | `.ds-markdown` | Both user and assistant |
| Action bar | `.ds-flex._0a3d93b` | Copy/regenerate/like/share buttons — **removed** |

Role classification: wrapper has `.ds-assistant-message-main-content` → **assistant**; otherwise → **user**.

> ⚠️ DeepSeek may change classes (React). When the DOM changes, only update the selector in `scrapeDeepSeekChat()` — no need to touch popup/background.

---

## 6. Security constraints

- **Whitelist sanitize** in the content script before sending to the popup:
  - Allowed tags: `p, br, hr, strong/b, em/i, u, s/del/ins, mark, code, pre, ul/ol/li, blockquote, h1..h6, table/thead/tbody/tr/th/td, a, img, span, div`.
  - Allowed attrs: `a[href,title,target,rel]`, `img[src,alt,title,width,height]`. Everything else **stripped**.
  - **Always remove** `script, style, iframe, svg, button, [role=button], [role=toolbar]` before walking.
  - `href` is blocked if `javascript:`; `target=_blank` + `rel=noopener noreferrer` is always set for links.
  - `src` img only allows `http(s):` or `data:image/*`.
- The popup renders with `innerHTML` — **accepted** because the HTML is sanitized.

---

## 7. Related files

| File | Role |
|---|---|
| `popup.html` | `#tab-chat`, `#chatOutput`, `#chatViewport`, `#chatEmpty`, action buttons |
| `popup/chat.js` | Poll `RUNCTX_CHAT_FETCH`, render bubbles, dedup hash |
| `popup/chat.css` | All `.chat-*` visuals |
| `popup/tabs.js` | Calls `setChatTabActive` when changing tabs |
| `background.js` | `handleChatFetch()` + `findDeepSeekTab()` |
| `content.js` | `scrapeDeepSeekChat()` + `sanitizeChatHtml()` |
| `adapters/deepseek.js` | General adapter for DeepSeek (mention, send, sidebar) |
