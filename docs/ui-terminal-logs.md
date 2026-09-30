# UI: Terminal Logs Tab

> Goal: let users **view** (view-only) `watchctx` stdout/stderr right in the side panel / popup, no need to switch to a real terminal.
>
> **No** input, Ctrl+C, or interactive operations. This is purely a log viewer.

---

## 1. Current server / client context

### 1.1 Current data flow

```
┌─────────────────┐        spawn (stdout=PIPE, stderr=STDOUT)
│  watchctx.py    │──────────────────────────────────────────┐
│  (foreground)   │                                          ▼
│                 │                              ┌────────────────────┐
│  print(...)     │                              │ runctx_core.py     │
│  ───────────────┼──► user's TTY                 │ (subprocess)       │
│                 │                              └────────┬───────────┘
│  bridge server  │                                       │ stdout
│  (port 8765)    │                                       ▼
└────────┬────────┘                              ┌────────────────────┐
         │                                       │ thread read_output │
         │  GET /result                          │  → print() to TTY  │
         │  POST /result/consume                 └────────────────────┘
         │  POST /rpc
         ▼
┌─────────────────┐
│  Extension      │
│  (popup/side)   │
└─────────────────┘
```

**Key points:**
- All watcher logs + `runctx_core` output **only flow to the TTY** of the watcher process.
- The extension **can't** see these logs — it only sees `latest_result` via `GET /result` (that's the final result, not the log).
- The bridge currently has 3 endpoints: `GET /result`, `POST /result/consume`, `POST /rpc`. **No** log endpoint yet.

### 1.2 What will be added on the server (so the UI has data)

Only **add**, don't modify old behavior.

#### 1.2.1 In-memory ring buffer (in `runctx/state.py`)

```python
_log_buffer: list[str] = []      # each element is 1 line with ANSI stripped
_log_lock = threading.Lock()
_log_seq: int = 0                # monotonic seq, assigned to each line on append
_LOG_CAP_LINES = 2000            # line count ceiling
_LOG_CAP_CHARS = 500_000         # total char ceiling (prevents 1 huge line)
_MAX_LINE_CHARS = 500            # char per line ceiling (longer -> truncate + "…")

def append_log(line: str) -> None: ...

def get_log_since(since: int, limit: int = 200) -> dict:
    # returns { lines, next, dropped, first_seq }
```

**Important constraints:**

- **Dual cap**: truncate by **both line count and total chars**. A 10 KB line could break the budget if you only cap by lines.
- **Char per line cap** `_MAX_LINE_CHARS = 500`: longer → cut to `_MAX_LINE_CHARS - 1` chars + append `…` at the end → **final total length = 500**. Avoids a single huge JSON payload line filling the buffer.
- **Init the ring buffer BEFORE `start_bridge_server()`** in `watcher.main()`. Currently `watcher.main()` calls `server = start_bridge_server()` **before** `print_banner()` (see `runctx/watcher.py`). The buffer is a module-level variable in `state.py`, so simply `from .state import append_log` at the top of the module and the buffer is ready as soon as the process imports — no manual init needed. **Do not** change the order of `start_bridge_server()` / `print_banner()` (keep old behavior).

#### 1.2.2 Append hook rules — **1 line = 1 append**

The only append layer lives on the watcher side (foreground process). **Do NOT** hook inside the subprocess `runctx_core.py` / `shell_runner.py` / `core_main.py` — because the subprocess output already flows back to the `runner.read_output` thread via the stdout pipe, appending there is enough.

| File | Append where | Notes |
|---|---|---|
| `runctx/ui.py` | at the end of each `print_*` function (banner, status, payload/result header/footer, error/warn/info/success, ready_hint) | banner/status printed in the watcher. |
| `runctx/runner.py` | in the `read_output` thread — each `line` read from the subprocess | already filters `\r` (see 1.2.3). |
| `runctx/watcher.py` | **DO NOT** append extra — every `print_*` already goes through `ui.py` | avoid double-log. |

> **Note:** `watcher.py` calls `print_info` / `print_error` — but those functions themselves append in `ui.py`. So `watcher.py` doesn't need (and must not) call `append_log` directly.

#### 1.2.3 Handling `\r` (progress bar) in `runctx/runner.py`

`runner.py` redraws the progress bar with `\r` and clears the line with `"\r" + " " * 80 + "\r"` (see `_run_runctx`). If appended raw, the buffer fills with garbage.

**Filter mechanism** (in the `read_output` thread):

