# 4. Rules — tại sao tách được sạch

> **Cụm tài liệu:** `split-*`. File này liệt kê các quy tắc kiến trúc mà
> Pro repo phải tuân thủ để `split-community.sh` / `sync-community.sh`
> hoạt động đúng.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## Ghi chú kiến trúc

Để 2 script ở `split-3-workflow.md` hoạt động, repo Pro tuân thủ các quy tắc sau:

### 1. Mọi logic Pro nằm trong file riêng

`background.js` (Community) không import subsystem Pro nào. Mọi module
Pro (role/switch, license tương lai, mobile, analytics, chat-fetch) nằm ở
file riêng và bị xoá hẳn khỏi Community build — script không phải strip
`importScripts` khỏi `background.js` nữa (vì `background.js` ở Pro đã
không còn dòng đó).

### 2. `popup.html` (Community) chỉ reference file Pro qua `<link>`/`<script>` tag

Không có code Pro inline trong HTML. `split-community.sh` xoá các tag đó
(cả tab button Pro lẫn tab content Pro).

### 3. `manifest.json` (Pro) khai báo cả Pro host + adapter Pro

Script lọc bỏ khi build Community — `pro_hosts`, `pro_js` set trong
`split-community.sh`.

### 4. Không có `#ifdef` / build-time macro

Sự tách biệt Community/Pro được xử lý **hoàn toàn ở build time** bởi
`scripts/split-community.sh`. Pro repo là bản Pro, chạy đầy đủ tính năng —
**không có runtime plan gate**, không có `window.__RUNCTX_PLAN__`, không có
`currentPlan` trong storage.

`popup/features.js` chỉ chứa `window.__RUNCTX_FLAGS__` — dev feature flags
(vd `chatTab`) để unplug tạm một tính năng, độc lập với Community/Pro.

### 5. Feature flag ≠ plan gate

Feature flag (`window.__RUNCTX_FLAGS__`) là công tắc dev-only, hardcode
trong `popup/features.js`, không persist. Plan gate (Community/Pro) là
ranh giới bản trả tiền — nhưng ranh giới đó được xử lý ở build time
(split script), **không phải runtime**. Không dùng feature flag để gate
plan, không dùng plan để gate feature flag.

### 6. Content script KHÔNG bị gate bởi bất cứ thứ gì

Content script chạy trên tab AI (chatgpt.com, claude.ai, gemini.google.com,
chat.deepseek.com, …) là automation core — nó không load bất kỳ UI flag
nào. `adapters/index.js` phải expose toàn bộ adapter cho content script,
không filter.

- Marker `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` được set bởi
  **`content-marker.js`**, entry ĐẦU TIÊN của `content_scripts[0].js`
  trong `manifest.json` — phải chạy trước mọi module khác để tránh race
  khi adapter/watcher gọi `AdapterRegistry.getCurrentAdapter()` sớm.
- Marker này vẫn hữu ích để phân biệt context (popup vs content script)
  trong các đoạn code dùng chung, dù hiện tại không còn plan gate để bypass.

### 7. Split/sync script dùng regex whitespace-tolerant cho strip

Prettier reformat `popup.html` có thể đổi indent → exact-string marker sẽ
miss. Regex phải dùng `[ \t]*` + `\s*` giữa các tag. Đồng thời khi strip
section có depth-counter, `start` phải là `m.start()` của match bắt đầu
bằng thẻ mở section-divider — KHÔNG dùng `src.rfind('<div', 0, idx + N)` vì
có thể trỏ nhầm thẻ `<div` trong section liền trước.

---

## Đọc tiếp

→ `split-5-checklist.md` — checklist implement theo thứ tự.
