# Landing Page — Concept & Spec

> Created: 2026-09-20 · Version: v1.0 (concept locked through 3 rounds Dev ↔ Reviewer)
> This is the spec for the landing page. Mock UI + description. Not coded yet.

---

## 1. Locked concept

| Item | Decision |
|---|---|
| Tech | Plain HTML/CSS/JS + CSS variables. Google Fonts. **No build step, no npm.** |
| Deploy | GitHub Pages (1 push command). Backup: Netlify. |
| Layout | Single-page scroll, 7 sections. |
| Vibe | Dark mode (near-black + indigo accent), **monospace heading**, Inter body. |
| Video | Hero = abstract terminal loop (desktop autoplay, mobile click-to-play). Section 3 = literal demo. Section 6 = long YouTube embed. |
| Pricing | 2 cards (Free / Pro) + detail modal when clicking "Compare". |
| CTA | Gumroad (Pro) + GitHub (Star) + Discord (Join). **No newsletter.** |
| Responsive | Mobile-first, breakpoints 768px + 1024px. |

---

## 2. Design tokens

Inherited from the extension for consistency (see `ui-0-checklist.md` §1):

```css
:root {
  --bg-0: #0a0a0b;
  --bg-1: #111113;
  --bg-2: #18181b;
  --bg-3: #1f1f23;
  --text: #f4f4f5;
  --text-dim: #a1a1aa;
  --text-mute: #71717a;
  --border: #27272a;
  --border-strong: #3f3f46;
  --accent: #6366f1;
  --accent-soft: rgba(99,102,241,0.14);
  --success: #10b981;
  --warning: #f59e0b;
  --danger: #f43f5e;
  --font-sans: Inter, ui-sans-serif, system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
  --r-sm: 6px; --r-md: 8px; --r-lg: 12px;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-6: 24px; --sp-8: 32px; --sp-12: 48px;
}
```

**Exception vs the extension:** main headings (h1, h2) use `--font-mono` instead of `--font-sans`. Reason: emphasize the developer tool vibe.

---

## 3. 7-section structure

### 3.1 Section 1 — Hero

```
┌─────────────────────────────────────────────┐
│  [Logo] Sonsery Flow        [GitHub][Discord]│  ← sticky nav
├─────────────────────────────────────────────┤
│                                             │
│         (video loop bg blurred 20%)         │
│                                             │
│    > Cursor without API keys.               │  ← h1 mono
│                                             │
│    Use free AI web (ChatGPT, Claude,        │  ← sub-hero
│    Gemini) like Cursor. No API key,         │
│    no subscription.                         │
│                                             │
│    [ Get Pro — $39 ]  [ ⭐ Star on GitHub ] │  ← CTA
│                                             │
│    ▶ Demo · MIT core · 7+ AI sites      │  ← mini trust
│                                             │
└─────────────────────────────────────────────┘
```

**Mini trust text (line under the CTA):** `▶ Demo · MIT core · 7+ AI sites` — 3 short points, separated by `·`, font `--font-mono` size 12px, color `--text-mute`. Purpose: reduce hesitation before clicking the CTA (the user immediately sees free + open source + multi AI).

**Hero visual = CSS animation (no video):**
- Fake terminal frame: `--bg-0`, border `--border`, radius `--r-md`, light shadow.
- Content: line `$ watchctx` typed char by char (typing effect, `@keyframes typing`, ~2s), then output `✓ Running...` fade in, cursor `▋` blinking loop.
- All CSS keyframes, no JS, no video. Infinite loop, silent.
- Mobile: keep the animation (lighter than video, no data cost).
- **H1 glitch hover:** first hover on the slogan → 1 glitch (red/blue offset text-shadow 1-2px, ~150ms), no loop. Desktop only (mobile has no hover).

---

### 3.2 Section 2 — Problem

