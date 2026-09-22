# Multi-Agent (Dev ↔ Reviewer) — Switch tab & cơ chế manual

> Mô tả mô hình 2 agent (Dev / Reviewer) chạy trên 2 tab, cơ chế switch tab tự động qua payload `switch`, và các thao tác manual (retry switch, đổi role). Ngày tạo: 2026-09-20.

---

## 1. Tổng quan

Multi-agent biến 2 tab AI Chat thành 2 vai trò:

- **Dev** — implement code, verify, gửi `switch` sang Reviewer khi xong.
- **Reviewer** — chỉ đọc, review, gửi `switch` ngược lại Dev với feedback.

Luồng switch dùng chung pipeline với automation payload (clipboard → watcher), **không** đi qua `watchctx` vì `switch` không phải tool terminal. Thay vào đó content script tự parse payload `switch` và nhờ background chuyển tab + inject message.

---

## 2. Hai prompt cho 2 role

**File:** `prompts/dev.txt`, `prompts/reviewer.txt` (được sync sang `runctx-extension/popup/prompts.js` bởi `sync-prompts.py`).

### Dev
- Có đủ 4 tool cơ bản + tool thứ 5 `switch`.
- Chỉ gửi `switch` sau khi implement + verify xong.
- Message phải self-contained: `TASK / REQUIREMENTS / IMPLEMENTED / FILES / VERIFICATION / REVIEW FOCUS`.
- Là người **chịu trách nhiệm báo cáo hoàn thành task** cuối cùng.

### Reviewer
- **Chỉ được dùng `shell` + `read`**, KHÔNG có `replace` / `write`.
- Bắt buộc investigate trước khi kết luận.
- Kết thúc task **luôn** bằng payload `switch` gửi về Dev:
  - Có issue → checklist `[file:line] vấn đề → fix` + switch.
  - Không issue → text xác nhận + switch.
- Định dạng switch:

```json
{"id":<unix_ms_now>,"tool":"switch","target":"dev","message":"REVIEW FEEDBACK:\n\nISSUES FOUND:\n- [src/app.js:42] ...\n\nPASSED CHECKS:\n- ...\n\nREVIEW CONCLUSION:\n- ..."}
```

---

## 3. Payload `switch`

Shape:

```json
{ "id": <unix_ms_now>, "tool": "switch", "target": "dev|reviewer", "message": "<self-contained>" }
```

- `id` bắt buộc (dùng làm hash dedup).
- `tool` (hoặc legacy `type`) = `switch`.
- `target` = role đích.
- `message` = nội dung inject sang tab đích.

`PayloadDetector.hasRunctxToolDeclaration()` nhận cả `tool: switch` lẫn `type: switch` (JSON + YAML).

---

## 4. Luồng switch tự động

**Trigger:** `content.js::startPayloadInterval()` → `PayloadWatcher.copyPayloadIfNeeded({ onSwitch: handleSwitchPayload })`.

1. `getLastPayloadBlock()` trả payload mới nhất. Nếu là `switch` (theo `parsed.type === "switch" || parsed.tool === "switch"`):
   - Gọi `handleSwitchPayload(payload)` thay vì copy clipboard.
2. `handleSwitchPayload()` (content.js):
   - Toast `🔄 Switching to <target>...`.
   - `chrome.runtime.sendMessage({ type: "RUNCTX_SWITCH_TAB", target, message })` → background.
   - Mark key `id:<id>` (hoặc `h:<hash content>` nếu thiếu id) vào queue `processedPayloadKeys` (per-tab, FIFO 100) → dedup, không bắt lại payload này.
3. `background.js::handleSwitchTab(target, message)`:
   - Đọc `tabUrls[target]` từ storage (URL pattern đã lưu khi set role).
   - Tìm tab khớp URL → `chrome.tabs.update({ active: true })`.
   - Ghi `pinnedTabId = targetTabId` (pin của extension, không phải Chrome native pin).
   - Re-check URL lần cuối trước persist (race-hardening) → cập nhật `tabRoles[targetTabId] = { role: target, sessionUrl: finalUrl }` + `tabUrls[target] = finalUrl`.
   - Nếu `message` không rỗng:
     - `chrome.scripting.executeScript` inject message vào composer tab đích (DomTransport → fallback selector generic).
     - Sau `switchSendDelayMs` (base 500ms, scale speed): `AdapterRegistry.clickSendButtonWhenReady()` auto-send.
   - Trả `{ok: true, tabId}`.
4. Background cũng gọi `chrome.tabs.update({ active: true })` → tab đích hiện lên. Content script bên đó tiếp tục tick payload để bắt payload mới.

