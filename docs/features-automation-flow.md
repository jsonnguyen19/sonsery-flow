# Automation Flow — AI ↔ watchctx loop

> Describes the full automation loop: AI produces payload → extension detects → copy clipboard → watchctx runs → publish result → extension injects → auto-send → repeat. Created: 2026-09-20.

---

## 1. Overview

Automation is a **closed loop** mechanism between AI Chat (ChatGPT, Claude, DeepSeek, Qwen, Z.ai, Kimi, ...) and a terminal running `watchctx`. When automation is enabled on a tab:

1. AI produces a JSON payload in chat (tool `shell` / `read` / `replace` / `write`).
2. Extension detects a stable payload in the last assistant message.
3. Extension copies the payload to the clipboard.
4. `watchctx` (terminal) polls/events the clipboard → parses → runs → publishes result.
5. Extension detects a new result via the HTTP Bridge → injects into the composer.
6. Extension auto-clicks Send → AI receives the result → produces the next payload → back to step 1.

Users don't need to do anything manually if automation is ON; in manual mode (automation OFF) the user copies / pastes / sends themselves.

---

## 2. Flow diagram

```
┌──────────────┐   payload JSON    ┌────────────────────┐
│   AI Chat    │ ────────────────▶ │  content.js        │
│  (web tab)   │                   │  (PayloadWatcher)  │
└──────────────┘                   └─────────┬──────────┘
       ▲                                     │ clipboard.write
       │ inject + auto-send                  ▼
       │                            ┌────────────────────┐
       │                            │   Clipboard OS     │
       │                            └─────────┬──────────┘
       │                                      │ poll/event
       │                                      ▼
       │                            ┌────────────────────┐
       │                            │  watchctx.py       │
       │                            │  (watcher loop)    │
       │                            └─────────┬──────────┘
       │                                      │ parse + run
       │                                      ▼
       │                            ┌────────────────────┐
       │                            │  runctx_core.py    │
       │                            │  (subprocess)      │
       │                            └─────────┬──────────┘
       │                                      │ JSON result
       │                                      ▼
       │                            ┌────────────────────┐
       │  bridge.getResult          │  state.py          │
       │  ◀─────────────────────────│  latest_result     │
       │                            │  + clipboard       │
       │                            │  + HTTP :8765      │
       │                            └────────────────────┘
       │
       └──── ResultWatcher.inject → DomTransport → composer
```

---

## 3. Details of each phase

### 3.1 AI produces payload

AI (having been injected with `agentctx` / `dev` / `reviewer`) produces **exactly 1 JSON block** in the message:

```json
{ "id": <unix_ms_now>, "tool": "shell", "commands": ["ls"] }
```

Rules (see `prompts/agentctx.txt`):
- Must have `id` (Unix timestamp ms, integer) + `tool`.
- 1 unique JSON block, no other text in the response.

### 3.2 Extension detects payload

**File:** `runctx-extension/services/payload-detector.js` + `payload-watcher.js`.

- `PayloadDetector.getCodeBlocks()` scans the **entire document** (not just the assistant root) because wrapper DOM changes across sites. Supports:
  - Standard markdown: `pre code`.
  - Qwen: Monaco (`.view-line` inside `.qwen-markdown-code-body`).
  - Z.ai: CodeMirror (`.cm-line` inside `.cm-editor`).
  - Duck.ai: `[data-streamdown="code-block-body"]`.
  - Arena.ai: shiki (`pre.shiki-code-block span.line`).
- `looksLikeRunctxPayload()` checks whether there is a `tool:` / `"tool":` / `'tool':` declaration with 1 of the tools `shell|read|replace|write` or `switch`.
- `getLastPayloadBlock()`:
  - Filters every block that is a valid payload.
  - If a block starts with `{` then it **must parse as valid JSON** (rejects echo fragments like `{...}[ENV:...]`).
  - Picks the payload with the **largest id** (newest timestamp) — needed for Arena rendering 2 columns side by side.

**File:** `runctx-extension/services/payload-stability.js`.

- `trackStablePayload(payload)` requires the payload to **not change for a period** (base `PAYLOAD_STABLE_MS`, scaled by speed). Prevents catching while the AI is still streaming.

**File:** `runctx-extension/services/payload-watcher.js`.

- `copyPayloadIfNeeded()` runs every `PAYLOAD_INTERVAL_MS` (base 700ms, scaled by speed).
- Skip if the key is already in the `processedPayloadKeys` queue (per-tab, RAM, FIFO 100).
  - Key = `"id:<id>"` if the payload has an id (unique, timestamp ms).
  - Fallback `"h:<hash content>"` if the payload is missing an id / id invalid.
  - **Why use a queue instead of a single last hash**: when the user changes chat (SPA route) or switches back and forth between tabs, an OLD payload in the DOM will no longer match the "last hash" → it gets reprocessed (switch loop). The queue remembers the last 100 keys, independent of view order / other tabs.
