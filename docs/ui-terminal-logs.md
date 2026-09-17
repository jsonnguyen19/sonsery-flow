# UI: Terminal Logs Tab

> Mục tiêu: cho phép user **xem** (view-only) stdout/stderr của `watchctx` ngay trong side panel / popup, không cần switch sang terminal thật.
>
> **Không** hỗ trợ input, Ctrl+C, hay thao tác tương tác. Đây thuần là log viewer.

---

## 1. Bối cảnh server / client hiện tại

### 1.1 Luồng dữ liệu hiện tại

```
┌─────────────────┐        spawn (stdout=PIPE, stderr=STDOUT)
│  watchctx.py    │──────────────────────────────────────────┐
│  (foreground)   │                                          ▼
│                 │                              ┌────────────────────┐
│  print(...)     │                              │ runctx_core.py     │
│  ───────────────┼──► TTY của user               │ (subprocess)       │
│                 │                              └────────┬───────────┘
│  bridge server  │                                       │ stdout
│  (port 8765)    │                                       ▼
└────────┬────────┘                              ┌────────────────────┐
         │                                       │ thread read_output │
         │  GET /result                          │  → print() ra TTY  │
         │  POST /result/consume                 └────────────────────┘
         │  POST /rpc
         ▼
┌─────────────────┐
│  Extension      │
│  (popup/side)   │
└─────────────────┘
```

**Điểm mấu chốt:**
- Toàn bộ log của watcher + output của `runctx_core` **chỉ chảy vào TTY** của process watcher.
- Extension **không** thấy được log này — chỉ thấy `latest_result` qua `GET /result` (đó là kết quả cuối, không phải log).
- Bridge hiện có 3 endpoint: `GET /result`, `POST /result/consume`, `POST /rpc`. **Chưa có** endpoint log.

### 1.2 Những gì sẽ thêm ở server (để UI có data)

Chỉ **thêm**, không sửa behavior cũ.

#### 1.2.1 Ring buffer in-memory (trong `runctx/state.py`)

```python
_log_buffer: list[str] = []      # mỗi phần tử là 1 dòng đã strip ANSI
_log_lock = threading.Lock()
_log_seq: int = 0                # seq tăng dần, gán cho mỗi dòng khi append
_LOG_CAP_LINES = 2000            # trần số dòng
_LOG_CAP_CHARS = 500_000         # trần tổng ký tự (chống 1 dòng khổng lồ)
_MAX_LINE_CHARS = 500            # trần ký tự / dòng (dài hơn -> cắt + "…")

def append_log(line: str) -> None: ...

def get_log_since(since: int, limit: int = 200) -> dict:
    # trả { lines, next, dropped, first_seq }
```

**Ràng buộc quan trọng:**

- **Cap kép**: cắt theo **cả số dòng và tổng ký tự**. Một dòng 10 KB có thể phá budget nếu chỉ cap theo dòng.
- **Cap ký tự/dòng** `_MAX_LINE_CHARS = 500`: dài hơn thì cắt còn `_MAX_LINE_CHARS - 1` ký tự + thêm `…` ở cuối → **tổng độ dài cuối cùng = 500**. Tránh 1 dòng payload JSON khổng lồ chiếm hết buffer.
- **Khởi tạo ring buffer TRƯỚC `start_bridge_server()`** trong `watcher.main()`. Hiện tại `watcher.main()` gọi `server = start_bridge_server()` **trước** `print_banner()` (xem `runctx/watcher.py`). Buffer là biến module-level trong `state.py`, nên chỉ cần `from .state import append_log` ở đầu module là buffer đã sẵn sàng ngay khi process import — không cần init thủ công. **Không** được thay đổi thứ tự `start_bridge_server()` / `print_banner()` (giữ behavior cũ).

#### 1.2.2 Quy tắc hook append — **1 dòng = 1 lần append**

Tầng append **duy nhất** nằm ở watcher-side (process foreground). **KHÔNG** hook trong subprocess `runctx_core.py` / `shell_runner.py` / `core_main.py` — vì output của subprocess đã chảy về `runner.read_output` thread qua stdout pipe, append ở đó là đủ.

