# Automation Flow — AI ↔ watchctx loop

> Describes the full automation loop: AI produces a payload → extension detects
> → clipboard write → watchctx runs → publishes result → extension injects →
> auto-send → repeat.
>
> This doc reflects the current code. For the per-tab UI see
> [`tabs.md`](tabs.md).

---

## 1. Overview

Automation is a **closed loop** between an AI chat tab (ChatGPT / Claude /
Gemini / DeepSeek / …) and a terminal running `watchctx`. When automation is
enabled on a tab:

1. The AI produces a JSON payload in chat (tool `shell` / `read` / `replace` /
   `write`).
2. The content script detects a **stable** payload in the latest assistant
   message (`services/payload-detector.js` + `services/payload-stability.js`).
3. The content script writes the payload to the **clipboard**
   (`transports/clipboard.js`).
4. `watchctx` polls/events the clipboard → parses → runs → writes the result
   to `.state/` and publishes via the HTTP bridge.
5. The content script polls the bridge for a new result, injects it into the
   composer, and auto-clicks send (`services/result-watcher.js`).
6. The AI sees the result → produces the next payload → loop continues.

---

## 2. Detection

### 2.1 Payload detector (`services/payload-detector.js`)

- Scans the **whole document** for code blocks (`pre code`, `pre`, plus
  site-specific renderers: Qwen Monaco, Z.ai CodeMirror, Duck streamdown,
  Arena shiki). Scanning the whole document (instead of an assistant-message
  root) is deliberate — wrappers change and a stale root hides fresh payloads.
- A block is a runctx payload when it declares one of the four tools
  (`shell` / `read` / `replace` / `write`) OR a registered **special type**
  (currently only `"switch"`, registered by `payload-watcher.js` at load time).
- Picks the payload with the **highest numeric `id`** (ids are ms timestamps →
  the largest is the newest). This makes detection robust against sites that
  render two side-by-side model answers (Arena) where DOM order is not stable.
- If a candidate looks like JSON (starts with `{`), it must `JSON.parse`
  cleanly — otherwise it is rejected as an echo fragment.
- Blocks are deduped by exact text; per-tab dedup of processed payloads is
  handled downstream by the processed-queue.

### 2.2 Payload stability (`services/payload-stability.js`)

A payload must be unchanged for a short window before it is considered stable
(this avoids acting on a half-streamed payload). The window is
`PAYLOAD_STABLE_MS` in the stability module.

---

## 3. Dedup — processed payload queue

`content.js` keeps a per-tab FIFO queue of the last **100** processed keys
(`PROCESSED_QUEUE_MAX`). A key is either `id:<n>` (preferred — unique) or
`h:<hash>` (fallback when the payload has no `id`).

The queue is **persisted** to `chrome.storage.local` under
`processedPayloadKeys_<tabId>` so it survives F5, browser close, and extension
reload. `background.js` removes the key on `chrome.tabs.onRemoved` to avoid
leaking storage and to prevent collisions when Chrome reuses a `tabId`.

The popup's **Settings tab → Payload queue** section lets the user view /
search / reset the queue (`popup/settings.js`).

---

## 4. Clipboard + bridge

The content script uses `transports/clipboard.js` to write the payload.
Before writing, it sends `RUNCTX_BRIDGE_ORIGIN` to the background with the
current adapter key (`AdapterRegistry.getCurrentRole()`) so the watcher can
attribute the payload to a specific AI (analytics).

`watchctx`:

- Watches the clipboard (`platform/clipboard.py`: poll + event).
- Parses with `payload.py::parse_runctx_payload`. Only payloads whose `tool`
  declaration appears in the first `TOOL_DECL_PREVIEW_LINES` lines of a code
  fence are accepted.
- Requires an integer `id` on the payload; missing/wrong type →
  `invalid_result` is published (the extension surfaces "Invalid payload").
- Dispatches through `dispatcher.py::process_payload` (see §5).
- Publishes the JSON result to `.state/` and exposes it over the bridge
  (`GET /result`, `POST /result/consume`).

---

## 5. Backend dispatch

`runctx/dispatcher.py` maps each tool to a handler via a dict
(`_TOOL_HANDLERS`), not an if/else chain. Current tools:

| Tool | Handler | Notes |
|---|---|---|
| `shell` | `handlers.handle_shell` | `commands` array; `mode` = `sequential` (default) or `parallel` |
| `read` | `handlers.handle_read` / `tools.handle_read_file` | `files` array OR single `path` |
| `replace` | `handlers.handle_replace` | `files` array; `search` must match exactly 1 |
| `write` | `handlers.handle_write` | `files` array; trailing newline appended |
| `git`, `git_write`, `stat`, `list`, `tree`, `search`, `grep`, `roots`, `git_root` | `runctx/tools/*` | **RPC only** — see `features/bridge-rpc.md` |
| `get_history`, `get_history_detail`, `clear_history`, `set_history_cap` | `runctx/history.py` | **RPC only** |

Every payload must have an integer `id` (`_internal=True` skips the check for
legacy conversion).

### 5.1 Shell sub-runs

When a `shell` payload has an `id`, each command is registered in the sub-run
registry (`runctx/subruns.py`) as `sub_id = '<payload_id>:<index>'`, so it can
be killed via the bridge (`GET /subruns`, `POST /subruns/kill`).

---

## 6. Result injection

`services/result-watcher.js` polls the bridge for a new result. When one
arrives, it:

1. Reads the result JSON (short hash dedup against `lastResultHash`).
2. Builds the text to inject (the result body, plus a footer if relevant).
3. Injects into the composer via `AdapterRegistry.pasteTextToChat` /
   `DomTransport.inject`, then clicks send.

Completion signalling: a **sticky toast** (`runctx-progress`) shows
`Processing...` when a payload is copied and clears when the matching result
is injected.

---

## 7. Controls

- The **automation toggle** in the Flow tab writes `enabled` to storage and
  sends `RUNCTX_SET_STATE` to the content script.
- **Pin this tab** restricts the loop to one tab (`pinnedTabId`).
- **Manual controls** (Copy / Paste / Send / Clear) run one-shot actions that
  bypass the toggle.

---

## 8. Error paths

- Clipboard write failure → toast "Clipboard write failed", no state update.
- Invalid payload (watchctx side) → `invalid_result` is published; the
  extension injects an "Invalid payload" notice.
- Watcher down → the Flow tab status line shows `no watchctx`.
