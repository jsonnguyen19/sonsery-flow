# Automation Flow — Vòng lặp AI ↔ watchctx

> Mô tả vòng lặp automation đầy đủ: AI sinh payload → extension detect → copy clipboard → watchctx chạy → publish result → extension inject → auto-send → lặp lại. Ngày tạo: 2026-09-20.

---

## 1. Tổng quan

Automation là cơ chế **loop khép kín** giữa AI Chat (ChatGPT, Claude, DeepSeek, Qwen, Z.ai, Kimi, ...) và terminal chạy `watchctx`. Khi bật automation trên 1 tab:

1. AI sinh payload JSON trong chat (tool `shell` / `read` / `replace` / `write`).
2. Extension phát hiện payload ổn định trong message assistant cuối.
3. Extension copy payload vào clipboard.
4. `watchctx` (terminal) poll/event clipboard → parse → chạy → publish result.
5. Extension phát hiện result mới qua Bridge HTTP → inject vào composer.
6. Extension auto-click Send → AI nhận result → sinh payload tiếp theo → quay lại bước 1.

Người dùng không cần thao tác tay nếu automation ON; chế độ manual (automation OFF) thì user tự Copy / Paste / Send.

---

## 2. Sơ đồ luồng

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

## 3. Chi tiết từng giai đoạn

### 3.1 AI sinh payload

AI (đã được inject `agentctx` / `dev` / `reviewer`) sinh **đúng 1 block JSON** trong message:

```json
{ "id": <unix_ms_now>, "tool": "shell", "commands": ["ls"] }
```

Quy tắc (xem `prompts/agentctx.txt`):
- Bắt buộc có `id` (Unix timestamp ms, integer) + `tool`.
- 1 block JSON duy nhất, không kèm text khác trong response.

### 3.2 Extension detect payload

**File:** `runctx-extension/services/payload-detector.js` + `payload-watcher.js`.

- `PayloadDetector.getCodeBlocks()` scan **toàn document** (không chỉ root assistant) vì wrapper DOM thay đổi giữa các site. Hỗ trợ:
  - Markdown chuẩn: `pre code`.
  - Qwen: Monaco (`.view-line` trong `.qwen-markdown-code-body`).
  - Z.ai: CodeMirror (`.cm-line` trong `.cm-editor`).
  - Duck.ai: `[data-streamdown="code-block-body"]`.
  - Arena.ai: shiki (`pre.shiki-code-block span.line`).
- `looksLikeRunctxPayload()` kiểm tra có khai báo `tool:` / `"tool":` / `'tool':` với 1 trong các tool `shell|read|replace|write` hoặc `switch`.
- `getLastPayloadBlock()`:
  - Lọc mọi block là payload hợp lệ.
  - Nếu block bắt đầu bằng `{` thì **phải parse JSON hợp lệ** (loại echo fragment kiểu `{...}[ENV:...]`).
  - Chọn payload có **id lớn nhất** (timestamp mới nhất) — cần thiết cho Arena render 2 cột song song.

**File:** `runctx-extension/services/payload-stability.js`.

- `trackStablePayload(payload)` yêu cầu payload **không đổi trong 1 khoảng thời gian** (base `PAYLOAD_STABLE_MS`, scale theo speed). Tránh bắt khi AI còn đang stream.

**File:** `runctx-extension/services/payload-watcher.js`.

- `copyPayloadIfNeeded()` chạy mỗi `PAYLOAD_INTERVAL_MS` (base 700ms, scale theo speed).
- Skip nếu key đã có trong queue `processedPayloadKeys` (per-tab, RAM, FIFO 100).
  - Key = `"id:<id>"` nếu payload có id (unique, timestamp ms).
  - Fallback `"h:<hash content>"` nếu payload thiếu id / id không hợp lệ.
  - **Lý do dùng queue thay vì 1 hash cuối**: khi user đổi chat (SPA route) hoặc switch qua lại giữa các tab, payload CŨ trong DOM sẽ không còn trùng "hash cuối" nữa → bị xử lý lại (switch loop). Queue nhớ 100 key gần nhất, độc lập với thứ tự xem / tab khác.
- Nếu là `switch` payload → gọi `onSwitch` (xem doc multi-agent).
- Nếu không phải switch → `ClipboardTransport.write(payload)` để ghi clipboard.
- Update storage: `payloadCount`, `lastPayloadAt`.
- Toast: automation → gộp `📤 Payload sent` (debounce 3s); manual → `📋 Payload copied (id: xxx)`.
- Sticky toast `Processing...` hiển thị cho tới khi result đến.

Chỉ tab **pinned** mới chạy watcher: `content.js::isPinnedToThisTab()` so `pinnedTabId` (storage) với `ownTabId`.

