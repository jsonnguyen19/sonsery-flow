# UI — Component Library (Style Guide)

> Guide to writing CSS for components in the side panel. This is a **practical style guide** — every new tab must follow it. Tokens are defined in `popup/base.css`, general conventions in `ui-0-checklist.md`.

---

## 1. General principles

1. **No hard-coded hex** in components. Always use tokens (`var(--accent)`, `var(--bg-2)`...).
2. **Prefix classes by tab**: `.proj-*`, `.term-*`, `.skill-*`, `.stat-*`. Don't add new global classes unless truly used in ≥2 tabs.
3. **Radius**: input/button `--r-md`, small items inside a container `--r-sm`, container `--r-md`, badge/dot `--r-full`. **Never exceed `--r-lg`** (12px) except for parent cards.
4. **1px border** `--border` (default) or `--border-strong` (hover/emphasis). No 2px borders.
5. **Transition 100–160ms ease**. Don't use >200ms except for special animations.
6. **Focus**: `border-color: var(--accent)` + `box-shadow: 0 0 0 1px var(--accent)`. Don't use external outline.
7. **No glow** (except `.term-live-dot.on` — see `ui-8-terminal-tab.md` §3.2).

---

## 2. Layout primitives

### 2.1 Row (label + control)

Used for every "label on the left, control on the right" line.

```css
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
}
.label { display: grid; gap: 2px; }
.label strong { font-size: var(--fs-md); font-weight: 500; }
.label span   { font-size: var(--fs-xs); color: var(--text-mute); }
```

```html
<div class="row">
  <div class="label">
    <strong>Automation</strong>
    <span>Enable full automation</span>
  </div>
  <label class="switch"><input type="checkbox"><span class="slider"></span></label>
</div>
```

### 2.2 Section header + divider

```css
.section-header {
  font-size: var(--fs-xs);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-mute);
  font-weight: 600;
  margin-bottom: var(--sp-2);
}
.section-divider {
  border-top: 1px solid var(--border);
  padding-top: var(--sp-4);
}
```

- Use `.section-divider` between groups in the same tab content.
- If the content already has `gap` (grid/flex), a leading `.section-header` for the group is enough.

### 2.3 2-column / 3-column grid

```css
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-2); }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: var(--sp-2); }
```

---

## 3. Button variants (`.action-btn`)

Base + modifier. **Only 1 base class**, don't create new classes.

```css
.action-btn {
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font: 500 var(--fs-sm)/1 var(--font-sans);
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.action-btn:hover:not(:disabled) { background: var(--bg-3); border-color: var(--border-strong); }
.action-btn:disabled { opacity: 0.45; cursor: not-allowed; }
```

| Variant | When to use | Visual |
|---|---|---|
| (default) | Secondary — Copy, Paste, Pin, Refresh | `--bg-2` + border `--border` |
| `.primary` | The ONLY primary action in a section — Inject, Save | `--accent` background, white text |
| `.danger` | Destructive — Clear, Reset, Discard | Transparent background, `--danger` text + border |
| `.pinned` | Toggle state "pinned" (set by JS) | `--accent-soft` background, `--accent` border |
| `.active` | Toggle state active (like a tab) | `--bg-1` background, `--border-strong` border |

**Rule**: in 1 row/section, at most **1 `.primary` button**. Multiple primaries → loss of hierarchy.

### 3.1 Button group

```css
.btn-group { display: flex; gap: var(--sp-2); }
.btn-group .action-btn { flex: 1; }
```

Used for 2-3 buttons at the same level (Copy/Paste/Send).

---

## 4. Segmented control

Used when choosing 1 of N continuous modes (Dev/Reviewer, Git/Tree/Search).

**DIFFERENT from a switch** (boolean on/off), **DIFFERENT from tabs** (view navigation).

```css
.segmented {
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
.segmented button {
  flex: 1;
  padding: 6px 10px;
  border: none;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-dim);
  font: 500 var(--fs-sm)/1 var(--font-sans);
  cursor: pointer;
  transition: all 140ms ease;
}
.segmented button:hover { color: var(--text); }
.segmented button.active {
  background: var(--bg-1);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-1);
}
```

Existing variants: `.role-buttons`, `.proj-subtabs`, `.proj-seg-control`.
**When creating a new one**: reuse the pattern (not a 100% copy, but keep the formula: container `--bg-2` + 2px padding + `--r-md`; button transparent + `.active` → `--bg-1` + shadow).

---

## 5. Switch (boolean toggle)

Used for plain ON/OFF.

```css
.switch { position: relative; width: 36px; height: 20px; flex-shrink: 0; }
.switch input { display: none; }
.slider {
  position: absolute; inset: 0; cursor: pointer;
  background: var(--border-strong);
  border-radius: var(--r-full);
  transition: background 160ms ease;
}
.slider::before {
  content: ""; position: absolute;
  top: 2px; left: 2px; width: 16px; height: 16px;
  background: #fff; border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0,0,0,0.3);
  transition: transform 160ms ease;
}
input:checked + .slider { background: var(--accent); }
input:checked + .slider::before { transform: translateX(16px); }
```

