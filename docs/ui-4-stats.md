# UI — Stats tab

> Switches to a **technical metrics** style: numbers in mono, small uppercase labels, thin bars.

---

## 1. New layout

```
┌──────────────────────────────────────┐
│ THIS SESSION                         │
│ 12,480                               │  ← mono, --fs-xl
├──────────────────┬───────────────────┤
│ INPUT            │ OUTPUT            │
│ 3,210  (26%)     │ 9,270  (74%)      │
│ ▬▬▬▬░░░░░░░░░░░  │ ▬▬▬▬▬▬▬▬▬▬░░░░░   │
├──────────────────┴───────────────────┤
│ OPERATIONS                           │
│ 42 total                     210 avg │
├──────────────────────────────────────┤
│ [ Reset session ]                    │
└──────────────────────────────────────┘
```

---

## 2. Details

### 2.1 `.stats-grid`

- 2-column grid, gap `--sp-2`.
- `.stat` cell:
  - `--bg-2` background, `--border` border, `--r-md` radius, padding `--sp-3`.
  - **Drop the old 10px padding + 14px radius**.
- "This Session" cell: `grid-column: span 2` (behavior unchanged).
  - Label: `THIS SESSION` — `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em.
  - `#sessionTokens`: `--fs-xl` / 600 / mono / `--text`. Displays thousands separators (if JS doesn't format yet → keep raw, but mono styling is technical enough).
- Input/Output cells:
  - Label: `INPUT` / `OUTPUT` (uppercase, `--fs-xs`, `--text-mute`).
  - `#inputTokens` / `#outputTokens`: `--fs-md` / 600 / mono / `--text`. The `(P%)` part uses a `<span>` `--fs-xs` `--text-mute`.
  - `.stat-bar`: height 4px, `--r-full` radius, `--bg-3` background, `overflow: hidden`, margin-top 6px.
  - `.fill.input`: `--accent` (indigo) — **drop `#a78bfa`**.
  - `.fill.output`: `--success` (emerald) — keeps the spirit of `#34d399` but maps to a token.
  - `.fill.zero`: `--border-strong` (replaces `#334155`).

### 2.2 Operations row

- `--border` border-top, padding-top `--sp-3`, margin-top `--sp-3`.
- Label: `OPERATIONS` uppercase `--fs-xs` `--text-mute`.
- `#opCount`: `--fs-sm` `--text-dim` — "42 total operations".
- `#avgTokens`: `--fs-md` / 600 / mono / `--text` — "210 avg".

### 2.3 Reset button

- `#resetTokensBtn`: ghost danger (like Clear on Flow), full width.
- Text: `Reset session`.
- Drop the 🔄 emoji.

---

## 3. Preserved constraints

- IDs: `sessionTokens`, `inputTokens`, `outputTokens`, `inputBar`, `outputBar`, `opCount`, `avgTokens`, `resetTokensBtn`.
- Classes: `.stats-grid`, `.stat`, `.stat-bar`, `.fill.input`, `.fill.output`, `.fill.zero`.
- JS sets an inline `width` for `.fill` — **unchanged**.
- `grid-column: span 2` for the first cell — keep, or replace with the CSS class `.stat.wide` if you want it cleaner (remember to update the HTML accordingly).
