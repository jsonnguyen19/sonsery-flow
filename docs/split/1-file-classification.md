# 1. File classification — Community vs Pro

> **Doc series:** `split-*`. This file lists which files belong to the Community
> build (MIT, shipped to public) and which exist only in Pro.
>
> Read `split/0-overview.md` first for context.

---

## 4.1 Backend Python — mostly Community (MIT)

Most of `runctx/` is Community. Pro exceptions: `analytics.py` and the `tools/`
package — the split script deletes them then strips wiring in dispatcher /
constants / bridge / rpc / root / watcher.

| File / folder | Notes |
|---|---|
| `runctx/__init__.py` | |
| `runctx/analytics.py` | **Pro** — deleted from Community (plus the ANALYTICS section in `constants.py`) |
| `runctx/bridge.py` | HTTP bridge server |
| `runctx/platform/` | Cross-platform layer: clipboard, shell, process, lock, zombie, askpass, system |
| `runctx/constants.py` | |
| `runctx/core_main.py` | |
| `runctx/dispatcher.py` | |
| `runctx/handlers.py` | 4 tools: shell/read/replace/write |
| `runctx/history.py` | History ring buffer |
| `runctx/payload.py` | |
| `runctx/tools/` | **Pro** — git / fs_read / roots RPC handlers, delete the whole package from Community |
| `runctx/root.py` | |
| `runctx/rpc.py` | |
| `runctx/runner.py` | |
| `runctx/shell_runner.py` | |
| `runctx/state.py` | |
| `runctx/subruns.py` | |
| `runctx/ui.py` | CLI UI |
| `runctx/utils/` | askpass, fence, fs, hash, output, process |
| `runctx/watcher.py` | |
| `runctx_core.py` | Facade entrypoint |
| `watchctx.py` | Facade entrypoint |
| `sync-prompts.py` | Auto-gen `prompts.js` from `prompts/*.txt` |
| `scripts/` | setup.py, setup-dev.sh, about.py, render-assets.sh, split-community.sh, sync-community.sh, build-firefox.sh (**stripped from Community**), py.js |
| `tests/` | Entire test suite |

---

## 4.2 Extension — Community

| File | Notes |
|---|---|
| `background.js` | Service worker — Community logic only. The Pro role subsystem is imported via `importScripts("services/role-manager.js")` at the top; the split removes that line and the corresponding `RUNCTX_SWITCH_TAB` branch. |
| `content-marker.js` | Sets `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` — first entry |
| `content.js` | Injection entrypoint (mention block + role-switch branch stripped) |
| `popup.js` | Popup entrypoint — role / license / refresh-switch setup calls stripped |
| `popup/theme-init.js` | |
| `popup/dom-utils.js` | `escapeHtml` + `escapeRegExp` — shared helpers |
| `popup/tokens.js` | |
| `popup/base.css` | |
| `popup/common.css` | |
| `popup/buttons.css` | |
| `popup/tabs.css` | |
| `popup/tabs.js` | Tab bar + tab overflow ⋯ menu (`renderRoleStatus` / `tabRoles` references stripped) |
| `popup/helpers.js` | `autoCollapseSidebar` + `runInTab` (4 hosts) |
| `popup/speed.js` + `speed-config.js` | |
| `popup/stats.js` + `stats.css` | Stats tab — Community keeps the overview only (`stats-analytics.css` deleted) |
| `popup/history.js` + `history.css` | History tab |
| `popup/settings.js` | Settings tab — License UI section stripped |
| `popup/actions.js` + `actions-manual.js` + `actions-inject.js` | `actions.js` strips setupRoleButtons / setupSwitchRoleButton / setupRefreshSwitchButton; `actions-inject.js` strips the dev/reviewer branch + diff-preview toggle |
| `popup/prompts.js` | Auto-gen — Community build keeps only `AGENTCTX_CONTENT` |
| `adapters/chatgpt.js` | |
| `adapters/claude.js` | |
| `adapters/gemini.js` | strip @mention support |
| `adapters/deepseek.js` | strip @mention support |
| `adapters/fallback.js` | |
| `adapters/index.js` | Pure registry — `getCurrentRole()` kept for analytics |
| `services/payload-detector.js` | strip RUNCTX_SPECIAL_TYPES usage + `"switch"` registration + Pro adapter names |
| `services/payload-stability.js` | |
| `services/payload-watcher.js` | strip switch branch + rejection-feedback + diff-preview gate |
| `services/result-watcher.js` | strip Kimi-specific branch |
| `services/rpc-client.js` | strip git / git_write / setGitRoot wrappers (kept: history tools) |
| `transports/clipboard.js` | |
| `transports/dom.js` | |
| `transports/http-bridge.js` | |
| `utils/` | hash, logger, sleep, sound, speed-config, speed, toast — `utils/diff.js` is **Pro** (deleted) |
| `prompts/agentctx.txt` | Only this file — the other prompts are Pro |
| `assets/` | |
| `icons/` | |

