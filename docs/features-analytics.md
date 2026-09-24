# Payload Analytics — Tab Stats mở rộng

> Thống kê chi tiết theo tool / AI / timeline, export CSV/JSON. Ngày tạo: 2026-09-24 · Trạng thái: DESIGN (chưa code)

---

## 1. Vấn đề

Tab Stats hiện chỉ có 4 chỉ số: `sessionTokens`, `inputTokens`, `outputTokens`, `opCount`. Đủ để biết "đang chạy bao nhiêu", nhưng không trả lời:

- Tool nào tốn thời gian nhất?
- AI nào (ChatGPT / Claude / DeepSeek) hiệu quả nhất?
- Failure do đâu?
- Giờ nào productive nhất?

User power cần data để tối ưu workflow.

---

## 2. Mục tiêu

1. Thống kê theo **tool** (shell/read/replace/write/switch).
2. Thống kê theo **AI origin** (tab nào copy payload).
3. **Failure breakdown** — lý do lỗi.
4. **Timeline** 24h gần nhất.
5. Export CSV / JSON.
6. Không phá Tab Stats cũ — chỉ thêm sub-tab.

---

## 3. Nguyên tắc

1. **Additive** — Tab Stats cũ giữ nguyên thành sub-tab "Overview".
2. **Local only** — data lưu `.state/analytics.json`, không gửi server.
3. **Ring buffer** — cap số record (mặc định 5000) để không phình file.
4. **Không track nội dung** — chỉ metadata (tool, success, duration, tokens, ai_role). KHÔNG lưu command/output/file path.
5. **Opt-in export** — user chủ động export, không tự động.

---

## 4. Data model

File: `.state/analytics.json`

```json
{
  "version": 1,
  "records": [
    {
      "ts": 1790208053903,
      "payload_id": 1790208053903,
      "tool": "shell",
      "success": true,
      "duration_ms": 1200,
      "tokens_in": 45,
      "tokens_out": 320,
      "ai_role": "chatgpt",
      "error_type": null
    }
  ]
}
```

- `ai_role`: `chatgpt | claude | deepseek | qwen | gemini | kimi | zai | duck | arena | aistudio | huggingface | ptero | unknown`.
- `error_type`: `replace_no_match | replace_multiple_match | file_not_found | timeout | permission | unknown | null`.
- `duration_ms`: từ lúc watcher nhận payload đến lúc publish result.
- `tokens_*`: ước lượng `chars/4` (đồng bộ với `sessionTokens` hiện tại).

Ring buffer cap: 5000 record, xoá cũ nhất khi vượt.

---

## 5. Thu thập dữ liệu

### 5.1 Backend — hook watcher

`runctx/watcher.py::_publish_result` (chỗ đã hook history):

```python
analytics.append(
    {
        "ts": now_ms(),
        "payload_id": payload.get("id"),
        "tool": payload.get("tool"),
        "success": result["success"],
        "duration_ms": now_ms() - started_at,
        "tokens_in": estimate_tokens(raw_payload_text),
        "tokens_out": estimate_tokens(result_text),
        "ai_role": payload.get("_origin_ai"),  # xem 5.2
        "error_type": classify_error(result),
    }
)
```

### 5.2 Attribution AI origin

Cần biết payload được copy từ tab AI nào. Cách làm:

- Extension khi copy payload (`payload-watcher.js`) gắn thêm metadata vào clipboard? Không được — clipboard chỉ text thuần.
- **Giải pháp:** background ghi `lastPayloadOrigin` vào storage khi watcher copy:
  ```js
  chrome.storage.local.set({ lastPayloadOrigin: { role: "chatgpt", tabId: 123, ts: Date.now() } });
  ```
- Watcher khi nhận payload mới → gọi RPC `get_origin` (endpoint mới `GET /origin`) → nhận role + ts.
- Nếu ts lệch >5s (do user paste tay) → `ai_role = "unknown"`.

**Chi tiết kỹ thuật (đơn giản hơn):**

- Thay vì endpoint mới, dùng chung `/result` format — nhưng `/result` là kết quả, không phải request.
- **Chốt:** thêm `POST /origin { role }` — extension gọi ngay trước khi copy payload. Watcher đọc origin gần nhất khi publish result.
- `state.last_origin = { role, ts }` — TTL 5s.

---

## 6. UI — Tab Stats mở rộng

### 6.1 Layout

```
┌───────────────────────────────────────────────┐
│  [Flow][Project][Terminal][Chat][Skills][Stats][History]│
├───────────────────────────────────────────────┤
│  [ Overview ][ By Tool ][ By AI ][ Timeline ] │  ← sub-tabs
├───────────────────────────────────────────────┤
│  (panel theo sub-tab)                         │
│                                               │
│  [ Export CSV ]  [ Export JSON ]  [ Reset ]   │
└───────────────────────────────────────────────┘
```

### 6.2 Overview (giữ nguyên + thêm summary)

```
THIS SESSION
┌─────────────────────────────────────────┐
│  12,480 tokens · 42 ops · 98% success   │
└─────────────────────────────────────────┘

INPUT / OUTPUT bars (như cũ)

OPERATIONS
42 total · 210 avg tokens
```

### 6.3 By Tool

