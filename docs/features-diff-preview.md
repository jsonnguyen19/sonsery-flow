# Diff Preview — Xem trước thay đổi trước khi apply

> Tính năng cho phép user xem diff changes trước khi payload `replace` / `write` được ghi clipboard và chạy qua watchctx. Ngày tạo: 2026-09-20.

---

## 1. Tổng quan

Trong luồng automation, khi AI sinh payload `replace` / `write`, extension sẽ:

1. Detect payload (PayloadDetector).
2. Chờ payload ổn định (PayloadStability).
3. **MỚI**: Nếu tool là `replace` / `write` VÀ setting `diffPreviewMode = always`:
   - Hiển thị modal preview diff.
   - User chọn **Approve** hoặc **Reject** (kèm lý do tuỳ chọn).
4. Nếu Approve → ghi clipboard → watchctx chạy như cũ.
5. Nếu Reject → KHÔNG ghi clipboard. Payload vẫn được mark vào queue `processedPayloadKeys` (per-tab, FIFO 100) để không lặp lại.

Các tool khác (`shell`, `read`, `switch`) **không** bị ảnh hưởng.

---

## 2. Setting

**Storage key**: `diffPreviewMode` (top-level) + `envSettings.diffPreviewMode` (mirror).

Giá trị:
- `always` (default): luôn hiện modal cho `replace` / `write`.
- `never`: bypass — ghi clipboard trực tiếp như hành vi cũ.

UI: switch **Diff Preview** trong tab Settings → section General.

---

## 3. UI Modal

**File**: `services/diff-preview-modal.js`.

Modal overlay hiển thị trên trang AI chat (cùng context content script):

```
┌──────────────────────────────────────────────────────┐
│ Xem trước thay đổi                         [REPLACE] │
│ Kiểm tra diff trước khi apply vào project            │
├──────────────────────────────────────────────────────┤
│ ┌─ src/app.js ──────────────────────  +5  -2 ─────┐  │
│ │  10  const x = 1;                              │  │
│ │  11 -const y = 2;                              │  │
│ │  11 +const y = 3;                              │  │
│ │  12 +const z = 4;                              │  │
│ └────────────────────────────────────────────────┘  │
├──────────────────────────────────────────────────────┤
│ ESC = reject im lặng         [ Reject ]  [ Approve ] │
└──────────────────────────────────────────────────────┘
```

- Mỗi dòng diff có số dòng gốc/mới, dấu `+`/`-`/space, nội dung.
- Màu: add xanh (`--diff-add-bg`), del đỏ (`--diff-del-bg`), equal neutral.
- File mới → badge `NEW FILE`.
- Loading state khi đang tính diff (RPC read).

### 3.1 Nút Reject

Khi bấm **Reject** → hiện panel inline:

```
┌─────────────────────────────────────────────────┐
│ Lý do từ chối (tuỳ chọn) — không nhập cũng được │
│ ┌─────────────────────────────────────────────┐ │
│ │ (textarea)                                  │ │
│ └─────────────────────────────────────────────┘ │
│                     [ Quay lại ] [ Xác nhận ]   │
└─────────────────────────────────────────────────┘
```

- **Không nhập lý do** → reject im lặng. Toast `🚫 Payload rejected`.
- **Có nhập lý do** → toast `🚫 Payload rejected — <lý do>`.
- Dù có hay không lý do → payload vẫn được **track hash** (không lặp lại).
- `ESC` trong textarea = đóng panel reject (quay lại modal chính).
- `Ctrl/Cmd + Enter` trong textarea = xác nhận từ chối.

### 3.2 ESC ngoài panel

- `ESC` khi panel reject đóng = reject im lặng (không hiện panel).
- Nếu modal bị remove bên ngoài (context invalidated) → coi như reject im lặng.

### 3.3 Reject → gửi feedback cho AI

Khi user reject (có hoặc không có lý do), extension **inject 1 message phản hồi vào composer** rồi **auto-send cho AI**. Đây là cách "nói" với AI rằng payload bị từ chối để nó revise thay vì gửi lại y nguyên.

Message format:

```
❌ User REJECTED the diff preview for the payload.

Tool: replace
Files: src/app.js, src/utils.js

Reason from user:
<lý do nếu có>

Please REVISE your approach based on the reason above, then resubmit.
Do NOT re-send the same payload unchanged.
```

- Inject qua `DomTransport.inject` → fallback `AdapterRegistry.pasteTextToChat`.
- Auto-send qua `AdapterRegistry.clickSendButtonWhenReady`.
- Nếu inject/send fail → toast warn `🚫 Payload rejected (could not send feedback)`.
- Nếu thành công → toast `🚫 Rejected — feedback sent to AI`.

### 3.4 Context focusing (GitHub/VSCode-style)

Với file lớn (vd 1000 dòng) chỉ edit vài dòng, modal **không hiển thị toàn bộ file** — chỉ focus vào thay đổi + N dòng context xung quanh.

- `CONTEXT_LINES = 3`: giữ 3 dòng equal trước + 3 dòng equal sau mỗi thay đổi.
- Các khoảng equal xa thay đổi bị gộp thành **gap** — render thành **2 nút riêng ↑/↓** (giống GitHub):
  - Nút **↑** toggle expand/collapse các dòng SÁT change TRÊN.
  - Nút **↓** toggle expand/collapse các dòng SÁT change DƯỚI.
  - Gap đầu file → chỉ có ↓. Gap cuối file → chỉ có ↑. Gap giữa → có cả 2.
