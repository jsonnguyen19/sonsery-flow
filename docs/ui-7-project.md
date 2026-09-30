# UI — Project tab

> Feature tab, added in Sprint 1 (Bridge RPC). It is the UI that consumes
> Bridge RPC to read project data (git, file tree, search).
> This doc describes the **appearance + behavior** of the tab.
>
> ✅ **Actual status (2026-09-17, v0.7.0):** the tab is more complete than the
> original skeleton. It has:
> - Git / Tree / Search sub-navigation (`.proj-subtabs`, `.proj-panel`).
> - A **visual viewer** instead of raw JSON: Git status parses staged/unstaged/
>   untracked + branch badge; Diff viewer with add/del/hunk coloring + line numbers;
>   File tree collapsible + depth control (L1/L2/L3/All); Search 2 modes
>   (Name / Grep).
> - A **history stack** (back/forward) between views.
> - A **Raw toggle** (`{ }`) to view raw JSON when debugging.
> - Copy output, Refresh view, click a file → view content (via the RPC `read`).
>
> Sections 1–8 below describe the current status (already updated).
> Section 9 is kept as a roadmap for features **not yet done** (diff preview,
> extended structured output, @mention wiring — see `features-todo.md`).

---

## 1. Purpose

Let users quickly view project state right in the side panel, without
switching back to a code editor:

- Git status / log.
- File tree (tree) + info on 1 file (stat).
- Search by name or content.

All via the **Bridge RPC** (`RpcClient`), no clipboard, doesn't touch the
automation flow.

---

## 2. Position in the panel

The Project tab sits between **Flow** and **Skills**:

```
┌──────────────────────────────────────────────────┐
│ TABS — segmented control full width              │
│  [ Flow ][ Project ][ Skills ][ Stats ][ Settings ]│
└──────────────────────────────────────────────────┘
```

- `data-tab="project"`, content `#tab-project`.
- Active state like other tabs (accent-soft + brighter text).
- No separate badge / dot.

---

## 3. Current visual structure (top → bottom)

```
┌────────────────────────────────────────┐
│ [ 🌿 Git ][ 📁 Tree ][ 🔍 Search ]     │  ← sub-tabs (.proj-subtabs)
├────────────────────────────────────────┤
│ (panel per selected sub-tab)           │
│                                        │
│ Git panel:                             │
│   [ Status ][ Diff ][ Log ][ Branch ]  │
│                                        │
│ Tree panel:                            │
│   [ path (default .) ][L1|L2|L3|All]   │
│   [⤢ expand all]          [ Tree ]     │
│                                        │
│ Search panel:                          │
│   [ query ][ Name|Grep ][ Search ]     │
├────────────────────────────────────────┤
│ Viewer card (.proj-viewer-card)        │
│  [← →] Title                 [↻ ⎘ { }] │  ← history + tools
│ ┌────────────────────────────────────┐ │
│ │ #projVisualView — structured       │ │
│ │ content (git status/diff/tree/     │ │
│ │ search/file content)               │ │
│ │                                    │ │
│ │ #projOutput — raw JSON (hidden by  │ │
│ │ default, shown when clicking { }   │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

> The viewer **no longer dumps raw JSON**. `#projOutput` is only a fallback/debug,
> shown when the user actively clicks the `{ }` button in the viewer header. Every button renders
> structured HTML into `#projVisualView`.

---

## 4. Details of each block (current)

### 4.1 Git

- Section header: `GIT` (uppercase, `--fs-xs`, `--text-mute`).
- 2-column grid, gap `--sp-2`:
  - `#projGitStatusBtn` — text `Status`.
  - `#projGitLogBtn` — text `Log`.
- Both are **secondary buttons** (`--bg-2`, `--border`, `--text` text, `--fs-sm`/500).
- Hover: `--bg-3`, border `--border-strong`.
- **Note:** `Status`/`Log` are just an end-to-end demo for Bridge RPC, not a
  feature. See 9.1 for what a real Git panel needs.

### 4.2 Files

- Section header: `FILES`.
- Flex row: `#projPathInput` (flex 1) + `#projTreeBtn` (inline, padding 6px 12px).
  - `#projPathInput`: `type="text"`, placeholder `path (default .)`, default value `.`.
  - `#projTreeBtn`: text `Tree`.
