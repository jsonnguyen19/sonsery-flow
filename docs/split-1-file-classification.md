# 1. File classification — Community vs Pro

> **Cụm tài liệu:** `split-*`. File này liệt kê file nào thuộc bản Community
> (MIT, ship ra public), file nào chỉ có ở Pro.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 4.1 Backend Python — toàn bộ thuộc Community (MIT)

Tất cả file trong `runctx/` là Community. Không có logic Pro nào ở backend.

| File / thư mục | Ghi chú |
|---|---|
| `runctx/__init__.py` | |
| `runctx/analytics.py` | Backend thu thập — UI analytics là Pro |
| `runctx/bridge.py` | HTTP bridge server |
| `runctx/clipboard/` | Cross-platform clipboard |
| `runctx/constants.py` | |
| `runctx/core_main.py` | |
| `runctx/dispatcher.py` | |
| `runctx/handlers.py` | 4 tool: shell/read/replace/write |
| `runctx/history.py` | Ring buffer lịch sử |
| `runctx/payload.py` | |
| `runctx/readonly.py` | 10 RPC tool đọc |
| `runctx/root.py` | |
| `runctx/rpc.py` | |
| `runctx/runner.py` | |
| `runctx/shell_runner.py` | |
| `runctx/state.py` | |
| `runctx/subruns.py` | |
| `runctx/ui.py` | CLI UI |
| `runctx/utils/` | fence, fs, hash, output, process |
| `runctx/watcher.py` | |
| `runctx_core.py` | Facade entrypoint |
| `watchctx.py` | Facade entrypoint |
| `sync-prompts.py` | Auto-gen prompts.js từ prompts/*.txt |
| `scripts/` | setup.py, setup-dev.sh, about.py, render-assets.sh, split-community.sh, sync-community.sh |
| `tests/` | Toàn bộ test suite |

---

## 4.2 Extension — Community

| File | Ghi chú |
|---|---|
| `background.js` | Service worker — toàn bộ thuộc Community (chỉ importScripts license-check bị strip) |
| `content-marker.js` | Set `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` — entry đầu tiên |
| `content.js` | Injection entrypoint (block initMention bị strip) |
| `popup.js` | Popup entrypoint |
| `popup/features.js` | Feature flags + plan (default `'community'` trong Community) |
| `popup/plan-init.js` | Hydrate plan từ storage trước setupTabs() |
| `popup/theme-init.js` | |
| `popup/tokens.js` | |
| `popup/base.css` | |
| `popup/common.css` | |
| `popup/tabs.css` | |
| `popup/buttons.css` | |
| `popup/tabs.js` | Tab bar + `_applyPlanGate()` + `shouldRemoveTab()` |
| `popup/helpers.js` | `autoCollapseSidebar` + `runInTab` (4 host) |
| `popup/speed.js` + `speed-config.js` | |
| `popup/stats.js` + `stats.css` + `stats-analytics.css` | Tab Stats |
| `popup/history.js` + `history.css` | Tab History |
| `popup/settings.js` | Tab Settings (License UI bị strip) |
| `popup/actions.js` + `actions-manual.js` + `actions-inject.js` | actions-inject strip branch dev/reviewer + diff-preview toggle; actions.js strip toàn bộ setupRoleButtons / setupSwitchRoleButton / setupRefreshSwitchButton |
| `popup/prompts.js` | Auto-gen — Community build chỉ giữ `AGENTCTX_CONTENT` |
| `adapters/chatgpt.js` | |
| `adapters/claude.js` | |
| `adapters/gemini.js` | strip @mention support |
| `adapters/deepseek.js` | strip @mention support |
| `adapters/fallback.js` | |
| `adapters/index.js` | Registry + `_COMMUNITY_ADAPTERS` whitelist + `_computeVisibleAdapters()` |
| `services/payload-detector.js` | strip RUNCTX_SPECIAL_TYPES + `"switch"` khỏi `allTools` |
| `services/payload-stability.js` | |
| `services/payload-watcher.js` | strip diff-preview gate + sendRejectionFeedback + switch branch |
| `services/result-watcher.js` | |
| `services/rpc-client.js` | strip toàn bộ git / git_write / setGitRoot wrappers |
| `transports/clipboard.js` | |
| `transports/dom.js` | |
| `transports/http-bridge.js` | |
| `utils/` | Toàn bộ (hash, logger, sleep, sound, speed-config, speed, toast) — `utils/diff.js` là Pro |
| `prompts/agentctx.txt` | Chỉ file này — các prompt khác là Pro |
| `assets/` | |
| `icons/` | |

---

## 4.3 Extension — Pro (không đưa vào Community repo)

| File | Ghi chú |
|---|---|
| `popup/project.js` + `project.css` | Tab Project — git panel, file tree, search, viewer |
| `popup/roles.js` + `roles.css` | Tab Role — set Dev/Reviewer + switch multi-agent (100% Pro) |
| `utils/diff.js` | Line-based LCS diff cho Project tab diff preview (Pro) |
| `popup/terminal.js` + `terminal.css` | Tab Terminal — log viewer, sub-run panel |
| `popup/chat.js` + `chat.css` | Tab Chat — mirror DeepSeek |
| `popup/skills.js` + `skills.css` | Tab Skills |
| `popup/skill-editor.js` | Custom Skills editor |
| `popup/skill-store.js` | Skill store |
| `popup/skills-io.js` | Import/export skill |
| `popup/mobile-token.js` + `mobile-token.css` | Mobile remote token UI |
| `mobile-bridge.js` | Mobile remote (WS bridge, hardcoded DeepSeek — sẽ generalize sau) |
| `adapters/qwen.js` | |
| `adapters/zai.js` | |
| `adapters/kimi.js` | |
| `adapters/huggingface.js` | |
| `adapters/ptero.js` | |
| `adapters/duck.js` | |
| `adapters/arena.js` | |
| `adapters/aistudio.js` | |
| `services/diff-preview-modal.js` | Diff preview |
| `services/license.js` | Content script API cho license |
| `services/license-check.js` | Service worker logic — import vào background.js |
| `mention/core.js` | @mention |
| `mention/id-injector.js` | |
| `mention/rpc-bridge.js` | |
| `mention/mention.css` | |
| `mention/adapters/` | |
| `prompts/dev.txt` | Prompt skill Dev |
| `prompts/reviewer.txt` | Prompt skill Reviewer |
| `prompts/dev-skill.txt` | |
| `prompts/reviewer-skill.txt` | |
| `prompts/payload-skill.txt` | |
| `prompts/e2e-crud-skill.txt` | |
| `prompts/e2e-switch-agents.txt` | |
| `prompts/todo-task.txt` | |

---

## Đọc tiếp

→ `split-2-storage-and-pricing.md` — storage shape, key format, giá bán.
