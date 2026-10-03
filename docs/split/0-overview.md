# 0. Overview — Free & Pro split

> **Doc series:** `split-*`. This is the first file — read it first.
> Recommended reading order:
> 1. `split/0-overview.md` (this file)
> 2. `split/1-file-classification.md`
> 3. `split/2-storage-and-pricing.md`
> 4. `split/3-workflow.md`
> 5. `split/4-rules.md`
> 6. `split/5-checklist.md`
> 7. `split/6-community-review-workflow.md`

**Single source of truth** for all Community/Pro decisions.
Status: code is the source of truth — this doc reflects the current Pro repo.

---

## 1. Summary

| | Community (MIT, open source) | Pro ($39 one-time) |
|---|---|---|
| Price | $0 forever | $39 once, no sub |
| License key | Not needed | Required at runtime (see §2.1) |
| Core automation flow | ✅ Full | ✅ Full |
| Tool shell/read/replace/write | ✅ | ✅ |
| Bridge RPC (git/fs/roots) | ❌ (stripped) | ✅ |
| AI adapters | chatgpt + claude + gemini + deepseek + fallback (5) | All 13 adapters |
| Flow tab | ✅ | ✅ |
| Stats tab | ✅ (overview only) | ✅ (overview + byTool + byAI + timeline) |
| History tab | ✅ | ✅ |
| Settings tab | ✅ (no License section) | ✅ (with License section) |
| Project tab | ❌ | ✅ |
| Terminal tab | ❌ | ✅ |
| Chat tab | ❌ | ❌ (removed — no runtime flag) |
| Skills tab | ❌ | ✅ |
| Multi-agent Dev↔Reviewer (switch) | ❌ | ✅ |
| Diff preview | ❌ | ✅ |
| @mention file | ❌ | ✅ |
| Custom Skills | ❌ | ✅ |
| Prompt skills (dev/reviewer/...) | ❌ | ✅ |
| Mobile remote | ❌ | ✅ |
| Firefox build | ❌ (stripped) | ✅ |
| Support | GitHub Issues | Email priority 1 year |

**Philosophy:** automation runs fully in Community, no gate.
Pro = full UI + safety + multi-AI + license. Those who find it useful → voluntarily upgrade.

---

## 2. Current code state

The Pro repo is the **Pro build**, shipped with all Pro features. There is **no
runtime plan gate** (no `window.__RUNCTX_PLAN__`, no `currentPlan` in storage) —
the Community/Pro separation is handled **entirely at build time** by
`scripts/split-community.sh`.

### 2.1 License subsystem (Pro-only, runtime)

The one runtime gate that exists in the Pro build is the **license gate**, a
fresh subsystem (not the old plan gate). Two files:

- `popup/license.js` — Settings-tab UI: activate / deactivate a key, render
  status. Currently `SIMULATE = true` (no real backend); swap to `false` and
  fill the URLs when the API is live. Storage key = `license`.
- `services/license-gate.js` — content-script–side synchronous predicate
  (`window.__RUNCTX__.LicenseGate.isBlocked()`) hydrated once from
  `chrome.storage.local.license` and kept in sync via `storage.onChanged`.
  Blocks `invalid` / `unlicensed` / `stale`; allows `active` / `expired`.

Status semantics:

| `status` | Blocks? | Meaning |
|---|---|---|
| `active` | no | valid key |
| `expired` | no | maintenance expired — key still valid, Pro runs |
| `stale` | **yes** | could not verify with the server for >14 days |
| `invalid` | **yes** | rejected / revoked / unknown prefix |
| `unlicensed` | **yes** | no key stored |

Offline grace: 14 days without a successful check → `stale` (blocked).

### 2.2 Files that exist in the Pro build

- `runctx-extension/manifest.json` — declares **15 hosts** (13 AI sites +
  localhost bridge ports) + 13 adapters.
- `runctx-extension/popup.html` — contains **8 tabs** (flow, project, terminal,
  skills, stats, history, settings + overflow button).
- `runctx-extension/popup/license.js` + `popup/license.css` — License UI.
- `runctx-extension/services/role-manager.js` — role subsystem, loaded by
  `background.js` via `importScripts`, exposed on `self.__RUNCTX_ROLE__`.
- `runctx-extension/services/license-gate.js` — content-script license predicate.
- `runctx-extension/popup/dom-utils.js` — shared `escapeHtml` / `escapeRegExp`.
- `runctx-extension/utils/browser-polyfill.js` + `utils/firefox-shim.js` —
  Firefox compatibility layer (loaded only on the Firefox build).
