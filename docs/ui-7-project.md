# UI — Tab Project

> Tab tính năng, thêm trong Sprint 1 (Bridge RPC). Là UI consume
> Bridge RPC để đọc dữ liệu project (git, file tree, search).
> Tài liệu này mô tả **diện mạo + hành vi** của tab.
>
> ✅ **Trạng thái thực tế (2026-09-17, v0.7.0):** tab đã hoàn thiện vượt
> skeleton gốc. Có:
> - Sub-navigation Git / Tree / Search (`.proj-subtabs`, `.proj-panel`).
> - **Visual viewer** thay cho JSON thô: Git status parse staged/unstaged/
>   untracked + branch badge; Diff viewer có tô màu add/del/hunk + line number;
>   File tree collapsible + depth control (L1/L2/L3/All); Search 2 mode
>   (Name / Grep).
> - **History stack** (back/forward) giữa các view.
> - **Raw toggle** (`{ }`) để xem JSON gốc khi cần debug.
> - Copy output, Refresh view, click file → xem nội dung (dùng RPC `read`).
>
> Mục 1–8 dưới đây mô tả trạng thái hiện tại (đã cập nhật lại).
> Mục 9 giữ lại làm roadmap cho các tính năng **chưa** làm (diff preview,
> structured output mở rộng, @mention wiring — xem `features-todo.md`).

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

## 3. Cấu trúc thị giác hiện tại (top → bottom)

```
┌────────────────────────────────────────┐
│ [ 🌿 Git ][ 📁 Tree ][ 🔍 Search ]     │  ← sub-tabs (.proj-subtabs)
├────────────────────────────────────────┤
│ (panel theo sub-tab đang chọn)         │
│                                        │
│ Git panel:                             │
│   [ Status ][ Diff ][ Log ][ Branch ]  │
│                                        │
│ Tree panel:                            │
│   [ path (default .) ][L1|L2|L3|All]   │
│   [⤢ expand all]          [ Tree ]     │
│                                        │
│ Search panel:                          │
│   [ query ][ Name|Grep ][ Search ]     │
├────────────────────────────────────────┤
│ Viewer card (.proj-viewer-card)        │
│  [← →] Title                 [↻ ⎘ { }] │  ← history + tools
│ ┌────────────────────────────────────┐ │
│ │ #projVisualView — nội dung có cấu  │ │
│ │ trúc (git status/diff/tree/search/ │ │
│ │ file content)                      │ │
│ │                                    │ │
│ │ #projOutput — JSON raw (ẩn mặc định│ │
│ │ khi bấm nút { } mới hiện)          │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

> Viewer **không còn dump JSON thô**. `#projOutput` chỉ là fallback/debug,
> hiện khi user chủ động bấm nút `{ }` trên header viewer. Mọi nút đều render
> HTML có cấu trúc vào `#projVisualView`.

---

## 4. Chi tiết từng khối (hiện có)

### 4.1 Git

- Section header: `GIT` (uppercase, `--fs-xs`, `--text-mute`).
- Grid 2 cột, gap `--sp-2`:
  - `#projGitStatusBtn` — text `Status`.
  - `#projGitLogBtn` — text `Log`.
- Cả hai là **button secondary** (`--bg-2`, `--border`, text `--text`, `--fs-sm`/500).
- Hover: `--bg-3`, border `--border-strong`.
- **Lưu ý:** `Status`/`Log` chỉ là demo end-to-end cho Bridge RPC, không phải
  tính năng. Xem 9.1 để biết Git panel thật cần gì.

### 4.2 Files

- Section header: `FILES`.
- Row flex: `#projPathInput` (flex 1) + `#projTreeBtn` (inline, padding 6px 12px).
  - `#projPathInput`: `type="text"`, placeholder `path (default .)`, value mặc định `.`.
  - `#projTreeBtn`: text `Tree`.
- Dưới đó: `#projStatBtn` — button secondary full width, text `Stat this path`.
- Path rỗng → JS fallback về `.`.
- **Lưu ý:** `Tree` hiện chỉ dump JSON tree dạng text, **không click được**.
  Xem 9.2 để biết file tree viewer thật cần gì.

