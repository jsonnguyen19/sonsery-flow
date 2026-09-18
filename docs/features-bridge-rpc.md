# Bridge RPC — Thiết kế & Kế hoạch triển khai

> Mục tiêu: cho extension hỏi backend trực tiếp (kiểu "cho tui git status")
> và nhận kết quả ngay, thay vì chỉ poll kết quả cuối.
> Ngày tạo: 2026-09-16 · Phiên bản: v0.6.7

---

## 1. Vấn đề hiện tại

Luồng giao tiếp hiện tại là **một chiều, qua clipboard + HTTP result**:

- **Extension → backend**: extension ghi payload vào **clipboard**
  (`ClipboardTransport.write`). Backend (`runctx/watcher.py`) poll/event
  clipboard → parse → chạy → publish kết quả.
- **Backend → extension**: backend lưu kết quả vào memory (`runctx/state.py`)
  và mở HTTP server nhỏ (`runctx/bridge.py`) tại `127.0.0.1:8765`:
  - `GET /result` — lấy result mới nhất
  - `POST /result/consume` — đánh dấu đã dùng
  Extension lấy qua `runctx-extension/transports/http-bridge.js`
  (đi vòng qua background service worker).

**Hệ quả:**

- Extension chỉ **poll kết quả cuối**, không hỏi được câu kiểu
  "cho tui git status" và nhận ngay.
- Không có request/response thật sự.
- Không có correlation giữa câu hỏi và câu trả lời — chỉ có "result mới nhất".
- Mọi tính năng UI tương tác (Project tab, @mention, search) đều bị chặn.

---

## 2. Bridge RPC là gì

Một kênh **request/response thật sự** giữa extension và backend, chạy song song
với luồng clipboard cũ (không thay thế).

**Nguyên tắc:**

1. **Không phá luồng cũ.** Clipboard payload + `/result` + `/result/consume`
   giữ nguyên, chạy y như trước.
2. **Tái dùng lõi.** RPC map request thành payload rồi gọi
   `dispatcher.process_payload` — cùng dispatcher mà luồng clipboard đang dùng.
   Không viết logic tool mới. (Xem 4.1 về params mapping.)
3. **Synchronous.** Request giữ kết nối tới khi tool chạy xong và trả kết quả
   ngay trong response. Không đi qua clipboard, không đi qua `state.py`.
4. **Localhost only.** Giữ `127.0.0.1:8765`. Xem 4.4 về security boundary.
5. **Tool đọc trước.** Sprint 1 chỉ expose tool chỉ-đọc (git/list/tree/search/stat)
   qua RPC. Tool ghi (replace/write) đi qua luồng clipboard cũ.

---

## 3. So sánh hai luồng

| | Luồng cũ (clipboard) | Bridge RPC |
|---|---|---|
| Chiều | 1 chiều, qua clipboard | 2 chiều, HTTP trực tiếp |
| Kiểu | async, không correlation | sync request/response |
| Dùng cho | payload AI sinh ra trong chat | UI tương tác (Project tab, @mention, search) |
| Ai khởi xướng | AI (trong chat) | Extension (user bấm/gõ) |
| Backend path | clipboard → watcher → `state.py` | `POST /rpc` → `dispatcher` |
| Ai consume | `POST /result/consume` | response trả về ngay |

---

## 4. Thiết kế

### 4.1 Backend — `runctx/bridge.py`

Thêm endpoint mới, giữ nguyên các endpoint cũ:

```
POST /rpc
Request:  { "id": <int>, "tool": <string>, "params": { ... } }
Response: { "id": <int>, "success": <bool>, "data": [...], "error": <str|null> }
```

**Params mapping (CRITICAL):**

- Dispatcher hiện nhận payload dạng **top-level** (`{id, tool, commands}` /
  `{id, tool, files}`) và validator riêng cho từng tool.
