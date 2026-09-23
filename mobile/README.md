# Sonsery Flow — Mobile Remote

Điều khiển phiên chat trên laptop từ điện thoại qua LAN (cùng WiFi). Mobile-first, tách biệt hoàn toàn khỏi luồng `watchctx` cũ.

## 1. Mục tiêu

- Điện thoại mở web local (`http://<ip-laptop>:8899/?token=xxx`) → thấy **mirror tab Chat** của DeepSeek trên laptop.
- Gõ prompt ở footer → Send → **bắn thẳng vào ô input DeepSeek** trên laptop → tự động gửi.
- Chỉ cắm vào **tab đang ghim (pinned)** — không cần chọn tab.
- Không phá vỡ bất kỳ luồng nào của dự án cũ (`watchctx.py`, `runctx_core.py`, bridge `127.0.0.1:8765`).

## 2. Kiến trúc

```
[Phone browser]                     [Laptop]
   │                                   │
   │  WS /ws?token=...                 │
   ▼                                   ▼
┌──────────────────┐   WS    ┌──────────────────────┐   chrome.tabs   ┌─────────────────┐
│  mobile/server   │◄───────►│  extension           │◄───────────────►│  tab DeepSeek   │
│  :8899 (0.0.0.0) │  /ext   │  mobile-bridge.js    │  sendMessage    │  (pinned)       │
└──────────────────┘         └──────────────────────┘                 └─────────────────┘
        │
        └── serve static/ (index.html, app.js, style.css)
```

**Nguyên tắc:**
- `mobile/` là app độc lập, chạy bằng `python3 mobile/server.py`.
- Extension chỉ **thêm** `mobile-bridge.js`, không sửa logic cũ.
- Tái sử dụng: scrape+sanitize từ `content.js`, adapter API từ `adapters/deepseek.js`, `pinnedTabId` từ `chrome.storage.local`.

## 3. Cấu trúc thư mục

```
mobile/
├── README.md          # tài liệu này
├── server.py          # entrypoint: HTTP + WebSocket, bind 0.0.0.0
├── config.py          # hằng số: PORT, TOKEN, host, timeouts
├── session.py         # quản lý phone sessions + token auth
├── relay.py           # cầu nối extension <-> phone (message routing)
├── requirements.txt   # websockets (chỉ 1 lib ngoài)
├── run_with_tunnel.sh # chạy server + Cloudflare Quick Tunnel + QR 1 lệnh
└── static/
    ├── index.html     # mobile-first UI
    ├── app.js         # WS client + render chat + gửi prompt + automation + history
    ├── utils.js       # sanitizeHtmlString + isNearBottom (copy từ content.js)
    ├── style.css      # layout + component; @import tokens.css
    ├── tokens.css     # copy design tokens từ extension (SYNC thủ công / script)
    └── icons/
        └── send.svg

runctx-extension/
├── mobile-bridge.js   # (mới) WS client kết nối mobile/server
├── popup/mobile-token.{js,css}  # ô nhập ext-token trong tab Settings
└── manifest.json      # + host_permissions http://127.0.0.1:8899/*
                      # + content_scripts mobile-bridge.js (chạy trên DeepSeek)
```

### 3.1. Lệnh tiện dụng

`scripts/setup.py` tự cấu hình lệnh **`watchmobile`** (bash/zsh/PowerShell/cmd)
giống như `watchctx`:

```bash
watchmobile           # MẶC ĐỊNH: Cloudflare Tunnel + server + QR
watchmobile --local   # Chỉ chạy LAN (cùng WiFi), không tunnel
```

Hoặc chạy trực tiếp:

```bash
./run-mobile               # Linux/macOS/WSL (tunnel)
./run-mobile --local       # Linux/macOS/WSL (LAN only)
.\run-mobile.bat           # Windows (tunnel)
.\run-mobile.bat --local   # Windows (LAN only)
bash mobile/run_with_tunnel.sh [--local]
```

### 3.2. Cloudflare Tunnel

`watchmobile` mặc định chạy qua **Cloudflare Quick Tunnel** để truy cập từ bất kỳ
đâu (4G, WiFi khác), không cần cùng mạng LAN.

**Cài cloudflared** (nếu chưa có):

```bash
# Tự động (Linux/macOS) — tải về ~/.config/sonsery/bin/
bash mobile/install_cloudflared.sh

# macOS qua Homebrew
brew install cloudflared

# Linux thủ công
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared
chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared
```

