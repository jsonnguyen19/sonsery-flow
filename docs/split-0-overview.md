# 0. Overview — Free & Pro split

> **Cụm tài liệu:** `split-*`. Đây là file đầu tiên — nên đọc trước.
> Thứ tự đọc đề xuất:
> 1. `split-0-overview.md` (file này)
> 2. `split-1-file-classification.md`
> 3. `split-2-storage-and-pricing.md`
> 4. `split-3-workflow.md`
> 5. `split-4-rules.md`
> 6. `split-5-checklist.md`

**Nguồn sự thật duy nhất** cho mọi quyết định Free/Pro/Community.
Trạng thái: CHỐT — đang chạy production.

---

## 1. Tóm tắt

| | Community (MIT, open source) | Pro ($39 one-time) |
|---|---|---|
| Giá | $0 mãi mãi | $39 một lần, không sub |
| License key | Không cần | Bắt buộc (max 3 máy) |
| Luồng automation cốt lõi | ✅ Đầy đủ | ✅ Đầy đủ |
| Tool shell/read/replace/write | ✅ | ✅ |
| Bridge RPC (10 tool) | ✅ | ✅ |
| Adapter AI | ChatGPT + Claude + Gemini + DeepSeek + fallback | Tất cả 13 adapter |
| Tab Flow | ✅ | ✅ |
| Tab Stats | ✅ | ✅ |
| Tab History | ✅ | ✅ |
| Tab Settings | ✅ | ✅ |
| Tab Project | ❌ | ✅ |
| Tab Terminal | ❌ | ✅ |
| Tab Chat | ❌ (đang flag off cả Pro) | ✅ (khi bật lại) |
| Tab Skills | ❌ | ✅ |
| Multi-agent Dev↔Reviewer (switch) | ❌ | ✅ |
| Diff preview | ❌ | ✅ |
| @mention file | ❌ | ✅ |
| Custom Skills | ❌ | ✅ |
| Prompt skills (dev/reviewer/...) | ❌ | ✅ |
| Mobile remote | ❌ | ✅ |
| Support | GitHub Issues | Email priority 1 năm |

**Triết lý:** automation chạy trọn vẹn ở Community, không gate.
Pro = UI đầy đủ + safety + đa AI. Ai thấy hợp → tự nguyện nâng.

---

## 2. Hiện trạng code

Repo Pro là **monolithic**: tất cả code Community + Pro nằm chung, phân biệt
bằng `window.__RUNCTX_PLAN__` đọc từ `chrome.storage.local.currentPlan`.

- `runctx-extension/manifest.json` — khai báo **tất cả 13 host** + 13 adapter.
- `popup.html` — chứa **tất cả 8 tab**.
- `popup/features.js` — định nghĩa `window.__RUNCTX_PLAN__` default (`'pro'`
trong Pro repo, `'free'` trong Community repo).
- `popup/plan-init.js` — hydrate plan từ storage trước khi setupTabs().
- `popup/tabs.js` — `_applyPlanGate()` xoá tab Pro khi plan Free.
- `adapters/index.js` — `_FREE_ADAPTERS` whitelist + `_computeVisibleAdapters()`.
- `services/license.js` + `services/license-check.js` — license subsystem.
- `content-marker.js` — set `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true`, entry
  đầu tiên của content script.

Repo Community là **build output** từ Pro qua `scripts/split-community.sh` —
không chứa code Pro dưới bất kỳ dạng nào.

---

## 3. Cách tách — 1 repo Pro + build Community

### 3.1 Quyết định kiến trúc

**Giữ 1 repo Pro. Build Community repo riêng bằng script.**

Không tách 2 repo song song, không submodule, không build phức tạp.

Khi publish Community:
- Chạy `pnpm split:community ../sonsery-flow-community` → build repo mới tinh
  (KHÔNG copy `.git` cũ vì history chứa code Pro).
- Fix bug core ở Pro repo → chạy `pnpm sync:community` để đẩy sang Community.
- Xem chi tiết ở `split-3-workflow.md`.

### 3.2 Cơ chế hoạt động

Khi `plan = 'free'` (Community):
- Tab Project, Terminal, Chat, Skills bị **xoá khỏi DOM** lúc khởi động.
- Adapter list bị **filter** chỉ còn chatgpt + claude + gemini + deepseek +
  fallback (chỉ áp dụng trong popup; content script luôn thấy đủ adapter —
  xem `split-4-rules.md` rule 6).

Hành vi `mention/` và `diff-preview-modal.js` khác nhau theo repo:

- **Pro repo** (monolithic, chạy cả 2 plan): các file Pro này vẫn load trong
  content script nhưng **không được trigger** khi plan Free — không có UI để
  kích hoạt.
- **Community repo** (build từ `scripts/split-community.sh`): các file Pro bị
  **xoá hẳn** khỏi repo + strip reference khỏi `manifest.json` và
  `popup.html`. Community repo không chứa code Pro dưới bất kỳ dạng nào.

Khi `plan = 'pro'` (sau validate license):
- Toàn bộ tab hiển thị bình thường.
- Toàn bộ adapter active.
- `mention/`, diff preview, mobile remote hoạt động đầy đủ.

**Core automation KHÔNG BAO GIỜ bị gate** — `payload-watcher.js`,
`result-watcher.js`, backend Python luôn chạy bất kể plan.

---

## Đọc tiếp

→ `split-1-file-classification.md` — danh sách file nào Community, file nào Pro.
