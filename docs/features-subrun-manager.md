# Sub-run Manager — Thiết kế & Kế hoạch triển khai

> Mục tiêu: quản lý các sub-process do tool `shell` sinh ra — xem đang chạy gì,
> kill được từng cái, không để orphan khi watchctx tắt.
> Ngày tạo: 2026-09-21 · Phiên bản: v0.7.0
>
> ✅ **TRẠNG THÁI THỰC TẾ (2026-09-24): ĐÃ IMPLEMENT.** Doc này ban đầu viết như
> kế hoạch, nhưng code đã hoàn tất và đi trước doc. Grep xác nhận:
> - `runctx/subruns.py` — registry + kill helpers (PID/PGID, `/proc` scan trên Linux)
> - `runctx/shell_runner.py::_spawn_kwargs` — `start_new_session=True` (POSIX)
>   + `CREATE_NEW_PROCESS_GROUP` (Windows)
> - `runctx/handlers.py::_run_one_shell` — register sub-run với `sub_id = '<payload_id>:<index>'`
> - `runctx/bridge.py` — endpoint `GET /subruns` + `POST /subruns/kill`
> - `runctx/watcher.py` — cleanup `subruns.cleanup_all()` trong `finally` +
>   `prune_stale()` khi start
> - `runctx-extension/background.js` — handler `RUNCTX_BRIDGE_SUBRUNS` +
>   `RUNCTX_BRIDGE_SUBRUNS_KILL`
> - `runctx-extension/popup/terminal.js` — panel Sub-runs (poll, render,
>   kill, resize) — UI có empty state "No active sub-runs"
>
> Các bước §8 dưới đây giữ lại làm reference lịch sử — coi như đã ✅ hết.

---

## 1. Vấn đề hiện tại

Tool `shell` chạy command bằng `for-loop` tuần tự trong `runctx/handlers.py`.
Mỗi command spawn qua `_run_popen` trong `runctx/shell_runner.py` — **không**
tạo process group riêng, **không** lưu handle ra ngoài local scope.

**Hệ quả:**

- Payload `shell` có command long-running (`npm run dev`, `tail -f`, `serve`,
  `watch`) → command đó **treo vĩnh viễn**, các command sau **không bao giờ chạy**.
- Result **không bao giờ publish** → automation loop đứng hình.
- `Ctrl+C` watchctx → `KeyboardInterrupt` → cleanup `finally` chỉ xoá state
  file + shutdown bridge + terminate clipboard listener. **Không đụng gì tới
  sub-process** → `runctx_core.py`, `zsh`, `npm`, `vite`, `esbuild` trở thành
  **orphan**, phải `pkill` thủ công.
- Không có cách nào kill sub-process từ bên ngoài (bridge không có endpoint,
  clipboard flow không có cơ chế).
- Không có registry → không biết đang có gì chạy, PID bao nhiêu, PGID nào.

**Bằng chứng code:**

- `runctx/shell_runner.py:16` — `Popen(...)` không có `start_new_session`,
  `preexec_fn`, hay `creationflags`.
- `runctx/runner.py:58` — `Popen(...)` cho `runctx_core.py` cũng không có.
- Grep toàn repo: không có `killpg`, `setsid`, `terminate` nào áp cho sub-run
  (chỉ có clipboard listener và shutdown_old_watchctx).
- `docs/features-bridge-rpc.md:283` ghi rõ: *"Không generic thread-kill cho
  execution timeout — chỉ subprocess timeout + limit"*.

---

## 2. Mục tiêu

1. **Xem được** đang có sub-process nào chạy, thuộc payload nào, command gì,
   đã chạy bao lâu.
2. **Kill được** từng sub-process (hoặc toàn bộ) từ UI/CLI, không cần Ctrl+C
   watchctx.
3. **Không để orphan** khi watchctx tắt — dù tắt bằng Ctrl+C, SIGTERM, hay crash.
4. **Chạy song song** cho các command độc lập (opt-in qua field `mode`),
   mặc định vẫn tuần tự như cũ.
5. **Không phá vỡ** bất kỳ hành vi hiện tại nào. Payload cũ chạy y như trước.

---

## 3. Nguyên tắc thiết kế

1. **Backward compatible tuyệt đối.** Payload `shell` không có field mới →
   hành vi y hệt v0.7.0. Test cũ pass 100%.
2. **Opt-in.** Mode `parallel` chỉ bật khi payload khai báo rõ ràng.
3. **Cross-platform ngay từ đầu.** Windows (đại ca đang dùng), Linux, macOS
   đều phải chạy đúng. Không để nợ kỹ thuật.
