# Sonsery Flow — Feature TODO

> Quick read for development. Feature descriptions, not deep technical.
> Created: 2026-09-13 · Updated: 2026-09-24 · Version: v0.7.0

**Status legend:** ✅ done · 🔶 partial · ⬜ not done

---

## Tier 1 — Foundation (done)

### 1. Bridge RPC ✅
- **What:** Lets the extension ask the backend directly (like "give me git status") and get the result right away, instead of only polling the final result.
- **Status:** Done. `runctx/bridge.py` exposes `/rpc`, `runctx/rpc.py` validates paths, `runctx/dispatcher.py` maps 10 tools. The extension calls via `services/rpc-client.js` → `transports/http-bridge.js` → `background.js` (`RUNCTX_BRIDGE_RPC`).

### 2. New tools (read-only, safe) ✅
- **Git:** status, diff, log, branch.
- **List / Tree:** view directory tree (depth limit + excluded dirs).
- **Search / Grep:** find files by name (glob) or content (rg fallback grep).
- **Stat:** quick info on 1 file.
- **Read:** read file content (range by line).
- **Status:** All in `runctx/readonly.py`. Full wrappers in `services/rpc-client.js` (including `readFile`, `gitDiff`, `gitBranch`).

### 3. @mention file in chat input 🔶
- **What:** Type `@` in the AI web chat box → a list of files/folders appears → click to insert at the current typing position. Like Copilot/Cursor.
- **Status:** **Core done** (`mention/core.js` 27KB) — has `formatFileForInsert`, `mapLangFromExt`, `pickFence`, warn for files >8KB, RPC bridge, vitest tests (`mention/__tests__/core.test.js`). **Still missing:** adapter per site (ChatGPT / Claude / Gemini / DeepSeek) — only the `_mention-template.js` skeleton exists.

---

## Tier 2 — Clear differentiation (done)

### 4. Project tab — Git panel ✅
- **What:** A tab in the extension to view git: status, diff, log, branch, with buttons.
- **Status:** Done. `popup/project.js` parses staged/unstaged/untracked + branch badge; colored diff viewer; log/branch rendered as lists; click file → diff/view.

### 5. Project tab — File tree + Viewer ✅
- **What:** View the project file tree, click a file to read its content right away.
- **Status:** Done. Collapsible tree + depth L1/L2/L3/All + expand-all; click file → `RpcClient.readFile` → viewer with line numbers.

### 6. Quick file search ✅
- **What:** Fast file search box (type a few chars and it finds).
- **Status:** Done. 2 modes Name (glob) / Grep (content), runs globally via `handle_search`. Click a result → open the file in the viewer.

### 7. Add context upgrade 🔶
- **What:** Pin file/folder to the session context. The AI always sees the pinned files without needing to re-inject.
- **Status:** **One-time mention done** (inserts the file content into the composer). **Dynamic pin as context** (auto-inject into every prompt) not done — currently only `#pinTabBtn` to pin the tab in the watcher, not to pin files.

---

## Tier 3 — Retention

### 8. Payload / result history ✅
- **What:** Log every payload run and its result, can view again / re-run.
- **Status:** MVP done. Backend: `runctx/history.py` (JSON file ring buffer, atomic write, thread-safe, cap configurable 20–1000, default 100). Hooked in `runctx/watcher.py` after `_publish_result`. 4 RPC tools: `get_history` (list summary, with pagination), `get_history_detail` (full row), `clear_history`, `set_history_cap`. UI: History tab (secondary — falls into the overflow ⋯ when popup <450px), list row + click to open the detail drawer, Refresh/Clear all buttons. Settings has a History Cap field.
- **Not done (deliberate, MVP):** Re-copy payload button (the boss locked this out). Filter/search by tool/status/time.
- **Scale path:** if >1000 rows or strong filtering is needed → move to SQLite (the current schema has enough metadata).

### 9. License key gate ⬜
- **What:** Check the license key (LemonSqueezy API) at startup + periodically every 7 days, offline grace 14 days.
- **Why needed:** Pricing `SF-SO-` / `SF-MT-` / `SF-UP-` is defined, but there's **no check code** — this is a revenue blocker.

### 10. Diff preview before applying ⬜
- **What:** Block `replace`/`write` payloads before writing the file, show the diff for the user to approve.
- **Status:** Not done. See `docs/ui-7-project.md` §9.1 for details.

---

## Tier 4 — Later (nice-to-have)

| # | Feature | Plan | Status |
|---|---|---|---|
| 11 | Terminal output viewer (embedded in Project) | — | ⬜ (standalone Terminal tab already exists) |
| 12 | Custom tool — users define their own tools | Team+ | ⬜ |
| 13 | Team shared prompt library + admin dashboard | Team | ⬜ |
| 14 | Adapter for Cursor / Windsurf | Pro+ | ⬜ |
| 15 | Cloud prompt / context sync | Pro | ⬜ |
| 16 | Usage analytics dashboard | Team | ⬜ (design: `features-analytics.md`) |
| 17 | Voice → payload | Later | ⬜ |

### Tier 5 — New proposals (2026-09-24)

| # | Feature | Plan | Status | Doc |
|---|---|---|---|---|
| 18 | Shell dry-run — block dangerous commands, confirm before running | **Pro** | ⬜ design | `features-shell-dryrun.md` |
| 19 | Custom Skills — users add/edit/delete skills via the Skills tab UI | **Pro** | ⬜ design | `features-custom-skills.md` |
| 20 | Local LLM Adapter (Ollama / LM Studio) — fallback when out of quota | **Pro** | ⬜ design | `features-local-llm-adapter.md` |
| 21 | Adapter Health Monitor — auto-detect a broken adapter when web AI changes DOM | Pro | ⬜ note | (no doc yet) |

> **Plan-split note (2026-09-25):** The Free/Pro boundary is hard-locked at
> [`free-edition.md`](free-edition.md). Items #18–20 were moved from Free → **Pro**
> to keep Free minimal, with a clear funnel. Details in `free-edition.md` §4.

---

## Suggested implementation order (remaining)

| Priority | Work | Status |
|---|---|---|
| P0 | **License key gate** | ⬜ Revenue blocker |
| P1 | **@mention adapter** for ChatGPT / Claude / Gemini / DeepSeek | 🔶 Core done |
| P1 | **Shell dry-run** (#18) | ⬜ design |
| P2 | **Custom Skills UI** (#19) | ⬜ design |
| P2 | Dynamic file context pin | ⬜ |
| P2 | **Payload Analytics** (#16) | ⬜ design |
| P3 | **Local LLM Adapter** (#20) | ⬜ design |
| P3 | **Adapter Health Monitor** (#21) | ⬜ note |
| — | ~~**Diff preview** before applying~~ | ✅ |
| — | ~~**Payload/result history**~~ | ✅ |
| — | ~~**Sub-run Manager**~~ | ✅ (verified 2026-09-24) |

---

## Notes

- Bridge RPC now runs end-to-end with 10 tools — the foundation for all interactive UI features.
- Project tab v0.7.0 **exceeds the original skeleton**: has history nav, visual viewer, collapsible tree, file content viewer.
- Terminal tab (log viewer) exists, see `docs/ui-terminal-logs.md`.
- @mention is harder than expected because each web AI uses a different editor — core done, only site-specific adapters left.