### 4.3 Search

- Section header: `SEARCH`.
- Row flex: `#projSearchInput` (flex 1) + `#projSearchBtn` (inline).
  - `#projSearchInput`: `type="text"`, placeholder `query`.
  - `#projSearchBtn`: text `Search`.
- Query rỗng → JS hiện `Search: enter a query first.` vào output, không gọi RPC.
- Search hiện dùng `mode="content"` (grep nội dung). Mode `name` chưa có nút riêng.
- **Lưu ý:** đây là grep thô, không phải quick file search kiểu fuzzy.
  Xem 9.3 để biết quick search thật cần gì.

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
- **Lưu ý:** dump JSON thô chỉ để debug. Tính năng thật phải render có cấu trúc
  (xem 9.4).

---

## 5. Hành vi (skeleton hiện tại)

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
| Diff (staged file) | `RpcClient.gitDiff(path, { staged: true })` → `git diff --cached -- <path>` |
| Diff (unstaged file) | `RpcClient.gitDiff(path, { staged: false })` → `git diff -- <path>` |
| Tick (unstaged/untracked) | `RpcClient.gitStage(path)` → `git add -- <path>` |
| Tick (staged, bỏ tick) | `RpcClient.gitUnstage(path)` → `git restore --staged -- <path>` |
| Discard `↺` | `RpcClient.gitDiscard(path)` → `git restore -- <path>` (untracked: `git clean -f -- <path>`) |
| Log | `RpcClient.gitLog(20)` |
| Commit detail (click commit) | `RpcClient.gitShow(ref)` → `git show --stat --patch --format=fuller <ref>` |
| Tree | `RpcClient.tree(path)` |
| Stat this path | `RpcClient.stat(path)` |
| Search | `RpcClient.search(query, { path, mode: "content" })` |

### 5.3 Xử lý lỗi

- Lỗi transport (bridge unavailable) → `RpcClient` trả `{ ok:false, status:0, error }`.
- UI vẫn render JSON của response, không crash.
- Path traversal / tool bị cấm → backend trả 400/403, UI hiện JSON lỗi.

---

### 4.5 Root Bar (v0.8.0)

Cho user chọn repo/workspace đang thao tác khi watchctx khởi động ở
workspace cha (chứa nhiều repo con).

- Layout: `ROOT` label + `#projRootSelect` (select, flex 1) + `#projRootRefreshBtn`
  (icon `↻`, 24×24).
- Option format:
  - `● . (workspace)` — base root, nếu không phải git repo.
  - `● . (repo)` — nếu chính base root là git repo (hiển thị `🌿`).
  - `🌿 <name>` — folder con là git repo.
  - `📁 <name> (not a repo)` — folder con không phải git.
- Đổi select → gọi RPC `git_root { path }` → backend ghi `.state/watchctx.active-root`
  → `_get_project_root()` ưu tiên active-root (nếu nằm trong base) → mọi RPC
  git/tree/search/read sau đó scope theo root mới.
- Nút `↻` → gọi RPC `roots` → re-scan 1 cấp con trong base root.
- Khi git command fail, UI phân loại thành 2 empty-state thân thiện thay vì
  hiện lỗi thô `⚠️ git command failed`:
  - **Not a repo** (error hoặc stderr chứa `not a git repository`) →
    "No Git repository here" + hint chọn repo con từ Root Bar.
  - **Generic failure** (backend chỉ trả `git command failed` mà không có
    stderr cụ thể, hoặc lỗi rỗng) → "Git is unavailable here" + hint git chưa
    cài / thư mục không phải repo.
  - Lỗi có message cụ thể khác → hiện error như cũ.
  - Logic nằm trong `isNotARepoError()` (nhận cả `error` lẫn `item.output`),
    `showNotARepoState()`, `showGitUnavailableState()` và `showGitError()`
    trong `popup/project.js`. Mọi git view (status/diff/log/branch/stash/
    commit/stash-show) đều đi qua `showGitError(u.error, u.item?.output)`.