### 3.3 watchctx chạy payload

**File:** `watchctx.py` → `runctx/watcher.py`.

Vòng lặp chính (`main()`):

1. `shutdown_old_watchctx(PID_FILE)` — kill instance cũ.
2. Ghi `PID_FILE`, `PWD_FILE` (PWD dùng làm base root cho RPC).
3. `start_bridge_server()` — HTTP server tại `127.0.0.1:8765` (xem §3.5).
4. `start_clipboard_listener()` — event-driven trên Windows; polling trên Linux/macOS.
5. Loop:
   - Lấy text clipboard (event queue hoặc `get_clipboard()`).
   - Skip nếu hash không đổi hoặc trùng `last_output_hash`.
   - `_declares_runctx_tool(text)` — **strict check**: khai báo tool phải nằm trong **3 dòng đầu** của payload (sau khi extract fence).
   - `parse_runctx_payload(text)` — YAML/JSON parse + validate `id` int + `tool` trong `RUNCTX_TOOLS` + per-tool validator.
   - Nếu invalid → tạo `invalid_result()`, publish + copy clipboard, ghi `last_output_hash`.
   - Nếu hợp lệ → `run_runctx(payload)` (xem §3.4).
   - Build output object `{success, data, error, id}` bằng `_build_output_obj()`.
   - `_publish_result()`:
     - `set_latest_result(wrapped)` → `state.latest_result` + hash.
     - `set_clipboard(wrapped)` → copy kết quả vào clipboard.
     - Ghi `LAST_OUTPUT_HASH_FILE`.
   - In console + toast `Copied result to clipboard` / `Published result to bridge`.
6. `finally`: xoá PID/PWD/active-root/global-access file, shutdown bridge, terminate clipboard listener.

### 3.4 runctx_core subprocess

**File:** `runctx/runner.py` → `runctx_core.py` → `runctx/core_main.py`.

- `run_runctx(payload)`:
  - Ghi payload vào temp input file.
  - Spawn `python3 runctx_core.py <input> <output>`.
  - Đọc stdout theo dòng, tách theo `\r`, append vào ring buffer log (state.append_log) để UI Terminal tab xem được.
  - Progress bar `Running runctx [██░░] Ns`.
  - Trả `(returncode, output_content)`.
- `runctx_core.main()`:
  - `load_payload()` (YAML/JSON, `sys.exit` khi lỗi).
  - `process_payload(data)` từ `runctx/dispatcher.py`:
    - Nếu `tool` trong `_TOOL_HANDLERS`: validate `id` (trừ `_internal`) → gọi handler tương ứng.
    - Nếu `type` legacy (`batch` / `edit` / `write`): convert rồi dispatch.
    - Trả `(success, data, error)`.
  - Ghi JSON `{success, data, error}` (indent 2) ra output file.

Handlers (`runctx/handlers.py`):
- `shell`: chạy từng command, trả `{command, exit_code, output}`.
- `read`: `{path, success, content}` (hỗ trợ `start`/`end` 1-based).
- `replace`: `{path, success, message|error, search, matches}` — search phải match **đúng 1 lần**.
- `write`: `{path, success, message}` — tự thêm `\n` cuối.

### 3.5 Bridge HTTP server

**File:** `runctx/bridge.py` (`ThreadingHTTPServer` tại `127.0.0.1:8765`).

Endpoints:

| Method | Path | Mô tả |
|---|---|---|
| GET | `/result` | `{ok, hash, result}` — result mới nhất |
| POST | `/result/consume` | Xoá result (204) |
| GET | `/log?since=&limit=` | Log ring buffer (xem `docs/ui-terminal-logs.md`) |
| POST | `/rpc` | Bridge RPC cho tool đọc (xem `docs/features-bridge-rpc.md`) |
| POST | `/shutdown` | SIGTERM chính process watchctx |
| OPTIONS | * | CORS preflight |

CORS `Access-Control-Allow-Origin: *` — chấp nhận limitation có chủ ý ở MVP (xem bridge-rpc §4.4).

### 3.6 Extension nhận result

**File:** `runctx-extension/services/result-watcher.js`.