- Below: `#projStatBtn` — secondary button full width, text `Stat this path`.
- Empty path → JS falls back to `.`.
- **Note:** `Tree` currently just dumps the JSON tree as text, **not clickable**.
  See 9.2 for what a real file tree viewer needs.

### 4.3 Search

- Section header: `SEARCH`.
- Flex row: `#projSearchInput` (flex 1) + `#projSearchBtn` (inline).
  - `#projSearchInput`: `type="text"`, placeholder `query`.
  - `#projSearchBtn`: text `Search`.
- Empty query → JS shows `Search: enter a query first.` in the output, no RPC call.
- Search currently uses `mode="content"` (content grep). Mode `name` has no separate button.
- **Note:** this is a raw grep, not a fuzzy quick file search.
  See 9.3 for what a real quick search needs.

### 4.4 Output

- `#projOutput`: block `.proj-output`.
  - Font: `ui-monospace, SFMono-Regular, Menlo, monospace`, `--fs-xs`.
  - `--bg-2` background, `--border` border, `--r-md` radius, padding `--sp-2`.
  - `max-height: 240px`, `overflow: auto`.
  - `white-space: pre-wrap`, `word-break: break-word`.
- Initial state: `No output yet.`
- During a call: show `<label>...` (e.g. `git status...`).
- Result: pretty JSON (`JSON.stringify(res, null, 2)`).
- Error: `<label> error: <message>`.
- **Note:** raw JSON dump is only for debugging. Real features must render structured
  (see 9.4).

---

## 5. Behavior (current skeleton)

### 5.1 Call flow

Every button calls via `window.__RUNCTX__.RpcClient`, NOT
`chrome.runtime.sendMessage` or `/rpc` directly:

```
UI (project.js)
  → RpcClient.gitStatus() / .tree(path) / ...
    → HttpBridgeTransport.callRpc(tool, params)
      → background: RUNCTX_BRIDGE_RPC
        → fetch POST /rpc
          → backend dispatcher → tool
```

### 5.2 Button → RPC mapping

| Button | Call |
|---|---|
| Status | `RpcClient.gitStatus()` |
| Diff (staged file) | `RpcClient.gitDiff(path, { staged: true })` → `git diff --cached -- <path>` |
| Diff (unstaged file) | `RpcClient.gitDiff(path, { staged: false })` → `git diff -- <path>` |
| Tick (unstaged/untracked) | `RpcClient.gitStage(path)` → `git add -- <path>` |
| Tick (staged, untick) | `RpcClient.gitUnstage(path)` → `git restore --staged -- <path>` |
| Discard `↺` | `RpcClient.gitDiscard(path)` → `git restore -- <path>` (untracked: `git clean -f -- <path>`) |
| Log | `RpcClient.gitLog(20)` |
| Commit detail (click commit) | `RpcClient.gitShow(ref)` → `git show --stat --patch --format=fuller <ref>` |
| Tree | `RpcClient.tree(path)` |
| Stat this path | `RpcClient.stat(path)` |
| Search | `RpcClient.search(query, { path, mode: "content" })` |

### 5.3 Error handling

- Transport error (bridge unavailable) → `RpcClient` returns `{ ok:false, status:0, error }`.
- UI still renders the response JSON, no crash.
- Path traversal / forbidden tool → backend returns 400/403, UI shows the error JSON.

---

### 4.5 Root Bar (v0.8.0)

Lets the user pick the repo/workspace they're working on when watchctx starts in a
parent workspace (containing multiple sub-repos).

- Layout: `ROOT` label + `#projRootSelect` (select, flex 1) + `#projRootRefreshBtn`
  (icon `↻`, 24×24).
- Option format:
  - `● . (workspace)` — base root, if not a git repo.
  - `● . (repo)` — if the base root itself is a git repo (shows `🌿`).
  - `🌿 <name>` — a sub-folder that is a git repo.
  - `📁 <name> (not a repo)` — a sub-folder that is not git.
- Changing the select → calls RPC `git_root { path }` → backend writes `.state/watchctx.active-root`
  → `_get_project_root()` prioritizes active-root (if inside base) → all subsequent
  git/tree/search/read RPCs scope to the new root.
