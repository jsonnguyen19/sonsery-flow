# Tabs — what each tab contains

> Practical reference for the side panel tabs: what each tab shows, which
> files implement it, and whether it ships in the Community build.
>
> This is a **behaviour doc** — it describes what the current code does, not a
> design proposal. For the Community/Pro split mechanics see
> [`split/0-overview.md`](../split/0-overview.md).

---

## Tab bar

`popup.html` + `popup/tabs.js` render a single tab bar. There are up to **7
tabs** in the Pro build; the Community build exposes **4** (verified by
`scripts/split/12-verify.sh`). When the panel is narrow, tabs that don't fit
move into a **⋯ overflow menu** — `popup/tabs.js` recomputes which tabs stay on
bars on every resize (`ResizeObserver` on the bar) and always keeps the active
tab on the bar.

| Tab | `data-tab` | Pro | Community |
|---|---|---|---|
| Flow | `flow` | ✅ | ✅ |
| Project | `project` | ✅ | ❌ |
| Terminal | `terminal` | ✅ | ❌ |
| Skills | `skills` | ✅ | ❌ |
| Stats | `stats` | ✅ | ✅ (overview only) |
| History | `history` | ✅ | ✅ |
| Settings | `settings` | ✅ (with License) | ✅ (no License) |

There is **no Chat tab** — it was removed from the Pro build entirely.
(`content.js` still exposes `scrapeDeepSeekChat` for the mobile remote bridge;
that is unrelated to a Chat tab.)

---

## Flow tab (`flow`)

**Files:** `popup.html` (`#tab-flow`), `popup.js`, `popup/actions.js`,
`popup/actions-manual.js`, `popup/actions-inject.js`, `popup/helpers.js`.

Contents:

- **Automation toggle** — writes `enabled` to `chrome.storage.local`, sends
  `RUNCTX_SET_STATE` to the active tab's content script. Badge shows ON/OFF.
- **Watch-status line** (`#statusEl`) — shows `watchctx @ <pwd>` when the bridge
  is alive, or `no watchctx` when it is down. Polled by `render()` every 1 s.
- **Pin this tab** (`#pinTabBtn`) — pins the active tab as the automation target
  (extension-level pin in `chrome.storage.local.pinnedTabId`, not Chrome's
  native tab pin). Cleared on tab close by `background.js`.
- **Tab Role** (Pro only) — role buttons generated from
  `services/role-registry.js`, a team selector, a list of the current team's
  members (click to jump to that tab via `RUNCTX_SWITCH_TAB`), and the `Retry`
  button (re-send the last `switch` payload). Backed by
  `services/role-manager.js` + `popup/roles.js`; stripped from the Community
  build by `09-strip-tab-role.sh`.
- **Manual controls** (Copy / Paste / Send / Clear) — one-shot actions on the
  active tab, independent of the automation toggle.
- **Inject context** — dropdown (`#injectSelect`) + button; lists the same
  items as `@@` (custom skills and `prompts/*.txt`) and inserts the selected one
  at the caret without replacing the chat text. `agentctx`, `dev` and `reviewer`
  also get ENV, the `<unix_ms_now>` ID protocol and a chat title
  (`popup/actions-inject.js`). `chat-dev` and `chat-reviewer` (talk only, via
  `switch`) get the ID and title but no ENV.
- **Toasts toggle** — `showToasts`.
- **Play-result-sound toggle** — `playResultSound`.
- **Diff Preview toggle** (Pro only) — `diffPreviewMode` = `always` | `never`.
  Stripped from the Community build by `05-strip-actions.sh`.
- **Reset session tokens** — clears `sessionTokens` counters.

---

## Project tab (`project`) — Pro only

**Files:** `popup/project.js` (~130 KB), `popup/project.css`, `utils/diff.js`.

Consumes Bridge RPC via `services/rpc-client.js` to read the repo without an
external editor. Contents:

- **Root Bar** — pick which repo / workspace the panel is scoped to (`roots`,
  `git_root`).
- **Sub-tabs** (`proj-subtab-btn`): `git` | `files` | `search`.
- **Git view** — status (staged / unstaged / untracked), per-row inline diff,
  multi-file diff viewer, stage / unstage / discard (single + bulk), log,
  branch, stash list + stash detail, commit viewer.
- **Files view** — file tree with depth filter (1/2/3/all), directory
  expand/collapse, in-viewer find (`Ctrl+F`).
- **Search view** — filename glob search + content grep with snippet highlight.
- **Viewer** — code viewer with line numbers, markdown preview toggle,
  raw/pretty modes, and an **edit mode** (`isEditing` / `editDirty` /
  `editSaving`) that writes through the bridge.
- **Full history stack** (Back / Forward) across list ↔ detail views.

Deleted from the Community build by `03-copy-extension.sh` (both
`project.js` and `project.css`).

---

## Terminal tab (`terminal`) — Pro only

**Files:** `popup/terminal.js`, `popup/terminal.css`.

View-only log viewer for `watchctx` stdout/stderr. No input, no Ctrl+C.

- Polls the bridge at `/log?since=<n>&limit=200` every **700 ms** while the
  tab is visible, every **1500 ms** when hidden.
- `since` persists in `chrome.storage.local` under `runctx_terminal_since`
  (NOT `storage.session`, which is cleared on extension reload). A
  watcher restart is detected by `next < since` → view resets and re-renders.
- When the tab is not visible, lines buffer into `pending` (cap 2000) with no
  DOM writes; on return the buffer is flushed once.
- Auto-scroll sticks to the bottom unless the user scrolls up (`NEAR_BOTTOM_PX`).
- In-flight guard (`inFlight` + `rerunRequested`) prevents overlapping polls.

