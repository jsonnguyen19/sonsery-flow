# 5. Checklist — implement in order

> **Doc series:** `split-*`. This file is the implementation step checklist.
> P0/P0b (the old monolithic build) and the runtime plan gate have been
> **deleted** — see "Architecture decision" below.
>
> Read `split/0-overview.md` first for context.

---

## 11. Architecture decision

**The Pro repo is the Pro build — shipped with all Pro features, no runtime
plan gate.** The Community/Pro separation is handled **entirely at build time**
by `scripts/split-community.sh`.

Why drop the runtime plan gate:

- `split-community.sh` already splits into a separate Community repo → the 2 user
  groups live in 2 different repos, no one "switches plan" within 1 build.
- The plan gate + license check is monolithic legacy (when 1 build served both
  plans). Now redundant, only creates logic mess (2 layers of gates).
- Dev feature flags do **not** exist today (`popup/features.js` was deleted).
  If a temporary feature switch is needed later, keep it independent of
  Community/Pro.

### What replaced the plan gate: the license gate

The new license subsystem is **not** a plan switch. It **blocks** the automation
loop in the Pro build when the key is `invalid` / `unlicensed` / `stale`; it
never downgrades to a Community feature set. Two files:

- `services/license-gate.js` — content-script predicate
  (`window.__RUNCTX__.LicenseGate`).
- `popup/license.js` + `popup/license.css` — Settings-tab activate/deactivate UI.

Both are Pro-only and are deleted from the Community build by
`03-copy-extension.sh`.

---

## 12. Current status

### Done — Remove the runtime plan gate

- [x] **A-1** Delete `popup/plan-init.js` (hydrate plan from storage).
- [x] **A-2** Delete `popup/brand-init.js` (swap logo per plan).
- [x] **A-3** Delete the old `services/license.js` (plan-based content-script API).
- [x] **A-4** Delete the old `services/license-check.js` (plan-based SW logic).
- [x] **A-5** Delete `services/__tests__/plan-gate.test.js`.
- [x] **A-6** Delete `popup/features.js` — no dev feature-flag file today.
- [x] **A-7** `popup/tabs.js` — remove plan/chat-flag logic. Current tabs.js has
      no `COMMUNITY_TABS` / `shouldRemoveTab` / `_applyPlanGate` /
      `_applyChatFeatureFlag`; it only manages the tab bar + overflow ⋯ menu.
- [x] **A-8** `adapters/index.js` — no `_COMMUNITY_ADAPTERS` / runtime filter.
      `_getVisibleAdapters()` returns `AppAdapters` directly.
- [x] **A-9** `popup.js` — no awaiting `__RUNCTX_PLAN_READY__`; calls
      `setupTabs()` directly.
- [x] **A-10** `popup/settings.js` — no plan/License section. (The current
      Settings tab has its own License UI in `popup/license.js`, separate file.)
- [x] **A-11** `popup.html` — no plan-init/brand-init `<script>` tags.
- [x] **A-12** `background.js` — no `importScripts("services/license-check.js")`.
- [x] **A-13** `manifest.json` — no plan-based content script.

### Done — Clean up the split pipeline

- [x] **B-1** Delete `scripts/split/11-features-plan.sh`.
- [x] **B-2** `split-community.sh` — pipeline no longer runs the plan-features module.
- [x] **B-3** `03-copy-extension.sh` — prunes the current Pro file set (license,
      role-manager, Firefox shims, mobile, mention, diff modal, Pro adapters,
      Pro tab JS/CSS, `prompts.js.bak`, `make-pro-icon.py`,
      `setup-ssh-passphrase.py`, `build-firefox.sh`).
- [x] **B-4** `04-strip-popup-html.sh` — strips the License section + Pro tab blocks.
- [x] **B-5** `05-strip-actions.sh` — strips Pro wiring from the popup actions.
- [x] **B-6** `06-strip-manifest-and-adapters.sh` — filters Pro hosts + adapters.
- [x] **B-7** `07-strip-background.sh` — strips Pro subsystems from `background.js`.
- [x] **B-8** `08-strip-content-and-plan.sh` — content.js + shared comments + plan
      leftovers.
- [x] **B-9** `09-strip-tab-role.sh` — strips the whole Tab Role / switch
      multi-agent subsystem.
- [x] **B-10** `12-verify.sh` — asserts no Pro references remain + exactly 4
      `data-tab` values in the Community `popup.html`.
- [x] **B-11** Pipeline runs end-to-end OK into a staging tmp
      (`bash scripts/split-community.sh /tmp/...` → exit 0).

### Done — New license subsystem (was P1)

- [x] **L-1** `services/license-gate.js` — content-script predicate.
- [x] **L-2** `popup/license.js` + `popup/license.css` — Settings-tab UI.
- [x] **L-3** Storage shape: `license` + `license_instance_id` (see
      `split/2-storage-and-pricing.md` §6).
- [x] **L-4** Status semantics: `active` / `expired` / `stale` / `invalid` /
      `unlicensed` with a blocking set of 3.
- [x] **L-5** Offline grace: 14 days, then `stale`.
- [x] **L-6** Split rules: delete `popup/license.js`, `popup/license.css`,
      `services/license-gate.js`, `services/__tests__/license-gate.test.js`.
- [ ] **L-7** **Simulated mode is on** (`SIMULATE = true`). Swap to real backend
      when the LemonSqueezy API is live: set `SIMULATE = false` and fill
      `ACTIVATE_URL` / `VALIDATE_URL` / `DEACTIVATE_URL`.
- [ ] **L-8** Test the 14-day offline grace end to end against the real API.

### Done — Split role subsystem into its own file (was P2)

- [x] **R-1** `services/role-manager.js` — the role subsystem now lives in its
      own file, loaded by `background.js` via `importScripts`, exposed on
      `self.__RUNCTX_ROLE__`.
- [x] **R-2** The Community split removes the whole file + the
      `importScripts("services/role-manager.js")` line + the `self.__RUNCTX_ROLE__`
      call sites + the `RUNCTX_SWITCH_TAB` branch.

### Done — Firefox support (Pro-only)

- [x] **F-1** `utils/browser-polyfill.js` — aliases `chrome` → `browser` on
      Firefox + wraps callback-style APIs.
- [x] **F-2** `utils/firefox-shim.js` — `importScripts` no-op + `chrome.sidePanel`
      shim (`browser.sidebarAction`).
- [x] **F-3** `manifest.firefox.json` + `scripts/build-firefox.sh` producing
      `runctx-extension-firefox/`.
- [x] **F-4** `docs/FIREFOX.md` — install + about:config throttling notes.
- [x] **F-5** Split rules delete all Firefox-layer files + `build-firefox.sh`.

---

## 13. Not done

### P1 — Pro relaunch

- [ ] **P1-a** Real LemonSqueezy product + webhook.
- [ ] **P1-b** Swap `SIMULATE = false` and point URLs at the real API (see L-7).
- [ ] **P1-c** Generalize mobile remote for chatgpt / claude (currently hardcoded
      DeepSeek).

### P2 — Public launch

- [ ] **P2-a** Create the public `sonsery-flow-community` repo (MIT) — run
      `pnpm split:community` (see `split/3-workflow.md`).
- [ ] **P2-b** Landing page + README badge.
- [ ] **P2-c** GitHub Action auto-sync Pro → Community (optional).
- [ ] **P2-d** Refactor `payload-detector.js` to split the special-types check
      into its own hook (instead of regex-stripping in the script). Currently the
      strip regex is enough; refactor when there's time.

---

## Read again