| File | Append ở đâu | Ghi chú |
|---|---|---|
| `runctx/ui.py` | cuối mỗi hàm `print_*` (banner, status, payload/result header/footer, error/warn/info/success, ready_hint) | banner/status in trong watcher. |
| `runctx/runner.py` | trong `read_output` thread — mỗi `line` đọc từ subprocess | đã filter `\r` (xem 1.2.3). |
| `runctx/watcher.py` | **KHÔNG** append thêm — mọi `print_*` đã đi qua `ui.py` | tránh double-log. |

> **Lưu ý:** `watcher.py` gọi `print_info` / `print_error` — nhưng chính các hàm này đã append trong `ui.py`. Vì vậy `watcher.py` không cần (và không được) gọi `append_log` trực tiếp.

#### 1.2.3 Xử lý `\r` (progress bar) trong `runctx/runner.py`

`runner.py` redraw progress bar bằng `\r` và clear line bằng `"\r" + " " * 80 + "\r"` (xem `_run_runctx`). Nếu append raw, buffer sẽ đầy rác.

**Cơ chế filter** (trong `read_output` thread):

```python
for line in process.stdout:
    # Tách theo \r; giữ segment cuối cùng không rỗng
    segments = [s for s in line.split("\r") if s.strip()]
    if not segments:
        continue
    clean = strip_ansi(segments[-1])
    if clean.strip():
        append_log(clean)
    output_queue.put(line)  # giữ nguyên line gốc cho queue -> print TTY
```

- Split mỗi line theo `\r`, append **tất cả segment không rỗng** (không chỉ segment cuối) — tránh mất output xen giữa progress bar redraw trên cùng 1 dòng vật lý.
- Skip segment rỗng sau khi strip.
- **Không** append segment khớp prefix progress bar `Running runctx [`.
- **Không dedup:** segment trùng nhau (cùng nội dung) vẫn được append — vì đó có thể là 2 dòng output thật giống nhau (vd 2 file đều in `done`). Dedup sẽ gây mất data.
- **Known limitation:** nếu subprocess ghi đè lên chính dòng đó bằng `\r` (progress bar redraw), segment cũ bị mất — đây là hành vi đúng thiết kế. Chỉ output xen giữa progress bar (nhiều segment khác nhau trên cùng 1 line) mới được giữ lại.
- Dòng gốc vẫn `output_queue.put(line)` để giữ nguyên TTY output cho user.

#### 1.2.4 Strip ANSI (ở backend, trước khi append)

Dùng regex rộng, không chỉ SGR (`\x1b[...m`):

```python
import re
_ANSI_RE = re.compile(
    r"\x1b\[[0-9;?]*[A-Za-z]"       # CSI (SGR, cursor, ?25l/h...)
    r"|\x1b\][^\x07]*\x07"          # OSC (set title, ...)
    r"|\x1b[()][A-Z0-9]"            # charset select
)

def strip_ansi(s: str) -> str:
    return _ANSI_RE.sub("", s)
```

UI nhận plain text. Không render màu ở client.

#### 1.2.5 Endpoint mới `GET /log` (trong `runctx/bridge.py`)

```
GET /log?since=<int>&limit=<int>
```

- `since`: seq bắt đầu (mặc định 0).
- `limit`: số dòng tối đa trả về, **server-side clamp `≤ 100`** (mặc định 200 ở client, server tự clamp).

> **Vì sao clamp `≤ 100` (không phải 200):** `100 × _MAX_LINE_CHARS (500) ≈ 50 KB` → chắc chắn dưới `MAX_RPC_RESPONSE_CHARS = 100_000` ngay cả khi mọi dòng đều bị cắt ở max. Với `limit=200` từng vượt ngưỡng (~100.870 bytes đo thực tế), phải dựa vào `bypass_truncate` — dễ vỡ nếu tham số thay đổi sau này.

Response 200:

```json
{
  "ok": true,
  "lines": ["line 1", "line 2"],
  "next": 124,          // dùng làm `since` cho lần poll sau
  "first_seq": 1,       // seq nhỏ nhất còn trong buffer
  "dropped": false      // true nếu since < first_seq (log cũ đã bị cắt)
}
```

**Tránh truncation của `MAX_RPC_RESPONSE_CHARS`:**