```
┌─────────────────────────────────────────────┐
│  4 steps. Every time.                       │  ← h2 mono
│                                             │
│  ┌──────┐  ┌──────┐  ┌──────┐  ┌──────┐   │
│  │ 1    │→ │ 2    │→ │ 3    │→ │ 4    │   │
│  │ Copy │  │Paste │  │ Run  │  │Paste │   │
│  │ from │  │ into │  │ in   │  │ back │   │
│  │ chat │  │ term │  │ term │  │ chat │   │
│  └──────┘  └──────┘  └──────┘  └──────┘   │
│                                             │
│  × 20 times a day = 80 manual steps.        │
│  → Just let the tool do it.                 │
└─────────────────────────────────────────────┘
```

- 4 small cards connected by arrows (desktop) / vertical (mobile).
- Colors: card `--bg-2`, arrows `--text-mute`.
- No video here — only icons + text.

---

### 3.3 Section 3 — Solution (literal demo video)

```
┌─────────────────────────────────────────────┐
│  Stop copy-pasting. Start automating.       │  ← h2 mono
│                                             │
│  ┌───────────────────────────────────────┐ │
│  │ [browser mockup]      [terminal mock] │ │
│  │                                       │ │
│  │  You: refactor this    $ watchctx     │ │
│  │  AI: {tool: shell...}  Running...     │ │
│  │                        ✓ done         │ │
│  │  AI: got result...                    │ │
│  │                                       │ │
│  │              ▶ (play button)          │ │
│  └───────────────────────────────────────┘ │
│                                             │
│  • No API key  • No subscription  • Local  │  ← 3 bullets
└─────────────────────────────────────────────┘
```

**Demo video (M2):** a real demo when using the tool. No autoplay — the user clicks play. Attributes: `controls`, `preload="none"`, `poster="assets/demo-poster.svg"`.

**Video frame:** CSS-only browser mockup (red/yellow/green dots on the top bar, radius `--r-lg`, border `--border`).

**Poster M2:** Dev creates `assets/demo-poster.svg` — a static terminal mockup with text (`$ watchctx` + `✓ Running`) synced with the hero animation. Shown when the video hasn't loaded or play hasn't been clicked.

---

### 3.4 Section 4 — Features

```
┌─────────────────────────────────────────────┐
│  Why developers pick it                     │  ← h2 mono
│                                             │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐   │
│  │ [icon]   │ │ [icon]   │ │ [icon]   │   │
│  │ Free     │ │ Multi    │ │ Multi    │   │
│  │ core     │ │ AI       │ │ agent    │   │
│  │ (MIT)    │ │ 7+ sites │ │ Dev↔Rev  │   │
│  └──────────┘ └──────────┘ └──────────┘   │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐   │
│  │ [icon]   │ │ [icon]   │ │ [icon]   │   │
│  │ Self     │ │ Open     │ │ No       │   │
│  │ host     │ │ source   │ │ API key  │   │
│  └──────────┘ └──────────┘ └──────────┘   │
└─────────────────────────────────────────────┘
```

> ⚠️ **The mock UI above only illustrates the layout** — the `[icon]` placeholder is where an SVG icon goes, NOT an emoji. In real code: 6 inline monochrome SVG icons (Lucide: `unlock`, `plug`, `bot`, `server`, `folder-open`, `key-off`), stroke `--accent`, size 24px.

- 6 cards, grid 3×2 (desktop) / 1×6 (mobile).
- Card `--bg-1`, hover `--bg-2`.
- **No emoji** in real code (including headings, buttons, bullets). Only monochrome SVG icons.

---

### 3.5 Section 5 — Pricing

```
┌─────────────────────────────────────────────┐
│  Simple pricing. No subscription.           │  ← h2 mono
│                                             │
│  ┌────────────┐      ┌────────────┐        │
│  │ FREE       │      │ PRO        │        │
│  │ $0         │      │ $39 once   │        │
│  │ forever    │      │ lifetime   │        │
│  ├────────────┤      ├────────────┤        │
│  │ ✓ full     │      │ ✓ 12       │        │
│  │   automation│     │   adapters │        │
│  │ ✓ 2 adapt  │      │ ✓ Project/ │        │
│  │   (GPT/    │      │   Terminal/│        │
│  │    Claude) │      │   Chat/    │        │
│  │ ✓ 4 tabs:  │      │   Skills   │        │
│  │   Flow/    │      │ ✓ Multi-   │        │
│  │   Stats/   │      │   agent    │        │
│  │   Settings/│      │ ✓ Diff     │        │
│  │   History  │      │   preview  │        │
│  │ ✓ MIT core │      │ ✓ Shell    │        │
│  │            │      │   dry-run  │        │
│  │            │      │ ✓ @mention │        │
│  ├────────────┤      ├────────────┤        │
│  │[Get Free]  │      │[Get Pro $39]│        │
│  └────────────┘      └────────────┘        │
│                                             │
│  Maintenance $15/yr optional · [Compare →]  │
└─────────────────────────────────────────────┘
```

