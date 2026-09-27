# 5. Checklist — implement theo thứ tự

> **Cụm tài liệu:** `split-*`. File này là checklist các bước implement.
> P0-1..P0-10 đã xong. P1/P2 còn lại.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 10. Checklist implement

### P0 — Đã hoàn thành

- [x] **P0-1** Sửa `popup/features.js` — thêm `window.__RUNCTX_PLAN__`
- [x] **P0-2** Sửa `popup/tabs.js` — thêm `_applyPlanGate()` + `shouldRemoveTab()`,
      thay `_applyChatFeatureFlag()`
- [x] **P0-3** Sửa `adapters/index.js` — thêm `_COMMUNITY_ADAPTERS` whitelist
      (ban đầu tên `_FREE_ADAPTERS`, đã rename ở P0b-4)
- [x] **P0-4** Tạo `services/license.js` — content script API
- [x] **P0-5** Tạo `services/license-check.js` (Pro, service-worker logic) +
      `background.js` chỉ còn 1 dòng `importScripts("services/license-check.js")`
      để Community repo strip dễ. Xem `split-4-rules.md` rule 1.
- [x] **P0-6** Thêm `popup/plan-init.js` (KHÔNG inline script — MV3 CSP
      cấm inline) load qua `<script src>` ngay sau `popup/features.js`. File
      này đọc `chrome.storage.local.currentPlan`, fallback `'community'`
      (ban đầu `'free'`, đã rename ở P0b-3) khi storage trống, phơi
      `window.__RUNCTX_PLAN_READY__` (Promise) để `popup.js` await trước
      `setupTabs()`. Xem `split-4-rules.md` rule 6, 7.
- [x] **P0-7** Sửa `popup.html` + `popup/settings.js` — thêm License UI
- [x] **P0-8** Sửa `manifest.json` — thêm `services/license.js` vào content scripts
- [x] **P0-9** Tạo `scripts/split-community.sh` — build Community repo từ Pro repo
- [x] **P0-10** Tạo `scripts/sync-community.sh` — sync fix Pro → Community repo
- [x] **P0-11** Thêm `content-marker.js` — set `__RUNCTX_IS_CONTENT_SCRIPT__`
      đầu tiên trong content script (fix race plan gate)
- [x] **P0-12** Rename `split-free.sh`/`sync-free.sh` →
      `split-community.sh`/`sync-community.sh` + thêm `pnpm` scripts
- [x] **P0-13** Mở rộng Community: 4 adapter (chatgpt/claude/gemini/deepseek)

### P0b — Hardening split (đã xong)

- [x] **P0b-1** Chuyển `popup/roles.js` + `roles.css` từ Community sang
      Pro. Switch multi-agent (Dev ↔ Reviewer) là tính năng Pro 100%.
- [x] **P0b-2** Chuyển `utils/diff.js` từ Community sang Pro (chỉ phục vụ
      Project tab diff preview).
- [x] **P0b-3** Rename plan value `'free'` → `'community'` toàn bộ. Thêm
      migration trong `popup/plan-init.js` đọc legacy `'free'`.
- [x] **P0b-4** Rename `_FREE_ADAPTERS` → `_COMMUNITY_ADAPTERS`,
      `FREE_TABS` → `COMMUNITY_TABS`.
- [x] **P0b-5** Mở rộng `split-community.sh` strip switch-related code khỏi
      payload-detector / payload-watcher / background / content / actions.
- [x] **P0b-6** Strip git wrappers khỏi `services/rpc-client.js`.
- [x] **P0b-7** Cập nhật `plan-gate.test.js` theo tên hằng mới +
      test legacy `'free'`.

### P1 — Chưa làm (khi launch Pro)

- [ ] **P1** Setup LemonSqueezy product + webhook
- [ ] **P1** Test end-to-end: Community (4 tab, 4 adapter) → nhập key → Pro
      (8 tab, 13 adapter)
- [ ] **P1** Test offline grace 14 ngày
- [ ] **P1** Test key invalid → downgrade Community
- [ ] **P1** Generalize mobile remote cho chatgpt/claude (hiện hardcode DeepSeek)

### P2 — Chưa làm (public launch)

- [ ] **P2** Tạo repo `sonsery-flow-community` public (MIT) — chạy
      `pnpm split:community` (xem `split-3-workflow.md`)
- [ ] **P2** Landing page + README badge
- [ ] **P2** GitHub Action auto-sync Pro → Community (optional)
- [ ] **P2** Refactor `payload-detector.js` để tách special-types check ra
      hook riêng (thay vì strip bằng regex trong script). Hiện tại strip
      regex đủ dùng; refactor khi có thời gian.
- [ ] **P2** Refactor `background.js` để tách role subsystem ra file riêng
      (`services/role-manager.js`) — hiện tại script strip nguyên block. Điều
      này sẽ làm cho split sạch hơn (không phải regex strip function).

---

## Đọc lại

→ `split-0-overview.md` — nếu cần ôn bối cảnh tổng thể.