Bridge hiện truncate **mọi** response > `MAX_RPC_RESPONSE_CHARS = 100_000` qua `_truncate_response`, và logic này chỉ xử lý `data` là list/str — response shape `/log` (`{ok, lines, next, ...}`) sẽ bị thay bằng `"[truncated: non-sliceable data]"` (méo mó).

**Cách xử lý (đã chọn):**

1. **Server-side clamp `limit ≤ 100`** trong `get_log_since` (state.py). `100 × 500 = 50 KB` — dư an toàn dưới `MAX_RPC_RESPONSE_CHARS = 100_000` ngay cả khi mọi dòng bị cắt ở max.
2. Trong `send_json`, bỏ qua truncation khi gọi với `bypass_truncate=True` (dùng cho `/log`). Đây là defense-in-depth: dù clamp đã đủ, vẫn skip `_truncate_response` để response `/log` không bị thay bằng `"[truncated: non-sliceable data]"` nếu sau này có thay đổi tham số ngoài dự kiến.
3. **Không** dùng `_truncate_response` cho `/log` — endpoint này tự quản lý kích thước.

Ghi rõ trong code: `/log` **không** dùng `_truncate_response`.

Không cần auth — giống `/result`.

---

## 2. UI Design

### 2.1 Vị trí tab

Thêm 1 tab mới vào `.tabs` trong `popup.html`, **giữa `Project` và `Skills`** (nhóm "công cụ", tách khỏi nhóm "meta" là Stats/Settings):

```html
<button class="tab-btn active" data-tab="flow">Flow</button>
<button class="tab-btn" data-tab="project">Project</button>
<button class="tab-btn" data-tab="terminal">Terminal</button>   <!-- MỚI -->
<button class="tab-btn" data-tab="skills">Skills</button>
<button class="tab-btn" data-tab="stats">Stats</button>
<button class="tab-btn" data-tab="settings">Settings</button>
```

> ⚠️ 6 tab trên width side panel (~360px) khá chật — label ngắn, font `--fs-sm` (12px) đã có trong `.tab-btn`. Cân nhắc đổi `Terminal` thành `Logs` nếu thấy chật.

### 2.2 Layout tab content

```
┌───────────────────────────────────────────────┐
│  [ Flow ][ Project ][ Terminal ][ Skills ]... │  ← tabs (đã có)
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

### 2.3 Thành phần chi tiết

| Thành phần | Element ID | Vai trò |
|---|---|---|
| Tab button | `data-tab="terminal"` | Chuyển tab |
| Tab content | `#tab-terminal` | Container |
| Header row | `.term-header` | Title + live indicator |
| Live dot | `#termLiveDot` | Xanh khi polling (`LIVE`), xám khi idle hoặc bridge chết (`IDLE` / `OFFLINE`) |
| Log viewport | `#termOutput` | `<pre>` scroll, mono font |
| Empty state | `#termEmpty` | Hiện khi chưa có log |
| Refresh btn | `#termRefreshBtn` | Force poll ngay |
| Scroll-to-bottom | `#termBottomBtn` | Cuộn xuống cuối |
| Clear btn | `#termClearBtn` | Chỉ clear DOM (không clear buffer server) |

### 2.4 Style

Tái dùng convention đã có trong `popup/*.css`. Cụ thể:

**`popup/terminal.css` (mới):**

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

### 2.5 HTML snippet (thêm vào `popup.html`, sau `#tab-project`)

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

> **Convention:** dùng `.section-header` (uppercase micro-label, `--fs-xs`, `--text-mute`, letter-spacing 0.06em) cho tiêu đề — khớp redesign trong `ui-0-checklist-new.md` §2. Không tự tạo class heading mới cho `Terminal Logs`.

---

## 3. Client behavior

### 3.1 Vòng đời polling

- **Start** poll khi tab `terminal` được activate (bắt trong `tabs.js` event handler, giống cách `stats` gọi `renderTokenStats()`).
- **Stop** poll khi rời tab (clear interval).
- Interval: **700ms**. Mỗi tick gọi `GET /log?since=<lastSeq>&limit=200`.
- Lần đầu (sau clear/reopen): `since = 0`.
- **`limit` client-side không vượt quá 200** — server clamp lại, nhưng client nên gửi đúng để tránh response bị cắt cụt.