- 2 cards, the Pro card has a `--accent` border + badge `[★] Most popular` (SVG icon, no emoji).
- The "Compare →" button opens a **modal** with the full comparison table.

> **Data source for the Community card + Compare modal:** [`split/0-overview.md`](../split/0-overview.md) §1 — the single source of truth. Don't make up content; copy from that table.
>
> **Free card copy (locked):**
> - Headline: `Free forever`
> - Sub: `No key. No trial. Full automation.`
> - Bullets: `Full automation flow`, `2 adapters (ChatGPT, Claude)`, `4 tabs (Flow/Stats/Settings/History)`, `MIT core`
> - CTA: `Get Free` → GitHub repo
>
> **Pro card copy (locked):**
> - Headline: `Pro`
> - Sub: `$39 one-time. Lifetime.`
> - Bullets: `13 adapters`, `Project/Terminal/Skills tabs`, `Multi-agent Dev↔Reviewer`, `Diff preview (incl. dangerous shell)`, `@mention file`, `Custom Skills`, `Mobile remote`, `Firefox build`
> - CTA: `Get Pro — $39` → Gumroad
>
> **Compare modal:** uses the §1 table of [`split/0-overview.md`](../split/0-overview.md). When the boundary changes → update that doc first, sync to here.

**Modal interaction (locked):**
- Open: click "Compare →" → add the class `.is-open` to `#pricingModal`.
- Close: **3 ways** (enough to not trap the user):
  1. Click the X button (top-right).
  2. Click the overlay (area outside the card).
  3. Press `Escape`.