Deleted from the Community build by `03-copy-extension.sh`.

---

## Skills tab (`skills`) — Pro only

**Files:** `popup/skills.js`, `popup/skills.css`, `popup/skill-editor.js`,
`popup/skill-store.js`, `popup/skills-io.js`.

Two sections:

- **Built-in** — 6 hard-coded skills (`todo-task`, `dev-skill`, `reviewer-skill`,
  `payload-skill`, `e2e-crud-skill`, `e2e-switch-agents`). Content comes from the
  global constants generated by `sync-prompts.py` from `prompts/*.txt`.
  Not editable / deletable.
- **My Skills** — user-defined skills persisted in `chrome.storage.local` via
  `SkillStore`. Full CRUD via `skill-editor.js`.
- **Toolbar** — `+ New skill`, `Import JSON`, `Export JSON` (`skills-io.js`).

Deleted from the Community build by `03-copy-extension.sh`.

---

## Stats tab (`stats`)

**Files:** `popup/stats.js`, `popup/stats.css`, `popup/stats-analytics.css`
(Pro only), `runctx/analytics.py` (Pro only).

### Overview (Community + Pro)

Four counters pulled from the extension state:
`sessionTokens`, `inputTokens`, `outputTokens`, `opCount`, plus a reset button.

### Analytics sub-tabs (Pro only)

`stats.js` declares `SUBTABS = ["overview", "bytool", "byai", "timeline"]`.
The non-overview sub-tabs read `GET /analytics` via
`RUNCTX_BRIDGE_ANALYTICS` and render:

- **By Tool** — payload counts / latency per tool.
- **By AI** — attribution by adapter (`AdapterRegistry.getCurrentRole()`).
- **Timeline** — bucketed activity.
- **Export** — CSV / JSON download (`RUNCTX_BRIDGE_ANALYTICS_EXPORT`).

Backed by `runctx/analytics.py` (append, `classify_error`, `set_origin`,
`aggregate`, `export_csv`, `export_json`), persisted at `.state/analytics.json`.
The Community build strips both the Python file and `stats-analytics.css`, and
`popup/stats.js` keeps only the overview code path.

---

## History tab (`history`)

**Files:** `popup/history.js`, `popup/history.css`.

Reads `.state/payload_history.json` through Bridge RPC
(`get_history` / `get_history_detail` / `clear_history` / `set_history_cap`)
via `window.__RUNCTX__.RpcClient`.

- List of the last N payloads (default 50 rows per page, `CAP_DEFAULT = 100`,
  `CAP_MIN = 20`, `CAP_MAX = 1000`).
- Row shows time, tool, short label; click expands an inline detail drawer
  (key = `${id}:${ts}`).
- Cap is editable; clear button wipes the history file.

Ships in both builds (only Bridge RPC read tools are needed; the RPC client in
Community keeps the `get_history*` / `clear_history` / `set_history_cap`
wrappers).

---

## Settings tab (`settings`)

**Files:** `popup/settings.js`, `popup/license.js` + `popup/license.css`
(Pro only).

### Environment (both builds)

- `shell` — auto / bash / zsh / powershell / cmd / gitbash.
- `techStack` — auto / node / react / vue / angular / python / dotnet / go /
  rust / java / php / ruby / other.
- `packageManager` — auto / npm / pnpm / yarn / pip / poetry / pipenv / dotnet /
  go mod / cargo / gradle / maven / composer / bundler / other.
- `maxLines` — a line cap (default: 1800) or 0 (unlimited). When > 0 the prompt tells the AI to add `"maxLines": <cap>` to every payload and the server trims results to that many lines (see `payload-response.md`). Constants live in `utils/env-config.js`.

Non-auto values are folded into a `[ENV: ...]` block injected with prompts
(`buildEnvironmentContext` in `popup/settings.js`).

### Theme (both builds)

`system` | `dark` | `light`, persisted under `theme` and applied via
`data-theme` on `<html>`.

### Automation Speed (both builds)

`speedMode` = `slow` | `normal` | `fast` | `veryFast`, plus a **Details modal**
(`#speedDetailsModal`) that shows the per-mode factor and derived delay.
Factors live in `utils/speed-config.js` (single source of truth; also
`importScripts`'d by `background.js`).

### Payload queue (both builds)

- **View** the last-100 processed payload keys per tab
  (`processedPayloadKeys_<tabId>`).
- **Search** for a key (`id:<n>` or `h:<hash>`).
- **Reset** the queue.

### License (Pro only)

`popup/license.js` renders the License section in the Settings tab:

- Input + **Activate** button (`SF-PR-` / `SF-MT-` / `SF-POC-`).
- Status row (badge + key hint + meta) with a **Deactivate** button.
- Storage: `license` object (see `split/2-storage-and-pricing.md` §6).
- Currently `SIMULATE = true` — no backend calls yet.

Stripped from the Community build by `03-copy-extension.sh` (files) +
`04-strip-popup-html.sh` (the License section block in `popup.html`).

---

## Cross-tab behaviours

- **1-second re-render** — `popup.js` calls `render()` every second; it
  refreshes badge, pin button, role status, watch status. It does NOT re-run
  `loadSettingsToUI()` (that runs once at popup open) to avoid clobbering the
  UI while the user interacts.
- **5-second analytics refresh** — while the Stats tab is active,
  `renderTokenStats()` + `refreshAnalytics()` run every 5 s.
- **Role change message** — `popup/tabs.js` subscribes to
  `chrome.runtime.onMessage` for `RUNCTX_ROLE_CHANGED` (fired when a role is
  auto-unset on URL change) and re-renders the role status.
- **Terminal tab active flag** — `setTerminalTabActive(bool)` switches the poll
  cadence and DOM-write policy (see Terminal tab above).
