# UI Checklist — UI ↔ Logic Contract

> Technical contract between UI and logic, with **visual conventions** and **component tokens** for devs/designers to follow. This is the single source of truth — no separate original version.

---

## 0. New design philosophy

- **Technical, not "colorful game".** Neutral dark background (near-black/zinc), no cyan `rgba(56,189,248,…)` everywhere.
- **Purposeful accent.** Only 1 main accent (soft indigo/violet) + 1 accent for status (emerald for success, amber for warning, rose for danger).
- **Hierarchy through typography + spacing**, not borders/color.
- **Clear component roles**: switch ≠ button ≠ segmented ≠ select. Don't use the same button style for everything.
- **Premium = restraint**: moderate corner rounding (8–12px), 1px thin border, very light shadow, subtle hover, no glow.

---

## 1. Design tokens (defined in `base.css`)

### 1.1 Color — Surfaces (neutral scale)

| Token | Value | Used for |
|---|---|---|
| `--bg-0` | `#0a0a0b` | Outermost panel background |
| `--bg-1` | `#111113` | Main card/section |
| `--bg-2` | `#18181b` | Child boxes, inputs, items |
| `--bg-3` | `#1f1f23` | Hover surface |

### 1.2 Color — Text & Border

| Token | Value |
|---|---|
| `--text` | `#f4f4f5` |
| `--text-dim` | `#a1a1aa` |
| `--text-mute` | `#71717a` |
| `--border` | `#27272a` |
| `--border-strong` | `#3f3f46` |

### 1.3 Color — Accent & status

| Token | Value | Role |
|---|---|---|
| `--accent` | `#6366f1` | Primary action, active tab, focus |
| `--accent-soft` | `rgba(99,102,241,0.14)` | Soft highlight background |
| `--success` | `#10b981` | Output, ON, pin |
| `--warning` | `#f59e0b` | Warning |
| `--danger` | `#f43f5e` | Clear/Reset |
| `--info` | `#0ea5e9` | Inject / context |

> **Drop entirely** `rgba(56,189,248,…)` (the old cyan). Everywhere cyan was used → switch to `--accent` or `--info` per semantics.

### 1.4 Spacing (4px scale)

`--sp-1:4px` `--sp-2:8px` `--sp-3:12px` `--sp-4:16px` `--sp-5:20px` `--sp-6:24px`

### 1.5 Radius

`--r-sm:6px` `--r-md:8px` `--r-lg:12px` `--r-full:999px`

### 1.6 Typography

Font tokens (used via `var(--font-sans)` / `var(--font-mono)`, **never hard-code a font stack** in a component):

| Token | Value |
|---|---|
| `--font-sans` | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif` |
| `--font-mono` | `ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace` |

- Mono used for: IDs, tokens, payloads, Stats numbers, Terminal logs, role status, badge text, select-arrow, viewer title.
- Scale: `--fs-xs:11px` `--fs-sm:12px` `--fs-md:13px` `--fs-lg:15px` `--fs-xl:18px`
- Weight: 400 / 500 / 600 (no more 800 — too heavy).

### 1.7 Shadow / focus

- `--shadow-1: 0 1px 2px rgba(0,0,0,0.4)`
- `--shadow-2: 0 4px 12px rgba(0,0,0,0.35)`
- Focus ring: `0 0 0 2px var(--bg-1), 0 0 0 3px var(--accent)`

---

## 2. New component conventions

| Component | New style | Notes |
|---|---|---|
| Primary action | Flat button, `--accent` background, `--r-md` radius | Inject, Send |
| Secondary action | Button with `--border-strong` border, transparent background | Copy, Paste, Pin |
| Danger action | Button with faint `--danger` border, `--danger` text | Clear, Reset |
| Role button | Segmented control, 2 buttons joined | Set Dev / Set Reviewer |
| Automation toggle | Standard iOS switch (track `--accent` when ON) | `#automation` |
| Select | Styled native select: `--bg-2` background, `--border` border, `--r-md` radius | 5 selects in Settings |
| Stat card | `--bg-2` card, `--text-mute` uppercase label with light tracking, number in mono | Stats tab |
| Skill item | Row list (not separate cards), divided by `--border`, hover `--bg-3` | Skills tab |
| Section header | `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em | Replaces the old emoji headings |

---

## 3. Class & prefix conventions (REQUIRED)

- **Every new tab MUST have its own class prefix** `<tab>-*` for all tab-specific classes (no globals).
  - Project tab: `.proj-*` ✅
  - Terminal tab: `.term-*` ✅
  - Flow / Skills / Stats tabs: use the global classes from before (`.skill-item`, `.stat`, `.row`) — **legacy, don't propagate** to new tabs.
- **Add a global class only when used in ≥2 tabs.** E.g. `.action-btn`, `.section-header`, `.row`, `.label` are valid globals.
- **No hard-coded hex** in components — always via a token (only exception: `#ffffff` for the switch thumb, `rgba(0,0,0,*)` for shadows).

### 3.1 CSS load order (popup.html)

