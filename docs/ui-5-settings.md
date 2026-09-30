# UI — Settings tab

> Settings grouped by category, using styled native selects. Drop emojis in option labels.

---

## 1. Group structure

```
┌──────────────────────────────────────────┐
│ GENERAL                                  │
│  Show toasts                  [ ● ]      │
│  Automation speed        [ Normal ▾ ]    │
├──────────────────────────────────────────┤
│ ENVIRONMENT                              │
│  Shell                   [ Auto ▾ ]      │
│  Tech stack              [ Auto ▾ ]      │
│  Package manager         [ Auto ▾ ]      │
├──────────────────────────────────────────┤
│ RESPONSE                                 │
│  Max response length     [ 600 ▾ ]       │
└──────────────────────────────────────────┘
```

- Each group: `--fs-xs` `--text-mute` uppercase section header, separated by `--sp-4` with a border-top.
- Each row: label (left) + control (right), `align-items: center`, gap `--sp-3`.
- Sub text under label: `--fs-xs` `--text-mute` (keep if needed, can be dropped for compactness).

---

## 2. Components

### 2.1 Switch `#showToasts`

- Like the Automation switch (track 34×20, thumb 16, ON `--accent`).
- No glow.

### 2.2 Select (5 of them)

- Shared style:
  - `--bg-2` background, `--border` border, `--r-md` radius.
  - Padding 6px 10px, `--fs-sm`, `--text` text.
  - Focus: `--accent` ring.
  - `appearance: none` + custom arrow SVG (mono, `--text-mute`).
- `#speedModeSelect`:
  - New option labels: `Slow` / `Normal` / `Fast` — **drop emojis 🐢⚡🚀**.
  - Values unchanged: `slow` / `normal` / `fast`.
- `#shellSelect`: labels `Auto-detect` / `Bash` / `Zsh` / `PowerShell` / `Cmd` / `Git Bash` — drop 🔍.
- `#techStackSelect`: `Auto` / `Node` / `React` / `Vue` / `Angular` / `Python` / `.NET` / `Go` / `Rust` / `Java` / `PHP` / `Ruby` / `Other`.
- `#pmSelect`: `Auto` / `npm` / `pnpm` / `yarn` / `pip` / `poetry` / `pipenv` / `.NET` / `Go` / `Cargo` / `Gradle` / `Maven` / `Composer` / `Bundler` / `Other`.
- `#maxResponseLength`: `Unlimited` (value `0`) / `300` / `600` / `1000` — drop ♾️.

> ⚠️ **Values stay absolutely unchanged.** Only change display text (drop emojis, normalize case).

---

## 3. Preserved constraints

- IDs: `showToasts`, `speedModeSelect`, `shellSelect`, `techStackSelect`, `pmSelect`, `maxResponseLength`.
- Option values match the map in `settings.js` and `background.js`.
- Auto-save on `change` — **don't change** to a Save button.
- `envSettings` shape unchanged; `buildEnvironmentContext()` unchanged.

---

## 4. Aesthetic note

- Settings is the easiest place to "look cheap" — use the **fewest colors**: only the switch uses accent when ON, selects are fully neutral.
- Vertical spacing between groups should be generous (`--sp-5`) to avoid a cramped look.
- No colored left borders, no colored icons.