---

## 4.3 Extension — Pro (not included in the Community repo)

### Pro tabs (files deleted from Community)

| File | Notes |
|---|---|
| `popup/project.js` + `project.css` | Project tab — git panel, file tree, search, viewer |
| `popup/__tests__/project-history.test.js` | Tests for the Project tab history navigation — deleted with `project.js` (it reads that file at load) |
| `popup/roles.js` + `roles.css` | Role tab — set Dev/Reviewer + multi-agent switch |
| `popup/terminal.js` + `terminal.css` | Terminal tab — log viewer, sub-run panel |
| `popup/skills.js` + `skills.css` | Skills tab |
| `popup/skill-editor.js` | Custom Skills editor |
| `popup/skill-store.js` | Skill store |
| `popup/skills-io.js` | Import/export skill |

### Pro subsystems

| File | Notes |
|---|---|
| `services/role-manager.js` | **Pro** — role subsystem (auto-unset on URL change, tab-close cleanup, `handleSwitchTab`). Loaded by `background.js` via `importScripts`; exposed on `self.__RUNCTX_ROLE__`. |
| `services/diff-preview-modal.js` | Diff preview |
| `services/license-gate.js` | **Pro** — content-script license predicate. Deleted from Community. |
| `popup/license.js` + `popup/license.css` | **Pro** — Settings-tab License UI. Deleted from Community. |
| `popup/mobile-token.js` + `mobile-token.css` | Mobile remote token UI |
| `mobile-bridge.js` | Mobile remote (WS bridge, hardcoded DeepSeek — will generalize later) |
| `utils/diff.js` | Line-based LCS diff for the Project tab diff preview |

### Pro adapters (deleted + removed from manifest)

| File |
|---|
| `adapters/qwen.js` |
| `adapters/zai.js` |
| `adapters/kimi.js` |
| `adapters/huggingface.js` |
| `adapters/ptero.js` |
| `adapters/duck.js` |
| `adapters/arena.js` |
| `adapters/aistudio.js` |

### @mention subsystem (deleted)

| File | Notes |
|---|---|
| `mention/core.js` | @mention core |
| `mention/id-injector.js` | |
| `mention/rpc-bridge.js` | |
| `mention/mention.css` | |
| `mention/adapters/` | |
| `mention/__tests__/` | |

### Firefox layer (deleted from Community)

| File | Notes |
|---|---|
| `utils/browser-polyfill.js` | Firefox `browser` ↔ `chrome` aliasing + callback shim |
| `utils/firefox-shim.js` | `importScripts` no-op + `chrome.sidePanel` shim on Firefox |
| `manifest.firefox.json` | Firefox manifest source (build input for `runctx-extension-firefox/`) |
| `scripts/build-firefox.sh` | Build script — stripped from the Community repo |

### Pro prompts (`prompts/`)

| File |
|---|
| `prompts/dev.txt` |
| `prompts/reviewer.txt` |
| `prompts/dev-skill.txt` |
| `prompts/reviewer-skill.txt` |
| `prompts/chat-dev.txt` |
| `prompts/chat-reviewer.txt` |
| `prompts/payload-skill.txt` |
| `prompts/e2e-crud-skill.txt` |
| `prompts/e2e-switch-agents.txt` |
| `prompts/todo-task.txt` |

---

## 4.4 Files that no longer exist

These were listed in earlier versions of this doc but have been **deleted from
the Pro repo** — do not re-add them:

| File | Why it's gone |
|---|---|
| `popup/features.js` | Removed with the plan-gate work. No runtime feature-flag file today. |
| `popup/plan-init.js` | Runtime plan gate removed |
| `popup/brand-init.js` | Runtime plan gate removed |
| `services/license.js` (content-script API) | Replaced by `services/license-gate.js` |
| `services/license-check.js` (SW logic) | Replaced by `popup/license.js` + `services/license-gate.js` |
| `services/__tests__/plan-gate.test.js` | Plan gate removed |
| `scripts/split/11-features-plan.sh` | Split module removed |

---

## Read next

→ `split/2-storage-and-pricing.md` — storage shape, key format, pricing.
