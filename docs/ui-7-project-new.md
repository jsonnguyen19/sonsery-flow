# UI (NEW) — Tab Project

> Tab mới, thêm trong Sprint 1 (Bridge RPC). Là UI đầu tiên consume
> Bridge RPC để đọc dữ liệu project (git, file tree, search).
> Tài liệu này mô tả **diện mạo + hành vi** của tab.
>
> ⚠️ **Trạng thái thực tế (2026-09-16):** tab hiện chỉ là **skeleton debug** —
> 5 nút gọi RPC đọc và dump JSON thô ra output box. Đây **chưa phải tính năng**.
> Các tính năng thật cần làm nằm ở mục 9. Mục 1–8 mô tả skeleton hiện có
> (giữ lại làm nền tảng kỹ thuật), mục 9 là roadmap tính năng.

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

## 3. Cấu trúc thị giác hiện tại (skeleton, top → bottom)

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

> Đây là **skeleton debug**, không phải trải nghiệm cuối. Mọi nút đổ JSON thô
> vào `#projOutput`. Không có cây file click-được, không có diff, không có
> quick search, không có terminal viewer. Xem mục 9 để biết cần thay bằng gì.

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

## 8. Tổng kết: cái gì KHÔNG phải tính năng

Để tránh nhầm lẫn khi đọc doc:

| Thứ hiện có | Có phải tính năng? | Vì sao |
|---|---|---|
| Nút `Status` | ❌ Không | Demo pipeline RPC |
| Nút `Log` | ❌ Không | Demo pipeline RPC |
| Nút `Tree` | ❌ Không | Dump JSON, không click được |
| Nút `Stat this path` | ❌ Không | Dump JSON, không format |
| Nút `Search` | ❌ Không | Grep thô, không fuzzy, không preview |
| `#projOutput` | ❌ Không | JSON thô, không render có cấu trúc |

Tất cả chỉ chứng minh **Bridge RPC chạy thông end-to-end**. Tính năng thật ở mục 9.

---

## 9. TÍNH NĂNG CẦN LÀM (roadmap thật)

> Nguồn: `docs/features-todo.md` Tầng 2 + `docs/pricing-strategy.md`.
> Đây mới là những thứ biến tab Project thành tính năng bán được,
> phục vụ mục tiêu "hạn chế switch qua VSCode".

### 9.1 Git panel (#4 trong features-todo)

**Hiện tại:** 2 nút dump JSON.

**Cần làm:**
- `Status` → render có cấu trúc: danh sách file staged/unstaged/untracked, mỗi
  file 1 dòng, có badge trạng thái (M/A/D/?), click file → mở diff.
- `Log` → danh sách commit: hash ngắn (mono), author, thời gian tương đối,
  message. Click commit → xem diff của commit đó.
- Thêm nút `Diff` (dùng `RpcClient.gitDiff()` — wrapper đã có, chưa gắn UI).
- Thêm nút `Branch` (dùng `RpcClient.gitBranch()` — wrapper đã có, chưa gắn UI).

**Vì sao:** Hạn chế switch về editor/terminal chỉ để xem git.

### 9.2 File tree viewer + Viewer (#5 trong features-todo)

**Hiện tại:** `Tree` dump JSON, không click được.

**Cần làm:**
- Render tree thật: indent theo depth, folder collapsible, icon folder/file.
- Click 1 file → **đọc nội dung** ngay trong panel (cần thêm tool `read`
  read-only qua RPC — backend chưa expose).
- Syntax highlight nhẹ (optional), line number (optional).
- Nút back về tree.

**Vì sao:** Tiện xem AI vừa sửa file gì mà không cần mở editor.
**Phụ thuộc:** cần thêm `read` vào `RPC_TOOLS` + handler trong `runctx/readonly.py`
+ wrapper `RpcClient.readFile(path, {start,end})`.

### 9.3 Quick file search (#6 trong features-todo)

**Hiện tại:** Search = grep nội dung, không fuzzy, không preview.