- If it's a `switch` payload → call `onSwitch` (see multi-agent doc).
- If not a switch → `ClipboardTransport.write(payload)` to write the clipboard.
- Update storage: `payloadCount`, `lastPayloadAt`.
- Toast: automation → grouped `📤 Payload sent` (debounce 3s); manual → `📋 Payload copied (id: xxx)`.
- Sticky toast `Processing...` shown until a result arrives.

Only the **pinned** tab runs the watcher: `content.js::isPinnedToThisTab()` compares `pinnedTabId` (storage) with `ownTabId`.

### 3.3 watchctx runs the payload

**File:** `watchctx.py` → `runctx/watcher.py`.

Main loop (`main()`):

1. `shutdown_old_watchctx(PID_FILE)` — kill the old instance.
2. Write `PID_FILE`, `PWD_FILE` (PWD used as the base root for RPC).
3. `start_bridge_server()` — HTTP server at `127.0.0.1:8765` (see §3.5).
4. `start_clipboard_listener()` — event-driven on Windows; polling on Linux/macOS.
5. Loop:
   - Get clipboard text (event queue or `get_clipboard()`).
   - Skip if the hash hasn't changed or matches `last_output_hash`.
   - `_declares_runctx_tool(text)` — **strict check**: the tool declaration must be in the **first 3 lines** of the payload (after extracting the fence).
   - `parse_runctx_payload(text)` — YAML/JSON parse + validate `id` int + `tool` in `RUNCTX_TOOLS` + per-tool validator.
   - If invalid → create `invalid_result()`, publish + copy clipboard, write `last_output_hash`.
   - If valid → `run_runctx(payload)` (see §3.4).
   - Build output object `{success, data, error, id}` via `_build_output_obj()`.
   - `_publish_result()`:
     - `set_latest_result(wrapped)` → `state.latest_result` + hash.
     - `set_clipboard(wrapped)` → copy the result to the clipboard.
     - Write `LAST_OUTPUT_HASH_FILE`.
   - Print console + toast `Copied result to clipboard` / `Published result to bridge`.
6. `finally`: delete PID/PWD/active-root files, shutdown bridge, terminate clipboard listener.

### 3.4 runctx_core subprocess

**File:** `runctx/runner.py` → `runctx_core.py` → `runctx/core_main.py`.

- `run_runctx(payload)`:
  - Write the payload to a temp input file.
  - Spawn `python3 runctx_core.py <input> <output>`.
  - Read stdout line by line, split on `\r`, append to the ring buffer log (state.append_log) so the Terminal tab can view it.
  - Progress bar `Running runctx [██░░] Ns`.
  - Return `(returncode, output_content)`.
- `runctx_core.main()`:
  - `load_payload()` (YAML/JSON, `sys.exit` on error).
  - `process_payload(data)` from `runctx/dispatcher.py`:
    - If `tool` is in `_TOOL_HANDLERS`: validate `id` (except `_internal`) → call the matching handler.
    - If `type` is legacy (`batch` / `edit` / `write`): convert then dispatch.
    - Return `(success, data, error)`.
  - Write JSON `{success, data, error}` (indent 2) to the output file.

Handlers (`runctx/handlers.py`):
- `shell`: run each command, return `{command, exit_code, output}`.
- `read`: `{path, success, content}` (supports `start`/`end` 1-based).
- `replace`: `{path, success, message|error, search, matches}` — search must match **exactly once**.
- `write`: `{path, success, message}` — auto-adds a trailing `\n`.

### 3.5 Bridge HTTP server

**File:** `runctx/bridge.py` (`ThreadingHTTPServer` at `127.0.0.1:8765`).

Endpoints:

| Method | Path | Description |
|---|---|---|
| GET | `/result` | `{ok, hash, result}` — latest result |
| POST | `/result/consume` | Clear the result (204) |
| GET | `/log?since=&limit=` | Log ring buffer (see `docs/ui-terminal-logs.md`) |
| POST | `/rpc` | Bridge RPC for read tools (see `docs/features-bridge-rpc.md`) |
| POST | `/shutdown` | SIGTERM the watchctx process itself |
| OPTIONS | * | CORS preflight |

CORS `Access-Control-Allow-Origin: *` — a deliberate MVP limitation (see bridge-rpc §4.4).

### 3.6 Extension receives result

**File:** `runctx-extension/services/result-watcher.js`.

- `getResultFromBridge()` → `HttpBridgeTransport.getResult()` → background proxy `/result`.
- Skip if `result.hash === _lastInjectedResultHash`.
- `cleanCodeBlock()` + format check: JSON with `success: boolean` (new format) or starts with `RUNCTX_RESULT` (legacy).
- **Manual mode** (`enabled=false`): toast `📥 Result received`, play sound, consume result, don't inject.
- **Automation mode**:
  1. `DomTransport.inject(trimmed)` — native setter + `beforeinput`/`input`/`change`/`keyup` (React controlled composer).
  2. Fallback `AdapterRegistry.pasteTextToChat()`.
  3. If it fails 3 consecutive times → toast `❌ Cannot find chat input`. Silent retry on each tick (so the editor can be ready).
  4. Success → hide the sticky `Processing...`, toast `📥 Result received`, track tokens, `consumeResult()`.
  5. **Auto-send** after delay `RESULT_TO_SEND_BASE_MS` (base 800ms, scaled by speed; veryFast → 0 → send immediately).

