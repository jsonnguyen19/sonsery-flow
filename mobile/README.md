# Sonsery Flow — Mobile Remote

Control a chat session on the laptop from the phone over LAN (same WiFi). Mobile-first, fully decoupled from the existing `watchctx` flow.

## 1. Goals

- The phone opens a local web page (`http://<laptop-ip>:8899/?token=xxx`) → sees a **mirror of the DeepSeek Chat tab** on the laptop.
- Type a prompt in the footer → Send → **the text is injected directly into the DeepSeek input** on the laptop → auto-sent.
- Only attaches to the **pinned tab** — no tab selection needed.
- Does not break any existing project flow (`watchctx.py`, `runctx_core.py`, bridge `127.0.0.1:8765`).

## 2. Architecture

```
[Phone browser]                     [Laptop]
   │                                   │
   │  WS /ws?token=...                 │
   ▼                                   ▼
 ┌──────────────────┐   WS    ┌──────────────────────┐   chrome.tabs   ┌─────────────────┐
 │  mobile/server   │◄───────►│  extension           │◄───────────────►│  DeepSeek tab   │
 │  :8899 (0.0.0.0) │  /ext   │  mobile-bridge.js    │  sendMessage    │  (pinned)       │
 └──────────────────┘         └──────────────────────┘                 └─────────────────┘
         │
         └── serve static/ (index.html, app.js, style.css)
```

**Principles:**
- `mobile/` is a standalone app, run with `python3 mobile/server.py`.
- The extension only **adds** `mobile-bridge.js`; it does not modify existing logic.
- Reuse: scrape+sanitize from `content.js`, adapter API from `adapters/deepseek.js`, `pinnedTabId` from `chrome.storage.local`.

## 3. Directory layout

```
mobile/
├── README.md          # this document
├── server.py          # entrypoint: HTTP + WebSocket, binds 0.0.0.0
├── config.py          # constants: PORT, TOKEN, host, timeouts
├── session.py         # phone session + token auth management
├── relay.py           # extension <-> phone bridge (message routing)
├── requirements.txt   # websockets (only external lib)
├── run_with_tunnel.sh # run server + Cloudflare Quick Tunnel + QR in one command
└── static/
    ├── index.html     # mobile-first UI
    ├── app.js         # WS client + chat render + send prompt + automation + history
    ├── utils.js       # sanitizeHtmlString + isNearBottom (copied from content.js)
    ├── style.css      # layout + components; @import tokens.css
    ├── tokens.css     # copy of design tokens from the extension (manual SYNC / script)
    └── icons/
        └── send.svg

runctx-extension/
├── mobile-bridge.js   # (new) WS client connecting to mobile/server
├── popup/mobile-token.{js,css}  # ext-token input field in the Settings tab
└── manifest.json      # + host_permissions http://127.0.0.1:8899/*
                      # + content_scripts mobile-bridge.js (runs on DeepSeek)
```

### 3.1. Convenience commands

`scripts/setup.py` auto-configures the **`watchmobile`** command (bash/zsh/PowerShell/cmd)
just like `watchctx`:

```bash
watchmobile           # DEFAULT: Cloudflare Tunnel + server + QR
watchmobile --local   # LAN only (same WiFi), no tunnel
```

Or run directly:

```bash
./run-mobile               # Linux/macOS/WSL (tunnel)
./run-mobile --local       # Linux/macOS/WSL (LAN only)
.\run-mobile.bat           # Windows (tunnel)
.\run-mobile.bat --local   # Windows (LAN only)
bash mobile/run_with_tunnel.sh [--local]
```

### 3.2. Cloudflare Tunnel

`watchmobile` runs through a **Cloudflare Quick Tunnel** by default so it can be reached
from anywhere (4G, other WiFi), not just the local network.

**Install cloudflared** (if not present):

```bash
# Automatic (Linux/macOS) — downloads to ~/.config/sonsery/bin/
bash mobile/install_cloudflared.sh

# macOS via Homebrew
brew install cloudflared

# Linux manual
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared
chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared
```