- `↻` button → calls RPC `roots` → re-scan 1 sub-level inside the base root.
- When a git command fails, the UI categorizes into 2 friendly empty-states instead of
  showing a raw `⚠️ git command failed` error:
  - **Not a repo** (error or stderr containing `not a git repository`) →
    "No Git repository here" + hint to pick a sub-repo from the Root Bar.
  - **Generic failure** (backend only returns `git command failed` with no specific
    stderr, or an empty error) → "Git is unavailable here" + hint that git isn't
    installed / the folder isn't a repo.
  - Other specific error messages → show the error as before.
  - Logic in `isNotARepoError()` (accepts both `error` and `item.output`),
    `showNotARepoState()`, `showGitUnavailableState()` and `showGitError()`
    in `popup/project.js`. All git views (status/diff/log/branch/stash/
    commit/stash-show) go through `showGitError(u.error, u.item?.output)`.
- The server is the source of truth: the `roots` response returns `current` (relative path of the
  active root) → the UI syncs `state.activeRoot` to `current`, doesn't track on its own.

**New RPC:**

| Tool | Params | Returns |
|---|---|---|
| `roots` | `{}` | `[{success, base, current, roots: [{path, name, kind, is_git, branch}]}]` |
| `git_root` | `{path: str}` | `[{path, success, root, is_git?, branch?}]` |

`git_root` validates `path` against the **base root** (not the active root) — because the path
is chosen BEFORE the active-root is set. Other tools validate against the active root.

## 6. Preserved constraints

- **Don't touch the legacy result flow**: `GET /result`, `POST /result/consume`,
  payload-watcher, result-watcher — the Project tab is unrelated.
- **Don't call sendMessage/rpc directly** from the UI — only via `RpcClient`.
- **Git write tools are controlled**: the Project tab is allowed `git_write` (actions
  `stage` / `unstage` / `discard`) — a separate whitelist in `RPC_TOOLS`,
  does NOT open `shell`/`replace`/`write`. All paths still go through `_resolve_within_root`
  (relative, no `..`, no symlink escape, no excluded dirs).
- **Diff semantics**: staged = `git diff --cached` (HEAD↔index),
  unstaged = `git diff` (index↔working tree). Don't use `git diff HEAD` merged
  anymore — to match VSCode behavior (edit 1→3, add, edit 5: staged shows 1→3,
  unstaged shows 3→5).
- Script load order in `popup.html`:
  `logger → http-bridge → rpc-client → project → tabs → ... → popup.js`.
  `popup.js` calls `setupProjectTab()` (with an `if` guard).

---

## 7. Related files

| File | Role |
|---|---|
| `popup.html` | Tab markup + UI |
| `popup/project.js` | Handlers + render |
| `popup/tabs.js` | Register `#tab-project` |
| `popup.js` | Calls `setupProjectTab()` |
| `popup/common.css` | `.proj-output` + `input[type="text"]` |
| `services/rpc-client.js` | `RpcClient` wrappers (git + git_write) |
| `transports/http-bridge.js` | `callRpc()` |
| `background.js` | Branch `RUNCTX_BRIDGE_RPC` |
| `runctx/readonly.py` | `handle_git` (staged param) + `handle_git_write` + `handle_roots` + `handle_git_root` |
| `runctx/dispatcher.py` | `_dispatch_git` + `_dispatch_git_write` + `_dispatch_roots` + `_dispatch_git_root` |
| `runctx/constants.py` | `RPC_TOOLS` (adds `git_write`, `roots`, `git_root`) |
| `runctx/rpc.py` | `_get_project_root` (prioritizes active-root), `_resolve_within_root` (accepts `base_root`) |
| `runctx/watcher.py` | Deletes `watchctx.active-root` on exit |

---

## 8. Summary: what IS a feature

Updated per actual code `popup/project.js` (v0.7.0):