### 3.7 Auto-send & loop

- `AdapterRegistry.clickSendButtonWhenReady()`:
  - `waitForSendButton()` polls the adapter until `getSendButton()` is non-null and `getBusyReason()` is empty (15s timeout, not scaled to avoid false negatives).
  - Click the button → AI receives the message → produces the next payload.
- The content script keeps ticking the payload → **loop back to §3.2**.

---

## 4. Controlling automation

**Toggle ON/OFF** (`background.js::setAutomation`):
- Writes `storage.enabled`.
- Broadcasts `RUNCTX_SET_STATE` to **every tab**.
- Called from: hotkey `chrome.commands` (`toggle-automation`), mobile via WS (`RUNCTX_TOGGLE_AUTOMATION` / `RUNCTX_SET_AUTOMATION`), or the popup switch `#automation`.

When ON: hide `#manualControls`, badge switches to ON.
When OFF: show 3 buttons Copy / Paste / Send for the user to act manually.

**Pin tab** (`pinnedTabId` in storage):
- Only the pinned tab runs `PayloadWatcher` + `ResultWatcher`.
- Pin/unpin via `#pinTabBtn`.
- Closed tab → `background.js::tabs.onRemoved` clears `pinnedTabId`.

---

## 5. Manual controls (when automation is OFF)

**File:** `runctx-extension/popup/actions-manual.js`.

- **Copy**: `runInTab()` scans the payload (legacy `type: batch|edit|write|delete|move`) in the latest assistant message → `navigator.clipboard.writeText`.
- **Paste**: read clipboard → `DomTransport.inject` → fallback `AdapterRegistry.pasteTextToChat`.
- **Send**: `AdapterRegistry.clickSendButtonWhenReady()`.
- **Clear** (`#clearToolsBtn`): clear clipboard (browser + page), POST `/result/consume`, clear counters in storage, re-render.
- **Kill watchctx** (`#killWatchctxBtn`): POST `/shutdown` via background.

---

## 6. Speed scaling

**File:** `runctx-extension/utils/speed-config.js`.

- Base intervals (normal mode = factor 1.0):
  - `PAYLOAD_INTERVAL_MS = 700`.
  - `RESULT_INTERVAL_MS = 1000`.
  - `PAYLOAD_STABLE_MS` (payload-stability).
  - `RESULT_TO_SEND_BASE_MS = 800`.
  - `switchSendDelayMs = 500` (background, after injecting the switch message).
- `Speed.scale(baseMs)` multiplies by factor. `veryFast` (factor 0) → delay = 0 (bypass, send immediately).
- Content script `startIntervals()` restarts when `speedMode` changes via `chrome.storage.onChanged`.

---

## 7. Recovery & guards

- **Context invalidated**: when the extension reloads, the old content script becomes an "orphan" — `handleContextInvalidated()` stops intervals + `window.location.reload()` (5s guard via `sessionStorage`).
- **Clipboard listener dies**: `watcher.main()` detects `listener_process.poll() != None` → fallback to polling.
- **Tab auto-unset role**: tab URL changes (New chat) → role auto-unset (see multi-agent doc §5).
- **Invalid payload**: watcher publishes `invalid_result` + copies clipboard + writes `last_output_hash` to prevent looping.
- **Duplicate result hash**: skip re-inject.
- **Consume fail**: retry each tick but toast only **once per result hash**.

---

## 8. File map

| Layer | File |
|---|---|
| Clipboard watcher | `watchctx.py`, `runctx/watcher.py` |
| Parser / validator | `runctx/payload.py`, `runctx/constants.py` |
| Executor | `runctx_core.py`, `runctx/runner.py`, `runctx/core_main.py`, `runctx/dispatcher.py`, `runctx/handlers.py` |
| Result store | `runctx/state.py` |
| HTTP bridge | `runctx/bridge.py`, `runctx/rpc.py` |
| Detection | `runctx-extension/services/payload-detector.js`, `payload-stability.js`, `payload-watcher.js` |
| Result handling | `runctx-extension/services/result-watcher.js` |
| Inject / send | `runctx-extension/transports/dom.js`, `adapters/index.js`, `content.js` |
| UI | `runctx-extension/popup/actions*.js`, `roles.js`, `prompts.js` |
| Prompt source | `prompts/*.txt`, `sync-prompts.py` |

---

## 9. Invariants

- Payload **must** have an integer `id` + `tool` in `RUNCTX_TOOLS` (`shell|read|replace|write`).
- Watcher strict: tool declaration must be in the **first 3 lines** of the payload.
- `replace` must match **exactly once**.
- Result always has shape `{success, data, error}` (plus `id` if the payload has one).
- Bridge only binds `127.0.0.1`. Separate RPC whitelist (`RPC_TOOLS`), doesn't expose write tools.
- Only the pinned tab runs automation.