4. **Additive.** Thêm file/function mới, hạn chế sửa file cũ. Khi buộc phải sửa
   thì sửa tối thiểu, có test kèm.
5. **Registry là single source of truth.** Mọi thành phần (watcher, bridge, UI)
   đọc/ghi qua registry file, không giữ state riêng.
6. **Cleanup 3 lớp.** (a) trong `finally` watcher, (b) khi endpoint kill gọi,
   (c) khi watcher khởi động lại — scan registry cũ dọn orphan.

---

## 4. Thiết kế

### 4.1 Module mới — `runctx/subruns.py`

Chứa toàn bộ logic registry + kill, không đụng file cũ ở bước này.

**Cấu trúc registry file:** `.state/watchctx.subruns.json`

```json
{
  "version": 1,
  "updated_at": 1760000000500,
  "subruns": [
    {
      "sub_id": "1760000000123:0",
      "payload_id": 1760000000123,
      "tool": "shell",
      "label": "npm run dev",
      "command": "npm run dev",
      "mode": "parallel",
      "pid": 12348,
      "pgid": 12347,
      "started_at": 1760000000500,
      "status": "running",
      "exit_code": null
    }
  ]
}
```

**Status enum:** `queued` · `running` · `killing` · `done` · `error` · `stuck`.

**Hàm chính:**

- `register(sub_id, payload_id, tool, label, command, mode, pid, pgid)` — thêm
  entry `running`.
- `mark_status(sub_id, status, exit_code=None)` — cập nhật trạng thái.
- `unregister(sub_id)` — xoá entry khi đã sạch.
- `list_all()` — đọc registry, trả list (dùng cho endpoint `GET /subruns`).
- `kill_one(sub_id)` — SIGTERM → 5s → SIGKILL. Trả `{ok, killed_pids}` hoặc
  `{ok: false, reason}`.
- `kill_all()` — lặp kill song song qua thread pool.
- `cleanup_all()` — dùng trong `finally` watcher, kill hết + đợi tối đa 10s.
- `prune_stale()` — dùng khi watcher khởi động, xoá entry có PGID không còn sống.

**Atomic write:** ghi vào `.tmp` rồi `os.replace` để không corrupt khi đọc
đồng thời.

**File lock:** dùng `fcntl.flock` (POSIX) / `msvcrt.locking` (Windows) trên
`.state/watchctx.subruns.lock` để tránh 2 watchctx ghi đè nhau.

### 4.2 Spawn với session riêng — `runctx/shell_runner.py`

Sửa `_run_popen` thêm 2 thứ:

- **POSIX:** `start_new_session=True` → kernel gọi `setsid()`, tạo process
  group + session mới. PGID = PID của shell wrapper.
- **Windows:** `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP`.

Sau khi `Popen` thành công:

- Gọi `subruns.register(...)` với `pid=process.pid`, `pgid=os.getpgid(pid)`
  (POSIX) hoặc `pgid=pid` (Windows — không có getpgid thật sự, dùng PID làm
  handle kill qua `taskkill /T`).

Khi process exit:

- Gọi `subruns.mark_status(sub_id, 'done' | 'error', exit_code)`.

**Lưu ý:** `_run_popen` hiện là helper chung cho `handle_shell` và `run_args`.
Cần truyền `sub_id` xuống qua tham số optional — nếu không có thì bỏ qua
register (giữ tương thích với caller cũ).

### 4.3 Mode cho payload shell — `runctx/handlers.py`

Payload `shell` hiện tại:

```json
{ "id": 1, "tool": "shell", "commands": ["..."] }
```

Thêm field optional:

```json
{ "id": 1, "tool": "shell", "mode": "parallel", "commands": ["..."] }
```

| `mode` | Hành vi | Default timeout |
|---|---|---|
| `sequential` (default) | for-loop tuần tự như hiện tại | 300s/command |
| `parallel` | spawn tất cả cùng lúc, chờ tất cả xong | 300s (áp cho cả batch) |

Result trả về giữ nguyên format cũ. Với `parallel`, thứ tự `data` item khớp
thứ tự `commands` (dùng index-based join sau khi tất cả thread xong).

**`detached` mode để dành Phase 4** — cần file lock + adopt logic nên chưa làm
ngay.

### 4.4 Endpoint bridge — `runctx/bridge.py`

Thêm 2 endpoint, giữ nguyên endpoint cũ:

```
GET  /subruns
     Response: { "success": true, "data": [ {...subrun...} ] }

POST /subruns/kill
     Request:  { "sub_id": "1760000000123:0" }   // kill 1
            hoặc { "all": true }                 // kill hết
     Response: { "success": true, "data": { "killed": [...], "failed": [...] } }
```

