# 0. Overview — Free & Pro split

> **Doc series:** `split-*`. This is the first file — read it first.
> Recommended reading order:
> 1. `split-0-overview.md` (this file)
> 2. `split-1-file-classification.md`
> 3. `split-2-storage-and-pricing.md`
> 4. `split-3-workflow.md`
> 5. `split-4-rules.md`
> 6. `split-5-checklist.md`

**Single source of truth** for all Free/Pro/Community decisions.
Status: LOCKED — running in production.

---

## 1. Summary

| | Community (MIT, open source) | Pro ($39 one-time) |
|---|---|---|
| Price | $0 forever | $39 once, no sub |
| License key | Not needed | Required (max 3 machines) |
| Core automation flow | ✅ Full | ✅ Full |
| Tool shell/read/replace/write | ✅ | ✅ |
| Bridge RPC (10 tools) | ✅ | ✅ |
| AI adapters | ChatGPT + Claude + Gemini + DeepSeek + fallback | All 13 adapters |
| Flow tab | ✅ | ✅ |
| Stats tab | ✅ | ✅ |
| History tab | ✅ | ✅ |
| Settings tab | ✅ | ✅ |
| Project tab | ❌ | ✅ |
| Terminal tab | ❌ | ✅ |
| Chat tab | ❌ (Pro also flag off — dev flag `chatTab`) | ✅ (when flag `chatTab` enabled) |
| Skills tab | ❌ | ✅ |
| Multi-agent Dev↔Reviewer (switch) | ❌ | ✅ |
| Diff preview | ❌ | ✅ |
| @mention file | ❌ | ✅ |
| Custom Skills | ❌ | ✅ |
| Prompt skills (dev/reviewer/...) | ❌ | ✅ |
| Mobile remote | ❌ | ✅ |
| Support | GitHub Issues | Email priority 1 year |

**Philosophy:** automation runs fully in Community, no gate.
Pro = full UI + safety + multi-AI. Those who find it useful → voluntarily upgrade.

---

## 2. Current code state

The Pro repo is the **Pro build**, shipped with all features — **no runtime plan
gate**. The Community/Pro separation is handled **entirely at build time** by
`scripts/split-community.sh`.

- `runctx-extension/manifest.json` — declares **all 13 hosts** + 13 adapters.
- `popup.html` — contains **all 8 tabs**.
- `popup/features.js` — now only `window.__RUNCTX_FLAGS__` (dev feature flags).
- `popup/tabs.js` — `_applyChatFeatureFlag()` removes the Chat tab when the `chatTab` flag is off.
- `adapters/index.js` — pure registry, no plan-based filter.
- `content-marker.js` — sets `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true`, first entry
  of the content script.

The Community repo is the **build output** from Pro via `scripts/split-community.sh` —
it contains no Pro code in any form.

---

## 3. How the split works — 1 Pro repo + Community build

### 3.1 Architecture decision

**Keep 1 Pro repo. Build a separate Community repo with a script.**

No two parallel repos, no submodule, no complex build.

When publishing Community:
- Run `pnpm split:community ../sonsery-flow-community` → build a fresh repo
  (do NOT copy the old `.git` because history contains Pro code).
- Fix core bugs in the Pro repo → run `pnpm sync:community` to push to Community.
- See details in `split-3-workflow.md`.

### 3.2 How it works

**Pro repo** (Pro build): all tabs + adapters + features active. The Chat tab
is hidden if the dev feature flag `window.__RUNCTX_FLAGS__.chatTab` = false (see
`popup/features.js`).

**Community repo** (built from `scripts/split-community.sh`): Pro files are
**deleted entirely** from the repo + references are stripped from `manifest.json` and
`popup.html`:

- Project, Terminal, Chat, Skills tabs — removed from `popup.html`.
- Pro adapters (qwen/zai/kimi/huggingface/ptero/duck/arena/aistudio) — files deleted
  + removed from `manifest.json`.
- `mention/`, `diff-preview-modal.js`, `mobile-bridge.js`, Stats analytics
  sub-tabs, git RPC wrappers, role/switch subsystem — deleted cleanly.
- The Community repo contains no Pro code in any form.

**Core automation** — `payload-watcher.js`, `result-watcher.js`, backend
Python — always runs in both repos, not gated by anything.

---

## Read next

→ `split-1-file-classification.md` — list of which files are Community, which are Pro.