- `runctx-extension/popup/features.js` — **does NOT exist anymore**. The old
  dev feature-flag file was deleted along with the plan-gate work; there is no
  runtime feature-flag mechanism today.
- `runctx-extension-firefox/` — Firefox build output (git-ignored in the
  Community repo).

### 2.3 Bridge ports

`background.js` scans ports **8765 through 8785**, plus **8899** as a final
fallback. This list must match `BRIDGE_PORT` + `BRIDGE_PORT_SCAN_RANGE` in
`runctx/constants.py` and the `host_permissions` list in `manifest.json`.

### 2.4 Community repo

The Community repo is the **build output** from Pro via
`scripts/split-community.sh` — it contains no Pro code in any form. The verify
step (`scripts/split/12-verify.sh`) asserts the Community `popup.html` has
exactly **4 distinct `data-tab="…"` values** (flow, stats, history, settings).

---

## 3. How the split works — 1 Pro repo + Community build

### 3.1 Architecture decision

**Keep 1 Pro repo. Build a separate Community repo with a script.**

No two parallel repos, no submodule, no complex build.

When publishing Community:
- Run `pnpm split:community ../sonsery-flow-community` → build a fresh repo
  (do NOT copy the old `.git` because history contains Pro code).
- Fix core bugs in the Pro repo → run `pnpm sync:community` to push to Community.
- See details in `split/3-workflow.md`.

### 3.2 How it works

**Pro repo** (Pro build): all tabs + adapters + features active.

**Community repo** (built from `scripts/split-community.sh`): Pro files are
**deleted entirely** from the repo + references are stripped from `manifest.json`
and `popup.html`:

- Project, Terminal, Skills tabs — removed from `popup.html`.
  (Chat tab was already removed from the Pro build itself, so there is nothing
  to strip for it.)
- Pro adapters (qwen/zai/kimi/huggingface/ptero/duck/arena/aistudio) — files
  deleted + removed from `manifest.json`.
- `mention/`, `diff-preview-modal.js`, `mobile-bridge.js`, `mobile-token.*`,
  `role-manager.js`, `license.js`, `license.css`, `license-gate.js`,
  Firefox shims (`browser-polyfill.js`, `firefox-shim.js`), Stats analytics
  sub-tabs CSS, git RPC wrappers, role/switch subsystem — deleted cleanly.
- Stats tab keeps only the overview; the byTool/byAI/timeline sub-tabs are
  removed (`03-copy-extension.sh` deletes `stats-analytics.css`).
- The Community repo contains no Pro code in any form.

**Core automation** — `payload-watcher.js`, `result-watcher.js`, backend
Python — always runs in both repos, not gated by anything.

### 3.3 Split pipeline modules

`scripts/split-community.sh` is a thin orchestrator; the build logic lives in
`scripts/split/NN-*.sh`, one module per feature cluster:

| Module | Purpose |
|---|---|
| `00-skeleton.sh` | fresh staging dir |
| `01-copy-backend.sh` | copy backend + patch test suite |
| `02-strip-backend-pro.sh` | strip analytics + Pro RPC handlers |
| `03-copy-extension.sh` | copy repo meta + ext tree, prune Pro files |
| `03b-seed-community-prompts.sh` | seed the Community `agentctx.txt` per `SYNC_PROMPTS_MODE` |
| `04-strip-popup-html.sh` | strip Pro blocks from `popup.html` |
| `05-strip-actions.sh` | strip Pro wiring from popup action scripts |
| `06-strip-manifest-and-adapters.sh` | manifest + adapters + helpers |
| `07-strip-background.sh` | strip Pro subsystems from `background.js` |
| `08-strip-content-and-plan.sh` | `content.js` + shared comments + plan leftovers |
| `09-strip-tab-role.sh` | strip Tab Role (switch multi-agent) |
| `10-rebrand-readme.sh` | rebrand README for Community |
| `11-format.sh` | prettier --write on the Community ext tree |
| `12-verify.sh` | fail if any Pro reference remains |
| `13-prune-cache.sh` | prune `__pycache__` / `.pyc` |
| `14-swap-and-report.sh` | swap staging into place + report |

---

## Read next

→ `split/1-file-classification.md` — list of which files are Community, which are Pro.