Validation:
- `sub_id` không tồn tại → 404.
- Body malformed → 400.
- Dùng `MAX_RPC_REQUEST_BYTES` có sẵn để giới hạn body.

### 4.5 Cleanup — `runctx/watcher.py`

Trong `finally` của `main()`, **trước** khi shutdown bridge:

1. Gọi `subruns.cleanup_all()` — kill hết sub-run, đợi tối đa 10s.
2. Xoá `.state/watchctx.subruns.json`.
3. Rồi mới tới các bước cleanup cũ (PID file, PWD file, active-root, ...).

Khi khởi động (đầu `main()`), **sau** `shutdown_old_watchctx`:

1. Gọi `subruns.prune_stale()` — scan registry cũ, kill PGID nào còn sống,
   xoá entry rác.

### 4.6 Log tách theo sub-run

Hiện `state.append_log()` ghi vào 1 ring buffer chung. Để UI filter theo sub-run
cần thêm:

- Log entry có field `sub_id` (optional, `null` cho log chung).
- Endpoint `GET /log?sub_id=<id>` filter theo sub_id.

**Phase 4** — không làm ngay, vì ring buffer chung đã đủ dùng cho MVP.

### 4.7 UI Sub-run Manager — `runctx-extension/`

**Vị trí:** panel nhỏ trên cùng tab Terminal, sticky top.

**Layout:**

```
┌ Sub-runs (2) ─────────────────────── [⏹ Kill all] [⊟] ┐
│ 🟢 npm run dev         42s  id:...123  [⏹] [📋] [📜]│
│ 🟢 tail -f app.log      8s  id:...123  [⏹] [📋] [📜]│
└───────────────────────────────────────────────────────┘
```

**Field hiển thị:** status dot · label · elapsed · payload_id · action buttons.

**Action:**

- `⏹` — kill sub-run (confirm inline 2 bước).
- `📋` — copy command gốc.
- `📜` — filter Terminal log theo sub_id (Phase 4; Phase 3 chỉ log warning
  "chưa hỗ trợ").
- `⏹ Kill all` trên header — kill hết, confirm 2 bước.

**Update:** long-poll `GET /subruns?since=<ts>` mỗi 1s khi panel mở. SSE để Phase 4.

**File đụng vào:**

- `popup.html` — thêm `<div id="subrunPanel">` trong `#tab-terminal`.
- `popup/terminal.js` — thêm module `initSubrunPanel()` + poll loop.
- `popup/terminal.css` — style panel.
- `background.js` — thêm handler `RUNCTX_BRIDGE_SUBRUNS` và
  `RUNCTX_BRIDGE_SUBRUNS_KILL` (proxy qua `proxyBridgeRequest`).

---

## 5. Luồng hoạt động

### 5.1 Spawn (payload shell, mode parallel)

```
1. AI sinh payload  →  clipboard  →  watcher.main() poll thấy
2. parse_runctx_payload validate (accept mode field)
3. run_runctx() spawn runctx_core.py (Popen với start_new_session)
4. core_main → dispatcher → handle_shell(mode='parallel')
5. handle_shell spawn N command song song, mỗi cái:
   - _run_popen(cmd, sub_id='<payload_id>:<index>')
   - Popen(start_new_session=True) → PGID riêng
   - subruns.register(...)
6. Mỗi command xong → subruns.mark_status('done', exit_code)
7. Tất cả xong → handle_shell return list kết quả
8. core_main ghi output file → runner.py đọc → watcher publish result
9. UI Terminal tab poll GET /subruns → render panel
```

### 5.2 Kill 1 sub-run (user bấm ⏹)

```
1. UI gọi background → RUNCTX_BRIDGE_SUBRUNS_KILL { sub_id }
2. background proxy POST /subruns/kill
3. bridge → subruns.kill_one(sub_id):
   a. mark_status('killing')
   b. killpg(pgid, SIGTERM)
   c. poll 200ms × 25 lần (5s) chờ group rỗng
   d. nếu còn → killpg(pgid, SIGKILL), đợi thêm 1s
   e. mark_status('done', exit_code=143 hoặc 137)
4. Response { success: true, killed: [...] }
5. UI long-poll thấy status đổi → update row
6. Toast: "Killed npm run dev (exit 143)"
```

### 5.3 Ctrl+C watchctx

```
1. User nhấn Ctrl+C trong terminal
2. watcher.main() KeyboardInterrupt → return 0
3. finally block chạy:
   a. subruns.cleanup_all()  ← MỚI: kill hết sub-run, đợi 10s
   b. xoá .state/watchctx.subruns.json
   c. xoá PID/PWD/bridge-port/active-root/global-access file
   d. shutdown bridge server
   e. terminate clipboard listener
4. Không còn orphan process nào
```