```python
for line in process.stdout:
    # Split on \r; keep non-empty segments
    segments = [s for s in line.split("\r") if s.strip()]
    if not segments:
        continue
    clean = strip_ansi(segments[-1])
    if clean.strip():
        append_log(clean)
    output_queue.put(line)  # keep the original line for the queue -> print TTY
```

- Split each line on `\r`, append **all non-empty segments** (not just the last) — avoid losing output in the middle of progress bar redraws on the same physical line.
- Skip empty segments after stripping.
- **Don't** append segments matching the progress bar prefix `Running runctx [`.
- **No dedup:** identical segments (same content) are still appended — because they could be 2 real identical output lines (e.g. 2 files each printing `done`). Dedup would lose data.
- **Known limitation:** if the subprocess overwrites that same line with `\r` (progress bar redraw), the old segment is lost — this is correct by design. Only output interleaved with the progress bar (multiple different segments on the same line) is kept.
- The original line still goes `output_queue.put(line)` to keep TTY output for the user.

#### 1.2.4 Strip ANSI (backend, before append)

Use a broad regex, not just SGR (`\x1b[...m`):

```python
import re

_ANSI_RE = re.compile(
    r"\x1b\[[0-9;?]*[A-Za-z]"  # CSI (SGR, cursor, ?25l/h...)
    r"|\x1b\][^\x07]*\x07"  # OSC (set title, ...)
    r"|\x1b[()][A-Z0-9]"  # charset select
)


def strip_ansi(s: str) -> str:
    return _ANSI_RE.sub("", s)
```

The UI receives plain text. No color rendered on the client.

#### 1.2.5 New endpoint `GET /log` (in `runctx/bridge.py`)

```
GET /log?since=<int>&limit=<int>
```

- `since`: starting seq (default 0).
- `limit`: max lines to return, **server-side clamp `≤ 100`** (client default 200, server clamps).

> **Why clamp `≤ 100` (not 200):** `100 × _MAX_LINE_CHARS (500) ≈ 50 KB` → certainly below `MAX_RPC_RESPONSE_CHARS = 100_000` even if every line is capped at max. With `limit=200` it exceeded the threshold (~100.870 bytes measured in practice), requiring relying on `bypass_truncate` — fragile if parameters change later.

Response 200:

```json
{
  "ok": true,
  "lines": ["line 1", "line 2"],
  "next": 124,          // use as the `since` for the next poll
  "first_seq": 1,       // smallest seq still in the buffer
  "dropped": false      // true if since < first_seq (old logs were trimmed)
}
```

**Avoiding `MAX_RPC_RESPONSE_CHARS` truncation:**

The bridge currently truncates **every** response > `MAX_RPC_RESPONSE_CHARS = 100_000` via `_truncate_response`, and that logic only handles `data` as list/str — the `/log` response shape (`{ok, lines, next, ...}`) would be replaced with `"[truncated: non-sliceable data]"` (mangled).

**Handling (chosen):**

1. **Server-side clamp `limit ≤ 100`** in `get_log_since` (state.py). `100 × 500 = 50 KB` — plenty of safety margin below `MAX_RPC_RESPONSE_CHARS = 100_000` even if every line is capped at max.
2. In `send_json`, skip truncation when called with `bypass_truncate=True` (used for `/log`). This is defense-in-depth: even though the clamp is enough, still skip `_truncate_response` so the `/log` response isn't replaced with `"[truncated: non-sliceable data]"` if parameters change unexpectedly later.
3. **Do not** use `_truncate_response` for `/log` — this endpoint manages its own size.

State clearly in the code: `/log` **does not** use `_truncate_response`.

No auth needed — same as `/result`.

---

## 2. UI Design

### 2.1 Tab position

Add 1 new tab to `.tabs` in `popup.html`, **between `Project` and `Skills`** (the "tools" group, separate from the "meta" group Stats/Settings):

```html
<button class="tab-btn active" data-tab="flow">Flow</button>
<button class="tab-btn" data-tab="project">Project</button>
<button class="tab-btn" data-tab="terminal">Terminal</button>   <!-- NEW -->
<button class="tab-btn" data-tab="skills">Skills</button>
<button class="tab-btn" data-tab="stats">Stats</button>
<button class="tab-btn" data-tab="settings">Settings</button>
```

> ⚠️ 6 tabs on a side panel width (~360px) is quite tight — short labels, `--fs-sm` font (12px) already in `.tab-btn`. Consider renaming `Terminal` to `Logs` if it feels cramped.

### 2.2 Tab content layout

