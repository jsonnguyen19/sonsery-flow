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
| Tab Chat | ❌ (Pro cũng flag off — dev flag `chatTab`) | ✅ (khi bật flag `chatTab`) |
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

Repo Pro là **bản Pro**, ship đầy đủ tính năng — **không có runtime plan
gate**. Sự tách biệt Community/Pro được xử lý **hoàn toàn ở build time** bởi
`scripts/split-community.sh`.

- `runctx-extension/manifest.json` — khai báo **tất cả 13 host** + 13 adapter.
- `popup.html` — chứa **tất cả 8 tab**.
- `popup/features.js` — chỉ còn `window.__RUNCTX_FLAGS__` (dev feature flags).
- `popup/tabs.js` — `_applyChatFeatureFlag()` xoá tab Chat khi flag `chatTab` off.
- `adapters/index.js` — registry thuần, không filter theo plan.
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

**Pro repo** (bản Pro): tất cả tab + adapter + tính năng đều active. Tab Chat
bị ẩn nếu dev feature flag `window.__RUNCTX_FLAGS__.chatTab` = false (xem
`popup/features.js`).

**Community repo** (build từ `scripts/split-community.sh`): các file Pro bị
**xoá hẳn** khỏi repo + strip reference khỏi `manifest.json` và
`popup.html`:

- Tab Project, Terminal, Chat, Skills — xoá khỏi `popup.html`.
- Adapter Pro (qwen/zai/kimi/huggingface/ptero/duck/arena/aistudio) — xoá
  file + bỏ khỏi `manifest.json`.
- `mention/`, `diff-preview-modal.js`, `mobile-bridge.js`, Stats analytics
  sub-tabs, git RPC wrappers, role/switch subsystem — xoá sạch.
- Community repo không chứa code Pro dưới bất kỳ dạng nào.

**Core automation** — `payload-watcher.js`, `result-watcher.js`, backend
Python — luôn chạy ở cả 2 repo, không bị gate bởi bất cứ thứ gì.

---

## Đọc tiếp

→ `split-1-file-classification.md` — danh sách file nào Community, file nào Pro.
