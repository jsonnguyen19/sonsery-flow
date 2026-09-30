# UI — Sub-tab Pattern

> When to use sub-tabs, when not to. Applies to a tab with multiple display "modes" (Project tab: Git/Tree/Search).

---

## 1. Distinguishing the 3 navigation layers

| Layer | Component | When to use | Example |
|---|---|---|---|
| **Main tab** | `.tabs` + `.tab-btn` | Navigate **high-level views**, changes the entire panel content | Flow / Project / Terminal / Skills / Stats / Settings |
| **Sub-tab** | `.proj-subtabs` + `.proj-subtab-btn` | Split **modes within 1 tab**, each mode is a separate panel | Git / Tree / Search (in the Project tab) |
| **Segmented** | `.proj-seg-control` / `.role-buttons` | Choose a **small option within 1 panel**, doesn't change the panel | Depth L1/L2/L3/All; Staged/Unstaged; Dev/Reviewer |

**Rule:**
- If changing the sub-tab → **the entire content panel changes** → use a sub-tab.
- If changing the segmented → **the panel stays, only a small filter/view changes** → use segmented.
- If the tab has only 1 display mode → **no sub-tab needed**.

---

## 2. Visual structure

### 2.1 Main tab (`.tabs`)

- Container: `margin: var(--sp-3) var(--sp-4) 0`, 3px padding, `--bg-2` background, `--border` border, `--r-md` radius.
- Button: padding 6px 8px, `--fs-sm`, weight 500.
- Active: `--bg-1` background, `--text` text, `--shadow-1` shadow.

### 2.2 Sub-tab (`.proj-subtabs`)

**Deliberate differences:**

| Property | Main tab | Sub-tab |
|---|---|---|
| Container radius | `--r-md` (8px) | `--r-md` |
| Button radius | `--r-sm` (6px) | `--r-sm` |
| Button font size | `--fs-sm` (12px) | `--fs-xs` (11px) |
| Button padding | 6px 8px | 5px 8px |
| Container gap | 2px | 2px |
| Container padding | 3px | 2px |
| Outer margin | `var(--sp-3) var(--sp-4) 0` | 0 (inside the tab content) |
| Active weight | (not set, 500) | 600 |
| Gap between icon + text | — | 4px |

→ Sub-tab is **1 step smaller** than the main tab to create a clear visual hierarchy.

### 2.3 CSS recipe

```css
.proj-subtabs {
  flex-shrink: 0;
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
.proj-subtab-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 8px;
  border: none;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-weight: 500;
  cursor: pointer;
  transition: all 120ms ease;
}
.proj-subtab-btn:hover { color: var(--text); background: var(--bg-3); }
.proj-subtab-btn.active {
  background: var(--bg-1);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-1);
}
```

### 2.4 Corresponding panel

```css
.proj-panel { display: none; flex-direction: column; gap: var(--sp-2); }
.proj-panel.active { display: flex; flex-shrink: 0; }
```

- Each panel has `id="proj-panel-<name>"`.
- Only the panel of the active sub-tab has `.active`.
- The panel **doesn't scroll independently** — scrolling lives in the viewer card below (if any).

---

## 3. When a sub-tab is NOT needed

- The tab has only 1 mode (Flow, Skills, Stats, Settings tabs) → no sub-tab needed.
- The tab has 2-3 independent action buttons (not modes) → use a `.btn-group`.
- The tab has a small option (filter, sort, depth) → use `.proj-seg-control`.

**Example:** The Terminal tab has only **one** log view mode → no sub-tabs. The actions (Clear/Copy/Auto-scroll) are `.term-actions` — a button row, not a mode.

---

## 4. State management

- JS uses the **same pattern** as the main tabs: event delegation on the sub-tabs container, toggle `.active` for the button + panel.
- See `popup/project.js` for reference (`switchSubtab(name)`).
- **Don't** persist the sub-tab state to storage — when reopening the panel, default to the first sub-tab.
- When changing the main tab, the sub-tab **keeps its old state** (doesn't reset) — avoid losing user context.

---

## 5. Constraints

- A sub-tab **always sits inside** `#tab-<name>` (not outside the main card).
- Prefix classes by tab (`.proj-subtab-*`, not a global `.subtab-*`).
- Don't use emojis in sub-tab labels (like main tabs).
- If sub-tabs ≥5 → reconsider the architecture (should split into main tabs).

---

## 6. Real-world reference

- `popup/project.css` §"Sub-tabs / mode switcher" — the full pattern.
- `popup/project.js` — `switchSubtab`, `switchGitView` logic (segmented inside Git).
- `docs/ui-7-project.md` §3 — Project tab structure.