```
┌───────────────────────────────────────────────┐
│  [ Flow ][ Project ][ Terminal ][ Skills ]... │  ← tabs (existing)
├───────────────────────────────────────────────┤
│  Terminal Logs                        ● LIVE  │  ← header row
│  ┌─────────────────────────────────────────┐  │
│  │ 12:34:01 ▸ watchctx started             │  │
│  │ 12:34:02 ┌─ RUNCTX PAYLOAD DETECTED ─┐  │  │
│  │ 12:34:02 │ { "tool": "shell", ... } │  │  │
│  │ 12:34:02 └───────────────────────────┘  │  │
│  │ 12:34:03 Running runctx [███░░] 2s      │  │
│  │ 12:34:05 { "success": true, ... }       │  │  ← auto-scroll
│  │                                          │  │
│  │                                          │  │
│  └─────────────────────────────────────────┘  │
│  [ ↻ Refresh ]  [ ⤓ Bottom ]  [ 🗑 Clear ]     │  ← action row
└───────────────────────────────────────────────┘
```

### 2.3 Component details

| Component | Element ID | Role |
|---|---|---|
| Tab button | `data-tab="terminal"` | Switch tab |
| Tab content | `#tab-terminal` | Container |
| Header row | `.term-header` | Title + live indicator |
| Live dot | `#termLiveDot` | Green when polling (`LIVE`), gray when idle or the bridge is dead (`IDLE` / `OFFLINE`) |
| Log viewport | `#termOutput` | `<pre>` scroll, mono font |
| Empty state | `#termEmpty` | Shown when there are no logs |
| Refresh btn | `#termRefreshBtn` | Force poll now |
| Scroll-to-bottom | `#termBottomBtn` | Scroll to the bottom |
| Clear btn | `#termClearBtn` | Only clear the DOM (not the server buffer) |

### 2.4 Style

Reuse conventions already in `popup/*.css`. Specifically:

**`popup/terminal.css` (new):**

```css
#tab-terminal {
  display: none;
  padding: var(--sp-3);
  gap: var(--sp-2);
}
#tab-terminal.active {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.term-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text);
}
.term-live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--text-dim);
}
.term-live-dot {
  width: 7px; height: 7px; border-radius: var(--r-full);
  background: var(--text-mute);
}
.term-live-dot.on  { background: var(--success); box-shadow: 0 0 6px var(--success); }
.term-live-dot.off { background: var(--text-mute); }

.term-viewport {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-0);
  padding: var(--sp-2) var(--sp-3);
}
#termOutput {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--text-dim);
  white-space: pre-wrap;
  word-break: break-word;
}
#termEmpty {
  color: var(--text-mute);
  font-style: italic;
  font-size: var(--fs-xs);
  text-align: center;
  padding: var(--sp-5) 0;
}

.term-actions {
  flex-shrink: 0;
  display: flex;
  gap: var(--sp-1);
}
.term-actions .action-btn {
  flex: 1;
  padding: 5px 10px;
  font-size: var(--fs-xs);
}
```

### 2.5 HTML snippet (add to `popup.html`, after `#tab-project`)

```html
<div id="tab-terminal" class="tab-content">
  <div class="term-header">
    <span class="section-header">Terminal Logs</span>
    <span class="term-live">
      <span id="termLiveDot" class="term-live-dot off"></span>
      <span id="termLiveLabel">IDLE</span>
    </span>
  </div>

  <div class="term-viewport" id="termViewport">
    <pre id="termOutput"></pre>
    <div id="termEmpty">No logs yet. Waiting for watchctx…</div>
  </div>

  <div class="term-actions">
    <button id="termRefreshBtn" class="action-btn">↻ Refresh</button>
    <button id="termBottomBtn" class="action-btn">⤓ Bottom</button>
    <button id="termClearBtn" class="action-btn">🗑 Clear view</button>
  </div>
</div>
```

> **Convention:** use `.section-header` (uppercase micro-label, `--fs-xs`, `--text-mute`, letter-spacing 0.06em) for the title — matching the redesign in `ui-0-checklist.md` §2. Don't create a new heading class for `Terminal Logs`.

---

## 3. Client behavior

### 3.1 Polling lifecycle

- **Start** polling when the `terminal` tab is activated (caught in the `tabs.js` event handler, like how `stats` calls `renderTokenStats()`).
- **Stop** polling when leaving the tab (clear the interval).
- Interval: **700ms**. Each tick calls `GET /log?since=<lastSeq>&limit=200`.
- First time (after clear/reopen): `since = 0`.
- **Client-side `limit` must not exceed 200** — the server clamps again, but the client should send it correctly to avoid truncated responses.