**Windows:** download `cloudflared.exe` from
[releases](https://github.com/cloudflare/cloudflared/releases) and place it in
`%USERPROFILE%\.config\sonsery\bin\cloudflared.exe`.

> If cloudflared is not installed, `watchmobile` reports an error and suggests how to install.
> Run `watchmobile --local` to use LAN immediately without a tunnel.

## 4. WebSocket protocol

### 4.1. Phone ↔ Server (`/ws?token=...`)

**Server → Phone:**
```jsonc
// current chat snapshot of the pinned tab
{ "type": "chat_snapshot", "data": { "messages": [{"role":"user|assistant","html":"..."}], "hash": "..." } }

// connection state to the extension. PUSHed on every state change (ext connect/disconnect)
{ "type": "bridge_status", "data": { "connected": true, "tabTitle": "DeepSeek", "tabUrl": "..." } }

// pinned tab changed (tab re-pinned, or tab closed)
{ "type": "tab_changed", "data": { "pinnedTabId": 123, "tabTitle": "DeepSeek", "tabUrl": "..." } }

// DeepSeek busy state changed. Extension pushes when busy toggles
{ "type": "ext_busy_changed", "data": { "busy": false, "reason": "" } }

// prompt send confirmation. `id` echoed back from send_prompt for phone matching
{ "type": "prompt_ack", "data": { "id": "<uuid>", "ok": true, "reason": null } }

// error — code lets the phone distinguish error types
// code ∈ {bad_token, bad_message, ext_offline, busy, internal}
{ "type": "error", "data": { "code": "ext_offline", "message": "..." } }
```

**Handshake & message error handling:**
- Malformed JSON or unknown `type` → the server sends `{type:'error', data:{code:'bad_message'}}` and does **NOT** close the WS.
- The phone reads `error.code` to log/display appropriately (`bad_token`, `bad_message`, `ext_offline`, `busy`, `internal`).

**WS close codes:**

| Code | Meaning | Phone display |
|---|---|---|
| 4401 | Bad token (handshake) | "Invalid token — check the URL" |
| 4403 | Origin rejected | "Access denied" |
| 4429 | Too many bad tokens, IP blocked for 60s | "Too many failed attempts — wait 1 minute" |
| 1009 (4409) | Message too large (>1MB). `websockets` actually closes with 1009; 4409 kept for spec compatibility | "Data too large" |
| 1000 | Normal close | (no notification) |

**Phone → Server:**
```jsonc
// id: uuid v4 (RFC 4122), generated by the phone via crypto.randomUUID()
// The server treats it as an opaque string; it does not validate the format, only echoes it in prompt_ack
{ "type": "send_prompt", "data": { "id": "<uuid-v4>", "text": "prompt text" } }
{ "type": "request_snapshot" }
{ "type": "toggle_automation" }               // toggle automation (same as Ctrl+Shift+. hotkey)
{ "type": "request_more_history", "data": { "batchSize": 10, "oldestKey": "..." } }
{ "type": "ping" }
```

**Reconnect handshake:**
- When the phone opens a WS (first time or reconnect), the server **automatically** sends `bridge_status` + the newest `chat_snapshot` as soon as available. The phone does **not** need to send `request_snapshot`.
- `request_snapshot` is only used when the user taps the Refresh button.

### 4.2. Extension ↔ Server (`/ext`)

**Server → Extension:**
```jsonc
{ "type": "ext_send_prompt", "data": { "id": "<uuid>", "text": "..." } }
{ "type": "ext_request_snapshot" }
{ "type": "ext_set_automation" }   // toggle automation -> background uses the same logic as the hotkey
{ "type": "ext_load_more_history", "data": { "batchSize": 10, "oldestKey": "..." } }
{ "type": "ext_hello" }             // server greeting when the extension just connected
{ "type": "ext_ping" }              // heartbeat every 20s; ext must reply with ext_pong
```

**Extension → Server:**
```jsonc
{ "type": "ext_snapshot", "data": { "messages": [...], "hash": "...", "tabTitle": "...", "tabUrl": "..." } }
// Full history read directly from DeepSeek IndexedDB (not limited to 5 DOM messages)
{ "type": "ext_full_history", "data": { "sessionId": "<uuid>", "messages": [...] } }
{ "type": "ext_history_batch", "data": { "messages": [...], "hasMore": true } }
// Session changed (New chat / conversation switch) -> phone clears old chat
{ "type": "ext_session_changed", "data": { "sessionId": "<uuid>|null" } }
{ "type": "ext_prompt_result", "data": { "id": "<uuid>", "ok": true, "error": null } }
{ "type": "ext_status", "data": { "pinned": true, "pinnedTabId": 123, "processing": false, "processingMessage": "", "automation": false } }
{ "type": "ext_tab_changed", "data": { "pinnedTabId": 123, "tabTitle": "...", "tabUrl": "..." } }
// Processing = the existing flow is handing a payload to the terminal (mirror of the sticky toast 'runctx-progress')
{ "type": "ext_processing_changed", "data": { "processing": true, "message": "Processing..." } }
{ "type": "ext_automation_changed", "data": { "enabled": true } }
{ "type": "ext_pong" }              // reply to ext_ping
```

**Server → Phone (additional messages):**
```jsonc
{ "type": "ext_processing_changed", "data": { "processing": true, "message": "Processing..." } }
{ "type": "ext_automation_changed", "data": { "enabled": true } }
{ "type": "full_history", "data": { "sessionId": "<uuid>", "messages": [...] } }
{ "type": "history_batch", "data": { "messages": [...], "hasMore": true } }
{ "type": "session_changed", "data": { "sessionId": "<uuid>|null" } }
```

**Heartbeat:** the server sends `ext_ping` every 20s. Two consecutive misses (40s) → treat as extension disconnected, set `bridge_status.connected=false`, push to every phone.

**Size limits & backpressure:**
- `chat_snapshot` contains only the **last N messages** (default 50), with a `hasMore: true/false` field for future load-more.
- WS `max_size` = 1MB (set in `websockets.serve()`). Oversized message → `websockets` closes the WS with code 1009. The extension caps the snapshot at ≤ 50 messages and ≤ 900KB before sending; the server caps once more (backstop).
- A prompt from the phone is capped at 10,000 characters (see §6.3).

## 5. Flow

### 5.1. Phone opens the web
1. Phone GET `/` (with `?token=...`) → server validates the token → serves `index.html`
2. `app.js` opens WS `/ws?token=...`
3. Server accepts, sends `bridge_status` (whether the extension is connected)
4. Server proactively sends `ext_request_snapshot` to the extension
5. Extension scrapes the DeepSeek DOM (pinned tab) → replies with `ext_snapshot`
6. Server forwards → phone renders the mirrored chat

### 5.2. Phone types a prompt + Send
1. `app.js` generates an `id` (uuid) → sends `{type:"send_prompt", data:{id, text}}`
2. **Server early-check** (no need to ask the extension):
   - Ext offline → reply `prompt_ack {id, ok:false, reason:'ext_offline'}`, stop.
   - Empty prompt → `reason:'empty'`; too long → `reason:'too_long'`.
   - If OK → forward `{type:"ext_send_prompt", data:{id, text}}` to the extension.
   - **Note:** processing (the existing flow running) does **NOT** block the prompt — mobile input must always work.
3. Extension finds the **pinned** tab (no fallback to active) → content script:
   - `adapter.getChatInput()` gets the textarea
   - `adapter.insertText(textarea, text)` fills the prompt
   - `adapter.getSendButton().click()` sends
4. Extension replies `ext_prompt_result {id, ok, error}` → server forwards `prompt_ack {id, ok}` → phone matches the id, shows a toast
5. The next snapshot poll updates the mirrored chat

**Two ack branches:** (a) server early-rejects when ext is offline/busy — never reaches the extension; (b) ext processes → replies → server relays.

### 5.3. Extension not connected (laptop off / extension not loaded)
- The phone can still open the UI, but `bridge_status.connected = false`
- Header shows a **red dot** (status dot) — no text, to avoid layout jitter; footer disables the Send button.

### 5.3b. Reading full history from IndexedDB (replacing the virtual-list DOM)

DeepSeek uses a virtual list (`.ds-virtual-list`) — the DOM only renders ~5 messages around the viewport. To get **the whole history**, the extension reads DeepSeek's **IndexedDB** directly:

- **DB:** `deepseek-chat` — **Store:** `history-message`
- **Key:** `<session-id>` (UUID matching URL `/a/chat/s/<uuid>`)
- **Value:** `{ data: { chat_session, chat_messages: [{ message_id, role: USER|ASSISTANT, fragments: [{ type: REQUEST|RESPONSE, content }] }] } }`
- `content.js` exposes `readFullHistoryFromIDB(sessionId)` + `getCurrentSessionId()`.
- `mobile-bridge.js` calls it when the session changes → sends `ext_full_history` (up to the last 200 messages, ≤ 700KB) → server forwards `full_history` → mobile overrides the render.
- **Fallback:** DOM scrape + `request_more_history` (the "Load older messages" button) is kept for sessions not present in IDB.
- **Markdown:** content is raw markdown → simple render (HTML escape + `<br>` + code fence ```...```).
- **Merge instead of Replace (important):** once full history is available (`state.hasFullHistory = true`), the realtime `chat_snapshot` (poll 1.5s) **does NOT clear** `chatOutput` — it only **appends new messages** that are not already present. Prevents losing scroll + history while the extension is running a task (processing/streaming). Until full history arrives, it still replaces everything (old behavior).

### 5.4. Edge cases & reliability

| Scenario | Handling |
|---|---|
| **Pinned tab closed / unpinned** | `background.js` clears `pinnedTabId` when the tab closes. Only the pinned tab holds the `/ext` WS, so when the WS closes → server sets `bridge_status.connected=false` → phone shows OFFLINE ("Laptop has no extension running or no tab pinned"), Send disabled |
| **Pinned tab switched** | Old tab closes the WS, new tab opens `/ext` → server replaces the connection (no flicker), pushes `ext_tab_changed` with the new id/title/url |
| **Existing flow processing** | Extension mirrors the sticky toast `runctx-progress` → pushes `ext_processing_changed {processing:true}`. Phone shows a ⏳ banner + yellow dot; **input is still usable** (not blocked) |
| **Automation toggled** | Phone taps the button → `toggle_automation` → server `ext_set_automation` → `mobile-bridge` calls `chrome.runtime.sendMessage(RUNCTX_TOGGLE_AUTOMATION)` → background uses the **same logic as the Ctrl+Shift+.** hotkey → broadcasts `RUNCTX_SET_STATE` to every tab → pushes `ext_automation_changed` to the phone. Two-way sync |
| **Phone loses network** | WS close → `app.js` auto-reconnects with exponential backoff: 1s, 2s, 4s, 8s, max 30s. Retries indefinitely but when the tab is hidden (`document.hidden`) → pause reconnect, resume when the tab is active again. On reopen → server auto-sends the newest snapshot |
| **Extension reload (SW restart)** | WS `/ext` closes → server sets `bridge_status.connected=false`, pushes to every phone. Cleans up the old ext session |
| **Heartbeat timeout** | Server pings ext every 20s, 2 misses → treat as disconnected (see §4.2) |
| **Phone reconnect** | Server auto-sends the newest `bridge_status` + `chat_snapshot` + `full_history` + `ext_automation_changed`, no phone request needed |
| **Full history exceeds 1MB** | Extension caps at ≤ 200 most recent messages + ≤ 700KB before sending `ext_full_history` (to avoid WS close 1009 → reconnect loop) |
| **New chat / conversation switch** | Extension `detectSessionChange()` detects a changed session id → sends `ext_session_changed` → server clears cache (`last_full_history`, `last_snapshot`) → phone clears chat + resets state → shows empty. A new session without an old IDB also reports so it can clear the old chat |

## 6. Security

### 6.1. Tokens

- **Token:** random 32 hex (128 bit) generated at server start, printed to console along with the full URL + QR code (ASCII).
- HTTP (phone) + the `/ws` channel use the **phone-token**; the `/ext` channel uses the **ext-token**. Wrong → 401 (HTTP) or close 4401 (WS).
- Binds `0.0.0.0` but is **not** exposed outside the LAN (only same-subnet hosts can reach).
- Token stored in the extension's `chrome.storage.local` so `mobile-bridge.js` can read it — **not** hard-coded.
- **Rotate:** new token on every server restart (not persisted).
- **Tradeoff:** token in URL ends up in the phone's browser history. Acceptable for LAN (QR convenience). Server **does not** log the query string to avoid leaking tokens in log files.

### 6.2. Rate limit & origin

- **Auth-fail rate limit:** max 5 bad token attempts / IP / minute → block that IP for 60s.
- **WS Origin check:**
  - `/ws` channel (phone): requires `Origin` = `http://<lan-ip>:8899`. A different **or missing** Origin → close WS (code 4403). Missing Origin is rejected because browser WS always sends Origin; if the server log repeats a warning `WS request without Origin header` → check the browser client (some old standalone/iOS PWAs may not send it).
  - `/ext` channel (extension): **NO** Origin check — the Chrome extension service worker does not send the `Origin` header (per spec). Instead it uses its **own extension token** (different from the phone token), stored in the extension's `chrome.storage.local`. Extension connects to `ws://127.0.0.1:8899/ext?token=<ext-token>` — **same query-string mechanism** as the phone. Server validates the ext-token separately; it does not share the phone-token logic.
- **Two separate tokens:** phone token (printed in QR/URL) and extension token (only the extension knows; printed to console at server start for the Dev to copy into storage). Both rotate on every server restart.
- **HTTP:** only serves `/` and static files (+ `/health`); no write endpoints outside WS. Token is enforced only on the main `/` page; static assets (css/js) are loaded by the browser itself without `?token=` and without `Origin` → no token/Origin enforcement. Origin check applies to `/ws` only.
- **Rate limit:** a blocked IP gets 429 (HTTP) or close 4429 (WS); the server logs a warning when blocking (logs IP only, not the token). If the user opens the main `/` page while blocked, the server returns an HTML page saying "Temporarily blocked, wait 60s" instead of plain text — so the user knows why and does not think the app is broken.
- **The `/ext` channel only accepts loopback** (`127.0.0.1` / `::1`): the server binds `0.0.0.0`, so without this check another machine on the LAN could probe the ext-token. Other IPs → close WS (code 4403).

### 6.3. Abuse prevention

- A prompt from the phone is only injected into the pinned tab — there is no way to run arbitrary shell/commands.
- Prompt payloads are length-capped (e.g. 10,000 characters) to prevent spam.

## 7. Scope limits (v1)

- **DeepSeek only** (matching the current Chat tab scope). Other adapters come later.
- **Pinned tab only.** No fallback to the active tab. If no tab is pinned → mobile shows "No pinned tab", Send disabled.
- **No** reverse mirroring (laptop → phone) beyond the chat snapshot + full history.
- The drawer menu ships only with **Chat view**; Project view is a later phase.
- No file / image upload from the phone.
- **Simple markdown rendering** — bold/italic/list are not fully supported (escape + `<br>` + code fence only).
- **Full history** is limited to the last 200 messages / 700KB (to stay under the WS 1MB cap).

## 8. Reusing code from the extension

Mobile is a standalone web app that does **not directly inherit** the DOM/JS of the extension popup (different environment: `chrome.*` API vs WebSocket). It does reuse **pure logic** and **design tokens**.

### 8.1. Principles

**Option 1 — Copy tokens + pure functions, rewrite the DOM** (chosen for v1):
- `mobile/static/tokens.css` — copy CSS variables (color, spacing, radius) from `runctx-extension/popup/base.css`; `style.css` `@import`s this file.
- `mobile/static/utils.js` — copy pure functions that do not depend on `chrome.*`:
  - `sanitizeChatHtml()` — from `content.js` (tag/attr whitelist for chat).
  - `classifyLine()` — from `popup/terminal.js` (if a Terminal view is added later).
  - `estimateTokens()` — from `popup/tokens.js` (if a token count is shown).
- Layout/DOM is written fresh for mobile.

**Option 2 (shared folder) is not used in v1 because:**
- The extension loading files outside `runctx-extension/` requires declaring `web_accessible_resources` — complicated.
- The mobile server serves static from `mobile/static/` — needs symlink/copy.
- Not worth the trade-off for v1.

### 8.2. Reuse map

| Component | Source | How to use on mobile |
|---|---|---|
| Design tokens (color, spacing) | `popup/base.css` | Copy into `mobile/static/tokens.css` |
| `sanitizeChatHtml()` | `content.js` | Copy into `mobile/static/utils.js` |
| `classifyLine()` | `popup/terminal.js` | Copy when adding the Terminal view |
| `isNearBottom()` (auto-scroll) | `popup/chat.js` | Copy the logic, rewrite for the mobile DOM |
| Adapter API (`getChatInput`, `insertText`, `getSendButton`) | `adapters/deepseek.js` | **Do not copy** — it runs on the laptop via the extension; mobile calls it through WS |
| `pinnedTabId` logic | `background.js` | **Do not copy** — the extension handles it; mobile only receives `bridge_status` |

### 8.3. Syncing when extension tokens change

- When tokens change in `popup/base.css`, they must be **manually synced** to `mobile/static/tokens.css`.
- A note at the top of `mobile/static/tokens.css`: `/* SYNC with runctx-extension/popup/base.css */`.
- **Drift risk:** if base.css changes and mobile forgets to sync → mismatch. Mitigations:
  - A `mobile/scripts/sync-tokens.py` script (phase 2): reads `popup/base.css` → generates `mobile/static/tokens.css`. `style.css` will `@import url('tokens.css')`.
  - Write the hash of `base.css` into a comment in `mobile/static/tokens.css`; a CI script (if any) checks for a match.
  - Not done in phase 1; kept for the roadmap.

## 9. Environment requirements

- Python 3.8+ (the project's venv works)
- Library: `websockets` (add to `mobile/requirements.txt`)
- Laptop + phone on the **same WiFi/LAN**
- Extension loaded in Chrome (Developer mode)

## 10. Running

```bash
# 1) Install dependencies (once)
python3 -m pip install -r mobile/requirements.txt

# 2) Run the server
python3 mobile/server.py

# Output:
#   Mobile:  http://192.168.1.42:8899/?token=ab12...ef34
#   QR code (ASCII)
#   Waiting for extension...

# 3) Load the extension in Chrome (chrome://extensions → Load unpacked → runctx-extension/)

# 3.5) Copy the ext-token from the server console into the extension's chrome.storage.local
#      (DevTools → Application → Storage → Local Storage → key: mobile_ext_token)
#      Or use the "Set token" button in the extension popup (if available in Phase 3)

# 4) Open the URL from the output on the phone (or scan the QR)
```

### 10.1. Running via Cloudflare Tunnel (WSL2 / outside the LAN)

If the server runs inside WSL2 or you want to reach it from outside the LAN, use a Cloudflare Quick Tunnel:

```bash
# Install cloudflared (once)
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared
chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared

# Run the server + tunnel together (the script parses the URL, sets env, prints QR)
bash mobile/run_with_tunnel.sh
```

The script prints a URL like `https://xxx.trycloudflare.com/?token=...` with a QR — just scan.

**Environment variables (if running manually, not via the script):**
- `MOBILE_PUBLIC_URL=https://xxx.trycloudflare.com` — banner + QR use this URL.
- `MOBILE_ALLOWED_ORIGINS=https://xxx.trycloudflare.com` — Origin whitelist for WS `/ws` (the browser sends the tunnel domain as Origin, different from the localhost host → needs whitelisting).

**Notes:**
- The Quick Tunnel URL **changes on every cloudflared restart** → use the new URL each run.
- The tunnel is public on the internet — the token in the URL is the only protection layer. Do not share the URL with strangers.

## 11. Mobile UI (UI spec)

### 11.1. Design principles

- **Mobile-first, full screen** — no outer page scroll, only the body scrolls.
- **Three fixed regions:** Header (top) — Body (middle, scroll) — Footer (bottom).
- **Dark theme** by default, color tokens synced with the extension (`--bg`, `--fg`, `--success`, `--danger`...).
- **Touch-friendly:** minimum 44×44px buttons, wide tap targets, input font ≥16px (avoid iOS zoom).
- **Safe area:** `env(safe-area-inset-*)` padding for notched iPhones.
- **One-handed use:** Send button + input in the bottom half, reachable by the thumb.

### 11.2. Wireframe

```
┌─────────────────────────────────────┐
│ ☰   Sonsery Flow        🟢 ONLINE  │  ← header (56px, fixed)
├─────────────────────────────────────┤
│                                     │
│  ┌ AI Assistant ──────────────┐    │  ← body (flex-1, scroll)
│  │ Response content...        │    │
│  └────────────────────────────┘    │
│                                     │
│              ┌ You ──────────┐      │
│              │ Sent prompt   │      │
│              └───────────────┘      │
│                                     │
│  ┌ AI Assistant ──────────────┐    │
│  │ ...                        │    │
│  └────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│ ┌───────────────────────┐  ┌─────┐ │  ← footer (fixed)
│ │ Type a prompt...      │  │  ➤  │ │
│ └───────────────────────┘  └─────┘ │
└─────────────────────────────────────┘
```

### 11.3. Header

| Position | Component | Behavior |
|---|---|---|
| Left | `☰` button (SVG icon) | Open/close the drawer menu |
| Center-left | **"Sonsery Flow"** text + subtitle | Static, not clickable |
| Right | **Automation button** (power icon) | Toggle automation — strikethrough when OFF, green when ON |
| Right | **Refresh button** (SVG icon) | Force fetch a snapshot |
| Right (outermost) | **Status dot** | 12px circle that changes color (no text, avoiding jitter) |

- Small subtitle under the name: pinned tab title (e.g. `DeepSeek`), or a processing message/state.
- **Status dot** (hitbox 36px, dot 12px): 🟢 green + pulse = online; 🟡 yellow + fast pulse = processing; 🟡 yellow = no tab; 🔴 red = offline; ⚪ gray = not connected yet.
- **Automation button:** only the pinned tab can toggle it; two-way sync with the laptop's `Ctrl+Shift+.` hotkey.
- **Refresh button** disabled when the bridge is OFFLINE.

### 11.4. Body — Chat mirror

- Renders `messages[]` from `chat_snapshot`, using the **exact sanitize** from `content.js` (tag whitelist).
- **Message bubble:**
  - `AI Assistant`: left-aligned, light gray background, small role label above.
  - `You`: right-aligned, accent background, small role label.
- **Auto-scroll to bottom** on new messages, unless the user is actively scrolling up (matches `chat.js`'s `isNearBottom` logic).
- **Empty state:** chat icon + text `No messages yet. Open DeepSeek on the laptop first.`
- **Loading:** 3-line skeleton while waiting for the first snapshot.
- **Code block:** monospace font, horizontal scroll, copy button (nice-to-have).

### 11.5. Footer — Input + Send

```
┌─────────────────────────────┐  ┌──────┐
│ Type a prompt...            │  │  ➤   │
└─────────────────────────────┘  └──────┘
```

- **Input:** `textarea` auto-resize (1–5 rows), placeholder `Type a prompt...`.
- **Send button:** arrow icon, disabled when the input is empty OR the bridge is OFFLINE OR the tab is busy.
- **Enter:** sends (rarely used on mobile, but supported).
- **After Send:** input clears immediately, a toast appears: `Sent to laptop ✓`.
- **When the tab is busy** (`adapter.getBusyReason()`): Send is disabled + text shows `DeepSeek is working...`.

### 11.6. Drawer menu (slides in from the left)

Opens on `☰`, dim overlay behind, closes on overlay tap or the X button.

```
┌──────────────────┐
│ Sonsery Flow   ✕ │
├──────────────────┤
│ 💬 Chat       ●  │  ← current view (highlighted)
│ 📁 Project       │  ← disabled in v1 (gray + "soon")
├──────────────────┤
│ ⚙️ Settings      │  ← (later phase)
└──────────────────┘
```

- The active item has a `●` + brighter background.
- Not-yet-done items (Project) are dimmed + tagged `soon`.
- **No Refresh in the drawer** — each view has its own Refresh button in the header (§11.3).

### 11.7. Colors & typography

| Token | Value (dark) | Used for |
|---|---|---|
| `--bg` | `#0f1115` | main background |
| `--surface` | `#171a21` | AI bubble, header/footer |
| `--surface-2` | `#1f232b` | hover, drawer |
| `--fg` | `#e6e8eb` | primary text |
| `--muted` | `#8b929c` | role label, subtitle |
| `--accent` | `#4f8cff` | You bubble, Send button |
| `--success` | `#22c55e` | ONLINE badge |
| `--danger` | `#ef4444` | OFFLINE badge |
| `--radius` | `12px` | bubble, button |

- Font: system stack (`-apple-system, Segoe UI, Roboto...`).
- Input font-size ≥16px (avoid iOS auto-zoom).

### 11.8. Responsive behavior

- **Portrait (primary):** layout as in the wireframe.
- **Landscape / tablet (≥640px):** wider body, bubble max-width 70%, drawer still overlays.
- **Desktop browser:** still works (for testing), but optimized for mobile.

### 11.9. UI states

| State | Status dot | Body | Footer |
|---|---|---|---|
| Server not connected | 🔴 red | skeleton | disabled |
| Server OK, extension offline | 🔴 red | "Laptop has no extension running" | disabled |
| Extension OK, no pinned tab | 🟡 yellow | "No pinned tab" | disabled |
| Tab pinned, chatting | 🟢 green + pulse | chat mirror + full history | enabled |
| Tab pinned, existing flow processing | 🟡 yellow + fast pulse | chat mirror + ⏳ banner | **enabled** (not blocked) |

- **Scroll-to-bottom button** (floating, fixed at the top-right of the footer): shown when the user is not near the bottom.
- **Load older messages button** at the top of the chat: shown only when the session is not in IDB (fallback).

### 11.10. Keyboard & scroll handling (mobile)

- **Viewport height:** use `100dvh` instead of `100vh` (avoid the iOS address bar overlapping).
- **Keyboard covering the input:** use the `VisualViewport API` — when the keyboard is open (`innerHeight - vv.height > 100`), add class `keyboard-open` to the body → CSS pushes the footer up (`padding-bottom: 30px`). Remove the class when closed. Support: iOS Safari 13+, Chrome Android 62+.
- **Safe area:** footer `padding-bottom: max(12px, env(safe-area-inset-bottom))` for notched iPhones.
- **iOS scroll conflict:** avoid `position: fixed` for both header+footer if the body scroll causes rubber-banding. Use `overflow: hidden` on the body, let only `#chatViewport` scroll (`-webkit-overflow-scrolling: touch`).
- **Drawer open:** set `body { overflow: hidden }` so the body does not scroll behind the drawer.
- **Auto-scroll:** like `chat.js` — only auto-scroll to the bottom when the user is near the bottom (avoid jumping while reading older messages).

## 12. Roadmap

- [x] **Phase 1** — `mobile/server.py`: HTTP static + WS + tokens (phone + ext separate) + QR. Rate limit + origin check already wired as a skeleton in `session.py` + `server.py`.
- [x] **Phase 2** — `mobile/static/`: mobile-first UI (header/body/footer/drawer) + `tokens.css` (manual sync; `sync-tokens.py` not yet written)
- [x] **Phase 3** — `runctx-extension/mobile-bridge.js`: WS client + relay
- [x] **Phase 4** — Realtime chat mirror + **full history from IndexedDB**
- [x] **Phase 5b** — Automation toggle (mobile + hotkey two-way sync), processing indicator (mirror of the existing flow's sticky toast), Cloudflare Tunnel + QR + `sm` alias, ext-token input field in the Settings popup, automatic cache-busting, scroll-to-bottom button
- [x] **Phase 5** — Prompt injection (type → send on the laptop)
- [x] **Phase 6** — Drawer menu (Chat active). Project view is only a "soon" placeholder — needs a protocol to fetch project data; deferred to v2 (§7).
- [x] **Phase 7** — Hardening: rate-limit IP block (429 / close 4429), origin check `/ws`, `/ext` loopback only, snapshot limits, auto-reconnect, IP block logging. Remaining: test on real devices (self-test).