```
base.css → common.css → tabs.css → skills.css → stats.css → roles.css → buttons.css → project.css → terminal.css → chat.css → history.css
```

- `project.css` and `terminal.css` load **after** `buttons.css` so they can override `.action-btn` when needed (like `.proj-btn-group .action-btn`).
- A new CSS file for a new tab → append at the **end of the list** (after `terminal.css`/`chat.css`).
- Do **not** insert new CSS in the middle — avoid breaking the existing cascade.

### 3.2 JS load order (content_scripts in manifest.json)

See `manifest.json` — the JS order in content_scripts is a contract. When adding a new tab:
- A new JS file (form `popup/<name>.js` not belonging to a content script) is inserted **after `tabs.js`, before `popup.js`** in `popup.html`.
- See `ui-9-component-library.md` §10 for the full checklist.

---

## 3.3 Technical constraints (DO NOT change)

All items 1→11 in the original `ui-0-checklist.md` remain in effect:

- Tabs: `.tab-btn[data-tab]`, `.tab-content`, `#tab-{flow,skills,stats,settings}`.
- Header: `#badge`, `#statusEl`.
- Flow: `#manualControls`, `#copyBtn`, `#pasteBtn`, `#sendBtn`, `#automation`, `#clearToolsBtn`, `#setDevBtn`, `#setReviewerBtn`, `#roleStatus`, `.role-indicator.{dev,reviewer,none}`, `#injectSelect` (value `agentctx|dev|reviewer`), `#injectBtn`, `#pinTabBtn`.
- Skills: `#skillsList`, `.skill-item`, `.skill-label`, `.skill-desc`, `.skill-badge`.
- Stats: `.stats-grid`, `.stat`, `#sessionTokens`, `#inputTokens`, `#outputTokens`, `#inputBar`, `#outputBar`, `#opCount`, `#avgTokens`, `#resetTokensBtn`; keep classes `.fill.input/.output/.zero`.
- Settings: `#showToasts`, `#speedModeSelect`, `#shellSelect`, `#techStackSelect`, `#pmSelect`, `#maxResponseLength` — **option values stay unchanged**.
- Storage keys & message types: unchanged.
- Script load order: see §3.1 (CSS) and §3.2 (JS). Controlled exception: `popup/terminal.js` is inserted **after `popup/tabs.js`, before `popup.js`** — because `tabs.js` needs to call `window.__RUNCTX_POPUP__.startTerminalPolling()` / `.stopTerminalPolling()` exposed by `terminal.js`. CSS `popup/terminal.css` is inserted after `popup/project.css`.
- **Glow** exception: `.term-live-dot.on` and `.chat-live-dot.on` are allowed `box-shadow: 0 0 6px var(--success)` because they're liveness indicators. Don't propagate. See `ui-8-terminal-tab.md` §3.2 and `ui-11-chat-tab.md` §3.2.
- JS load order exception: `popup/chat.js` is inserted **after `popup/terminal.js`, before `popup.js`** — because `tabs.js` needs to call `window.__RUNCTX_POPUP__.setChatTabActive()` exposed by `chat.js`. CSS `popup/chat.css` is inserted after `popup/terminal.css`.
- `popup/history.js` is inserted **after `popup/chat.js`, before `popup/mobile-token.js`** — exposes `loadHistory()` for `tabs.js`. CSS `popup/history.css` is inserted after `popup/chat.css`, before `popup/mobile-token.css`. The History tab is **secondary**, automatically falling into the overflow menu `⋯` when popup <450px.

---

## 4. Related docs

| Doc | Content |
|---|---|
| `ui-1-overview.md` | Overall layout, header, tabs |
| `ui-2-flow.md` | Flow tab (automation, role, inject) |
| `ui-3-skills.md` | Skills tab (row list) |
| `ui-4-stats.md` | Stats tab (stat card, bar) |
| `ui-5-settings.md` | Settings tab (select, switch) |
| `ui-6-toast.md` | Toast system (in-tab) |
| `ui-7-project.md` | Project tab (git, tree, search, viewer) |
| `ui-8-terminal-tab.md` | Terminal tab (log viewer, semantic line) |
| `ui-11-chat-tab.md` | Chat tab (mirror DeepSeek chat DOM, HTML viewer) |
| **`ui-9-component-library.md`** | **Practical style guide — code snippets for every component + new-tab checklist** |
| **`ui-10-subtab-pattern.md`** | **Sub-tab vs main tab vs segmented — when to use which** |
| `ui-terminal-logs.md` | Backend log pipeline (ring buffer, hook, endpoint) |

---

## 5. Application principles

1. Only edit static CSS/markup, **don't edit JS logic**. Exception: remove hover events in `skills.js` (move to CSS) — optional.
2. Every new color must go through a token, **no hard-coded hex** in components.
3. Inline styles set by JS (`#pinTabBtn`, `.fill` width, badge) stay, but color values map to the new tokens — update in the corresponding JS when needed.
4. Stay dark-only (the extension panel is inherently dark). Don't add a light theme.
5. When adding a new component/tab → **must** read `ui-9-component-library.md` and follow checklist §10 there.
