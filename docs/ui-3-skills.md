# UI — Skills tab

> The skill list moves from "separate cards" to a **flat row list**, for a technical feel.

---

## 1. New structure

- `#skillsList` stays as a flex column container, gap = 0.
- **Wrapped in 1 block** `--bg-2`, `--border` border, `--r-md` radius, `overflow: hidden`.
- Each `.skill-item` is a **row** (not a card):
  - Padding: 10px 12px.
  - `border-bottom: 1px solid var(--border)` — remove the border on the last item.
  - Radius: 0 (parent block rounds).
  - Background: transparent → hover `--bg-3`.
  - **Drop the 160ms transition + JS hover** → move to plain CSS (`:hover`). Remove the event listener in `skills.js` (optional).

---

## 2. Inside each item

```
┌──────────────────────────────────────────┐
│  Dev Agent                    INJECT →   │
│  Switch to Dev mode - implementation     │
└──────────────────────────────────────────┘
```

- `.skill-label` (row, space-between):
  - Left: skill name — `--fs-sm` / 500 / `--text`. **Drop the leading emoji**.
  - Right: `.skill-badge` — text `INJECT` (`--fs-xs`, uppercase, `--text-mute`, letter-spacing 0.06em). Opacity 1 (not the old 0.5). On item hover → badge switches to `--accent`.
- `.skill-desc`: `--fs-xs`, `--text-mute`, line-height 1.4.

---

## 3. Icons (optional)

- If you want to keep categorization: use a **14px monochrome icon** on the left of the name (no colored emojis).
- Icons per skill:
  - `dev-skill` → code icon
  - `reviewer-skill` → eye/search icon
  - `payload-skill` → box icon
  - `project-check-skill` → folder icon
  - `test-writing-skill` → flask icon
  - `refactor-skill` → refresh icon
  - `debugging-skill` → bug icon
- If there's no icon set available → drop it, use text only.

---

## 4. Skill list (unchanged)

7 skills; **display labels have dropped emojis**:

| ID | New label | Description |
|---|---|---|
| `dev-skill` | Dev Agent | Switch to Dev mode — code implementation |
| `reviewer-skill` | Reviewer Agent | Switch to Reviewer mode — code review |
| `payload-skill` | Payload Generator | Remind how to generate correct payloads |
| `project-check-skill` | Project Check | How to check projects by tech stack |
| `test-writing-skill` | Test Writing | Write tests, run single file, coverage > 90% |
| `refactor-skill` | Refactor | Safe refactoring with scope analysis |
| `debugging-skill` | Debugging | Debug with logs, read stack trace, fix errors |

> ⚠️ If you change labels in `skills.js`, update everywhere else that references them (in practice the label is only used for display + toasts).

---

## 5. Preserved constraints

- Container `#skillsList`.
- Classes `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`.
- Dynamically rendered — not hard-coded in HTML.
- Hover: if moved to CSS, remove the `mouseenter/mouseleave` events in `skills.js` to avoid stacking.