### 3.2 Xử lý response

**Style thống nhất:** dùng **Promise wrapper quanh callback-style `chrome.runtime.sendMessage`**, giống `transports/http-bridge.js` (`getResult()` / `consumeResult()`). Không dùng Promise-style trực tiếp (dễ lệch pattern hiện có).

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
- Nếu user đang ở gần đáy (trong 40px) → tự cuộn xuống sau khi append.
- Nếu user đã cuộn lên → **không** tự cuộn, để user đọc. Hiện nút `⤓ Bottom` nổi bật hơn.
- Track bằng scroll listener gắn vào `#termViewport`.

**Clear view (nút 🗑):**
- Chỉ `#termOutput.textContent = ""` ở **client**.
- **Không** gọi endpoint xoá buffer server (tránh ảnh hưởng watcher).
- Reset `termState.since` về `0`? **Không** — giữ nguyên để không fetch lại toàn bộ. Chỉ clear DOM.

### 3.3 Background proxy

Thêm message handler trong `background.js` (giống `/result`, **giữ callback-style** + `return true`):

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

### 3.4 Trạng thái live indicator

| Trạng thái | Dot | Label | Khi nào |
|---|---|---|---|
| LIVE | xanh | `LIVE` | Poll thành công, có line mới hoặc không |
| IDLE | xám | `IDLE` | Chưa poll lần nào / vừa mở tab |
| OFFLINE | xám | `OFFLINE` | Bridge không phản hồi (fetch fail / HTTP != 200) |

> **Bỏ `PAUSED`.** Khi rời tab, interval bị clear → UI không render nữa, nên trạng thái này không bao giờ hiển thị. Nếu sau này cho phép poll nền thì mới xét lại.

---

## 4. Files sẽ chạm

### Server (Python)

| File | Thay đổi |
|---|---|
| `runctx/state.py` | + ring buffer, `append_log`, `get_log_since` |
| `runctx/ui.py` | `print_*` gọi `append_log` |
| `runctx/runner.py` | stdout thread gọi `append_log` (skip progress bar) |
| `runctx/watcher.py` | **KHÔNG** sửa — mọi `print_*` đã đi qua `ui.py` |
| `runctx/bridge.py` | + `GET /log` |

### Extension

| File | Thay đổi |
|---|---|
| `runctx-extension/popup.html` | + tab button giữa `project` và `skills`; + `#tab-terminal` (sau `#tab-project`, trước `#tab-skills`); + `<link popup/terminal.css>` (sau `project.css`); + `<script src="popup/terminal.js">` **đặt sau `popup/tabs.js`, trước `popup.js`** |
| `runctx-extension/popup/terminal.css` | **mới** |
| `runctx-extension/popup/terminal.js` | **mới** — poll loop, render, autoscroll |
| `runctx-extension/popup/tabs.js` | sửa **object `tabContents` hard-code** (line 6–12) để thêm `terminal: document.getElementById("tab-terminal")`; thêm nhánh `if (tabName === "terminal")` start polling + `else` stop polling khi chuyển tab |
| `runctx-extension/background.js` | + message handler `RUNCTX_BRIDGE_GET_LOG` (callback-style + `return true`, đặt cạnh `RUNCTX_BRIDGE_GET_RESULT`) |

> **Về script order & file CSS mới:** `ui-0-checklist-new.md` §3 ghi "Thứ tự load script: giữ nguyên" và §4 "Không thêm file CSS mới trừ khi cập nhật `popup.html` (không khuyến khích)". Thêm `terminal.css` + `terminal.js` là **ngoại lệ có kiểm soát** — cần cập nhật `ui-0-checklist-new.md` §3 để ghi rõ ngoại lệ này và vị trí chèn script:
>
> ```
> ... popup/project.js → popup/tabs.js → popup/terminal.js → popup/actions.js ...
> ```
>
> Lý do `terminal.js` phải sau `tabs.js`: `tabs.js` cần gọi `window.__RUNCTX_POPUP__.startTerminalPolling()` / `.stopTerminalPolling()` — mà 2 hàm này do `terminal.js` expose lên `window.__RUNCTX_POPUP__`.