Sau switch:
- Tab Dev/Reviewer đổi vai → user không cần click tay.
- `pinnedTabId` chuyển sang tab đích → watcher tab cũ dừng, watcher tab mới bật.

---

## 5. Role binding & auto-unset

**File:** `runctx-extension/background.js`, `popup/roles.js`.

### Cấu trúc storage
- `tabRoles[tabId] = { role: "dev"|"reviewer", sessionUrl: "<url lúc set>" }`.
- `tabUrls[role] = "<url>"` (lookup nhanh cho `handleSwitchTab`).
- Legacy entries có thể là string `"dev"` — `normalizeRoleEntry()` / `normalizeRole()` xử lý cả 2.

### Auto-unset khi URL đổi
- `chrome.tabs.onUpdated` → `handleTabUrlChange(tabId, newUrl)`:
  - Nếu `entry.sessionUrl` khác `newUrl` (user bấm "New chat" trên DeepSeek, SPA đổi route) → **coi như không còn cùng chat**.
  - Xoá `tabRoles[tabId]` và `tabUrls[role]` (chỉ nếu khớp sessionUrl cũ).
  - Broadcast `RUNCTX_ROLE_CHANGED` để popup re-render.
- Legacy entry không có `sessionUrl` → bỏ qua (không so được).

### Auto-clean khi tab đóng
- `chrome.tabs.onRemoved`:
  - Xoá `tabRoles[tabId]` nếu có role.
  - Xoá `tabUrls[role]` **chỉ khi** `sessionUrl` khớp (tránh xoá nhầm entry của tab khác cùng role).
  - Nếu tab vừa đóng là `pinnedTabId` → clear `pinnedTabId` để mobile không target vào tab chết.

---

## 6. Cơ chế manual

### 6.1 Set / unset role

**File:** `popup/actions.js::setupRoleButtons()`, `popup/roles.js::setTabRole()`.

- Nút `#setDevBtn` / `#setReviewerBtn`: toggle role cho tab đang active.
- Nếu tab đã có role đó → unset (xoá `tabRoles` + dọn `tabUrls[role]` nếu khớp sessionUrl).
- Nếu chưa → `setTabRole(role)`:
  - `roles[tab.id] = { role, sessionUrl: tab.url }`.
  - `urls[role] = tab.url` (full URL, không cắt).
  - Re-render `#roleStatus`.

### 6.2 Manual switch (jump tab)

**File:** `popup/actions.js::setupSwitchRoleButton()`.

- Nút `#switchRoleBtn`: dùng `data-target` (do `renderRoleStatus` set dựa trên role hiện tại):
  - current = `dev` → target = `reviewer`, label "To Reviewer".
  - current = `reviewer` → target = `dev`, label "To Dev".
  - current = none → disabled, label "Switch".
- Gửi `RUNCTX_SWITCH_TAB` với `message: ""` → **chỉ jump tab**, không inject message.
- Dùng khi user muốn xem tab kia mà không muốn AI gửi nội dung.

### 6.3 Manual retry switch

**File:** `popup/actions.js::setupRefreshSwitchButton()`, `content.js` handler `RUNCTX_REFRESH_SWITCH`.

- Nút `#refreshSwitchBtn`: chỉ enable khi tab hiện tại có role (`renderRoleStatus` set `disabled` + `title`).
- Gửi `chrome.tabs.sendMessage(tab.id, { type: "RUNCTX_REFRESH_SWITCH" })`.
- Content script:
  1. Guard `pendingSwitchTick` — tránh chạy chồng.
  2. `PayloadDetector.getLastPayloadBlock()` lấy payload **cuối cùng** trong chat.
  3. Parse JSON; kiểm tra `parsed.type === "switch" || parsed.tool === "switch"`. Nếu không phải → trả lỗi `"Last payload is not a switch"`.
  4. `handleSwitchPayload(payload)` → chạy lại pipeline switch (§4).
- **Dùng khi**: switch payload bị mất do side panel reload / service worker restart; content script không tự bắt được vì key đã nằm trong queue `processedPayloadKeys` nhưng tab chưa đổi.
- **Lưu ý**: `handleSwitchPayload` KHÔNG check queue trước khi chạy → manual retry coi như force, luôn switch lại được bất kể key đã có trong queue hay chưa. Sau khi switch thành công vẫn `markPayloadProcessed(key)` (refresh vị trí trong queue).

### 6.4 Inject context thủ công

**File:** `popup/actions-inject.js::setupInjectButton()`.