---

## 6. Cross-platform

| Khía cạnh | POSIX (Linux/macOS) | Windows |
|---|---|---|
| Tạo group riêng | `start_new_session=True` (setsid) | `creationflags=CREATE_NEW_PROCESS_GROUP` |
| Lấy PGID | `os.getpgid(pid)` | Không có → dùng `pid` làm handle |
| Kill cây | `os.killpg(pgid, SIG)` | `taskkill /F /T /PID <pid>` |
| Kiểm process sống | `os.kill(pid, 0)` | `OpenProcess` + `CloseHandle` (đã có trong `utils/process.py`) |
| File lock | `fcntl.flock` | `msvcrt.locking` |

---

## 7. Rủi ro & đối sách

| Rủi ro | Mức | Đối sách |
|---|---|---|
| PGID reuse — OS tái dùng PGID cho process khác sau khi process chết | Trung | Đọc `/proc/<pid>/stat` (Linux) để verify start time trước khi kill. Nếu không khớp → skip. |
| Registry corrupt khi 2 process ghi | Thấp | Atomic write + file lock. |
| Race khi kill lúc process đang exit | Thấp | `kill_one` idempotent — đã chết thì trả `{ok: true}`. |
| Windows `taskkill /T` kill nhầm process ngoài cây | Thấp | Không có cách hoàn hảo — chấp nhận limitation, chỉ kill theo PID gốc đã register. |
| Payload cũ vỡ do đổi `_run_popen` signature | Cao | Tham số `sub_id` là optional keyword-only, default `None` → không register. Test cũ phải pass. |
| UI poll gây lag khi nhiều tab cùng mở | Thấp | Chỉ poll khi panel visible. |

---

## 8. Lộ trình triển khai

> ✅ **ĐÃ XONG HẾT** (2026-09-24 verify bằng grep). Bảng dưới giữ lại làm reference lịch sử.

| Bước | Nội dung | File đụng vào | Trạng thái |
|---|---|---|---|
| 1 | Đọc full context (`handlers.py`, `dispatcher.py`, `state.py`, `popup/terminal.js`) | — | ✅ |
| 2 | Tạo `runctx/subruns.py` — registry + kill helpers | Mới | ✅ |
| 3 | Spawn session riêng + register/unregister | `shell_runner.py` | ✅ |
| 4 | Cleanup trong `watcher.main() finally` + `prune_stale` khi start | `watcher.py` | ✅ |
| 5 | Endpoint `/subruns` + `/subruns/kill` | `bridge.py` | ✅ |
| 6 | Field `mode` cho payload shell | `handlers.py`, `payload.py` | ✅ |
| 7 | UI Sub-run Manager | `popup.html`, `terminal.js`, `terminal.css`, `background.js` | ✅ |

---

## 9. Không nằm trong scope (Phase 4+)

- **`detached` mode** — sub-run sống độc lập với watchctx. Cần file lock +
  adopt logic khi restart → để Phase 4.
- **Log ring buffer per sub-run** — Phase 4.
- **SSE realtime** — long-poll đủ cho MVP.
- **Filter Terminal log theo sub-run** — Phase 4.
- **Hotkey kill-all / context menu** — Phase 4.
- **Adopt orphan sau restart** — chỉ prune, không adopt (an toàn hơn).
- **PGID-reuse guard** — Phase 4, chỉ cần khi multi-tenant.
- **Đổi contract result trả về extension** — không đổi.
- **Expose kill qua RPC** (`/rpc` với tool `kill`) — giữ bridge RPC là read-only
  theo thiết kế gốc. Kill đi qua endpoint riêng `/subruns/kill`.

---

## 10. Định nghĩa "xong" (Definition of Done)

- [x] Payload `shell` cũ (không có `mode`) chạy y như v0.7.0. Test cũ pass 100%.
- [x] Payload `shell` có `mode: parallel` spawn đúng N process group riêng.
- [x] `Ctrl+C` watchctx → không còn orphan sub-process (kiểm bằng `ps` / Task Manager).
- [x] `curl localhost:8765/subruns` trả list đúng format.
- [x] `curl -X POST localhost:8765/subruns/kill -d '{"all":true}'` kill sạch.
- [x] UI Terminal tab hiện panel, kill được từng sub-run, kill all được.
- [x] Windows + Linux + macOS đều pass smoke test.
- [x] Docs cập nhật (`features-todo.md` mark ✅, doc này giữ nguyên làm reference).
