# UI — Tab Flow

> Tab mặc định (active khi mở panel). Chứa điều khiển chính của workflow.

---

## 1. Vị trí & container

- Wrapper: `<div id="tab-flow" class="tab-content active">`.
- Khi chuyển tab khác, `#tab-flow` mất class `.active`.

---

## 2. Thành phần (top → bottom)

### 2.1 Manual Controls (`#manualControls`)

- **Chỉ hiện khi Automation = OFF** (`display: block`), ẩn khi ON (`display: none`).
- Điều khiển bởi `updateManualControls()` trong `popup/tabs.js`.
- Grid 3 cột bằng nhau, gap 8px. 3 nút `.action-btn`:
  - `#copyBtn` — "📋 Copy": tìm code block runctx mới nhất trong message assistant của AI, copy vào clipboard. Nếu không thấy → toast warn "No runctx payload found".
  - `#pasteBtn` — "📥 Paste": đọc clipboard, inject vào input chat AI (qua `DomTransport.inject` hoặc fallback `AdapterRegistry.pasteTextToChat`).
  - `#sendBtn` — "🚀 Send": gọi `AdapterRegistry.clickSendButtonWhenReady()` để gửi message.
- Cả 3 nút đều `disabled` trong lúc xử lý để tránh double-click.

### 2.2 Automation toggle

- Row `.row` gồm label + switch.
- Label: **Automation** / sub "Enable full automation".
- Switch: `<input id="automation" type="checkbox">` + `.slider`.
- On change → `sendStateToTab()` (trong `popup/actions.js`):
  - Lưu `enabled` vào storage.
  - Gửi `RUNCTX_SET_STATE` cho content script tab hiện tại.
  - Cập nhật `#statusEl`:
    - ON: "Connected to this tab. Start watchctx in terminal."
    - OFF: "Paused."
    - Lỗi kết nối: "Could not connect to this tab. Reload the page and try again."
  - Gọi `renderBadge()` → cập nhật header badge + ẩn/hiện manual controls.

### 2.3 Clear Tools

- Row `.row`: label **Clear Tools** / sub "Clear clipboard & result state".
- Nút `#clearToolsBtn` `.action-btn danger` — "🧹 Clear".
- Hành vi khi bấm:
  1. `navigator.clipboard.writeText("")` (browser side).
  2. Xoá clipboard trong page (executeScript).
  3. Gọi `POST http://127.0.0.1:8765/result/consume` để xoá result phía watchctx.
  4. Xoá `payloadCount`, `resultCount`, `lastPayloadAt`, `lastResultAt` khỏi storage.
  5. Toast success "🧹 Cleared clipboard & watchctx result" + `render()` lại.
- Trong lúc chạy: `disabled = true`, text đổi thành "⏳ ..."; xong trả về "🧹 Clear".

### 2.4 Tab Role — setup once per tab

- Section có border-top, heading nhỏ muted: "🎯 Tab Role — setup once per tab".
- `.role-buttons` chứa 2 nút `.role-btn`:
  - `#setDevBtn` class `dev` — "👨‍💻 Set Dev".
  - `#setReviewerBtn` class `reviewer` — "🔍 Set Reviewer".
- **Toggle behavior**: click khi role hiện tại của tab **đã là role đó** → unset. Click role khác → set role mới (ghi `{ role, sessionUrl }` vào `tabRoles[tabId]`, và `tabUrls[role] = tab.url`).
- Nút nào đang active có class `.active` (do `renderRoleStatus()` set).
- `#roleStatus` (dòng dưới, 11px muted): chứa `.role-indicator` (dot) + text:
  - Role `dev` → "Dev (ID: xxxx)" (4 ký tự cuối UUID session hoặc 4 số cuối tabId).
  - Role `reviewer` → "Reviewer (ID: xxxx)".
  - Chưa set → "Not set (ID: xxxx)".
- Indicator class: `.role-indicator.dev` / `.role-indicator.reviewer` / `.role-indicator.none`.

### 2.5 Inject Context

- Section border-top, heading "📝 Inject Context".
- Row flex: `<select id="injectSelect">` + nút `#injectBtn` `.action-btn primary` — "Inject".
- Options của select:
  - `agentctx` → "🤖 Agent" (default).
  - `dev` → "👨‍💻 Dev".
  - `reviewer` → "🔍 Reviewer".
- Hành vi khi bấm Inject:
  1. Lấy nội dung tương ứng từ `prompts.js` (`AGENTCTX_CONTENT` / `DEV_CONTENT` / `REVIEWER_CONTENT`).
  2. Append `[ENV: ...]` nếu env settings khác `auto` (xem `UI-SETTINGS.md`).
  3. Gửi `RUNCTX_TRACK_PAYLOAD` để tính token.
  4. Inject vào input AI qua `injectContext()`. Nếu fail → copy vào clipboard.
  5. Toast kết quả: success "✅ <label> (N tokens)" hoặc info "📋 <label> copied (N tokens)".

### 2.6 Pin Tab

- Nút `#pinTabBtn` `.action-btn` — "📌 Pin Tab" / "📌 Unpin Tab".
- Bấm khi chưa pin → pin tab hiện tại (`pinnedTabId = tab.id`), toast "📌 Pinned to this tab!".
- Bấm khi đã pin → unpin (`pinnedTabId = null`), toast "Tab unpinned. All tabs will run automation.".
- Style khi pinned (do `renderPinBtn()` set inline): background `rgba(56,189,248,0.25)`, border `rgba(56,189,248,0.6)`. Khi chưa pin: background `rgba(148,163,184,0.08)`, border `var(--border)`.

---

## 3. Trạng thái & vòng đời

- `render()` (`popup/tabs.js`) đọc storage và set lại: automation checkbox, badge, pin button, role status, settings UI.
- Panel chạy `setInterval(render, 1000)` và re-render role khi nhận message `RUNCTX_ROLE_CHANGED` (do background gửi khi tab đổi URL).
- Khi panel mở, `autoCollapseSidebar()` gọi để thu gọn sidebar của site AI (nếu adapter hỗ trợ) — không ảnh hưởng UI panel.

---

## 4. Ràng buộc cho redesign

- Giữ các ID: `manualControls`, `copyBtn`, `pasteBtn`, `sendBtn`, `automation`, `clearToolsBtn`, `setDevBtn`, `setReviewerBtn`, `roleStatus`, `injectSelect`, `injectBtn`, `pinTabBtn`.
- Trạng thái disabled/active của nút phải phản ánh đúng các class/logic đã có (`disabled`, `.active`, `.danger`, `.primary`).
- Manual controls PHẢI ẩn khi `#automation` checked — logic dựa vào `style.display`.