- Vì vậy `/rpc` **KHÔNG** gọi `process_payload(request)` trực tiếp. Phải:
  1. Validate request: `id` là int, `tool` là string, `params` là object.
  2. Flatten: `payload = {"id": request["id"], "tool": request["tool"], **params}`.
  3. **Cấm** `params` override `id`/`tool` — nếu `params` chứa key `id` hoặc `tool`
     thì reject (HTTP 400).
  4. Gọi `process_payload(payload)`.
- `id` do extension sinh, backend echo lại trong response (correlation).
  HTTP vốn đã correlate, nhưng dispatcher yêu cầu `id` nên vẫn giữ.

**Whitelist RPC (CRITICAL):**

- **Không** mở rộng `RUNCTX_TOOLS` rồi dùng chung làm whitelist RPC —
  `RUNCTX_TOOLS` hiện có `shell`, `replace`, `write` (tool ghi/nguy hiểm).
- Thêm hằng số **riêng** `RPC_TOOLS = {"git", "git_write", "list", "tree", "search", "grep", "stat", "read", "roots", "git_root"}`
  trong `runctx/constants.py`.
- Tool ngoài whitelist → HTTP 404 (unknown) / 403 (known nhưng bị cấm).

**HTTP status:**

| Tình huống | Status | Body |
|---|---|---|
| OK (kể cả tool fail) | 200 | `{id, success:false, data, error}` |
| Malformed JSON / thiếu field / params override id/tool | 400 | `{error}` |
| Tool không có trong whitelist | 403 | `{error}` |
| Path traversal / absolute / symlink escape | 400 | `{error}` |

Tool execution failure giữ **HTTP 200 + `success=false`** để thống nhất shape với
luồng cũ.

**Limits:**

- Request body: giới hạn kích thước (ví dụ 1 MB) — từ chối sớm nếu vượt.
- Response: tái dùng `MAX_FILE_CHARS`, `MAX_COMMAND_OUTPUT_CHARS`;
  thêm `MAX_RPC_RESPONSE_CHARS` nếu cần trần cứng cho toàn response.
- Traversal/match limits cho tree/search: số entry tối đa, số match tối đa,
  độ sâu tối đa.

**Timeout:**

- `ThreadingHTTPServer` không tự timeout execution. MVP **không** cần generic
  thread-kill.
- Nhưng mọi subprocess (git, rg/grep) **phải** có timeout (ví dụ 10s).
- tree/search phải có traversal/match limit để tránh treo.

**Concurrency:**

- `ThreadingHTTPServer` chạy đồng thời được; read-only OK.
- Sprint 1 **không** cần queue/lock. Không expose tool ghi.

**Bảo mật tối thiểu (xem thêm 4.4):**

- Chỉ bind `127.0.0.1` (đang đúng).
- Whitelist RPC riêng (ở trên).
- Validate `path` là relative, resolve về project root, reject `..`/absolute/symlink escape.

### 4.2 Extension — transport

Thêm method vào `runctx-extension/transports/http-bridge.js` (giữ nguyên pattern
của `getResult()` / `consumeResult()`, không tách file mới):

```js
window.__RUNCTX__.HttpBridgeTransport.callRpc(tool, params) {
  // gửi message RUNCTX_BRIDGE_RPC xuống background
  // background fetch POST /rpc, trả { ok, status, data } hoặc { error }
}
```

Background (`runctx-extension/background.js`) thêm nhánh xử lý
`RUNCTX_BRIDGE_RPC` → `fetch("http://127.0.0.1:8765/rpc", { method: "POST", ... })`
qua `proxyBridgeRequest()` có sẵn. Trả `{ ok, status, data }` hoặc `{ error }`.
Giữ nguyên `RUNCTX_BRIDGE_GET_RESULT` và `RUNCTX_BRIDGE_CONSUME_RESULT`.

### 4.3 Extension — service

Thêm `runctx-extension/services/rpc-client.js` — thin generic `call(tool, params)`
+ wrapper mỏng từng tool. Không tạo abstraction lớn:

```js
await RpcClient.gitStatus();
await RpcClient.gitLog(20);
await RpcClient.stat("README.md");
await RpcClient.list(".");
await RpcClient.tree("src");
await RpcClient.search("foo", { path: "src", mode: "content" });
await RpcClient.grep("foo", { path: "src" });
```