| Item | Status | Notes |
|---|---|---|
| Git / Tree / Search sub-tabs | ✅ Feature | `.proj-subtabs` + `.proj-panel` |
| Git `Status` | ✅ Feature | 3 collapsible groups (Staged / Changes / Untracked), branch badge + ahead/behind, per file: stage/unstage tick, Diff, View, Discard |
| Git `Diff` | ✅ Feature | Viewer with add/del/hunk coloring, line numbers, grouping per file + collapse. Staged uses `--cached`, unstaged uses worktree diff |
| Git stage/unstage | ✅ Feature | Checkbox tick → `git add` / `git restore --staged` (tool `git_write`) |
| Git discard | ✅ Feature | `↺` button + confirm → `git restore` (untracked: `git clean -f`) |
| Git `Log` | ✅ Feature | Renders a commit list, click → view detail (message + stat + diff) |
| Git `Branch` | ✅ Feature | Branch list |
| Tree | ✅ Feature | Collapsible, depth L1/L2/L3/All, expand-all, click file → view content |
| Search | ✅ Feature | 2 modes Name (glob) / Grep (content), click result → open file |
| History back/forward | ✅ Feature | `historyStack` + `forwardStack` |
| Raw toggle `{ }` | ✅ Feature | Switch between visual view and raw JSON for debugging |
| Copy output | ✅ Feature | `⎘` button in the viewer |
| File content viewer | ✅ Feature | Uses the RPC `read` (already exposed in `rpc-client.js` + `runctx/readonly.py`) |

Features **not yet done** (see section 9): diff preview before applying, terminal output viewer in Project, @mention adapter per site.

---

## 9. REMAINING FEATURES (roadmap)

> Updated 2026-09-17: many old items (Git panel, file tree, quick search,
> structured output, file content viewer) **are done** in v0.7.0 — see §8.
> Below are only what's genuinely not done.

### 9.1 Diff preview before applying (#8 in features-todo)

**Currently:** `replace`/`write` payloads run directly through `dispatcher.process_payload`
→ the file is written immediately, the user doesn't see the diff beforehand.

**To do:**
- Add a `dryRun: true` flag for the dispatcher: compute the diff in memory, **don't write the file**.
- UI shows the diff (reuse the diff renderer already in `project.js`).
- `Apply` / `Reject` buttons.
- Backend keeps `_pending_payloads` in `state.py` (parallel to `latest_result`,
  doesn't break the old clipboard flow).

**Why:** Safety, prevents the AI from destroying code. A trust selling point per
`pricing-strategy.md`.
**Note:** Touches the payload flow — design carefully, don't break `result-watcher`.

### 9.2 @mention adapter for each web AI (#3 in features-todo)

**Currently:** `mention/core.js` (27KB) is done — has `formatFileForInsert`,
`mapLangFromExt`, `pickFence`, RPC bridge, vitest tests. Adapters per site
only have `_mention-template.js` (skeleton), **not wired** for ChatGPT / Claude /
Gemini / DeepSeek.

**To do:**
- Each adapter exposes `getChatInput()`, `getCaretRect()`, `insertText()` per that site's DOM.
- Register the adapter with `mention/core.js` via `init()`.
- Handle typing `@` → trigger popup, filter, click → insert at the correct caret position.

**Why:** This is the hardest part but also the "wow" feature for demo / launch.
**Core status:** ready, only site-specific adapters left.

### 9.3 Terminal output viewer in Project (#13 in features-todo)

**Note:** A separate Terminal tab exists (`ui-terminal-logs.md`). If this is done, it's
**embedding the most recent shell output into the Project tab** — convenient while viewing files.
Low priority because the Terminal tab already covers the main need.

---

## 10. Suggested priority order (remaining)

| Priority | Feature | Reason |
|---|---|---|
| P0 | License key gate | **Revenue blocker** — pricing exists, code doesn't |
| P1 | 9.2 @mention adapter | Launch feature, core done |
| P2 | 9.1 Diff preview | Trust selling point, may defer to v2.0 (Major Upgrade $29) |
| P3 | 9.3 Terminal viewer in Project | Nice-to-have, Terminal tab already exists |

---

## 11. Done work (for reference)

- Bridge RPC: 10 tools (`shell, read, replace, write, git, stat, list, tree, search, grep`).
- Git panel (status/diff/log/branch) — structured rendering.
- File tree viewer (collapsible, depth, expand-all) + file content viewer (RPC `read`).
- Quick search 2 modes (Name glob / Grep content).
- Structured output for every result type; raw JSON is only a debug toggle.
- History back/forward, copy output.
- Terminal tab (log viewer + ring buffer + poll).
- Mention core (format, lang map, fence, RPC bridge, test).