### 3.2 Handling the response

**Unified style:** use a **Promise wrapper around callback-style `chrome.runtime.sendMessage`**, like `transports/http-bridge.js` (`getResult()` / `consumeResult()`). Don't use Promise-style directly (prone to drift from the existing pattern).

```js
// pseudo-code — popup/terminal.js
let termState = { since: 0, timer: null, autoScroll: true };

function bridgeGetLog(since, limit = 200) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_GET_LOG", since, limit }, (res) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else if (res?.error) reject(new Error(res.error));
      else resolve(res);
    });
  });
}

async function pollLog() {
  try {
    const res = await bridgeGetLog(termState.since);
    if (!res?.ok) { setLive("off", "OFFLINE"); return; }
    const { lines, next, dropped } = res.data;

    if (dropped) appendBanner("…older log lines dropped (buffer cap)…");
    if (lines.length) appendLines(lines);
    termState.since = next;
    setLive("on", "LIVE");
  } catch {
    setLive("off", "OFFLINE");
  }
}
```

**Auto-scroll rule:**
- If the user is near the bottom (within 40px) → auto-scroll down after appending.
- If the user has scrolled up → do **not** auto-scroll, let the user read. Then the `⤓ Bottom` button becomes more prominent.
- Track with a scroll listener attached to `#termViewport`.

**Clear view (🗑 button):**
- Only `#termOutput.textContent = ""` on the **client**.
- **Don't** call a server endpoint to clear the buffer (avoid affecting the watcher).
- Reset `termState.since` to `0`? **No** — keep it as-is to avoid re-fetching everything. Only clear the DOM.

### 3.3 Background proxy

Add a message handler in `background.js` (like `/result`, **keep callback-style** + `return true`):

```js
if (message?.type === "RUNCTX_BRIDGE_GET_LOG") {
  const since = Number.isInteger(message.since) ? message.since : 0;
  const limit = Number.isInteger(message.limit) ? message.limit : 200;
  const safeLimit = Math.min(Math.max(limit, 1), 200); // client-side clamp
  proxyBridgeRequest(`/log?since=${since}&limit=${safeLimit}&t=${Date.now()}`)
    .then(async (r) => {
      if (!r.ok) { sendResponse({ ok: false, status: r.status }); return; }
      const data = await r.json();
      sendResponse({ ok: true, data });
    })
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
}
```

### 3.4 Live indicator states

| State | Dot | Label | When |
|---|---|---|---|
| LIVE | green | `LIVE` | Poll success, with or without new lines |
| IDLE | gray | `IDLE` | Never polled / just opened the tab |
| OFFLINE | gray | `OFFLINE` | Bridge not responding (fetch fail / HTTP != 200) |

> **Drop `PAUSED`.** When leaving the tab, the interval is cleared → the UI doesn't render anymore, so this state never shows. Reconsider only if background polling is later allowed.

---

## 4. Files to touch

### Server (Python)

| File | Change |
|---|---|
| `runctx/state.py` | + ring buffer, `append_log`, `get_log_since` |
| `runctx/ui.py` | `print_*` calls `append_log` |
| `runctx/runner.py` | stdout thread calls `append_log` (skip progress bar) |
| `runctx/watcher.py` | **DO NOT** edit — every `print_*` already goes through `ui.py` |
| `runctx/bridge.py` | + `GET /log` |

### Extension

| File | Change |
|---|---|
| `runctx-extension/popup.html` | + tab button between `project` and `skills`; + `#tab-terminal` (after `#tab-project`, before `#tab-skills`); + `<link popup/terminal.css>` (after `project.css`); + `<script src="popup/terminal.js">` **placed after `popup/tabs.js`, before `popup.js`** |
| `runctx-extension/popup/terminal.css` | **new** |
| `runctx-extension/popup/terminal.js` | **new** — poll loop, render, autoscroll |
| `runctx-extension/popup/tabs.js` | edit the **hard-coded `tabContents` object** (line 6–12) to add `terminal: document.getElementById("tab-terminal")`; add a branch `if (tabName === "terminal")` start polling + `else` stop polling when switching tabs |
| `runctx-extension/background.js` | + message handler `RUNCTX_BRIDGE_GET_LOG` (callback-style + `return true`, placed next to `RUNCTX_BRIDGE_GET_RESULT`) |

