# 5. Checklist — implement in order

> **Doc series:** `split-*`. This file is the implementation step checklist.
> P0/P0b (the old monolithic build) have been **deleted and replaced by the
> build-time split architecture** — see "Architecture decision" below.
>
> Read `split-0-overview.md` first for context.

---

## 10. Architecture decision

**The Pro repo is the Pro build — shipped with all features, no runtime plan gate.**
The Community/Pro separation is handled **entirely at build time** by
`scripts/split-community.sh`.

Why drop the runtime plan gate:

- `split-community.sh` already splits into a separate Community repo → the 2 user
  groups live in 2 different repos, no one "switches plan" within 1 build.
- The plan gate + license check is a monolithic legacy (when 1 build served both
  plans). Now redundant, only creates logic mess (2 layers of gates: plan × feature flag).
- Dev feature flags (`window.__RUNCTX_FLAGS__`, e.g. `chatTab`) stay —
  independent of Community/Pro, only to temporarily unplug a feature.

---

## 11. Current status

### Done — Remove the runtime plan gate

- [x] **A-1** Delete `popup/plan-init.js` (hydrate plan from storage).
- [x] **A-2** Delete `popup/brand-init.js` (swap logo per plan).
- [x] **A-3** Delete `services/license.js` (content script API for license).
- [x] **A-4** Delete `services/license-check.js` (service worker license logic).
- [x] **A-5** Delete `services/__tests__/plan-gate.test.js`.
- [x] **A-6** `popup/features.js` — remove `window.__RUNCTX_PLAN__`, keep only
      `window.__RUNCTX_FLAGS__ = { chatTab: false }`.
- [x] **A-7** `popup/tabs.js` — remove `COMMUNITY_TABS`, `shouldRemoveTab`,
      `_applyPlanGate`. Replace with `_applyChatFeatureFlag()` handling Chat only.
- [x] **A-8** `adapters/index.js` — remove `_COMMUNITY_ADAPTERS`,
      `_computeVisibleAdapters`. `_getVisibleAdapters()` returns `AppAdapters` directly.
- [x] **A-9** `popup.js` — remove awaiting `__RUNCTX_PLAN_READY__`, call `setupTabs()`
      directly; remove `setupLicenseUI()`.
- [x] **A-10** `popup/settings.js` — remove License UI (`setupLicenseUI`,
      `renderLicenseStatus`, exports).
- [x] **A-11** `popup.html` — remove `<script>` plan-init/brand-init, delete the block
      License section.
- [x] **A-12** `background.js` — remove `importScripts("services/license-check.js")`.
- [x] **A-13** `manifest.json` — remove `services/license.js` from content_scripts.

### Done — Clean up the split pipeline

- [x] **B-1** Delete `scripts/split/11-features-plan.sh`.
- [x] **B-2** `split-community.sh` — remove `run_module 11-features-plan.sh`.
- [x] **B-3** `03-copy-extension.sh` — remove `rm` of the license + license-check files.
- [x] **B-4** `04-strip-popup-html.sh` — remove the strip License section block.
- [x] **B-5** `05-strip-actions.sh` — remove the strip License UI + brand-init.js block.
- [x] **B-6** `06-strip-manifest-and-adapters.sh` — remove `services/license.js`
      from `pro_js`.
- [x] **B-7** `08-strip-content-and-plan.sh` — remove the strip plan comment +
      license importScripts block.
- [x] **B-8** `12-verify.sh` — remove plan/license identifiers from the verify list.
- [x] **B-9** `scripts/split/README.md` — remove the module 11 section.
- [x] **B-10** Pipeline runs end-to-end OK into staging tmp (`bash
      scripts/split-community.sh /tmp/...` → exit 0).

### Done — Update docs

- [x] **C-1** `split-0-overview.md` — §2, §3.2, table §1 (Chat tab).
- [x] **C-2** `split-1-file-classification.md` — remove plan-init/brand-init/
      license from the table.
- [x] **C-3** `split-4-rules.md` — rewrite (drop plan-gate/license rule, keep
      regex-strip + content-marker rules).
- [x] **C-4** `split-5-checklist.md` — this file.
- [x] **C-5** `split-2-storage-and-pricing.md` — edit §6 (drop `currentPlan`,
      keep `license` for the future).
- [x] **C-6** `split-3-workflow.md` — remove plan-gate/license mentions if any.

### P1 — Not done (at Pro relaunch)

- [ ] **P1** New license subsystem — verify ownership (max 3 machines) + UI
      activate/deactivate in Settings, **not** setting a plan (Pro repo is
      Pro, invalid key → show warning / block usage, no downgrade).
- [ ] **P1** Set up the LemonSqueezy product + webhook.
- [ ] **P1** Test the 14-day offline grace.
- [ ] **P1** Generalize mobile remote for chatgpt/claude (currently hardcoded DeepSeek).

### P2 — Not done (public launch)

- [ ] **P2** Create the public `sonsery-flow-community` repo (MIT) — run
      `pnpm split:community` (see `split-3-workflow.md`).
- [ ] **P2** Landing page + README badge.
- [ ] **P2** GitHub Action auto-sync Pro → Community (optional).
- [ ] **P2** Refactor `payload-detector.js` to split the special-types check into
      its own hook (instead of regex-stripping in the script). Currently the strip
      regex is enough; refactor when there's time.
- [ ] **P2** Refactor `background.js` to split the role subsystem into its own file
      (`services/role-manager.js`) — currently the script strips a whole block.
      This will make the split cleaner (no regex-stripping functions).

---

## Read again
