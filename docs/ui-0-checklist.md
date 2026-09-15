# UI Redesign Checklist — Hợp đồng giữa UI và Logic

> Mục đích: tra cứu nhanh mọi **ID / class / data-attr / storage key / option value** mà JS đang phụ thuộc. Khi redesign UI, **giữ nguyên các mục dưới đây** thì không phải sửa logic. Đổi visual/layout/màu/kích thước thì thoải mái.

---

## 1. Tab buttons & content

| Selector | Vai trò | Ghi chú |
|---|---|---|
| `.tab-btn` | Nút tab | Active có class `.active` |
| `data-tab="flow\|skills\|stats\|settings"` | Key tab | Phải khớp object `tabContents` trong `popup/tabs.js` |
| `.tab-content` | Wrapper nội dung tab | Active có class `.active` |
| `#tab-flow`, `#tab-skills`, `#tab-stats`, `#tab-settings` | ID từng tab | Dùng trực tiếp trong `tabContents` |

---

## 2. Header

| Selector | Vai trò |
|---|---|
| `#badge` | Badge ON/OFF (text + style inline) |
| `#statusEl` | Dòng status dưới subtitle |

---

## 3. Tab Flow

| Selector | Vai trò | Hành vi |
|---|---|---|
| `#manualControls` | Wrapper Copy/Paste/Send | Hiện khi Automation OFF (`style.display`) |
| `#copyBtn` | Nút Copy | Tìm payload mới nhất trong message AI |
| `#pasteBtn` | Nút Paste | Inject clipboard vào input AI |
| `#sendBtn` | Nút Send | Click send button của AI |
| `#automation` | Checkbox Automation | On change → `sendStateToTab()` |
| `#clearToolsBtn` | Nút Clear | Xoá clipboard + result + counters |
| `#setDevBtn` | Nút Set Dev | Toggle set/unset role dev |
| `#setReviewerBtn` | Nút Set Reviewer | Toggle set/unset role reviewer |
| `#roleStatus` | Dòng role hiện tại | Chứa `.role-indicator` + `.role-text` |
| `.role-indicator` | Dot màu | Class thêm: `.dev` / `.reviewer` / `.none` |
| `#injectSelect` | Select context | Option value: `agentctx` / `dev` / `reviewer` |
| `#injectBtn` | Nút Inject | Inject context vào input AI |
| `#pinTabBtn` | Nút Pin/Unpin | Toggle `pinnedTabId` |

---

## 4. Tab Skills

| Selector | Vai trò |
|---|---|
| `#skillsList` | Container render động |
| `.skill-item` | 1 skill |
| `.skill-label` | Row label + badge |
| `.skill-desc` | Mô tả |
| `.skill-badge` | Text "click to inject" |

---

## 5. Tab Stats

| Selector | Vai trò |
|---|---|
| `.stats-grid` | Grid 2 cột |
| `.stat` | 1 ô thống kê |
| `#sessionTokens` | Tổng token session |
| `#inputTokens` | Token input + % |
| `#outputTokens` | Token output + % |
| `#inputBar` | Bar input (class `.fill.input`, có thể `.zero`) |
| `#outputBar` | Bar output (class `.fill.output`, có thể `.zero`) |
| `#opCount` | Số operations |
| `#avgTokens` | Token trung bình |
| `#resetTokensBtn` | Reset session |

---

## 6. Tab Settings

| Selector | Vai trò | Option value |
|---|---|---|
| `#showToasts` | Checkbox toasts | boolean |
| `#speedModeSelect` | Select speed | `slow` / `normal` / `fast` |
| `#shellSelect` | Select shell | `auto` / `bash` / `zsh` / `powershell` / `cmd` / `gitbash` |
| `#techStackSelect` | Select tech stack | `auto` / `node` / `react` / `vue` / `angular` / `python` / `dotnet` / `go` / `rust` / `java` / `php` / `ruby` / `other` |
| `#pmSelect` | Select package manager | `auto` / `npm` / `pnpm` / `yarn` / `pip` / `poetry` / `pipenv` / `dotnet` / `go` / `cargo` / `gradle` / `maven` / `composer` / `bundler` / `other` |
| `#maxResponseLength` | Select giới hạn response | `0` / `300` / `600` / `1000` |

---

## 7. Storage keys (chrome.storage.local)

| Key | Shape | Ghi chú |
|---|---|---|
| `enabled` | boolean | Automation ON/OFF |
| `showToasts` | boolean | Default true |
| `speedMode` | string | `slow` / `normal` / `fast` |
| `envSettings` | object | `{ shell, techStack, packageManager, autoInject, maxResponseLength }` |
| `tabRoles` | object | `{ [tabId]: { role, sessionUrl } }` |
| `tabUrls` | object | `{ dev: url, reviewer: url }` |
| `pinnedTabId` | number \| null | Tab được pin |
| `payloadCount` | number | Clear sẽ xoá |
| `resultCount` | number | Clear sẽ xoá |
| `lastPayloadAt` | number | Clear sẽ xoá |
| `lastResultAt` | number | Clear sẽ xoá |
| `tokenTracking` | object | `{ total, session, input, output, operations[], sessionStart }` |
| `lastCodeHash` | string | Chống trùng payload |
| `lastResultHash` | string | Chống trùng result |

---

## 8. Message types (runtime)

| Type | Chiều | Vai trò |
|---|---|---|
| `RUNCTX_SET_STATE` | popup → content | Bật/tắt automation |
| `RUNCTX_GET_STATE` | popup → content | Lấy trạng thái |
| `RUNCTX_GET_TAB_ID` | content → background | Lấy tabId |
| `RUNCTX_ROLE_CHANGED` | background → popup | Tab đổi URL → auto unset role |
| `RUNCTX_TRACK_PAYLOAD` | popup → background | Cộng token |
| `RUNCTX_BRIDGE_GET_RESULT` | popup → background | Lấy result từ watchctx |

---

## 9. Thứ tự load script trong popup.html

```
prompts.js → tokens.js → speed.js → settings.js → helpers.js
→ skills.js → roles.js → tabs.js → actions.js
→ actions-manual.js → actions-inject.js → popup.js
```

File sau dùng hàm của file trước qua `window.__RUNCTX_POPUP__`. **Không đổi thứ tự** trừ khi update dependency.

---

## 10. CSS variables

Định nghĩa trong `popup/base.css`, dùng xuyên suốt:

| Biến | Vai trò |
|---|---|
| `--text` | Màu chữ chính |
| `--muted` | Màu chữ phụ |
| `--border` | Màu viền |

---

## 11. Nguyên tắc redesign

1. **Đổi visual tự do**: màu, font, spacing, radius, icon, layout — OK.
2. **Giữ selector**: ID, class, `data-tab`, option `value` — bắt buộc, trừ khi update JS tương ứng.
3. **Giữ hành vi**: disabled/active/ẩn-hiện phải phản ánh đúng trạng thái (Automation OFF → hiện manual controls; role active → nút `.active`).
4. **Không đổi storage key / message type** — sẽ phá content script, background, watchctx bridge.