Mỗi wrapper trả nguyên response `{ ok, status, data, error }` để caller tự quyết.
Đây là "nguyên liệu" cho Project tab (đã dùng ở Bước 5) và @mention (#3 sau này).

### 4.4 Security boundary & project root

**Localhost bind KHÔNG đủ chống browser threat.** Bridge hiện đặt
`Access-Control-Allow-Origin: *`. Một webpage bất kỳ trong browser của user có thể
`fetch()` tới `127.0.0.1:8765/rpc`. Endpoint RPC đọc filesystem/git → rò rỉ dữ liệu.

**Quyết định MVP:**

- Chấp nhận đây là **security limitation có chủ ý**: localhost bind + CORS `*`
  chỉ chống remote attacker, **không** chống local process / webpage khác trong
  cùng browser.
- Ghi rõ limitation trong doc + test để không quên.
- **Để sau** (không làm ở Sprint 1): Origin allowlist cho `/rpc`, token ngẫu nhiên
  in ra khi khởi động, hoặc shared secret giữa extension và backend.

**Project root:**

- Xác định từ `runctx/runner.py`: parent của package `runctx`.
- Mọi `path` trong params RPC phải:
  1. Là **relative** — reject absolute path.
  2. Sau `Path.resolve()`, phải nằm **trong** project root — reject `..`.
  3. Reject symlink escape: resolve cả symlink rồi kiểm tra lại.
- `tree` và `search`/`grep` cũng bị giới hạn root (không scan ra ngoài project).

---

## 5. Tool chỉ-đọc cho Sprint 1

Bridge RPC mở khóa, nhưng tool đọc là hạng mục #2 trong TODO. Hai cái đi liền.

**Tách file:** tool RPC nằm trong `runctx/readonly.py` (KHÔNG dùng chung
`runctx/handlers.py` của luồng clipboard). Lý do: `handlers.py` in console + dùng
`safe_path()` (sys.exit) — không phù hợp cho server RPC. `readonly.py` thuần,
trả dict, không exit, để dễ maintain/scale về sau.

| Tool | Mô tả | Nguồn |
|---|---|---|
| `git` | status, diff, log, branch | **git CLI** (không thêm Python git dependency) |
| `list` / `tree` | xem cây thư mục | filesystem, có traversal limit |
| `search` / `grep` | tìm file theo tên hoặc nội dung | ưu tiên `rg`; fallback `grep` khi rg không có |
| `stat` | thông tin nhanh 1 file | filesystem |

Các tool này chạy **chỉ đọc**, an toàn để expose qua RPC ngay. Mọi tool phải có
root/ignore/match/output limit rõ ràng (xem 4.1).

**Limit hiện tại:** `MAX_TREE_ENTRIES=2000`, `MAX_TREE_DEPTH=8`,
`MAX_SEARCH_MATCHES=200`, subprocess timeout `RPC_SUBPROCESS_TIMEOUT=10s`.

**Lưu ý về tool:** `git` dùng CLI có sẵn, không thêm dependency Python.
`search`/`grep` ưu tiên `rg` (ripgrep), fallback `grep`. Quan trọng nhất là limit,
không phải engine.

---

## 6. Kế hoạch triển khai — TRẠNG THÁI

> Sprint 1 Bridge RPC đã **hoàn tất** và được Reviewer APPROVED (Bước 2–5).

**Bước 1 — Backend RPC endpoint** ✅
- `POST /rpc` trong `runctx/bridge.py` (tách logic sang `runctx/rpc.py`).
- `RPC_TOOLS` (whitelist riêng) trong `runctx/constants.py`.
- Validate + flatten params → payload (cấm override `id`/`tool`).
- Validate path relative + project root + symlink escape.
- Request body limit + response truncation + subprocess timeout + traversal/match limit.

**Bước 2 — Tool đọc** ✅
- Handler `git`, `list`/`tree`, `search`/`grep`, `stat` trong `runctx/readonly.py`
  (file riêng, KHÔNG đụng `handlers.py`).
- Đăng ký vào `_TOOL_HANDLERS` trong `runctx/dispatcher.py`.
- **Không** đụng `RUNCTX_TOOLS`.

**Bước 3 — Extension transport** ✅
- `callRpc()` trong `http-bridge.js`.
- Nhánh `RUNCTX_BRIDGE_RPC` trong `background.js`.

**Bước 4 — Extension service** ✅
- `services/rpc-client.js` — thin generic call + wrapper mỏng.

**Bước 5 — UI Project tab (MVP)** ✅
- Tab "Project" trong `popup.html` + `popup/project.js`.
- 5 nút: Git Status, Git Log, Tree, Stat, Search + output box.
- Consume qua `RpcClient`, KHÔNG gọi sendMessage/rpc trực tiếp.
- @mention (#3) **chưa làm** — thuộc sprint sau.

**Test matrix — tất cả đã pass:**

- [x] Legacy `GET /result` vẫn hoạt động.
- [x] Legacy `POST /result/consume` vẫn hoạt động.
- [x] Clipboard payload → watcher loop không hồi quy.
- [x] RPC success: `git status`, `list .`, `stat package.json`.
- [x] RPC unknown tool → 403.
- [x] RPC tool bị cấm (shell/replace/write) → 403.
- [x] Malformed JSON → 400.
- [x] `params` override `id`/`tool` → 400.
- [x] Invalid path (absolute, `..`, symlink escape) → 400.
- [x] Oversized request body → 400.
- [x] Oversized response → truncate theo limit, giữ `id`/`success`/`truncated`.
- [x] Concurrent read RPC không lỗi (ThreadingHTTPServer).
- [x] Bridge unavailable → extension trả lỗi gọn, không crash.
- [x] Extension message error (background ↔ content) xử lý đúng.

---

## 7. Không nằm trong scope

- Không đụng luồng clipboard cũ.
- Không expose tool ghi (replace/write) qua RPC ở giai đoạn này.
- Không auth phức tạp — chấp nhận security limitation có chủ ý (xem 4.4).
- Không websocket — HTTP request/response là đủ cho Sprint 1.
- Không batch RPC — mỗi RPC một tool. Tool tự batch nội bộ (như `read`) giữ
  semantics dispatcher: `data` + `success=false` khi partial fail.
- Không generic thread-kill cho execution timeout — chỉ subprocess timeout + limit.

---

## 8. Ghi chú

- Bridge RPC là **nền tảng**: không có nó thì Project tab và @mention không
  chạy được đúng cách (đã ghi trong `docs/features-todo.md`).
- Giữ luồng cũ nguyên vẹn là **ràng buộc cứng** — mọi thay đổi phải là *thêm*,
  không phải *sửa* hành vi hiện có.
- RPC và clipboard payload là hai kênh song song, phục vụ hai loại tác nhân khác
  nhau (AI trong chat vs extension UI).

**Trạng thái: Sprint 1 HOÀN TẤT** (Bước 1–5 APPROVED).

Cấu trúc file sau sprint (dễ maintain/scale):

- Backend: `runctx/rpc.py` (validate/dispatch), `runctx/readonly.py` (tool đọc),
  `runctx/bridge.py` (HTTP server), `runctx/dispatcher.py` (registry tool).
- Frontend: `transports/http-bridge.js` (transport), `services/rpc-client.js`
  (client), `popup/project.js` (UI tab), `popup/tabs.js` (registry tab).
- Test: `tests/python/test_rpc.py`, `tests/python/test_readonly.py`.

Khi thêm tool RPC mới: thêm handler vào `readonly.py`, đăng ký dispatcher,
thêm wrapper vào `rpc-client.js`, (tuỳ chọn) thêm nút vào `project.js`.

**Việc còn lại (sprint sau):**
- @mention (#3 trong TODO).
- Diff preview (#8).
- Security nâng cao cho `/rpc`: Origin allowlist / token (xem 4.4).
- Browser E2E thật.
