# 1. File classification — Community vs Pro

> **Doc series:** `split-*`. This file lists which files belong to the Community
> build (MIT, shipped to public) and which exist only in Pro.
>
> Read `split-0-overview.md` first for context.

---

## 4.1 Backend Python — entirely Community (MIT)

Most of `runctx/` is Community. Pro exceptions: `analytics.py` and the `tools/` package — the split script deletes them then strips wiring in dispatcher / constants / bridge / rpc / root / watcher.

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
| `runctx/tools/` | **Pro** — git / fs_read / roots RPC handlers (split from the old `readonly.py`), delete the whole package from Community |
| `runctx-extension/content.js` (chat scrape) | **Pro** — `scrapeDeepSeekChat`, `scrollAndScrapeOlder`, `findScrollContainer`, `msgKey`, `RUNCTX_SCRAPE_CHAT` handler (Chat tab in the side panel), stripped in 08 |
| `runctx-extension/background.js` (chat fetch) | **Pro** — `DEEPSEEK_HOST_RE`, `findDeepSeekTab`, `handleChatFetch`, `RUNCTX_CHAT_FETCH` handler (Chat tab), stripped in 07 |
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
| `sync-prompts.py` | Auto-gen prompts.js from prompts/*.txt |
| `scripts/` | setup.py, setup-dev.sh, about.py, render-assets.sh, split-community.sh, sync-community.sh |
| `tests/` | Entire test suite |

---

## 4.2 Extension — Community

| File | Notes |
|---|---|
| `background.js` | Service worker — entirely Community |
| `content-marker.js` | Sets `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` — first entry |
| `content.js` | Injection entrypoint (initMention block stripped) |
| `popup.js` | Popup entrypoint |
| `popup/features.js` | Dev feature flags (`window.__RUNCTX_FLAGS__`) |
| `popup/theme-init.js` | |
| `popup/tokens.js` | |
| `popup/base.css` | |
| `popup/common.css` | |
| `popup/tabs.css` | |
| `popup/buttons.css` | |
| `popup/tabs.js` | Tab bar + `_applyChatFeatureFlag()` |
| `popup/helpers.js` | `autoCollapseSidebar` + `runInTab` (4 hosts) |
| `popup/speed.js` + `speed-config.js` | |
| `popup/stats.js` + `stats.css` + `stats-analytics.css` | Stats tab |
| `popup/history.js` + `history.css` | History tab |
| `popup/settings.js` | Settings tab |
| `popup/actions.js` + `actions-manual.js` + `actions-inject.js` | actions-inject strips the dev/reviewer branch + diff-preview toggle; actions.js strips all of setupRoleButtons / setupSwitchRoleButton / setupRefreshSwitchButton |
| `popup/prompts.js` | Auto-gen — Community build keeps only `AGENTCTX_CONTENT` |
| `adapters/chatgpt.js` | |
| `adapters/claude.js` | |
| `adapters/gemini.js` | strip @mention support |
| `adapters/deepseek.js` | strip @mention support |
| `adapters/fallback.js` | |
| `adapters/index.js` | Pure registry (no plan-based filter) |
| `services/payload-detector.js` | strip RUNCTX_SPECIAL_TYPES + `"switch"` from `allTools` |
| `services/payload-stability.js` | |
| `services/payload-watcher.js` | strip diff-preview gate + sendRejectionFeedback + switch branch |
| `services/result-watcher.js` | |
| `services/rpc-client.js` | strip all git / git_write / setGitRoot wrappers |
| `transports/clipboard.js` | |
| `transports/dom.js` | |
| `transports/http-bridge.js` | |
| `utils/` | Entire (hash, logger, sleep, sound, speed-config, speed, toast) — `utils/diff.js` is Pro |
| `prompts/agentctx.txt` | Only this file — the other prompts are Pro |
| `assets/` | |
| `icons/` | |

---

## 4.3 Extension — Pro (not included in the Community repo)

| File | Notes |
|---|---|
| `popup/project.js` + `project.css` | Project tab — git panel, file tree, search, viewer |
| `popup/roles.js` + `roles.css` | Role tab — set Dev/Reviewer + multi-agent switch (100% Pro) |
| `utils/diff.js` | Line-based LCS diff for the Project tab diff preview (Pro) |
| `popup/terminal.js` + `terminal.css` | Terminal tab — log viewer, sub-run panel |
| `popup/chat.js` + `chat.css` | Chat tab — mirror DeepSeek |
| `popup/skills.js` + `skills.css` | Skills tab |
| `popup/skill-editor.js` | Custom Skills editor |
| `popup/skill-store.js` | Skill store |
| `popup/skills-io.js` | Import/export skill |
| `popup/mobile-token.js` + `mobile-token.css` | Mobile remote token UI |
| `mobile-bridge.js` | Mobile remote (WS bridge, hardcoded DeepSeek — will generalize later) |
| `adapters/qwen.js` | |
| `adapters/zai.js` | |
| `adapters/kimi.js` | |
| `adapters/huggingface.js` | |
| `adapters/ptero.js` | |
| `adapters/duck.js` | |
| `adapters/arena.js` | |
| `adapters/aistudio.js` | |
| `services/diff-preview-modal.js` | Diff preview |
| `mention/core.js` | @mention |
| `mention/id-injector.js` | |
| `mention/rpc-bridge.js` | |
| `mention/mention.css` | |
| `mention/adapters/` | |
| `prompts/dev.txt` | Dev skill prompt |
| `prompts/reviewer.txt` | Reviewer skill prompt |
| `prompts/dev-skill.txt` | |
| `prompts/reviewer-skill.txt` | |
| `prompts/payload-skill.txt` | |
| `prompts/e2e-crud-skill.txt` | |
| `prompts/e2e-switch-agents.txt` | |
| `prompts/todo-task.txt` | |

---

## Read next

→ `split-2-storage-and-pricing.md` — storage shape, key format, pricing.
