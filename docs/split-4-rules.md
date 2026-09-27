# 4. Rules — tại sao tách được sạch

> **Cụm tài liệu:** `split-*`. File này liệt kê 10 quy tắc kiến trúc mà
> Pro repo phải tuân thủ để `split-community.sh` / `sync-community.sh`
> hoạt động đúng.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 11. Ghi chú kiến trúc

Để 2 script ở `split-3-workflow.md` hoạt động, repo Pro tuân thủ các quy tắc sau:

### 1. Mọi logic Pro nằm trong file riêng

`background.js` (Community) chỉ có 1 dòng
`importScripts("services/license-check.js")` — dòng này + file
`services/license-check.js` bị strip khi build Community.

### 2. `popup.html` (Community) chỉ reference file Pro qua `<link>`/`<script>` tag

Không có code Pro inline trong HTML. `split-community.sh` xoá các tag đó
(cả tab button Pro lẫn tab content Pro).

### 3. `manifest.json` (Community) khai báo cả Pro host + adapter Pro

Script lọc bỏ khi build Community — `pro_hosts`, `pro_js` set trong
`split-community.sh`.

### 4. `popup/features.js` (Community) chỉ định nghĩa default plan

Community repo có default `'community'`; Pro repo có default `'pro'`.

> **Legacy value `'free'`:** các bản cũ dùng `'free'` cho plan Community.
> Từ bản này trở đi giá trị chuẩn là `'community'`. `popup/plan-init.js`
> đọc `currentPlan` và tự migrate `'free'` → `'community'` khi hydrate,
> nên user cũ không cần thao tác gì.
>
> **Migration là lazy + popup-triggered.** Storage `currentPlan` chỉ được
> ghi lại thành `'community'` khi popup mở (plan-init.js) hoặc khi
> `license-check.js` chạy (activate/deactivate/alarm). Ở runtime, cả 2 nơi
> đều normalize `'free'` → `'community'` **inline** khi đọc, nên hành vi
> không phụ thuộc vào việc migration storage đã chạy hay chưa. Đây là
> chủ đích: tránh 1 migration job riêng ở background chỉ để rewrite storage.

### 5. Không có `#ifdef` / build-time macro

Logic Community và Pro chạy chung 1 runtime, phân biệt bằng
`window.__RUNCTX_PLAN__` đọc từ storage. Pro repo mặc định `'pro'` → giữ
nguyên hành vi monolithic. Khi user activate license thành công, plan đổi
thành `'pro'` và UI hiển thị đủ.

Giá trị plan hợp lệ: `'community'` (mặc định khi không có license) và
`'pro'`. Giá trị legacy `'free'` được normalize về `'community'` ở
`popup/plan-init.js` và `popup/settings.js`.

### 6. Plan KHÔNG BAO GIỜ gate content script

Content script chạy trên tab AI (chatgpt.com, claude.ai, gemini.google.com,
chat.deepseek.com, …) là automation core — nó không load
`popup/features.js`/`popup/plan-init.js`, nên `window.__RUNCTX_PLAN__` là
`undefined` trên đó. `adapters/index.js` phải bypass mọi plan gate khi
`window.__RUNCTX_IS_CONTENT_SCRIPT__ === true`. Nếu không, adapter Pro sẽ
bị coi là ẩn trên tab AI và auto send sẽ fail (chọn nhầm `fallback`).

- Marker được set bởi **`content-marker.js`**, entry ĐẦU TIÊN của
  `content_scripts[0].js` trong `manifest.json` — phải chạy trước mọi
  module khác để tránh race khi adapter/watcher gọi
  `AdapterRegistry.getCurrentAdapter()` sớm.
- `popup/plan-init.js` cũng fallback `'community'` khi storage không có
  `currentPlan` (fresh install) để tránh flash of Pro UI ~100-300ms. Giá
  trị legacy `'free'` từ storage được normalize về `'community'` (kèm
  migrate storage value).

### 7. Không dùng inline `<script>` trong `popup.html`

MV3 CSP (`script-src 'self'`) chặn inline script. Logic hydrate plan nằm
trong `popup/plan-init.js` (load qua `<script src>` sau `popup/features.js`)
và phơi ra `window.__RUNCTX_PLAN_READY__` (Promise) để `popup.js` await
trước khi gọi `setupTabs()`.

### 8. `initLicense()` KHÔNG chạy khi reload extension

Chrome fire `onInstalled` với reason `'update'` mỗi lần reload extension từ
`chrome://extensions`. Nếu `initLicense` chạy ở đó, nó sẽ ghi đè
`currentPlan` về `'community'` khi không tìm thấy license key — phá vỡ
thao tác toggle plan qua DevTools console khi dev/test. Vì vậy:

- `onInstalled` listener chỉ gọi `initLicense()` khi `reason === 'install'`.
- `initLicense()` không có license key: chỉ `setPlan('community')` khi
  `currentPlan` **chưa từng được set** (trống). Nếu đã có giá trị (dù do
  user toggle thủ công hay do lần activate trước), giữ nguyên.

### 9. Alarm listener phải idempotent

`license-check.js` được re-execute mỗi lần service worker wake up.
`chrome.alarms.onAlarm.addListener` gọi vô điều kiện sẽ stack listener →
`initLicense` chạy N lần per alarm. Guard bằng
`self.__RUNCTX_LICENSE_ALARM_BOUND__`.

### 10. Split/sync script dùng regex whitespace-tolerant cho strip

Prettier reformat `popup.html` có thể đổi indent → exact-string marker sẽ
miss. Regex phải dùng `[ \t]*` + `\s*` giữa các tag. Đồng thời khi strip
section có depth-counter, `start` phải là `m.start()` của match bắt đầu
bằng thẻ mở section-divider — KHÔNG dùng `src.rfind('<div', 0, idx + N)` vì
có thể trỏ nhầm thẻ `<div` trong section liền trước.

---

## Đọc tiếp

→ `split-5-checklist.md` — checklist implement theo thứ tự.