- Bấm expand → reveal thêm `GAP_EXPAND_STEP = 20` dòng (hoặc ít hơn nếu gần hết). Bấm lại → collapse phía đó.
- Mỗi gap có state riêng (`_gapState = { up, down }`) — expand/collapse độc lập từng phía, không ảnh hưởng gap khác.
- Ví dụ file 1000 dòng, edit 1 dòng ở giữa:
  ```
  gap[1-496](496) | equal:3 | del:1 | add:1 | equal:3 | gap[504-1000](497)
  ```
  → Chỉ hiển thị 8 dòng thực, còn lại là 2 nút expand.

Hàm `groupHunks(hunks, contextLines)` trong `utils/diff.js` thực hiện việc gộp. Hunk type mới: `'gap'` (kèm `count`, `oldStart/oldEnd`, `newStart/newEnd`, `lines`).

### 3.5 Expand/Collapse all

- Summary bar có nút **toggle-all** (icon 2 chiều, khớp pattern tab Project).
- Click → nếu TẤT CẢ file đang collapsed thì expand hết, ngược lại collapse hết.
- Icon swap: expand-all khi files collapsed, collapse-all khi files expanded.
- Mỗi file header có caret SVG xoay 90deg khi expanded, 0deg khi collapsed.

---

## 4. Tính diff

**File**: `utils/diff.js`.

- `diffLines(oldText, newText)` — LCS line-based, trả về mảng hunks `{type: equal|add|del, lines}`.
- `diffStats(hunks)` — đếm số dòng add/del/equal.
- Guard: file > 3000 dòng → fallback toàn bộ cũ = del, toàn bộ mới = add.

### 4.1 Đọc file gốc qua RPC

`readFileViaRpc(path)` → gọi `RpcClient.call("read", { path })` → backend `readonly.handle_read_file` đọc file trong project root.

- File tồn tại → diff giữa content cũ và content mới.
- File mới (hoặc RPC fail) → hiển thị toàn bộ nội dung mới như `add`, badge `NEW FILE` + note nếu RPC fail.

---

## 5. Luồng dữ liệu

```
PayloadDetector.getLastPayloadBlock()
  │
  ▼
PayloadStability.trackStablePayload()  (chờ ổn định)
  │
  ▼
PayloadWatcher.copyPayloadIfNeeded()
  │
  ├─ switch? → onSwitch() (như cũ)
  │
  ├─ replace/write + mode=always?
  │   │
  │   ├─ showDiffPreview({ payload, parsed, onApprove, onReject })
  │   │   │
  │   │   ├─ computeDiffForPayload() → RPC read → diff
  │   │   │
  │   │   └─ render modal → user chọn
  │   │
  │   ├─ Approve → ghi clipboard → watchctx chạy
  │   │
  │   └─ Reject → markProcessed(stableKey) + setState({ payloadCount })
  │              + toast + track log + resetPendingPayload
  │              KHÔNG ghi clipboard
  │
  └─ tool khác → ghi clipboard (như cũ)
```

---

## 6. Bất biến

- `shell`, `read`, `switch` **không** đi qua diff preview (giữ hành vi cũ).
- `replace` / `write` khi mode = `never` → hành vi 100% như cũ.
- Reject **không** ghi clipboard. Không có payload nào tới watchctx.
- Reject **vẫn** mark key vào queue `processedPayloadKeys` → payload không lặp lại khi AI stream lại cùng nội dung.
- Modal block tick (`payloadTickRunning` trong content.js) → không chạy chồng 2 modal.
- Setting realtime sync qua `chrome.storage.onChanged` → toggle có hiệu lực ngay không cần reload.

---

## 7. File map

| Layer | File |
|---|---|
| Diff algorithm | `runctx-extension/utils/diff.js` |
| Modal UI + compute | `runctx-extension/services/diff-preview-modal.js` |
| Hook vào watcher | `runctx-extension/services/payload-watcher.js` |
| Setting toggle | `runctx-extension/popup.html` (`#diffPreviewToggle`), `popup/actions-inject.js` (`setupDiffPreviewToggle`, `loadDiffPreviewState`), `popup.js` (init) |
| Load order | `runctx-extension/manifest.json` (utils/diff.js sau logger.js; services/diff-preview-modal.js sau payload-stability.js, trước payload-watcher.js) |

---

## 8. Edge cases

- **RPC fail (bridge chưa chạy)**: `readFileViaRpc` trả `{ok: false}` → modal hiển thị toàn bộ nội dung mới như `add` + note vàng cảnh báo. User vẫn Approve/Reject được.
- **Replace match ≠ 1 lần**: `computeDiffForPayload` phát hiện → hiển thị error trong file block. User vẫn quyết định được (nhưng watchctx sẽ từ chối khi chạy).
- **Payload lỗi parse**: gate `try/catch` → fallback ghi clipboard như cũ.
- **Modal bị remove bên ngoài** (context invalidated): MutationObserver phát hiện → coi như reject im lặng, resolve promise.
- **File mới hoàn toàn**: hiển thị toàn bộ `add` + badge `NEW FILE`.