> **About script order & the new CSS file:** `ui-0-checklist.md` §3 says "script load order: unchanged" and §4 "Don't add new CSS files unless updating `popup.html` (not recommended)". Adding `terminal.css` + `terminal.js` is a **controlled exception** — update `ui-0-checklist.md` §3 to state this exception and the insertion position:
>
> ```
> ... popup/project.js → popup/tabs.js → popup/terminal.js → popup/actions.js ...
> ```
>
> Reason `terminal.js` must be after `tabs.js`: `tabs.js` needs to call `window.__RUNCTX_POPUP__.startTerminalPolling()` / `.stopTerminalPolling()` — and these 2 functions are exposed by `terminal.js` on `window.__RUNCTX_POPUP__`.

---

## 5. Not done (out of scope)

- ❌ stdin input / sending keystrokes to the watcher.
- ❌ Ctrl+C / kill the process from the UI.
- ❌ **Raw** ANSI color rendering (ANSI still stripped on the backend). Semantic highlight **is** applied on the client by icon prefix — see §5.1.
- ❌ Persist logs to a file (in-memory, lost when the watcher restarts).
- ❌ Filter / search in logs.
- ❌ Multi-watcher view (only 1 watcher lives due to `shutdown_old_watchctx`).

### 5.1 Semantic highlight (client-side, no ANSI parsing)

Since the backend already strips ANSI, the client only has plain text. To make logs less flat, `terminal.js`
classifies **each line** by prefix (signs already printed by `ui.py`) and assigns the matching color class. **No** escape parsing, **no** raw ANSI rendering.

| Prefix / pattern | CSS class | Token | Source |
|---|---|---|---|
| `✗ ` | `.term-line-error` | `--danger` | `print_error` |
| `⚠ ` | `.term-line-warn` | `--warning` | `print_warn` |
| `▸ ` | `.term-line-info` | `--info` | `print_info` |
| `✓ ` | `.term-line-success` | `--success` | `print_success` |
| `┌─` / `└─` | `.term-line-box` | `--text-mute` | header/footer box |
| `RUNCTX PAYLOAD DETECTED` | `.term-line-payload` | `--accent` | payload header |
| `RESULT [OK]` / `RESULT [FAIL]` | `.term-line-result-ok` / `.term-line-result-fail` | `--success` / `--danger` | result header |
| (rest) | — | `--text-dim` | default |

Constraints:

- **Escape HTML** before setting `textContent` (already using `createTextNode` — safe).
- **Don't** change the `/log` response shape — still plain text.
- If icons are later removed from `ui.py`, this mapping must be updated accordingly.

---

## 6. Test plan

**Buffer / append**

1. **Unit**: `get_log_since(0)` on an empty buffer → `{lines: [], next: 0, dropped: false}`.
2. **Unit**: append 10 lines, `get_log_since(5)` → returns lines 6..10, `next=10`.
3. **Unit**: cap exceeded at 2000 lines → `first_seq > 0`, `get_log_since(0)` returns `dropped=true`.
4. **Unit**: append 1 line of 10 KB → truncated to ≤ 500 chars + `…`.
5. **Unit**: char cap (500 KB) → the buffer trims the oldest lines even before hitting 2000 lines.
6. **Unit**: `strip_ansi` handles `\x1b[31m`, `\x1b[?25l`, `\x1b]0;title\x07`, `\x1b(B` — all removed.

**Append hook — anti double-log**

7. **Unit**: `print_info("x")` from the watcher → the buffer has **exactly 1** line `x` (not 2).
8. **Unit**: `runner.read_output` receives a line containing `\r` → only appends the last segment; the progress bar line `Running runctx [...]` is skipped.

**Endpoint**

9. **Integration**: run the watcher, `curl 'http://127.0.0.1:8765/log?since=0'` → sees the banner + ready hint (buffer init before `start_bridge_server`).
10. **Integration**: `GET /log?limit=1000` → the server clamps to ≤ 200 lines.
11. **Integration**: `GET /log` with 200 lines × 500 chars → the response is **not** replaced by `_truncate_response` with `"[truncated: non-sliceable data]"`.
12. **Integration**: `GET /result` still works after adding `/log`.

**E2E / UI**

13. **E2E**: trigger a long shell payload, open the Terminal tab → see the payload preview + progress + result.
14. **UI**: scroll up mid-way, trigger another payload → auto-scroll **doesn't** jump.
15. **UI**: leave the tab → the interval is cleared, no more `/log` requests in the Network tab.
16. **UI**: the bridge dies → the dot switches to `OFFLINE`, no error spam in the console.