**Windows:** tải `cloudflared.exe` từ
[releases](https://github.com/cloudflare/cloudflared/releases) và đặt vào
`%USERPROFILE%\.config\sonsery\bin\cloudflared.exe`.

> Nếu chưa cài cloudflared, `watchmobile` sẽ báo lỗi và gợi ý cách cài.
> Chạy `watchmobile --local` để dùng LAN ngay mà không cần tunnel.

## 4. Giao thức WebSocket

### 4.1. Phone ↔ Server (`/ws?token=...`)

**Server → Phone:**
```jsonc
// snapshot chat hiện tại của tab pinned
{ "type": "chat_snapshot", "data": { "messages": [{"role":"user|assistant","html":"..."}], "hash": "..." } }

// trạng thái kết nối tới extension. PUSH mỗi khi state đổi (ext connect/disconnect)
{ "type": "bridge_status", "data": { "connected": true, "tabTitle": "DeepSeek", "tabUrl": "..." } }

// tab pinned thay đổi (đổi tab ghim, hoặc tab bị đóng)
{ "type": "tab_changed", "data": { "pinnedTabId": 123, "tabTitle": "DeepSeek", "tabUrl": "..." } }

// DeepSeek busy state thay đổi. Extension push khi busy bật/tắt
{ "type": "ext_busy_changed", "data": { "busy": false, "reason": "" } }

// xác nhận prompt đã gửi. `id` echo lại từ send_prompt để phone match
{ "type": "prompt_ack", "data": { "id": "<uuid>", "ok": true, "reason": null } }

// lỗi — code để phone phân biệt loại lỗi
// code ∈ {bad_token, bad_message, ext_offline, busy, internal}
{ "type": "error", "data": { "code": "ext_offline", "message": "..." } }
```

**Xử lý lỗi handshake & message:**
- Message malformed JSON hoặc `type` không biết → server gửi `{type:'error', data:{code:'bad_message'}}`, **KHÔNG** đóng WS.
- Phone nhận `error.code` để log/hiển thị phù hợp (`bad_token`, `bad_message`, `ext_offline`, `busy`, `internal`).

**Bảng close codes (WS):**

| Code | Ý nghĩa | Phone hiển thị |
|---|---|---|
| 4401 | Sai token (handshake) | "Sai token — kiểm tra URL" |
| 4403 | Origin bị từ chối | "Truy cập bị từ chối" |
| 4429 | Sai token quá nhiều lần, IP bị chặn 60s | "Thử sai quá nhiều — chờ 1 phút" |
| 1009 (4409) | Message quá lớn (>1MB). `websockets` thực tế đóng bằng 1009; 4409 giữ để tương thích | "Dữ liệu quá lớn" |
| 1000 | Đóng bình thường | (không báo) |

**Phone → Server:**
```jsonc
// id: uuid v4 (RFC 4122), phone sinh bằng crypto.randomUUID()
// server coi là opaque string, không validate format, chỉ echo lại trong prompt_ack
{ "type": "send_prompt", "data": { "id": "<uuid-v4>", "text": "nội dung prompt" } }
{ "type": "request_snapshot" }
{ "type": "toggle_automation" }               // bật/tắt automation (giống hotkey Ctrl+Shift+.)
{ "type": "request_more_history", "data": { "batchSize": 10, "oldestKey": "..." } }
{ "type": "ping" }
```

**Reconnect handshake:**
- Khi phone mở WS (lần đầu hoặc reconnect), server **tự động** gửi `bridge_status` + `chat_snapshot` mới nhất ngay khi có. Phone **không cần** gửi `request_snapshot`.
- `request_snapshot` chỉ dùng khi user bấm nút Refresh.

### 4.2. Extension ↔ Server (`/ext`)

**Server → Extension:**
```jsonc
{ "type": "ext_send_prompt", "data": { "id": "<uuid>", "text": "..." } }
{ "type": "ext_request_snapshot" }
{ "type": "ext_set_automation" }   // toggle automation -> background dùng chung logic với hotkey
{ "type": "ext_load_more_history", "data": { "batchSize": 10, "oldestKey": "..." } }
{ "type": "ext_hello" }             // server chào khi extension vừa kết nối
{ "type": "ext_ping" }              // heartbeat mỗi 20s; ext phải trả ext_pong
```

**Extension → Server:**
```jsonc
{ "type": "ext_snapshot", "data": { "messages": [...], "hash": "...", "tabTitle": "...", "tabUrl": "..." } }
// Full history đọc thẳng từ IndexedDB DeepSeek (không giới hạn 5 tin DOM)
{ "type": "ext_full_history", "data": { "sessionId": "<uuid>", "messages": [...] } }
{ "type": "ext_history_batch", "data": { "messages": [...], "hasMore": true } }
// Session đổi (New chat / đổi hội thoại) -> phone xoá chat cũ
{ "type": "ext_session_changed", "data": { "sessionId": "<uuid>|null" } }
{ "type": "ext_prompt_result", "data": { "id": "<uuid>", "ok": true, "error": null } }
{ "type": "ext_status", "data": { "pinned": true, "pinnedTabId": 123, "processing": false, "processingMessage": "", "automation": false } }
{ "type": "ext_tab_changed", "data": { "pinnedTabId": 123, "tabTitle": "...", "tabUrl": "..." } }
// Processing = luồng cũ đang chuyển payload cho terminal (mirror từ sticky toast 'runctx-progress')
{ "type": "ext_processing_changed", "data": { "processing": true, "message": "Processing..." } }
{ "type": "ext_automation_changed", "data": { "enabled": true } }
{ "type": "ext_pong" }              // trả lời ext_ping
```

**Server → Phone (các message bổ sung):**
```jsonc
{ "type": "ext_processing_changed", "data": { "processing": true, "message": "Processing..." } }
{ "type": "ext_automation_changed", "data": { "enabled": true } }
{ "type": "full_history", "data": { "sessionId": "<uuid>", "messages": [...] } }
{ "type": "history_batch", "data": { "messages": [...], "hasMore": true } }
{ "type": "session_changed", "data": { "sessionId": "<uuid>|null" } }
```

**Heartbeat:** server gửi `ext_ping` mỗi 20s. Miss 2 lần liên tiếp (40s) → coi như extension disconnect, set `bridge_status.connected=false`, push cho mọi phone.

**Giới hạn kích thước & backpressure:**
- `chat_snapshot` chỉ chứa **N message gần nhất** (mặc định 50), có field `hasMore: true/false` để phase sau làm load-more.
- WS `max_size` = 1MB (set trong `websockets.serve()`). Message vượt → `websockets` đóng WS code 1009. Extension cắt snapshot còn ≤ 50 message và ≤ 900KB trước khi gửi; server cắt thêm 1 lần (chốt chặn).
- Prompt từ phone giới hạn 10.000 ký tự (xem §6.3).

## 5. Luồng hoạt động

### 5.1. Phone mở web
1. Phone GET `/` (kèm `?token=...`) → server validate token → serve `index.html`
2. `app.js` mở WS `/ws?token=...`
3. Server chấp nhận, gửi `bridge_status` (extension có đang kết nối không)
4. Server chủ động gửi `ext_request_snapshot` tới extension
5. Extension scrape DOM DeepSeek (tab pinned) → trả `ext_snapshot`
6. Server forward → phone render chat mirror

### 5.2. Phone gõ prompt + Send
1. `app.js` sinh `id` (uuid) → gửi `{type:"send_prompt", data:{id, text}}`
2. **Server check sớm** (không cần hỏi extension):
   - Ext offline → trả `prompt_ack {id, ok:false, reason:'ext_offline'}`, dừng.
   - Prompt rỗng → `reason:'empty'`; quá dài → `reason:'too_long'`.
   - Nếu OK → forward `{type:"ext_send_prompt", data:{id, text}}` tới extension.
   - **Lưu ý:** processing (luồng cũ đang chạy) **KHÔNG** chặn prompt — input mobile luôn dùng được.
3. Extension tìm tab **pinned** (không fallback active) → content script:
   - `adapter.getChatInput()` lấy textarea
   - `adapter.insertText(textarea, text)` điền prompt
   - `adapter.getSendButton().click()` gửi
4. Extension trả `ext_prompt_result {id, ok, error}` → server forward `prompt_ack {id, ok}` → phone match id, hiện toast
5. Poll snapshot tiếp theo sẽ cập nhật chat mirror

**Tóm tắt 2 nhánh ack:** (a) server reject sớm khi ext offline/busy — không tới extension; (b) ext xử lý xong → trả kết quả → server relay.

### 5.3. Extension không kết nối (laptop chưa bật / extension chưa load)
- Phone vẫn mở được UI, nhưng `bridge_status.connected = false`
- Header hiện **chấm tròn đỏ** (status dot) — không dùng text để tránh co giật layout; footer disable nút Send.

### 5.3b. Đọc full lịch sử từ IndexedDB (thay cho virtual-list DOM)

DeepSeek dùng virtual list (`.ds-virtual-list`) — DOM chỉ render ~5 message quanh viewport. Để có **toàn bộ lịch sử**, extension đọc thẳng **IndexedDB** của DeepSeek:

- **DB:** `deepseek-chat` — **Store:** `history-message`
- **Key:** `<session-id>` (UUID khớp URL `/a/chat/s/<uuid>`)
- **Value:** `{ data: { chat_session, chat_messages: [{ message_id, role: USER|ASSISTANT, fragments: [{ type: REQUEST|RESPONSE, content }] }] } }`
- `content.js` expose `readFullHistoryFromIDB(sessionId)` + `getCurrentSessionId()`.
- `mobile-bridge.js` gọi khi session đổi → gửi `ext_full_history` (tối đa 200 message gần nhất, ≤ 700KB) → server forward `full_history` → mobile render đè.
- **Fallback:** DOM scrape + `request_more_history` (nút "Tải tin cũ hơn") vẫn giữ cho session không có trong IDB.
- **Markdown:** content là markdown thô → render đơn giản (escape HTML + `<br>` + code fence ```...```).
- **Merge thay vì Replace (quan trọng):** sau khi đã có full history (`state.hasFullHistory = true`), `chat_snapshot` realtime (poll 1.5s) **KHÔNG xoá** `chatOutput` — chỉ **append message mới** chưa có. Tránh mất scroll + mất lịch sử khi extension đang chạy task (processing/streaming). Khi chưa có full history thì vẫn replace toàn bộ (behavior cũ).

### 5.4. Edge cases & reliability

| Tình huống | Xử lý |
|---|---|
| **Tab pinned bị đóng / bỏ ghim** | `background.js` xoá `pinnedTabId` khi tab đóng. Chỉ tab pinned mới giữ WS `/ext` nên WS đóng → server set `bridge_status.connected=false` → phone hiện OFFLINE ("Laptop chưa bật extension hoặc chưa ghim tab"), disable Send |
| **Đổi tab pinned** | Tab cũ đóng WS, tab mới mở WS `/ext` → server thay kết nối (không flicker), push `ext_tab_changed` với id/title/url mới |
| **Luồng cũ đang xử lý (processing)** | Extension mirror sticky toast `runctx-progress` → push `ext_processing_changed {processing:true}`. Phone hiện banner ⏳ + chấm vàng, **input vẫn dùng được** (không chặn). |
| **Automation bật/tắt** | Phone bấm nút → `toggle_automation` → server `ext_set_automation` → `mobile-bridge` gọi `chrome.runtime.sendMessage(RUNCTX_TOGGLE_AUTOMATION)` → background dùng **chung logic với hotkey Ctrl+Shift+.** → broadcast `RUNCTX_SET_STATE` mọi tab → push `ext_automation_changed` cho phone. Đồng bộ 2 chiều. |
| **Phone mất mạng** | WS close → `app.js` auto-reconnect exponential backoff: 1s, 2s, 4s, 8s, max 30s. Retry vô hạn nhưng khi tab ẩn (`document.hidden`) → pause reconnect, resume khi tab active lại. Mở lại WS → server tự gửi snapshot mới |
| **Extension reload (SW restart)** | WS `/ext` close → server set `bridge_status.connected=false`, push cho mọi phone. Cleanup session ext cũ |
| **Heartbeat timeout** | Server ping ext mỗi 20s, miss 2 lần → coi như disconnect (xem §4.2) |
| **Phone reconnect** | Server tự gửi `bridge_status` + `chat_snapshot` + `full_history` + `ext_automation_changed` mới nhất, không cần phone request |
| **Full history vượt 1MB** | Extension cắt còn ≤ 200 message gần nhất + ≤ 700KB trước khi gửi `ext_full_history` (tránh WS đóng code 1009 → reconnect loop) |
| **New chat / đổi hội thoại** | Extension `detectSessionChange()` phát hiện session id đổi → gửi `ext_session_changed` → server clear cache (`last_full_history`, `last_snapshot`) → phone xoá chat + reset state → hiện empty. Session mới chưa có IDB cũng vẫn báo để clear chat cũ. |

## 6. Bảo mật

### 6.1. Token

- **Token:** sinh random 32 hex (128 bit) khi start server, in ra console kèm URL đầy đủ + QR code (ASCII).
- HTTP (phone) + kênh `/ws` dùng **phone-token**; kênh `/ext` dùng **ext-token**. Sai → 401 (HTTP) hoặc close 4401 (WS).
- Bind `0.0.0.0` nhưng **không** expose ra ngoài LAN (chỉ cùng subnet mới vào được).
- Token lưu trong `chrome.storage.local` của extension để `mobile-bridge.js` tự đọc — **không** hard-code.
- **Rotate:** token mới mỗi lần restart server (không persist).
- **Tradeoff:** token trong URL sẽ vào browser history của phone. Chấp nhận cho LAN (QR tiện). Server **không** log query string để tránh lộ token trong log file.

### 6.2. Rate limit & origin

- **Rate limit auth fail:** tối đa 5 lần sai token / IP / phút → block IP đó 60s.
- **WS Origin check:**
  - Kênh `/ws` (phone): bắt buộc `Origin` = `http://<lan-ip>:8899`. Origin khác **hoặc thiếu** → đóng WS (code 4403). Thiếu Origin bị từ chối vì browser WS luôn gửi Origin; nếu log server có warning `WS request without Origin header` lặp lại → kiểm tra browser client (một số PWA standalone/iOS cũ có thể không gửi).
  - Kênh `/ext` (extension): **KHÔNG** check Origin — vì service worker của Chrome extension không gửi header `Origin` (theo spec). Thay vào đó dùng **token riêng cho extension** (khác token phone), lưu trong `chrome.storage.local` của extension. Extension kết nối `ws://127.0.0.1:8899/ext?token=<ext-token>` — **cùng cơ chế query string** như phone. Server validate ext-token riêng, không dùng chung logic phone-token.
- **Hai token riêng biệt:** token phone (in ra QR/URL) và token extension (chỉ extension biết, in ra console khi start server để Dev copy vào storage). Cả hai rotate mỗi lần restart server.
- **HTTP:** chỉ serve `/` và static files (+ `/health`); không có endpoint ghi nào ngoài WS. Token chỉ bắt ở trang chính `/`; asset tĩnh (css/js) do trình duyệt tự tải nên không mang `?token=` và không có `Origin` → không bắt token/Origin. Origin check chỉ áp dụng cho `/ws`.
- **Rate limit:** IP đang bị chặn nhận 429 (HTTP) hoặc close 4429 (WS); server log cảnh báo khi chặn (chỉ log IP, không log token). Khi user mở trang chính `/` mà đang bị chặn, server trả trang HTML thông báo "Tạm khoá, đợi 60s" thay vì plain text — để user biết lý do, không tưởng nhầm app hỏng.
- **Kênh `/ext` chỉ nhận từ loopback** (`127.0.0.1` / `::1`): server bind `0.0.0.0` nên nếu không chặn, máy khác trong LAN có thể dò ext-token. IP khác → đóng WS (code 4403).

### 6.3. Phòng chống lạm dụng

- Prompt từ phone chỉ được inject vào tab pinned — không có cách chạy shell/lệnh tùy ý.
- Payload prompt bị giới hạn độ dài (vd 10.000 ký tự) để tránh spam.

## 7. Giới hạn phạm vi (v1)

- **Chỉ DeepSeek** (đúng scope tab Chat hiện tại). Adapter khác mở rộng sau.
- **Chỉ tab pinned.** KHÔNG fallback sang tab active. Nếu chưa ghim tab nào → mobile hiện "Chưa ghim tab nào", disable Send.
- **Không** mirror thao tác ngược (laptop → phone) ngoài snapshot chat + full history.
- Menu drawer mới có **Chat view**; Project view để phase sau.
- Không hỗ trợ upload file / ảnh từ phone.
- **Markdown rendering đơn giản** — bold/italic/list chưa support đầy đủ (chỉ escape + `<br>` + code fence).
- **Full history** giới hạn 200 message gần nhất / 700KB (tránh vượt WS 1MB).

## 8. Tái sử dụng code từ extension

Mobile là web app độc lập, **không kế thừa trực tiếp** DOM/JS của extension popup (khác môi trường: `chrome.*` API vs WebSocket). Tuy nhiên tái sử dụng được **logic thuần** và **design tokens**.

### 8.1. Nguyên tắc

**Cách 1 — Copy token + hàm thuần, viết lại DOM** (đã chọn cho v1):
- `mobile/static/tokens.css` — copy CSS variables (màu, spacing, radius) từ `runctx-extension/popup/base.css`; `style.css` `@import` file này.
- `mobile/static/utils.js` — copy các hàm thuần không phụ thuộc `chrome.*`:
  - `sanitizeChatHtml()` — từ `content.js` (whitelist tag/attr cho chat).
  - `classifyLine()` — từ `popup/terminal.js` (nếu làm Terminal view sau).
  - `estimateTokens()` — từ `popup/tokens.js` (nếu hiển thị token count).
- Layout/DOM viết mới hoàn toàn cho mobile.

**Không chọn Cách 2 (shared folder)** ở v1 vì:
- Extension load file ngoài `runctx-extension/` phải khai báo `web_accessible_resources` — phức tạp.
- Mobile server serve static từ `mobile/static/` — cần symlink/copy.
- Chưa đáng đánh đổi cho v1.

### 8.2. Bảng tái sử dụng

| Thành phần | Nguồn | Cách dùng trên mobile |
|---|---|---|
| Design tokens (màu, spacing) | `popup/base.css` | Copy vào `mobile/static/tokens.css` |
| `sanitizeChatHtml()` | `content.js` | Copy vào `mobile/static/utils.js` |
| `classifyLine()` | `popup/terminal.js` | Copy khi làm Terminal view |
| `isNearBottom()` (auto-scroll) | `popup/chat.js` | Copy logic, viết lại cho DOM mobile |
| Adapter API (`getChatInput`, `insertText`, `getSendButton`) | `adapters/deepseek.js` | **Không copy** — chạy trên laptop qua extension, mobile gọi qua WS |
| `pinnedTabId` logic | `background.js` | **Không copy** — extension tự xử lý, mobile chỉ nhận `bridge_status` |

### 8.3. Đồng bộ khi extension đổi token

- Khi đổi token ở `popup/base.css`, phải **sync thủ công** sang `mobile/static/tokens.css`.
- Ghi chú ở đầu `mobile/static/tokens.css`: `/* SYNC with runctx-extension/popup/base.css */`.
- **Rủi ro drift:** nếu base.css đổi mà mobile quên sync → lệch màu. Giảm thiểu bằng:
  - Script `mobile/scripts/sync-tokens.py` (phase 2): đọc `popup/base.css` → generate `mobile/static/tokens.css`. `style.css` sẽ `@import url('tokens.css')`.
  - Ghi hash của `base.css` vào comment `mobile/static/tokens.css`; script CI (nếu có) check khớp.
  - Chưa làm ngay phase 1, đưa vào Roadmap.

## 9. Yêu cầu môi trường

- Python 3.8+ (cùng venv của dự án)
- Thư viện: `websockets` (thêm vào `mobile/requirements.txt`)
- Laptop + phone **cùng mạng WiFi/LAN**
- Extension đã load trong Chrome (Developer mode)

## 10. Cách chạy

```bash
# 1) Cài dependency (1 lần)
python3 -m pip install -r mobile/requirements.txt

# 2) Chạy server
python3 mobile/server.py

# Output:
#   Mobile:  http://192.168.1.42:8899/?token=ab12...ef34
#   QR code (ASCII)
#   Waiting for extension...

# 3) Load extension trong Chrome (chrome://extensions → Load unpacked → runctx-extension/)

# 3.5) Copy ext-token từ console server vào chrome.storage.local của extension
#      (DevTools → Application → Storage → Local Storage → key: mobile_ext_token)
#      Hoặc dùng nút "Set token" trong popup extension (nếu có ở Phase 3)

# 4) Điện thoại mở URL ở output (hoặc quét QR)
```

### 10.1. Chạy qua Cloudflare Tunnel (WSL2 / ngoài LAN)

Nếu server chạy trong WSL2 hoặc muốn truy cập từ ngoài LAN, dùng Cloudflare Quick Tunnel:

```bash
# Cài cloudflared (1 lần)
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared
chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared

# Chạy server + tunnel cùng lúc (script tự parse URL + set env + in QR)
bash mobile/run_with_tunnel.sh
```

Script sẽ in ra URL dạng `https://xxx.trycloudflare.com/?token=...` kèm QR — quét là xong.

**Biến môi trường (nếu chạy thủ công, không dùng script):**
- `MOBILE_PUBLIC_URL=https://xxx.trycloudflare.com` — banner + QR dùng URL này.
- `MOBILE_ALLOWED_ORIGINS=https://xxx.trycloudflare.com` — whitelist Origin cho WS `/ws` (browser gửi Origin là domain tunnel, khác host localhost → cần whitelist).

**Lưu ý:**
- Quick Tunnel URL **đổi mỗi lần restart cloudflared** → mỗi lần chạy phải dùng URL mới.
- Tunnel public ra internet — token trong URL là lớp bảo vệ duy nhất. Không chia sẻ URL cho người lạ.

## 11. Giao diện Mobile (UI spec)

### 11.1. Nguyên tắc thiết kế

- **Mobile-first, full màn hình** — không cuộn trang ngoài, chỉ body cuộn.
- **3 vùng cố định:** Header (top) — Body (giữa, scroll) — Footer (bottom).
- **Theme tối** mặc định, đồng bộ token màu với extension (`--bg`, `--fg`, `--success`, `--danger`...).
- **Touch-friendly:** nút tối thiểu 44×44px, tap target rộng, font input ≥16px (tránh iOS zoom).
- **Safe area:** padding `env(safe-area-inset-*)` cho iPhone tai thỏ.
- **1 tay dùng được:** nút Send + input ở nửa dưới, ngón cái với tới.

### 11.2. Wireframe

```
┌─────────────────────────────────────┐
│ ☰   Sonsery Flow        🟢 ONLINE  │  ← header (56px, fixed)
├─────────────────────────────────────┤
│                                     │
│  ┌ AI Assistant ──────────────┐    │  ← body (flex-1, scroll)
│  │ Nội dung trả lời...        │    │
│  └────────────────────────────┘    │
│                                     │
│              ┌ You ──────────┐      │
│              │ Prompt đã gửi │      │
│              └───────────────┘      │
│                                     │
│  ┌ AI Assistant ──────────────┐    │
│  │ ...                        │    │
│  └────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│ ┌───────────────────────┐  ┌─────┐ │  ← footer (fixed)
│ │ Gõ prompt...          │  │  ➤  │ │
│ └───────────────────────┘  └─────┘ │
└─────────────────────────────────────┘
```

### 11.3. Header

| Vị trí | Thành phần | Hành vi |
|---|---|---|
| Trái | Nút `☰` (icon SVG) | Mở/đóng drawer menu |
| Giữa-trái | Text **"Sonsery Flow"** + subtitle | Tĩnh, không bấm |
| Phải | **Nút Automation** (icon power) | Bật/tắt automation — gạch chéo khi OFF, xanh khi ON |
| Phải | **Nút Refresh** (icon SVG) | Force fetch snapshot |
| Phải (ngoài cùng) | **Status dot** | Chấm tròn 12px đổi màu (không text, tránh co giật) |

- Subtitle nhỏ dưới tên: tên tab pinned (vd `DeepSeek`), hoặc message processing/trạng thái.
- **Status dot** (hitbox 36px, chấm 12px): 🟢 xanh + pulse = online; 🟡 vàng + pulse nhanh = processing; 🟡 vàng = no tab; 🔴 đỏ = offline; ⚪ xám = chưa kết nối.
- **Nút Automation**: chỉ tab pinned mới toggle được; đồng bộ 2 chiều với hotkey `Ctrl+Shift+.` trên laptop.
- **Nút Refresh** disabled khi bridge OFFLINE.

### 11.4. Body — Chat mirror

- Render `messages[]` từ `chat_snapshot`, dùng **đúng sanitize** của `content.js` (whitelist tag).
- **Message bubble:**
  - `AI Assistant`: căn trái, nền xám nhạt, có label role nhỏ phía trên.
  - `You`: căn phải, nền accent, label role nhỏ.
- **Auto-scroll xuống đáy** khi có message mới, trừ khi user đang kéo lên xem (giống logic `isNearBottom` của `chat.js`).
- **Trạng thái rỗng:** icon chat + text `No messages yet. Mở DeepSeek trên laptop đi đại ca.`
- **Loading:** skeleton 3 dòng khi chờ snapshot đầu tiên.
- **Code block:** font mono, cuộn ngang, nút copy (nice-to-have).

### 11.5. Footer — Input + Send

```
┌─────────────────────────────┐  ┌──────┐
│ Gõ prompt...                │  │  ➤   │
└─────────────────────────────┘  └──────┘
```

- **Input:** `textarea` auto-resize (1–5 dòng), placeholder `Gõ prompt...`.
- **Send button:** icon mũi tên, disabled khi input rỗng HOẶC bridge OFFLINE HOẶC tab busy.
- **Enter:** gửi (trên mobile ít dùng, nhưng hỗ trợ).
- **Sau khi Send:** input clear ngay, hiện toast `Đã gửi tới laptop ✓`.
- **Khi tab busy** (`adapter.getBusyReason()`): disable Send + hiện text `DeepSeek đang xử lý...`.

### 11.6. Drawer menu (trượt từ trái)

Mở khi bấm `☰`, overlay mờ phía sau, đóng khi bấm overlay hoặc nút X.

```
┌──────────────────┐
│ Sonsery Flow   ✕ │
├──────────────────┤
│ 💬 Chat       ●  │  ← view hiện tại (highlight)
│ 📁 Project       │  ← disabled ở v1 (gray + "soon")
├──────────────────┤
│ ⚙️ Settings      │  ← (phase sau)
└──────────────────┘
```

- Item đang active có dấu `●` + nền sáng.
- Item chưa làm (Project) hiện mờ + tag `soon`.
- **Không có Refresh trong drawer** — mỗi view có nút Refresh riêng ở header (§11.3).

### 11.7. Màu sắc & typography

| Token | Giá trị (dark) | Dùng cho |
|---|---|---|
| `--bg` | `#0f1115` | nền chính |
| `--surface` | `#171a21` | bubble AI, header/footer |
| `--surface-2` | `#1f232b` | hover, drawer |
| `--fg` | `#e6e8eb` | text chính |
| `--muted` | `#8b929c` | label role, subtitle |
| `--accent` | `#4f8cff` | bubble You, nút Send |
| `--success` | `#22c55e` | badge ONLINE |
| `--danger` | `#ef4444` | badge OFFLINE |
| `--radius` | `12px` | bubble, button |

- Font: system stack (`-apple-system, Segoe UI, Roboto...`).
- Input font-size ≥16px (tránh iOS auto-zoom).

### 11.8. Hành vi responsive

- **Portrait (chính):** layout như wireframe.
- **Landscape / tablet (≥640px):** body rộng hơn, bubble max-width 70%, drawer vẫn overlay.
- **Desktop browser:** vẫn chạy được (để test), nhưng tối ưu cho mobile.

### 11.9. Trạng thái UI

| Trạng thái | Status dot | Body | Footer |
|---|---|---|---|
| Chưa kết nối server | 🔴 đỏ | skeleton | disabled |
| Server OK, extension offline | 🔴 đỏ | "Laptop chưa bật extension" | disabled |
| Extension OK, chưa có tab pinned | 🟡 vàng | "Chưa ghim tab nào" | disabled |
| Tab pinned, đang chat | 🟢 xanh + pulse | chat mirror + full history | enabled |
| Tab pinned, luồng cũ processing | 🟡 vàng + pulse nhanh | chat mirror + banner ⏳ | **enabled** (không chặn) |

- Nút **cuộn xuống cuối** (floating, fixed góc phải trên footer): hiện khi user không ở gần đáy.
- Nút **Tải tin cũ hơn** ở đầu chat: chỉ hiện khi session không có trong IDB (fallback).

### 11.10. Keyboard & scroll handling (mobile)

- **Viewport height:** dùng `100dvh` thay `100vh` (tránh thanh địa chỉ iOS che).
- **Keyboard che input:** dùng `VisualViewport API` — khi keyboard mở (`innerHeight - vv.height > 100`), thêm class `keyboard-open` cho body → CSS đẩy footer lên (`padding-bottom: 30px`). Khi đóng, bỏ class. Hỗ trợ: iOS Safari 13+, Chrome Android 62+.
- **Safe area:** footer `padding-bottom: max(12px, env(safe-area-inset-bottom))` cho iPhone tai thỏ.
- **Scroll conflict iOS:** tránh `position: fixed` cho cả header+footer nếu body scroll gây rubber-band. Dùng `overflow: hidden` trên body, chỉ cho `#chatViewport` scroll (`-webkit-overflow-scrolling: touch`).
- **Drawer mở:** set `body { overflow: hidden }` để body không scroll phía sau drawer.
- **Auto-scroll:** giống `chat.js` — chỉ auto-scroll xuống đáy nếu user đang ở gần đáy (tránh nhảy khi user đang đọc tin cũ).

## 12. Roadmap

- [x] **Phase 1** — `mobile/server.py`: HTTP static + WS + token (phone + ext riêng) + QR. Rate limit + origin check đã cài skeleton trong `session.py` + `server.py`.
- [x] **Phase 2** — `mobile/static/`: UI mobile-first (header/body/footer/drawer) + `tokens.css` (sync thủ công, chưa làm `sync-tokens.py`)
- [x] **Phase 3** — `runctx-extension/mobile-bridge.js`: WS client + relay
- [x] **Phase 4** — Chat mirror realtime + **full history từ IndexedDB**
- [x] **Phase 5b** — Automation toggle (mobile + hotkey đồng bộ 2 chiều), processing indicator (mirror sticky toast luồng cũ), Cloudflare Tunnel + QR + alias `sm`, ô nhập ext-token trong popup Settings, cache-busting tự động, nút cuộn xuống cuối
- [x] **Phase 5** — Prompt injection (gõ → send trên laptop)
- [x] **Phase 6** — Drawer menu (Chat active). Project view chỉ có placeholder "soon" — cần giao thức lấy dữ liệu project, để v2 (§7).
- [x] **Phase 7** — Hardening: rate limit block IP (429 / close 4429), origin check `/ws`, `/ext` chỉ loopback, giới hạn snapshot, auto-reconnect, log block IP. Còn lại: test trên thiết bị thật (tự test).