- Focus trap: when open, focus the X button; when closed, return focus to the "Compare →" button.
- **Tab / Shift+Tab cycle:** JS queries all focusable elements in the modal (`a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])`) → keeps a `focusables` array. When the user presses Tab on the last element → wrap to the first; Shift+Tab on the first → wrap to the last. Prevents focus from escaping the overlay.
- `aria-modal="true"` + `role="dialog"` + `aria-labelledby` pointing to the modal heading.
- No library — CSS-only (`:target` isn't flexible enough) + ~20 lines of plain JS.
- Backdrop `rgba(0,0,0,0.6)`, card `--bg-1`, radius `--r-lg`, max-width 720px, max-height 90vh, scroll inside.

---

### 3.6 Section 6 — Watch full demo (YouTube)

```
┌─────────────────────────────────────────────┐
│  See it in action                           │  ← h2 mono
│                                             │
│  ┌───────────────────────────────────────┐ │
│  │                                       │ │
│  │         [YouTube embed 16:9]          │ │
│  │                                       │ │
│  └───────────────────────────────────────┘ │
│                                             │
│  Setup in 3 minutes → watch the full guide  │
└─────────────────────────────────────────────┘
```

- Lazy-load YouTube: only load the iframe when the user clicks the poster (avoid a heavy page).
- Poster = YouTube thumbnail.
- Fallback: a "Watch on YouTube" link if the iframe is blocked.

---

### 3.7 Section 7 — Final CTA + Footer

```
┌─────────────────────────────────────────────┐
│                                             │
│      Ready to stop copy-pasting?            │  ← h2 mono
│                                             │
│      [ Get Pro — $39 ]  [ ⭐ GitHub ]       │
│                                             │
├─────────────────────────────────────────────┤
│  Sonsery Flow · MIT core · © 2026           │
│  Docs · GitHub · Discord · Twitter          │
└─────────────────────────────────────────────┘
```

- Full width, padding `--sp-12`.
- Footer: 1 copyright line + 4 links.

---

## 4. Media inventory (per actual resources)

| # | Location | Type | Source | Notes |
|---|---|---|---|---|
| M1 | Hero bg | **CSS animation** (not a video) | Dev creates | Terminal typing effect + blinking cursor, CSS keyframes, no video |
| M2 | Section 3 | **10-second video** | Boss provides | Literal demo when using the tool. Poster = SVG terminal mockup created by Dev |
| M3 | Section 6 | **YouTube embed** | Boss provides URL | Long demo + setup guide. Lazy-load when the user clicks the poster |
| M4 | Nav + Footer + Favicon | **Logo SVG** | Boss provides | Scales well, used at all sizes |
| M5 | OG image | **SVG design → export PNG** | Dev designs SVG, boss exports PNG once | 1200×630, logo + slogan + terminal mockup |

**Replacement decisions:**
- **V1 hero video → CSS animation.** Reason: lighter, no Safari iOS autoplay bug, no shooting, no compression. Still beautiful + tech vibe if done carefully (typing effect + blinking cursor + light scanline).
- **Poster M2 → SVG terminal mockup** created by Dev. Reason: the boss doesn't need to extract a frame, no FFmpeg, consistent with the hero vibe.
- **OG image → SVG design once.** Reason: no Puppeteer/headless browser, no screen resolution dependency.

**Video format M2:** MP4 (H.264). If the boss has WebM that's better, not required.
**Target size:** M2 < 3MB. If exceeded → use the `preload="none"` lazy-load attribute.

---

## 5. Responsive strategy

| Breakpoint | Layout |
|---|---|
| < 768px (mobile) | 1 column, hero video = poster + play, features 1×6, pricing stacked vertically |
| 768-1024px (tablet) | 2-column features, pricing 2 cards side by side |
| > 1024px (desktop) | Full 3-column features, hero video autoplay, sticky nav |

**Mobile-first CSS:** write the base for mobile, use `@media (min-width: 768px)` to expand.

**Mobile-specific:**
- **Nav:** hamburger menu. **Use simple JS (~10 lines)** instead of the CSS-only checkbox trick. Reason: the checkbox trick has poor accessibility (can't close with Escape, hard for screen readers), while 10 lines of JS allow `aria-expanded`, `aria-controls`, closing with Escape. Lower bug risk long-term.
  - The hamburger button has `aria-label="Menu"` + `aria-expanded="true|false"`.
  - The menu has `role="navigation"` + `aria-hidden` toggled by state.
  - Close the menu on outside click (1 listener on `document`, check `event.target.closest('nav')`).
  - ~10 lines including: toggle class, toggle aria attributes, close on Escape, close on outside click.
- Hero: drop the video bg, replace with a gradient `--bg-0` → `--bg-1`.
- Pricing: 2 cards stacked vertically, Pro card slightly highlighted.

---

## 6. Tech decisions

| Decision | Reason |
|---|---|
| Plain HTML, no Vite | 1 page, no build needed. Push GitHub Pages = deploy. |
| CSS variables | Inherited from the extension, easy theme changes. |
| Google Fonts (Inter + JetBrains Mono) | Free, preconnect, subset. |
| Inline SVG icons | No Lucide CDN dependency. Copy the 6-10 icons needed. |
| Vanilla JS < 200 lines | Only used for: pricing modal, lazy YouTube, mobile menu toggle. |
| Central icon management | Put all SVG icons in `assets/icons/` (1 file per icon) then inline via build-time copy, OR 1 `icons.js` file exporting an object `{free: '<svg>...', multiAi: '<svg>...'}`. Choose **option 2** (`icons.js`): easy to copy, no build step, main.js imports directly. |
| icons.js safe | v1.0: icons are **static strings** (not dynamic from user input) → using `innerHTML` is safe. If there's dynamic content later (e.g. user-generated icon) → must sanitize via `DOMPurify` or `textContent` for text nodes. Note in the `icons.js` header comment. |
| No CSS framework | Tailwind CDN works but adds a dependency. Plain CSS 400-600 lines is easier to control. |
| No analytics in v1.0 | Avoid GDPR, add later if needed. |

**File structure:**

```
landing/
├── index.html          # ~400 lines
├── styles.css          # ~600 lines
├── main.js             # ~150 lines
├── icons.js            # ~80 lines — exports SVG icon object
├── assets/
│   ├── logo.svg        # A1 — boss provides
│   ├── demo.mp4        # A3 — boss provides
│   ├── demo-poster.svg # B2 — Dev creates
│   ├── og-image.svg    # B3 — Dev designs
│   ├── og-image.png    # export from B3 (once)
│   └── favicon.svg     # B6 — Dev creates from logo
├── robots.txt          # B7
├── sitemap.xml         # B7
├── 404.html            # B7
└── README.md           # deploy guide
```

---

## 7. Asset checklist (per actual resources)

### 7.1 Boss provides

| # | Asset | Format | Notes |
|---|---|---|---|
| A1 | Logo SVG | `.svg` | Nav + footer + favicon |
| A2 | Logo JPG | `.jpg` | Fallback + OG image backup |
| A3 | Demo video | `.mp4` < 3MB | Section 3 |
| A4 | YouTube URL | string | Section 6 |

### 7.2 Dev (me) creates

| # | Asset | Notes |
|---|---|---|
| B1 | Hero CSS animation | Typing keyframes + cursor + scanline, no video |
| B2 | `assets/demo-poster.svg` | Static terminal mockup for video M2 |
| B3 | `assets/og-image.svg` | 1200×630, logo + slogan + terminal mockup |
| B4 | Copy text | I write → boss approves before putting into HTML |
| B5 | `icons.js` | 6-10 SVG icons from Lucide |
| B6 | Favicon SVG | From A1 |
| B7 | 404 page + robots.txt + sitemap.xml | Basic |

### 7.3 After assets are ready

- **OG image:** boss exports `assets/og-image.svg` → PNG via cloudconvert/svgomg (once), or I'll guide.
- **Video M2:** boss puts the file in `landing/assets/demo.mp4` (or sends a link, I download if possible).
- **Logo:** `landing/assets/logo.svg` (new brand, transparent).

---

## 8. Things NOT done in v1.0

- ❌ Blog / changelog (only link to GitHub Releases).
- ❌ Newsletter signup.
- ❌ Multi-language (English only in v1.0, Vietnamese later).
- ❌ Dark/light toggle (dark only).
- ❌ Complex animations (scroll-triggered, parallax).
- ❌ Analytics / tracking.
- ❌ Cookie banner (no cookies).
- ❌ Chat widget / support bubble.

---

## 9. Pre-deploy checklist

- [ ] HTML valid (W3C validator).
- [ ] Test on Chrome / Firefox / Safari mobile + desktop.
- [ ] **Test Safari iOS:** hero CSS animation runs smoothly (no jank). Video M2 shows the correct SVG poster, play button works.
- [ ] **Test Safari macOS:** check `backdrop-filter` (if used for sticky nav) needs the `-webkit-` prefix.
- [ ] Lighthouse score: Performance ≥ 90, Accessibility ≥ 90.
- [ ] Video M2 < 3MB.
- [ ] Hero CSS animation doesn't use too much `will-change` (avoid GPU overuse).
- [ ] H1 glitch hover runs only once (no loop).
- [ ] All CTA links correct (Gumroad, GitHub, Discord).
- [ ] Meta tags: og:title, og:image, twitter:card.
- [ ] Favicon.
- [ ] 404 page redirects to index.
- [ ] `robots.txt` + `sitemap.xml`.

---

## 10. Cross links

- [`split/0-overview.md`](../split/0-overview.md) §1 — copy for the Community card + Compare modal (source of truth).
- [`competitive-positioning.md`](competitive-positioning.md) — competitor comparison + slogans.
- [`split/2-storage-and-pricing.md`](../split/2-storage-and-pricing.md) — pricing detail.
- `business-decisions.md` §4 (slogan), §6 (decisions).
- `faq.md` §A-F (content for the FAQ section if added).
- `ui-0-checklist.md` §1 (design tokens).