- Server là source of truth: response `roots` trả `current` (path relative của
  active root) → UI sync `state.activeRoot` theo `current`, không tự track.

**RPC mới:**

| Tool | Params | Trả về |
|---|---|---|
| `roots` | `{}` | `[{success, base, current, roots: [{path, name, kind, is_git, branch}]}]` |
| `git_root` | `{path: str}` | `[{path, success, root, is_git?, branch?}]` |

`git_root` validate `path` theo **base root** (không phải active root) — vì path
được chọn TRƯỚC khi active-root set. Các tool khác validate theo active root.

## 6. Ràng buộc giữ nguyên

- **Không đụng legacy result flow**: `GET /result`, `POST /result/consume`,
  payload-watcher, result-watcher — tab Project không liên quan.
- **Không gọi sendMessage/rpc trực tiếp** từ UI — chỉ qua `RpcClient`.
- **Tool ghi git có kiểm soát**: tab Project được phép `git_write` (action
  `stage` / `unstage` / `discard`) — whitelist riêng trong `RPC_TOOLS`,
  KHÔNG mở `shell`/`replace`/`write`. Mọi path vẫn qua `_resolve_within_root`
  (relative, không `..`, không escape symlink, không excluded dir).
- **Diff semantics**: staged = `git diff --cached` (HEAD↔index),
  unstaged = `git diff` (index↔working tree). Không dùng `git diff HEAD` gộp
  chung nữa — để khớp hành vi VSCode (sửa 1→3, add, sửa 5: staged hiện 1→3,
  unstaged hiện 3→5).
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
| `services/rpc-client.js` | `RpcClient` wrappers (git + git_write) |
| `transports/http-bridge.js` | `callRpc()` |
| `background.js` | Nhánh `RUNCTX_BRIDGE_RPC` |
| `runctx/readonly.py` | `handle_git` (staged param) + `handle_git_write` + `handle_roots` + `handle_git_root` |
| `runctx/dispatcher.py` | `_dispatch_git` + `_dispatch_git_write` + `_dispatch_roots` + `_dispatch_git_root` |
| `runctx/constants.py` | `RPC_TOOLS` (thêm `git_write`, `roots`, `git_root`) |
| `runctx/rpc.py` | `_get_project_root` (ưu tiên active-root), `_resolve_within_root` (nhận `base_root`) |
| `runctx/watcher.py` | Xoá `watchctx.active-root` khi exit |

---

## 8. Tổng kết: cái gì ĐÃ là tính năng

Cập nhật theo code thực tế `popup/project.js` (v0.7.0):

| Thứ | Trạng thái | Ghi chú |
|---|---|---|
| Sub-tabs Git / Tree / Search | ✅ Tính năng | `.proj-subtabs` + `.proj-panel` |
| Git `Status` | ✅ Tính năng | 3 group collapsible (Staged / Changes / Untracked), branch badge + ahead/behind, mỗi file: tick stage/unstage, Diff, View, Discard |
| Git `Diff` | ✅ Tính năng | Viewer tô màu add/del/hunk, line number, group theo file + collapse. Staged dùng `--cached`, unstaged dùng worktree diff |
| Git stage/unstage | ✅ Tính năng | Tick checkbox → `git add` / `git restore --staged` (tool `git_write`) |
| Git discard | ✅ Tính năng | Nút `↺` + confirm → `git restore` (untracked: `git clean -f`) |
| Git `Log` | ✅ Tính năng | Render danh sách commit, click → xem chi tiết (message + stat + diff) |
| Git `Branch` | ✅ Tính năng | Danh sách branch |
| Tree | ✅ Tính năng | Collapsible, depth L1/L2/L3/All, expand-all, click file → xem nội dung |
| Search | ✅ Tính năng | 2 mode Name (glob) / Grep (content), click kết quả → mở file |
| History back/forward | ✅ Tính năng | `historyStack` + `forwardStack` |
| Raw toggle `{ }` | ✅ Tính năng | Chuyển giữa visual view và JSON gốc để debug |
| Copy output | ✅ Tính năng | Nút `⎘` trên viewer |
| File content viewer | ✅ Tính năng | Dùng RPC `read` (đã expose trong `rpc-client.js` + `runctx/readonly.py`) |