---

## 5. Không làm (out of scope)

- ❌ Nhập stdin / gửi keystroke vào watcher.
- ❌ Ctrl+C / kill process từ UI.
- ❌ **Raw** ANSI color rendering (ANSI vẫn strip ở backend). **Có** semantic highlight ở client theo icon prefix — xem §5.1.
- ❌ Persist log ra file (in-memory, mất khi watcher restart).
- ❌ Filter / search trong log.
- ❌ Multi-watcher view (chỉ 1 watcher sống do `shutdown_old_watchctx`).

### 5.1 Semantic highlight (client-side, không parse ANSI)

Vì backend đã strip ANSI, client chỉ còn plain text. Để log đỡ phẳng, `terminal.js`
phân loại **từng dòng** theo prefix (dấu hiệu do `ui.py` đã in sẵn) và gán class
màu tương ứng. **Không** parse escape, **không** render raw ANSI.

| Prefix / pattern | Class CSS | Token | Nguồn |
|---|---|---|---|
| `✗ ` | `.term-line-error` | `--danger` | `print_error` |
| `⚠ ` | `.term-line-warn` | `--warning` | `print_warn` |
| `▸ ` | `.term-line-info` | `--info` | `print_info` |
| `✓ ` | `.term-line-success` | `--success` | `print_success` |
| `┌─` / `└─` | `.term-line-box` | `--text-mute` | header/footer box |
| `RUNCTX PAYLOAD DETECTED` | `.term-line-payload` | `--accent` | payload header |
| `RESULT [OK]` / `RESULT [FAIL]` | `.term-line-result-ok` / `.term-line-result-fail` | `--success` / `--danger` | result header |
| (còn lại) | — | `--text-dim` | default |

Ràng buộc:

- **Escape HTML** trước khi set `textContent` (đã dùng `createTextNode` — an toàn).
- **Không** đổi shape response `/log` — vẫn plain text.
- Nếu sau này bỏ icon trong `ui.py`, mapping này phải cập nhật tương ứng.

---

## 6. Test plan

**Buffer / append**

1. **Unit**: `get_log_since(0)` trên buffer rỗng → `{lines: [], next: 0, dropped: false}`.
2. **Unit**: append 10 dòng, `get_log_since(5)` → trả dòng 6..10, `next=10`.
3. **Unit**: cap vượt 2000 dòng → `first_seq > 0`, `get_log_since(0)` trả `dropped=true`.
4. **Unit**: append 1 dòng dài 10 KB → bị cắt còn ≤ 500 ký tự + `…`.
5. **Unit**: cap ký tự (500 KB) → buffer tự trim dòng cũ nhất kể cả khi chưa chạm 2000 dòng.
6. **Unit**: `strip_ansi` xử lý `\x1b[31m`, `\x1b[?25l`, `\x1b]0;title\x07`, `\x1b(B` — tất cả bị loại bỏ.

**Hook append — chống double-log**

7. **Unit**: `print_info("x")` từ watcher → buffer có **đúng 1** dòng `x` (không 2).
8. **Unit**: `runner.read_output` nhận line chứa `\r` → chỉ append segment cuối; dòng progress bar `Running runctx [...]` bị skip.

**Endpoint**

9. **Integration**: chạy watcher, `curl 'http://127.0.0.1:8765/log?since=0'` → thấy banner + ready hint (buffer init trước `start_bridge_server`).
10. **Integration**: `GET /log?limit=1000` → server clamp còn ≤ 200 dòng.
11. **Integration**: `GET /log` với 200 dòng × 500 chars → response **không** bị `_truncate_response` thay bằng `"[truncated: non-sliceable data]"`.
12. **Integration**: `GET /result` vẫn hoạt động sau khi thêm `/log`.

**E2E / UI**

13. **E2E**: trigger 1 payload shell dài, mở tab Terminal → thấy payload preview + progress + result.
14. **UI**: cuộn lên giữa chừng, trigger thêm payload → auto-scroll **không** nhảy.
15. **UI**: rời tab → interval bị clear, không còn request `/log` trong Network tab.
16. **UI**: bridge chết → dot chuyển `OFFLINE`, không có spam lỗi ra console.