HTML:
```html
<label class="switch"><input id="automation" type="checkbox"><span class="slider"></span></label>
```

---

## 6. Select & input

### 6.1 Select

```css
select {
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font-size: var(--fs-sm);
  cursor: pointer;
}
select:hover { border-color: var(--border-strong); background: var(--bg-3); }
select:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
```

**Rule**: option values **DO NOT change**, only the display text. See `ui-5-settings.md` §2.2.

### 6.2 Text input

```css
input[type="text"] {
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font-size: var(--fs-sm);
}
input[type="text"]:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
```

---

## 7. Card / Stat / Viewer

### 7.1 Basic card

```css
.card-item {
  padding: var(--sp-3);
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
```

### 7.2 Stat card (Stats tab)

See `stats.css`. Recipe:
- Container `.stats-grid` (2 columns, gap `--sp-2`).
- `.stat` cell: `--bg-2` background, `--border` border, `--r-md` radius, padding `--sp-3`.
- Label `.stat-title`: uppercase, `--fs-xs`, `--text-mute`.
- Number `.stat-value`: mono, weight 600.
- Wide cell: add class `.wide` → `grid-column: span 2`, number `--fs-xl`.
- Bar `.stat-bar` height 4px + `.fill.input/.output/.zero`.

### 7.3 Viewer card (Project tab / Terminal)

Used for a content area with a header + tools + scrollable body.

```css
.viewer-card {
  display: flex; flex-direction: column;
  flex: 1; min-height: 0;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  overflow: hidden;
}
.viewer-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 10px;
  background: var(--bg-2);
  border-bottom: 1px solid var(--border);
  font-size: var(--fs-xs);
}
.viewer-body {
  flex: 1; min-height: 0; overflow: auto;
  font-size: var(--fs-xs);
}
```

Tool button in the header: `.viewer-tool-btn` — padding 2px 7px, `--fs-*` around 10px, `--r-sm` radius, `--border` border, `--bg-3` background. Active → `--accent-soft` + `--accent`.

See `project.css` (`.proj-viewer-*`) as the full reference.

---

## 8. Badge / Dot / Indicator

### 8.1 Header badge (ON/OFF)

```css
.badge {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 2px 8px;
  border-radius: var(--r-full);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  border: 1px solid var(--border);
}
.badge::before {
  content: ""; width: 6px; height: 6px; border-radius: 50%;
  background: currentColor;
}
.badge.on { color: var(--success); border-color: rgba(16,185,129,0.3); background: rgba(16,185,129,0.1); }
.badge.off { color: var(--text-mute); background: var(--bg-2); }
```

### 8.2 Status dot

```css
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.dot.dev      { background: var(--accent); }
.dot.reviewer { background: var(--info); }
.dot.none     { background: var(--text-mute); }
```

### 8.3 Liveness dot (glow — exception)

Only `.term-live-dot.on`. Don't use for other components.

---

## 9. Skill / List row

Used for a flat row list (not separate cards).

```css
.list {
  display: flex; flex-direction: column;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  overflow: hidden;
}
.list-item {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  transition: background 120ms ease;
}
.list-item:last-child { border-bottom: none; }
.list-item:hover { background: var(--bg-3); }
```

Reference: `skills.css` (`.skill-item`).

---

## 10. Checklist when adding a new tab

1. Set `data-tab="<name>"`, content `id="tab-<name>"` in `popup.html`.
2. Create a file `popup/<name>.css`, prefix `.name-*` for every tab-specific class.
3. Create a file `popup/<name>.js`, expose `setup<Name>Tab()` on `window.__RUNCTX_POPUP__`.
4. Add the `<link>` CSS **after** `buttons.css` (per the current load order — see `ui-0-checklist.md` §3).
5. Add the `<script>` JS **after** `tabs.js`, **before** `popup.js`.
6. `popup.js` calls `setup<Name>Tab()` with an `if` guard.
7. `tabs.js` registers `#tab-<name>` (usually generic — no need to edit if it already loops over `.tab-btn`).
8. Write doc `docs/ui-N-<name>.md` following the `ui-2-flow.md` template.
9. Update `ui-0-checklist.md` §3 load order (CSS + JS).
10. Test dark-only, width ~360–400px.

---

## 11. Anti-patterns (DON'T do)

- ❌ Scattered emojis in headings/sections (use uppercase text or monochrome icons).
- ❌ Primary buttons with glow (`box-shadow` in the accent color).
- ❌ 4px colored left borders (old alert style).
- ❌ Radius > `--r-lg` (12px) for components.
- ❌ Hard-coding `#38bdf8` (old cyan) or any hex not going through a token.
- ❌ Font weight 700/800 (max 600).
- ❌ Changing `<select>` option values during redesign.
- ❌ Multiple primary buttons in 1 section.
- ❌ Transition > 200ms for hover.
