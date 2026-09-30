# UI — Flow tab

> Redesign of the default tab. Logic/behavior unchanged per the original `ui-2-flow.md`.

---

## 1. New visual structure (top → bottom)

```
┌────────────────────────────────────────┐
│ ⚙ AUTOMATION                           │
│  Enable full automation        [ ● ]   │  ← switch
├────────────────────────────────────────┤
│ QUICK ACTIONS   (only shown when OFF)  │
│  [ Copy ]  [ Paste ]  [ Send ]         │  ← all 3 buttons secondary
├────────────────────────────────────────┤
│ 🎯 TAB ROLE                            │
│  [  Dev  ][ Reviewer ]                 │  ← segmented
│  ● Dev (ID: a3f1)                      │  ← role-indicator + mono ID
├────────────────────────────────────────┤
│ 📝 INJECT CONTEXT                      │
│  [ Agent ▾ ]              [ Inject ]   │  ← select + primary btn
├────────────────────────────────────────┤
│ 📌 PIN                                 │
│  [ Pin this tab ]                      │  ← secondary, full width
├────────────────────────────────────────┤
│ 🧹 DANGER ZONE                         │
│  [ Clear clipboard & result ]          │  ← ghost danger
└────────────────────────────────────────┘
```

**More logical reordering than the old version**: Automation at the top (it's the main mode), role/inject/pin in the middle following the setup flow, Clear at the bottom as a "danger zone".

---

## 2. Details of each block

### 2.1 `#manualControls`

- Wrapper, `display` controlled by JS.
- Inside: 3-column grid, gap `--sp-2`.
- `#copyBtn` / `#pasteBtn` / `#sendBtn`: consistent **secondary button**:
  - `--bg-2` background, `--border` border, `--text` text, `--fs-sm` / 500.
  - Hover: `--bg-3`, border `--border-strong`.
  - **Drop emoji icons**, use plain text: `Copy` / `Paste` / `Send`.
  - Disabled: opacity 0.45, cursor not-allowed, no color change.
- Label above: `QUICK ACTIONS` (`--fs-xs` uppercase, `--text-mute`).

### 2.2 Automation

- Row: label + switch.
  - Label: **Automation** (`--fs-md` / 500) + sub "Enable full automation" (`--fs-xs` `--text-mute`).
  - Switch `#automation`: track 34×20px, thumb 16px, track OFF `--border-strong`, ON `--accent`. No glow.
- When ON: `#manualControls` hidden, `#badge` switches to ON state.

### 2.3 Tab Role

- Section header: `TAB ROLE` (uppercase).
- `.role-buttons` → **segmented control**: 1 block `--bg-2`, `--r-md` radius, 2px padding, 2 buttons evenly divided.
  - `#setDevBtn`: text `Dev`, `.active` → `--bg-1` background, `--text` text.
  - `#setReviewerBtn`: text `Reviewer`, same.
  - Drop emojis 👨‍💻/🔍, drop different blue color — **both buttons same system**, differing only in active state.
- `#roleStatus`: mono `--fs-xs`, `--text-dim`.
  - `.role-indicator`: 8px dot.
    - `.dev` → `--accent`.
    - `.reviewer` → `--info`.
    - `.none` → `--text-mute`.
- The ID shown in parentheses uses **mono** for a more technical feel.

### 2.4 Inject Context

- Section header: `INJECT CONTEXT`.
- Flex row: `#injectSelect` (flex 1) + `#injectBtn` (primary).
- `#injectSelect`:
  - `--bg-2` background, `--border` border, `--r-md` radius, padding 6px 10px, `--fs-sm` text.
  - Option values unchanged: `agentctx` / `dev` / `reviewer`.
  - Display labels: `Agent` / `Dev` / `Reviewer` (drop emojis).
- `#injectBtn`: primary button — `--accent` background, white text, `--r-md` radius, padding 6px 14px, hover `--accent` 6% brighter.

### 2.5 Pin

- `#pinTabBtn`: secondary button full width, text `Pin this tab` / `Unpin this tab`.
- Pinned state (set inline by JS) — **remap colors**:
  - Pinned: `background: var(--accent-soft)`, `border-color: var(--accent)`, `--text` text.
  - Unpinned: `background: var(--bg-2)`, `border-color: var(--border)`.
- Drop the 📌 emoji.

### 2.6 Clear

- Placed at the bottom, section header `DANGER` (muted).
- `#clearToolsBtn`: ghost danger — transparent background, `--border` border, `--danger` text.
- Hover: `background: rgba(244,63,94,0.08)`, border `--danger`.
- Text: `Clear clipboard & result`.
- While running: text `Clearing…`, disabled.

---

## 3. Preserved constraints

See `ui-2-flow.md` §4. All IDs stay unchanged; classes `.active`, `.danger`, `.primary` are still used but with **new styles**.

> ⚠️ When changing button text (dropping emojis), audit where JS sets `textContent` for `#clearToolsBtn` (currently sets "🧹 Clear" / "⏳ ...") to keep it consistent.
