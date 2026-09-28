# 5. Checklist — implement theo thứ tự

> **Cụm tài liệu:** `split-*`. File này là checklist các bước implement.
> P0/P0b (bản monolithic cũ) đã bị **xoá bỏ và thay bằng kiến trúc
> build-time split** — xem "Quyết định kiến trúc" bên dưới.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 10. Quyết định kiến trúc

**Pro repo là bản Pro — ship đầy đủ tính năng, không có runtime plan gate.**
Sự tách biệt Community/Pro được xử lý **hoàn toàn ở build time** bởi
`scripts/split-community.sh`.

Lý do bỏ runtime plan gate:

- Đã có `split-community.sh` tách ra repo Community riêng → 2 đối tượng
  user ở 2 repo khác nhau, không có ai "switch plan" trong 1 build.
- Plan gate + license check là di sản monolithic (khi 1 build phục vụ cả
  2 plan). Giờ thừa, chỉ gây rối logic (2 tầng gate: plan × feature flag).
- Feature flag dev (`window.__RUNCTX_FLAGS__`, vd `chatTab`) vẫn giữ —
  độc lập với Community/Pro, chỉ để unplug tạm một tính năng.

---

## 11. Trạng thái hiện tại

### Đã xong — Bỏ runtime plan gate

- [x] **A-1** Xoá `popup/plan-init.js` (hydrate plan từ storage).
- [x] **A-2** Xoá `popup/brand-init.js` (swap logo theo plan).
- [x] **A-3** Xoá `services/license.js` (content script API cho license).
- [x] **A-4** Xoá `services/license-check.js` (service worker license logic).
- [x] **A-5** Xoá `services/__tests__/plan-gate.test.js`.
- [x] **A-6** `popup/features.js` — bỏ `window.__RUNCTX_PLAN__`, chỉ còn
      `window.__RUNCTX_FLAGS__ = { chatTab: false }`.
- [x] **A-7** `popup/tabs.js` — bỏ `COMMUNITY_TABS`, `shouldRemoveTab`,
      `_applyPlanGate`. Thay bằng `_applyChatFeatureFlag()` chỉ lo Chat.
- [x] **A-8** `adapters/index.js` — bỏ `_COMMUNITY_ADAPTERS`,
      `_computeVisibleAdapters`. `_getVisibleAdapters()` trả `AppAdapters` thẳng.
- [x] **A-9** `popup.js` — bỏ await `__RUNCTX_PLAN_READY__`, gọi `setupTabs()`
      thẳng; bỏ `setupLicenseUI()`.
- [x] **A-10** `popup/settings.js` — xoá License UI (`setupLicenseUI`,
      `renderLicenseStatus`, exports).
- [x] **A-11** `popup.html` — bỏ `<script>` plan-init/brand-init, xoá block
      License section.
- [x] **A-12** `background.js` — bỏ `importScripts("services/license-check.js")`.
- [x] **A-13** `manifest.json` — bỏ `services/license.js` khỏi content_scripts.

### Đã xong — Dọn split pipeline

- [x] **B-1** Xoá `scripts/split/11-features-plan.sh`.
- [x] **B-2** `split-community.sh` — bỏ `run_module 11-features-plan.sh`.
- [x] **B-3** `03-copy-extension.sh` — bỏ `rm` file license + license-check.
- [x] **B-4** `04-strip-popup-html.sh` — bỏ đoạn strip License section.
- [x] **B-5** `05-strip-actions.sh` — bỏ đoạn strip License UI + brand-init.js.
- [x] **B-6** `06-strip-manifest-and-adapters.sh` — bỏ `services/license.js`
      khỏi `pro_js`.
- [x] **B-7** `08-strip-content-and-plan.sh` — bỏ đoạn strip plan comment +
      license importScripts.
- [x] **B-8** `12-verify.sh` — bỏ identifier plan/license khỏi verify list.
- [x] **B-9** `scripts/split/README.md` — bỏ mục module 11.
- [x] **B-10** Pipeline chạy end-to-end OK vào staging tmp (`bash
      scripts/split-community.sh /tmp/...` → exit 0).

### Đã xong — Cập nhật docs

- [x] **C-1** `split-0-overview.md` — §2, §3.2, bảng §1 (Chat tab).
- [x] **C-2** `split-1-file-classification.md` — bỏ plan-init/brand-init/
      license khỏi bảng.
- [x] **C-3** `split-4-rules.md` — viết lại (bỏ rule plan-gate/license, giữ
      rule regex-strip + content-marker).
- [x] **C-4** `split-5-checklist.md` — file này.
- [x] **C-5** `split-2-storage-and-pricing.md` — sửa §6 (bỏ `currentPlan`,
      giữ `license` cho tương lai).
- [x] **C-6** `split-3-workflow.md` — bỏ nhắc plan-gate/license nếu có.

### P1 — Chưa làm (khi relaunch Pro)

- [ ] **P1** License subsystem mới — verify ownership (max 3 máy) + UI
      activate/deactivate trong Settings, **không** set plan (Pro repo là
      Pro, key invalid → hiện warning / chặn dùng, không downgrade).
- [ ] **P1** Setup LemonSqueezy product + webhook.
- [ ] **P1** Test offline grace 14 ngày.
- [ ] **P1** Generalize mobile remote cho chatgpt/claude (hiện hardcode DeepSeek).

### P2 — Chưa làm (public launch)

- [ ] **P2** Tạo repo `sonsery-flow-community` public (MIT) — chạy
      `pnpm split:community` (xem `split-3-workflow.md`).
- [ ] **P2** Landing page + README badge.
- [ ] **P2** GitHub Action auto-sync Pro → Community (optional).
- [ ] **P2** Refactor `payload-detector.js` để tách special-types check ra
      hook riêng (thay vì strip bằng regex trong script). Hiện tại strip
      regex đủ dùng; refactor khi có thời gian.
- [ ] **P2** Refactor `background.js` để tách role subsystem ra file riêng
      (`services/role-manager.js`) — hiện tại script strip nguyên block.
      Điều này sẽ làm cho split sạch hơn (không phải regex strip function).

---

## Đọc lại