- Select `#injectSelect` chọn `agentctx` / `dev` / `reviewer`.
- `injectBtn` build context text từ `AGENTCTX_CONTENT` / `DEV_CONTENT` / `REVIEWER_CONTENT` (fallback inline nếu rỗng).
- Append `buildEnvironmentContext(settings)` nếu có non-auto setting.
- Track tokens → `injectContext(tab.id, contextText)` (DomTransport → fallback).
- Fail → copy clipboard để user tự paste.

### 6.5 Skills (inject thêm)

**File:** `popup/skills.js`.

- 3 skill: `Dev Agent`, `Reviewer Agent`, `Payload Generator`.
- Click → lấy `getCurrentInputContent(tab.id)` trước → **append** skill sau content hiện có (không override).
- Inject qua `injectContext()`.

---

## 7. Sơ đồ switch

```
Tab Dev                          Background                      Tab Reviewer
  │                                  │                                │
  │ payload switch (target=reviewer) │                                │
  │──── handleSwitchPayload ────────▶│                                │
  │                                  │ lookup tabUrls[reviewer]       │
  │                                  │ tabs.update({active:true}) ───▶│
  │                                  │ storage.pinnedTabId = reviewer │
  │                                  │ executeScript inject(message) ─▶│
  │                                  │ setTimeout 500ms               │
  │                                  │ clickSendButtonWhenReady() ───▶│
  │                                  │                                │ AI nhận message
  │                                  │                                │ → sinh payload mới
  │                                  │◀─── watcher tick bên tab mới ──│
```

---

## 8. Manual vs Auto — bảng so sánh

| Thao tác | Auto | Manual |
|---|---|---|
| Phát hiện switch payload | PayloadWatcher tick mỗi `PAYLOAD_INTERVAL_MS` | Bấm `#refreshSwitchBtn` → `RUNCTX_REFRESH_SWITCH` |
| Jump tab | `handleSwitchTab` từ payload | `#switchRoleBtn` → `RUNCTX_SWITCH_TAB` message rỗng |
| Inject message sang tab đích | Có, lấy từ `payload.message` | Không (message rỗng) |
| Auto-send sau inject | Có, `switchSendDelayMs` | Không |
| Set role | — | `#setDevBtn` / `#setReviewerBtn` |
| Inject context | — | `#injectBtn` + `#injectSelect`, hoặc Skills |

---

## 9. Edge cases & guards

- **URL đổi giữa switch và persist**: `handleSwitchTab` re-check `chrome.tabs.get` 2 lần (sau `tabs.update` và ngay trước `storage.set`) → abort nếu URL không còn khớp pattern. Tránh resurrect role cho session đã chết.
- **Legacy string entry**: `normalizeRoleEntry` convert → `{role, sessionUrl: null}` → không auto-unset (không so được URL).
- **Retry chồng**: `pendingSwitchTick` guard trong content script.
- **Không tìm thấy tab target**: trả `{ok: false, error: "No tab found matching URL..."}`, toast đỏ.
- **Không có role / tab**: `#switchRoleBtn` disabled, `#refreshSwitchBtn` disabled.
- **`target` rỗng**: `#switchRoleBtn` không gửi message.
- **Message rỗng**: skip inject + auto-send, chỉ jump tab.

---

## 10. File map

| Vai trò | File |
|---|---|
| Prompt Dev / Reviewer | `prompts/dev.txt`, `prompts/reviewer.txt`, `prompts/dev-skill.txt`, `prompts/reviewer-skill.txt` |
| Sync prompt → JS | `sync-prompts.py` → `runctx-extension/popup/prompts.js` |
| Set / unset role | `runctx-extension/popup/roles.js`, `popup/actions.js` |
| Manual switch / retry | `runctx-extension/popup/actions.js` |
| Switch pipeline | `runctx-extension/background.js::handleSwitchTab` |
| Switch trigger | `runctx-extension/content.js::handleSwitchPayload` + handler `RUNCTX_REFRESH_SWITCH` |
| Role storage / auto-unset | `runctx-extension/background.js::handleTabUrlChange`, `tabs.onRemoved` |
| Payload detection | `runctx-extension/services/payload-detector.js`, `payload-watcher.js` |

---

## 11. Bất biến

- Reviewer **không bao giờ** được cấp `replace` / `write` (prompt + skill đều chỉ cho `shell` + `read`).
- Mỗi role bind 1 tab; tab đổi URL (New chat) → role tự unset, không carry-over.
- `switch` payload không đi qua `watchctx` (không phải terminal tool).
- `tabUrls[role]` giữ **full URL**, không cắt — dùng làm pattern match cho `handleSwitchTab`.
- Message trong `switch` phải self-contained.
- Reviewer luôn kết thúc task bằng `switch` về Dev (không có `done` implicit).
