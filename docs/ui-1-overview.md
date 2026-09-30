# UI Overview — Sonsery Flow

> Describes the **overall appearance** of the extension side panel. Single source of truth — no separate original version.

---

## 1. Direction

- Drop the "colorful demo extension" feel: blue-black background + cyan glow → **neutral near-black + indigo accent**.
- Drop scattered emojis in section headings → use **14px monochrome icons** or **uppercase text labels**.
- Drop large 14–16px corner rounding → **8–12px** for a "technical tool" feel.
- Drop font weight 800 → **600 max**.
- The panel is still a **Side Panel**, default Chrome width (~360–400px).

---

## 2. New layout structure

```
┌───────────────────────────────────────────┐
│ HEADER (sticky, bg-1, border-bottom)      │
│  Sonsery Flow            ● ON / ○ OFF     │
│  statusEl (mono 11px, text-mute)          │
├───────────────────────────────────────────┤
│ TABS — segmented control full width       │
│  [ Flow ][ Project ][ Terminal ][ Chat ]  │
│  [ Skills ][ Stats ][ History ][ Settings ]│
│  (active = accent-soft + brighter text)   │
├───────────────────────────────────────────┤
│ TAB CONTENT (own scroll)                  │
│  #tab-flow / #tab-project / #tab-terminal │
│  #tab-chat / #tab-skills / #tab-stats /   │
│  #tab-history / #tab-settings             │
└───────────────────────────────────────────┘
```

### 2.1 Header

- 56px tall, `background: var(--bg-1)`, `border-bottom: 1px solid var(--border)`.
- Title: `--fs-lg` / 600 / `--text`, tracking -0.01em.
- Subtitle: `--fs-xs` / `--text-mute`.
- Badge `#badge`: **dot + text** instead of a colored pill:
  - ON: `●` `--success` + text "ON" (`--fs-xs`, mono).
  - OFF: `○` `--text-mute` + text "OFF".
- `#statusEl`: mono `--fs-xs`, `--text-mute`, max 2 lines, ellipsis.

### 2.2 Tabs

- Container is a **segmented control**: 1 block `--bg-2`, `--r-md` radius, 2px padding, 4 buttons evenly divided.
- `.tab-btn`:
  - Transparent background, `--text-dim` text, `--fs-sm` / 500.
  - `.active`: `--bg-1` background, `--text` text, `--r-sm` radius, `--shadow-1` shadow.
- **Drop emojis** in tab labels (⚡🧠📊⚙️) → text only, or a 14px icon on the left.
- No underline, no cyan color.

### 2.3 Tab content

- Padding `--sp-4`. Vertical `gap` `--sp-4`.
- Sections divided by `border-top: 1px solid var(--border)` + padding-top `--sp-4`.
- Section header: `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em, margin-bottom `--sp-2`.

---

## 3. Old → new feel comparison

| Aspect | Old | New |
|---|---|---|
| Background | blue-black (slate) | zinc/near-black |
| Accent | cyan `#38bdf8` | indigo `#6366f1` |
| Border | faint `--border` | clearer `--border`, 1px |
| Corner rounding | 12–16px | 6–12px |
| Font weight | 800 | 600 |
| Heading | emoji + text | uppercase micro-label or mono icon |
| Button | large pill, glow | flat, thin border, no glow |
| Hover | cyan bg | `--bg-3` |

---

## 4. CSS load order (suggested)

`base.css → common.css → tabs.css → skills.css → stats.css → roles.css → buttons.css → project.css → terminal.css → chat.css → history.css`

> This order **DOES NOT change**; a new CSS file for a new tab is appended at the **end** (after `history.css`). Details in `ui-0-checklist.md` §3.1.
>
> **Current tabs (8):** Flow · Project · Terminal · Chat · Skills · Stats · History · Settings.
> Prefix per tab: `.proj-*`, `.term-*`, `.chat-*`, `.hist-*`, `.skill-*`, `.stat-*` (old tabs use global classes — legacy, don't propagate).

---

## 5. Unchanged

- All IDs/classes/data-tabs/option values/storage keys/message types/script order — see `ui-0-checklist.md`.
- Behavior of showing/hiding `#manualControls`, active role, ON/OFF badge.

---

## 6. Related docs

- Component style guide: `ui-9-component-library.md`.
- Sub-tab pattern: `ui-10-subtab-pattern.md`.
- Terminal tab: `ui-8-terminal-tab.md`.
- Project tab: `ui-7-project.md`.
- Chat tab: `ui-11-chat-tab.md`.
- UI ↔ Logic contract: `ui-0-checklist.md`.