Các tính năng **chưa làm** (xem mục 9): diff preview trước khi apply, terminal output viewer trong Project, @mention adapter từng site.

---

## 9. TÍNH NĂNG CÒN LẠI (roadmap)

> Cập nhật 2026-09-17: nhiều mục cũ (Git panel, file tree, quick search,
> structured output, file content viewer) **đã xong** trong v0.7.0 — xem §8.
> Dưới đây chỉ còn những thứ thực sự chưa làm.

### 9.1 Diff preview trước khi apply (#8 trong features-todo)

**Hiện tại:** payload `replace`/`write` chạy thẳng qua `dispatcher.process_payload`
→ file bị ghi ngay, user không thấy diff trước.

**Cần làm:**
- Thêm flag `dryRun: true` cho dispatcher: tính diff trong memory, **không ghi file**.
- UI hiện diff (tái dùng diff renderer đã có trong `project.js`).
- Nút `Apply` / `Reject`.
- Backend giữ `_pending_payloads` trong `state.py` (song song `latest_result`,
  không phá luồng clipboard cũ).

**Vì sao:** An toàn, tránh AI phá code. Là selling point tin cậy theo
`pricing-strategy.md`.
**Lưu ý:** Đụng luồng payload — thiết kế cẩn thận, không phá `result-watcher`.

### 9.2 @mention adapter cho từng AI web (#3 trong features-todo)

**Hiện tại:** `mention/core.js` (27KB) đã xong — có `formatFileForInsert`,
`mapLangFromExt`, `pickFence`, RPC bridge, test vitest. Adapter cho từng site
mới chỉ có `_mention-template.js` (khung), **chưa wire** cho ChatGPT / Claude /
Gemini / DeepSeek.

**Cần làm:**
- Mỗi adapter expose `getChatInput()`, `getCaretRect()`, `insertText()` theo DOM
  của site đó.
- Đăng ký adapter vào `mention/core.js` qua `init()`.
- Xử lý gõ `@` → trigger popup, filter, click → chèn đúng vị trí caret.

**Vì sao:** Đây là phần khó nhất nhưng cũng là tính năng "wow" để quay demo / launch.
**Trạng thái core:** đã sẵn sàng, chỉ còn adapter site-specific.

### 9.3 Terminal output viewer trong Project (#13 trong features-todo)

**Lưu ý:** Tab Terminal riêng đã có (`ui-terminal-logs.md`). Mục này nếu làm
thì là **nhúng output shell gần nhất vào Project tab** — tiện khi đang xem file.
Ưu tiên thấp vì tab Terminal đã cover nhu cầu chính.

---

## 10. Thứ tự ưu tiên đề xuất (còn lại)

| Ưu tiên | Tính năng | Lý do |
|---|---|---|
| P0 | License key gate | **Chặn doanh thu** — pricing có, code chưa |
| P1 | 9.2 @mention adapter | Tính năng launch, core đã xong |
| P2 | 9.1 Diff preview | Selling point tin cậy, có thể để v2.0 (Major Upgrade $29) |
| P3 | 9.3 Terminal viewer trong Project | Nice-to-have, tab Terminal đã có |

---

## 11. Việc đã xong (để tham chiếu)

- Bridge RPC: 10 tool (`shell, read, replace, write, git, stat, list, tree, search, grep`).
- Git panel (status/diff/log/branch) — render có cấu trúc.
- File tree viewer (collapsible, depth, expand-all) + file content viewer (RPC `read`).
- Quick search 2 mode (Name glob / Grep content).
- Structured output cho mọi loại kết quả; JSON raw chỉ là debug toggle.
- History back/forward, copy output.
- Tab Terminal (log viewer + ring buffer + poll).
- Mention core (format, lang map, fence, RPC bridge, test).
