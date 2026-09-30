# UI — Terminal tab

> A tab to view (view-only) `watchctx` stdout/stderr right in the side panel.
> This doc describes the **visual spec**; for the backend pipeline see `ui-terminal-logs.md`.

---

## 1. Position in the panel

The Terminal tab sits between **Project** and **Skills**:

```
┌───────────────────────────────────────────────────────┐
│ TABS — segmented control full width                   │
│  [Flow][Project][Terminal][Skills][Stats][Settings]   │
└───────────────────────────────────────────────────────┘
```

- `data-tab="terminal"`, content `#tab-terminal`.
- Own class prefix: `.term-*` (no global classes other than `.action-btn`, `.section-header`).

---

## 2. Visual structure (top → bottom)

```
┌────────────────────────────────────────┐
│ LOGS                    ● LIVE / ○ IDLE│  ← .term-header
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ [INFO] payload received            │ │  ← .term-viewport
│ │ [SUCCESS] shell exit 0             │ │     (--bg-0 background)
│ │ [ERROR] read: file not found       │ │
│ │ ...                                │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│ [ Clear ][ Copy ][ Auto-scroll ]       │  ← .term-actions
└────────────────────────────────────────┘
```

---

## 3. Details of each block

### 3.1 `#tab-terminal`

- `padding: var(--sp-3)`, `gap: var(--sp-2)` (denser than Flow/Skills tabs).
- `.active`: `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden`.

### 3.2 `.term-header`

- Flex row, space-between, `align-items: center`.
- Left: `.section-header` — text `LOGS` (uppercase, `--fs-xs`, `--text-mute`).
- Right: `.term-live` — status indicator:
  - Mono font, `--fs-xs`, `--text-dim`.
  - Text `LIVE` (when polling) / `IDLE` (when stopped).
  - 7px dot `.term-live-dot`:
    - `.on`: `background: var(--success)` + `box-shadow: 0 0 6px var(--success)`.
    - `.off`: `background: var(--text-mute)`.

> ⚠️ **Controlled glow exception.** `ui-0-checklist.md` §0 says "no glow". But `.term-live-dot.on` is **allowed** a light glow because this is a **liveness indicator** — a different semantic from "decoration". The glow applies only to this dot, NOT spread to other components.

### 3.3 `.term-viewport`

- `flex: 1`, `min-height: 0`, `overflow-y: auto`.
- `--bg-0` background (darker than other tabs — creating a "separate terminal" feel, distinct from the `--bg-1` card).
- 1px `--border` border, `--r-md` radius.
- Padding `var(--sp-2) var(--sp-3)`.

### 3.4 `#termOutput`

- `<pre>` (preserves whitespace from the log).
- Mono font `--font-mono`, `--fs-xs`, line-height 1.5.
- Default color `--text-dim`.
- `white-space: pre-wrap`, `word-break: break-word`.

### 3.5 Semantic line classes

The backend (`runctx/ui.py`) prints prefixes; `terminal.js` maps the prefix → class:

| Class | Color | Meaning |
|---|---|---|
| `.term-line-error` | `--danger` | line `[ERROR]` |
| `.term-line-warn` | `--warning` | line `[WARN]` |
| `.term-line-info` | `--info` | line `[INFO]` |
| `.term-line-success` | `--success` | line `[SUCCESS]` |
| `.term-line-box` | `--text-mute` | ASCII box lines |
| `.term-line-payload` | `--accent` / weight 600 | payload header line |
| `.term-line-result-ok` | `--success` / weight 600 | result success header |
| `.term-line-result-fail` | `--danger` / weight 600 | result fail header |
| `.term-line-status` | `--text` | normal status line |
| `.term-line-dropped` | `--warning` + italic | ring buffer drop notice line |

- `#termEmpty`: `--text-mute`, italic, `--fs-xs`, centered, padding `--sp-5` (when no logs yet).

### 3.6 `.term-actions`

- Flex row, gap `--sp-1`, `flex-shrink: 0`.
- Contains 2-3 `.action-btn` (Clear / Copy / Auto-scroll) — all **secondary** (no primary since there's no main action).
- Each `.action-btn`: `flex: 1`, padding 5px 10px, `--fs-xs`.

---

## 4. Technical constraints

- **View-only**: NO input, NO Ctrl+C, NO sending commands.
- Poll via `window.__RUNCTX__.startTerminalPolling()` / `.stopTerminalPolling()` (exposed by `popup/terminal.js`).
- CSS load order: `terminal.css` **after** `project.css`.
- JS load order: `terminal.js` **after `tabs.js`, before `popup.js`** (because `tabs.js` needs to call `startTerminalPolling`).

---

## 5. Related files

| File | Role |
|---|---|
| `popup.html` | `#tab-terminal`, `#termOutput`, `#termEmpty` |
| `popup/terminal.js` | Poll `/log`, render lines + class map |
| `popup/tabs.css` | `.tab-btn`, `.tab-content` |
| `popup/terminal.css` | All `.term-*` visuals |
| `runctx/ui.py` | Prints logs with `[INFO]/[WARN]/[ERROR]/...` prefixes |
| `runctx/state.py` | Ring buffer `append_log` / `get_log_since` |
| `runctx/bridge.py` | `GET /log?since=N&limit=M` |
| `docs/ui-terminal-logs.md` | Detailed backend pipeline |