```
── BY TOOL ──────────────────────────────
shell      ████████████░░░░  18 (43%)  avg 1.2s
read       ███████░░░░░░░░░  12 (29%)  avg 0.1s
replace    ████░░░░░░░░░░░░   8 (19%)  avg 0.3s
write      ██░░░░░░░░░░░░░░   3 ( 7%)  avg 0.4s
switch     █░░░░░░░░░░░░░░░   1 ( 2%)  avg 0.05s

── FAILURE BREAKDOWN ────────────────────
✗ replace: search matched 0 times     ×2
✗ read: file not found                ×1
```

Bar chart HTML/CSS thuần (không dùng thư viện).

### 6.4 By AI

```
ChatGPT     ████████████░░  22 ops   72% success  avg 1.8s
Claude      ███████░░░░░░░  13 ops   100% success avg 0.9s
DeepSeek    █████░░░░░░░░░   7 ops   85% success  avg 2.1s
```

### 6.5 Timeline (24h gần nhất)

```
        ▁▁▃▅█▃▁▁▂▄▆█▄▂▁▁▃▅▃▁▁▂▄▃▁
        0h    6h    12h   18h   24h
```

Mỗi cột = 1 giờ, chiều cao = số payload. Phần failed tô đỏ.

---

## 7. Export

### 7.1 Format CSV

```csv
ts,payload_id,tool,success,duration_ms,tokens_in,tokens_out,ai_role,error_type
1790208053903,1790208053903,shell,true,1200,45,320,chatgpt,
```

### 7.2 Format JSON

Trả nguyên file `analytics.json` (pretty).

### 7.3 Cách export

- Nút Export → gọi RPC mới `export_analytics { format }` → backend đọc file + trả text.
- Extension dùng `Blob` + `URL.createObjectURL` → trigger download.
- Filename: `sonsery-analytics-<YYYY-MM-DD>.csv/json`.

---

## 8. Reset

- Nút Reset session → xoá file `.state/analytics.json` + re-init.
- **Khác Reset tokens cũ** (chỉ xoá counter trong extension storage). Giữ cả 2:
  - Reset session (cũ) — chỉ counter hiện tại.
  - Reset analytics — xoá data lịch sử.

---

## 9. File sẽ chạm

| File | Thay đổi |
|---|---|
| `runctx/analytics.py` | **Mới** — append, read, cap, aggregate |
| `runctx/watcher.py` | Hook vào `_publish_result` |
| `runctx/state.py` | `last_origin` + TTL |
| `runctx/bridge.py` | Endpoint `POST /origin`, `GET /analytics`, `POST /analytics/export`, `POST /analytics/reset` |
| `runctx-extension/background.js` | Handler `RUNCTX_BRIDGE_ORIGIN`, `RUNCTX_BRIDGE_ANALYTICS`, `RUNCTX_BRIDGE_ANALYTICS_EXPORT`, `RUNCTX_BRIDGE_ANALYTICS_RESET` |
| `runctx-extension/services/payload-watcher.js` | Gọi `POST /origin` trước khi copy |
| `runctx-extension/popup/stats.js` | Thêm sub-tab + render 4 panel |
| `runctx-extension/popup/stats.css` | Style sub-tab + bar chart + timeline |
| `runctx-extension/popup.html` | Thêm sub-tab markup |

---

## 10. Test plan

**Backend:**
- Append 10 record → file có 10 record đúng format.
- Cap 5000 → append 5001 → record cũ nhất bị xoá.
- Aggregate by tool → tổng đúng.
- Export CSV → đúng header + escape dấu phẩy trong field.

**Attribution:**
- Extension gọi `/origin` với role `chatgpt` → watcher lưu đúng.
- Không gọi `/origin` → `ai_role = unknown`.
- Origin quá 5s → `unknown`.

**UI:**
- Sub-tab By Tool → bar đúng tỷ lệ.
- Failure breakdown hiện đúng top lỗi.
- Export → download file, mở Excel đọc được.
- Reset → file xoá, UI empty state.

---

## 11. Bất biến

- Không lưu content command / output / file path — chỉ metadata.
- File corrupt → analytics module tự reset về empty, không crash watcher.
- Cap 5000 record cứng, không cấu hình (Phase 2 mới thêm setting).
- Export không đụng file gốc.
- Tab Stats cũ (Overview) vẫn hoạt động nếu analytics file chưa có.

---

## 12. Việc cần làm

- [ ] `runctx/analytics.py` + test
- [ ] Hook watcher + endpoint `/origin`
- [ ] Endpoint `/analytics` + export + reset
- [ ] Extension: background handler + payload-watcher gọi origin
- [ ] UI sub-tab 4 panel
- [ ] Bar chart + timeline CSS thuần
- [ ] Export download
- [ ] Docs cập nhật

---

## 13. Không nằm trong scope

- Real-time chart update (SSE) — dùng manual refresh.
- Multi-session analytics (aggregate across sessions) — Phase 2.
- Cost estimation theo giá token (Ollama local free, web AI không expose) — Phase 3.
- Export PDF.
- Cloud sync analytics.

---

## 14. Link chéo

- `ui-4-stats.md` — Tab Stats hiện tại.
- `features-todo.md` — #5 Analytics trong đề xuất.
- `features-shell-dryrun.md` — track blocked commands trong analytics.
