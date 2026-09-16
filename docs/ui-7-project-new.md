# UI (NEW) — Tab Project

> Tab mới, thêm trong Sprint 1 (Bridge RPC). Là UI đầu tiên consume
> Bridge RPC để đọc dữ liệu project (git, file tree, search).
> Tài liệu này mô tả **diện mạo + hành vi** của tab.

---

## 1. Mục đích

Cho user xem nhanh trạng thái project ngay trong side panel, không cần
switch về code editor:

- Git status / log.
- Cây file (tree) + thông tin 1 file (stat).
- Tìm kiếm theo tên hoặc nội dung.

Tất cả đi qua **Bridge RPC** (`RpcClient`), không dùng clipboard, không đụng
luồng automation.

---

## 2. Vị trí trong panel

Tab Project nằm giữa **Flow** và **Skills**:

```
┌──────────────────────────────────────────────────┐
│ TABS — segmented control full width              │
│  [ Flow ][ Project ][ Skills ][ Stats ][ Settings ]│
└──────────────────────────────────────────────────┘
```

- `data-tab="project"`, content `#tab-project`.
- Active state giống các tab khác (accent-soft + text sáng).
- Không có badge / dot riêng.

---

## 3. Cấu trúc thị giác (top → bottom)

```
┌────────────────────────────────────────┐
│ GIT                                    │
│  [ Status ]        [ Log ]             │  ← 2 nút secondary, grid 2 cột
├────────────────────────────────────────┤
│ FILES                                  │
│  [ path (default .)        ][ Tree ]   │  ← input + nút inline
│  [ Stat this path ]                    │  ← secondary, full width
├────────────────────────────────────────┤
│ SEARCH                                 │
│  [ query                   ][ Search ] │  ← input + nút inline
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ output (mono, scroll, max 240px)   │ │  ← #projOutput
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

---

## 4. Chi tiết từng khối

### 4.1 Git

- Section header: `GIT` (uppercase, `--fs-xs`, `--text-mute`).
- Grid 2 cột, gap `--sp-2`:
  - `#projGitStatusBtn` — text `Status`.
  - `#projGitLogBtn` — text `Log`.
- Cả hai là **button secondary** (`--bg-2`, `--border`, text `--text`, `--fs-sm`/500).
- Hover: `--bg-3`, border `--border-strong`.

### 4.2 Files

- Section header: `FILES`.
- Row flex: `#projPathInput` (flex 1) + `#projTreeBtn` (inline, padding 6px 12px).
  - `#projPathInput`: `type="text"`, placeholder `path (default .)`, value mặc định `.`.
  - `#projTreeBtn`: text `Tree`.
- Dưới đó: `#projStatBtn` — button secondary full width, text `Stat this path`.
- Path rỗng → JS fallback về `.`.

### 4.3 Search

- Section header: `SEARCH`.
- Row flex: `#projSearchInput` (flex 1) + `#projSearchBtn` (inline).
  - `#projSearchInput`: `type="text"`, placeholder `query`.
  - `#projSearchBtn`: text `Search`.
- Query rỗng → JS hiện `Search: enter a query first.` vào output, không gọi RPC.
- Search hiện dùng `mode="content"` (grep nội dung). Mode `name` chưa có nút riêng.

### 4.4 Output

- `#projOutput`: khối `.proj-output`.
  - Font: `ui-monospace, SFMono-Regular, Menlo, monospace`, `--fs-xs`.
  - Nền `--bg-2`, border `--border`, radius `--r-md`, padding `--sp-2`.
  - `max-height: 240px`, `overflow: auto`.
  - `white-space: pre-wrap`, `word-break: break-word`.
- Trạng thái ban đầu: `No output yet.`
- Trong lúc gọi: hiện `<label>...` (vd `git status...`).
- Kết quả: JSON pretty (`JSON.stringify(res, null, 2)`).
- Lỗi: `<label> error: <message>`.

---

## 5. Hành vi

### 5.1 Luồng gọi

Mọi nút gọi qua `window.__RUNCTX__.RpcClient`, KHÔNG gọi
`chrome.runtime.sendMessage` hay `/rpc` trực tiếp:

```
UI (project.js)
  → RpcClient.gitStatus() / .tree(path) / ...
    → HttpBridgeTransport.callRpc(tool, params)
      → background: RUNCTX_BRIDGE_RPC
        → fetch POST /rpc
          → backend dispatcher → tool
```

### 5.2 Mapping nút → RPC

| Nút | Gọi |
|---|---|
| Status | `RpcClient.gitStatus()` |
| Log | `RpcClient.gitLog(20)` |
| Tree | `RpcClient.tree(path)` |
| Stat this path | `RpcClient.stat(path)` |
| Search | `RpcClient.search(query, { path, mode: "content" })` |

### 5.3 Xử lý lỗi

- Lỗi transport (bridge unavailable) → `RpcClient` trả `{ ok:false, status:0, error }`.
- UI vẫn render JSON của response, không crash.
- Path traversal / tool bị cấm → backend trả 400/403, UI hiện JSON lỗi.

---

## 6. Ràng buộc giữ nguyên

- **Không đụng legacy result flow**: `GET /result`, `POST /result/consume`,
  payload-watcher, result-watcher — tab Project không liên quan.
- **Không gọi sendMessage/rpc trực tiếp** từ UI — chỉ qua `RpcClient`.
- **Không expose tool ghi** — tab Project chỉ gọi tool đọc.
- Script load order trong `popup.html`:
  `logger → http-bridge → rpc-client → project → tabs → ... → popup.js`.
  `popup.js` gọi `setupProjectTab()` (có guard `if`).

---

## 7. Files liên quan

| File | Vai trò |
|---|---|
| `popup.html` | Markup tab + UI |
| `popup/project.js` | Handlers + render |
| `popup/tabs.js` | Đăng ký `#tab-project` |
| `popup.js` | Gọi `setupProjectTab()` |
| `popup/common.css` | `.proj-output` + `input[type="text"]` |
| `services/rpc-client.js` | `RpcClient` wrappers |
| `transports/http-bridge.js` | `callRpc()` |
| `background.js` | Nhánh `RUNCTX_BRIDGE_RPC` |

---

## 8. Việc còn lại (sprint sau)

- Nút riêng cho search theo tên (`mode="name"`).
- `grep` alias (đã có ở client, chưa có nút UI).
- File tree viewer trực quan (click file để xem nội dung) — hạng mục #5.
- Quick file search — hạng mục #6.
- @mention trong chat input — hạng mục #3.