**Cần làm:**
- Thêm segmented `Name | Content` cho ô search.
- Mode `name`: search theo tên file, fuzzy match, kết quả click được → mở file
  (dùng chung viewer ở 9.2).
- Mode `content`: grep nội dung (đang có), nhưng render có cấu trúc
  (file + line + snippet), click → nhảy tới dòng trong viewer.
- Debounce input (~200ms) để search khi gõ, không cần bấm nút.

**Vì sao:** Dùng chung với @mention (#3), tìm file nhanh không cần nhớ đường dẫn.

### 9.4 Structured output

**Hiện tại:** `#projOutput` dump JSON thô.

**Cần làm:**
- Mỗi loại kết quả render theo template riêng (git status, git log, tree,
  search results, file content).
- Giữ JSON thô làm fallback / debug toggle (ẩn sau nút `Raw`).
- Empty state / loading state / error state rõ ràng.

**Vì sao:** JSON thô không dùng được cho user cuối.

### 9.5 Terminal output viewer (#13 trong features-todo)

**Cần làm:**
- Khối xem output shell command gần nhất (từ luồng clipboard cũ).
- Read-only, chỉ hiển thị, không chạy lại.

**Vì sao:** Bổ trợ tab Project, giảm switch sang terminal.
**Lưu ý:** Khác luồng RPC — cái này đọc từ `state.py` / legacy result,
không phải tool RPC.

### 9.6 Diff preview trước khi apply (#8 trong features-todo)

**Cần làm:**
- Khi AI sinh payload `replace`/`write`, chặn lại và hiện preview diff trong tab
  Project (hoặc tab riêng) để user duyệt trước khi backend chạy.
- Nút `Apply` / `Reject`.

**Vì sao:** An toàn, tránh AI phá code. Đây là tính năng tạo niềm tin để bán
  (theo `pricing-strategy.md`).
**Lưu ý:** Đụng luồng payload → cần thiết kế cẩn thận, không phá luồng clipboard cũ.

### 9.7 @mention trong chat input (#3 trong features-todo)

**Cần làm:**
- Gõ `@` trong ô chat AI web → popup danh sách file/folder (dùng quick search 9.3).
- Click → chèn path vào đúng vị trí đang gõ (không ghi đè toàn bộ ô chat).
- Làm riêng cho từng AI web (ChatGPT / Claude / Gemini / DeepSeek) — mỗi site
  editor DOM khác nhau.

**Vì sao:** Tính năng "wow" để quay demo / launch. Hiện inject context ghi đè
  toàn bộ ô chat, đang gõ dở là mất hết.
**Lưu ý:** Đây là tính năng **khó nhất** trong danh sách — nằm ở content script,
không phải popup. Thuộc Sprint 2 theo `features-todo.md`.

---

## 10. Thứ tự ưu tiên đề xuất

Dựa trên công sức / giá trị / phụ thuộc:

| Ưu tiên | Tính năng | Lý do |
|---|---|---|
| P0 | 9.4 Structured output | Không có thì mọi thứ khác vô nghĩa |
| P0 | 9.1 Git panel | Nhanh, wrapper đã có sẵn |
| P1 | 9.2 File tree viewer | Cần thêm tool `read` — chặn 9.3 name mode |
| P1 | 9.3 Quick file search | Cần 9.2 để click mở file |
| P2 | 9.5 Terminal viewer | Độc lập, dễ |
| P2 | 9.6 Diff preview | Đụng luồng payload, cần thiết kế |
| P3 | 9.7 @mention | Khó nhất, phụ thuộc adapter từng site |

---

## 11. Việc còn lại (sprint sau) — ghi chú cũ, giữ để tham chiếu

- Nút riêng cho search theo tên (`mode="name"`) → nay là 9.3.
- `grep` alias (đã có ở client, chưa có nút UI) → nay là 9.1/9.3.
- File tree viewer trực quan (click file để xem nội dung) → nay là 9.2.
- Quick file search → nay là 9.3.
- @mention trong chat input → nay là 9.7.
