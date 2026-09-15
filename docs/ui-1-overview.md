# UI Overview — Sonsery Flow (runctx-extension)

> Mục tiêu tài liệu: mô tả **giao diện hiện tại** của extension để designer nhìn vào là redesign được UI mà **không cần sửa logic**. Mọi ID/`data-*`/storage key dưới đây là ràng buộc kỹ thuật — đổi tên/cấu trúc sẽ phá logic.

---

## 1. Bối cảnh

- **Sản phẩm**: `sonsery-flow` — extension Chrome (Manifest V3, Side Panel) cầu nối giữa AI chat (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, HuggingFace, Ptero, Duck, Arena, AI Studio) và terminal workflow qua các **JSON payload** (`shell` / `read` / `replace` / `write` / `switch`).
- **Multi-agent**: vòng lặp **Dev ↔ Reviewer**. Mỗi tab AI được gán 1 role (`dev` hoặc `reviewer`). Role gắn với `tabId` + `sessionUrl`, tự unset khi tab đổi URL (New chat).
- **UI**: 1 panel duy nhất `runctx-extension/popup.html`, mở ở Side Panel (hoặc popup). Toàn bộ JS tách trong `runctx-extension/popup/*.js`, entry point là `popup.js`.
- **Bridge**: extension nói chuyện với watchctx (terminal) qua `http://127.0.0.1:8765` (proxy qua `background.js` để tránh PNA).

---

## 2. Cấu trúc layout

```
┌───────────────────────────────────────────┐
│ HEADER                                    │
│  • "Sonsery Flow"  [badge ON/OFF]         │
│  • subtitle: "Multi-agent: Dev ↔ Reviewer"│
│  • statusEl (text 11px muted)             │
├───────────────────────────────────────────┤
│ TABS (4 nút, active = 1)                  │
│  ⚡ Flow | 🧠 Skills | 📊 Stats | ⚙️ Settings │
├───────────────────────────────────────────┤
│ TAB CONTENT (chỉ 1 tab hiển thị)          │
│  #tab-flow / #tab-skills /                │
│  #tab-stats / #tab-settings               │
└───────────────────────────────────────────┘
```

- Container ngoài: `<main class="card">`.
- Mỗi tab content là `<div class="tab-content">`, tab active có class `.active`.
- Tab buttons: `.tab-btn` + `data-tab="flow|skills|stats|settings"`; active có class `.active`. **`data-tab` phải khớp key của `tabContents` trong `popup/tabs.js`**.
- CSS load theo thứ tự: `base.css → common.css → tabs.css → skills.css → stats.css → roles.css → buttons.css`.
- Biến CSS dùng chung: `--text`, `--muted`, `--border` (trong `base.css`).

---

## 3. Các file UI & trách nhiệm

| File | Trách nhiệm |
|---|---|
| `popup.html` | Markup tĩnh: header, tabs, nội dung từng tab |
| `popup.js` | Entry: gọi `setup*` + `render()` + intervals |
| `popup/tabs.js` | `setupTabs`, `render`, `renderBadge`, `renderPinBtn`, `updateManualControls` |
| `popup/skills.js` | Render danh sách Skills, click → inject skill vào input AI |
| `popup/stats.js` (logic ở `tokens.js`) | `renderTokenStats`, `resetTokenSession` |
| `popup/settings.js` | Đọc/ghi `envSettings`, auto-save, build `[ENV: ...]` |
| `popup/speed.js` | Đọc/ghi `speedMode` (slow/normal/fast) |
| `popup/roles.js` | `renderRoleStatus`, `setTabRole`, `normalizeRole` |
| `popup/actions.js` | Automation toggle, set/unset role, pin tab, reset tokens |
| `popup/actions-manual.js` | Copy / Paste / Send / Clear (chỉ hiện khi automation OFF) |
| `popup/actions-inject.js` | Inject context (Agent/Dev/Reviewer), toggle Show Toasts |
| `popup/helpers.js` | `getActiveTab`, `toastInTab`, `runInTab`, `injectContext`, `getCurrentInputContent`, `autoCollapseSidebar` |
| `popup/prompts.js` | Auto-gen từ `prompts/*.txt`; expose `*_CONTENT` constants |

---

## 4. Storage keys (ràng buộc logic)

Dùng `chrome.storage.local`:

| Key | Ý nghĩa |
|---|---|
| `enabled` | Automation ON/OFF |
| `showToasts` | Bật/tắt toast (default true) |
| `speedMode` | `slow` / `normal` / `fast` |
| `envSettings` | `{ shell, techStack, packageManager, autoInject, maxResponseLength }` |
| `tabRoles` | `{ [tabId]: { role, sessionUrl } }` |
| `tabUrls` | `{ dev: url, reviewer: url }` |
| `pinnedTabId` | Tab id được pin (chỉ tab này chạy automation) |
| `payloadCount`, `resultCount`, `lastPayloadAt`, `lastResultAt` | Trạng thái flow (Clear sẽ xoá) |
| `tokenTracking` | `{ total, session, input, output, operations[], sessionStart }` |
| `lastCodeHash`, `lastResultHash` | Chống trùng payload/result |

---

## 5. Luồng tương tác chính (để designer hiểu, KHÔNG cần vẽ lại)

1. User gán role cho từng tab AI (`Set Dev` / `Set Reviewer`).
2. Bật `Automation` → badge chuyển **ON**, panel ẩn nhóm nút manual.
3. `Inject` context (Agent/Dev/Reviewer) vào input AI.
4. AI trả payload → content script phát hiện, đẩy sang watchctx.
5. watchctx chạy, trả kết quả → AI nhận, tiếp tục vòng lặp. Dev `switch` sang Reviewer, Reviewer `switch` ngược lại Dev.
6. Tab đổi URL (New chat) → role tự unset, panel re-render.

---

## 6. Điểm cần giữ khi redesign

- **ID & class** dùng trong JS selector (`#automation`, `#badge`, `.tab-btn`, `.tab-content`, `#skillsList`, `#sessionTokens`…). Nếu đổi, phải update JS tương ứng.
- **`data-tab`** của tab button phải khớp object `tabContents` trong `popup/tabs.js`.
- **Thứ tự script** trong `popup.html` (prompts → tokens → speed → settings → helpers → skills → roles → tabs → actions → actions-manual → actions-inject → popup) — file sau dùng hàm của file trước qua `window.__RUNCTX_POPUP__`.
- **Trạng thái ON/OFF** điều khiển đồng thời badge + manual controls → nếu đổi layout, vẫn phải đảm bảo 2 phần tử này phản ánh `enabled`.

---

## 7. Tham chiếu chi tiết từng tab

- `ui-2-flow.md` — tab Flow
- `ui-3-skills.md` — tab Skills
- `ui-4-stats.md` — tab Stats
- `ui-5-settings.md` — tab Settings