- `getResultFromBridge()` → `HttpBridgeTransport.getResult()` → background proxy `/result`.
- Skip nếu `result.hash === _lastInjectedResultHash`.
- `cleanCodeBlock()` + kiểm tra format: JSON có `success: boolean` (format mới) hoặc bắt đầu `RUNCTX_RESULT` (legacy).
- **Manual mode** (`enabled=false`): toast `📥 Result received`, play sound, consume result, không inject.
- **Automation mode**:
  1. `DomTransport.inject(trimmed)` — native setter + `beforeinput`/`input`/`change`/`keyup` (React controlled composer).
  2. Fallback `AdapterRegistry.pasteTextToChat()`.
  3. Nếu fail 3 lần liên tiếp → toast `❌ Cannot find chat input`. Retry ngầm trên mỗi tick (để editor kịp ready).
  4. Success → hide sticky `Processing...`, toast `📥 Result received`, track tokens, `consumeResult()`.
  5. **Auto-send** sau delay `RESULT_TO_SEND_BASE_MS` (base 800ms, scale theo speed; veryFast → 0 → send ngay).

### 3.7 Auto-send & vòng lặp

- `AdapterRegistry.clickSendButtonWhenReady()`:
  - `waitForSendButton()` poll adapter cho tới khi `getSendButton()` khác null và `getBusyReason()` rỗng (timeout 15s, không scale để tránh false negative).
  - Click button → AI nhận message → sinh payload tiếp theo.
- Content script tiếp tục tick payload → **loop quay lại §3.2**.

---

## 4. Điều khiển automation

**Toggle ON/OFF** (`background.js::setAutomation`):
- Ghi `storage.enabled`.
- Broadcast `RUNCTX_SET_STATE` tới **mọi tab**.
- Gọi từ: hotkey `chrome.commands` (`toggle-automation`), mobile qua WS (`RUNCTX_TOGGLE_AUTOMATION` / `RUNCTX_SET_AUTOMATION`), hoặc popup switch `#automation`.

Khi ON: ẩn `#manualControls`, badge chuyển ON.
Khi OFF: hiện 3 nút Copy / Paste / Send cho user thao tác tay.

**Pin tab** (`pinnedTabId` trong storage):
- Chỉ tab được pin mới chạy `PayloadWatcher` + `ResultWatcher`.
- Pin/unpin qua `#pinTabBtn`.
- Tab bị đóng → `background.js::tabs.onRemoved` clear `pinnedTabId`.

---

## 5. Manual controls (khi automation OFF)

**File:** `runctx-extension/popup/actions-manual.js`.

- **Copy**: `runInTab()` scan payload (legacy `type: batch|edit|write|delete|move`) trong latest assistant message → `navigator.clipboard.writeText`.
- **Paste**: đọc clipboard → `DomTransport.inject` → fallback `AdapterRegistry.pasteTextToChat`.
- **Send**: `AdapterRegistry.clickSendButtonWhenReady()`.
- **Clear** (`#clearToolsBtn`): xoá clipboard (browser + page), POST `/result/consume`, xoá counters trong storage, re-render.
- **Kill watchctx** (`#killWatchctxBtn`): POST `/shutdown` qua background.

---

## 6. Speed scaling

**File:** `runctx-extension/utils/speed-config.js`.

- Base intervals (normal mode = factor 1.0):
  - `PAYLOAD_INTERVAL_MS = 700`.
  - `RESULT_INTERVAL_MS = 1000`.
  - `PAYLOAD_STABLE_MS` (payload-stability).
  - `RESULT_TO_SEND_BASE_MS = 800`.
  - `switchSendDelayMs = 500` (background, sau inject switch message).
- `Speed.scale(baseMs)` nhân factor. `veryFast` (factor 0) → delay = 0 (bypass, send ngay).
- Content script `startIntervals()` restart khi `speedMode` thay đổi qua `chrome.storage.onChanged`.

---

## 7. Recovery & guards

- **Context invalidated**: khi extension reload, content script cũ trở thành "orphan" — `handleContextInvalidated()` stop interval + `window.location.reload()` (guard 5s qua `sessionStorage`).
- **Clipboard listener chết**: `watcher.main()` phát hiện `listener_process.poll() != None` → fallback polling.
- **Tab auto-unset role**: tab đổi URL (New chat) → role tự unset (xem doc multi-agent §5).
- **Invalid payload**: watcher publish `invalid_result` + copy clipboard + ghi `last_output_hash` để không lặp.
- **Result trùng hash**: skip re-inject.
- **Consume fail**: retry mỗi tick nhưng chỉ toast **1 lần / result hash**.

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

## 9. Bất biến (invariants)

- Payload **bắt buộc** có `id` integer + `tool` trong `RUNCTX_TOOLS` (`shell|read|replace|write`).
- Watcher strict: tool declaration phải nằm trong **3 dòng đầu** payload.
- `replace` phải match **đúng 1 lần**.
- Result luôn có shape `{success, data, error}` (thêm `id` nếu payload có).
- Bridge chỉ bind `127.0.0.1`. RPC whitelist riêng (`RPC_TOOLS`), không expose tool ghi.
- Chỉ tab pinned chạy automation.
