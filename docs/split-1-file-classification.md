# 1. File classification — Community vs Pro

> **Cụm tài liệu:** `split-*`. File này liệt kê file nào thuộc bản Community
> (MIT, ship ra public), file nào chỉ có ở Pro.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 4.1 Backend Python — toàn bộ thuộc Community (MIT)

Phần lớn `runctx/` là Community. Ngoại lệ Pro: `analytics.py` và package `tools/` — script split xoá chúng rồi strip wiring ở dispatcher / constants / bridge / rpc / root / watcher.

| File / thư mục | Ghi chú |
|---|---|
| `runctx/__init__.py` | |
| `runctx/analytics.py` | **Pro** — bị xoá khỏi Community (kèm section ANALYTICS trong `constants.py`) |
| `runctx/bridge.py` | HTTP bridge server |
| `runctx/platform/` | Lớp cross-platform: clipboard, shell, process, lock, zombie, askpass, system |
| `runctx/constants.py` | |
| `runctx/core_main.py` | |
| `runctx/dispatcher.py` | |
| `runctx/handlers.py` | 4 tool: shell/read/replace/write |
| `runctx/history.py` | Ring buffer lịch sử |
| `runctx/payload.py` | |
| `runctx/tools/` | **Pro** — git / fs_read / roots RPC handlers (tách từ `readonly.py` cũ), xoá cả package khỏi Community |
| `runctx-extension/content.js` (chat scrape) | **Pro** — `scrapeDeepSeekChat`, `scrollAndScrapeOlder`, `findScrollContainer`, `msgKey`, `RUNCTX_SCRAPE_CHAT` handler (Chat tab trong side panel), strip trong 08 |
| `runctx-extension/background.js` (chat fetch) | **Pro** — `DEEPSEEK_HOST_RE`, `findDeepSeekTab`, `handleChatFetch`, `RUNCTX_CHAT_FETCH` handler (Chat tab), strip trong 07 |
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
| `sync-prompts.py` | Auto-gen prompts.js từ prompts/*.txt |
| `scripts/` | setup.py, setup-dev.sh, about.py, render-assets.sh, split-community.sh, sync-community.sh |
| `tests/` | Toàn bộ test suite |

---

## 4.2 Extension — Community

| File | Ghi chú |
|---|---|
| `background.js` | Service worker — toàn bộ thuộc Community |
| `content-marker.js` | Set `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` — entry đầu tiên |
| `content.js` | Injection entrypoint (block initMention bị strip) |
| `popup.js` | Popup entrypoint |
| `popup/features.js` | Dev feature flags (`window.__RUNCTX_FLAGS__`) |
| `popup/theme-init.js` | |
| `popup/tokens.js` | |
| `popup/base.css` | |
| `popup/common.css` | |
| `popup/tabs.css` | |
| `popup/buttons.css` | |
| `popup/tabs.js` | Tab bar + `_applyChatFeatureFlag()` |
| `popup/helpers.js` | `autoCollapseSidebar` + `runInTab` (4 host) |
| `popup/speed.js` + `speed-config.js` | |
| `popup/stats.js` + `stats.css` + `stats-analytics.css` | Tab Stats |
| `popup/history.js` + `history.css` | Tab History |
| `popup/settings.js` | Tab Settings |
| `popup/actions.js` + `actions-manual.js` + `actions-inject.js` | actions-inject strip branch dev/reviewer + diff-preview toggle; actions.js strip toàn bộ setupRoleButtons / setupSwitchRoleButton / setupRefreshSwitchButton |
| `popup/prompts.js` | Auto-gen — Community build chỉ giữ `AGENTCTX_CONTENT` |
| `adapters/chatgpt.js` | |
| `adapters/claude.js` | |
| `adapters/gemini.js` | strip @mention support |
| `adapters/deepseek.js` | strip @mention support |
| `adapters/fallback.js` | |
| `adapters/index.js` | Registry thuần (không filter theo plan) |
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
