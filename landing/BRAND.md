# Sonsery — Brand Guide

> Updated: 2026-09-20 · Version 1.0
> This is the official brand identity for Sonsery (parent) and Sonsery Flow (the first product).

---

## 1. Logo — Icon mark

**Shape:** Two chevron strokes mirrored across the vertical axis, crossing at the center to form an open-centered diamond.

```
   ╲ ╱        cyan:  ↘↙  (top-left → center → bottom-left)
    ╳         lime:  ↙↘  (top-right → center → bottom-right)
   ╱ ╲
```

- **Path 1 (cyan `#06B6D4`):** `M11 8 → L21 16 → L11 24` — a chevron stroke opening to the left.
- **Path 2 (lime `#A3E635`, opacity 0.85):** `M21 8 → L11 16 → L21 24` — a chevron stroke opening to the right.
- **Stroke:** 2.6px, round linecap + round linejoin.
- **ViewBox:** 32×32, no background (transparent).
- **Crossing point:** (16, 16) — dead center.

---

## 2. Meaning

### 2.1. Two-way flow (AI ↔ Terminal)
Two chevrons running in opposite directions, touching at the center — symbolizing data flowing back and forth between **AI Web** (ChatGPT, Claude, Gemini…) and the dev's **terminal**. This is the core value of Sonsery Flow: automating the two-way copy-paste loop.

### 2.2. Open loop
The diamond at the center is **not closed** — all 4 corners are open. Metaphor: the system is always open, extensible, not boxed into a fixed workflow. Devs are free to plug in more adapters, more AI, more tools.

### 2.3. Stylized X (expandable mark)
Viewed as a whole, the two strokes cross into a tilted **X**. This is the **anchor mark of the parent brand Sonsery** — shared across all future product lines:

- Sonsery **Flow** (first product)
- Sonsery **X** (future)
- Sonsery **Y** (future)

Just swap the wordmark suffix, keep the icon mark → 100% brand consistency.

### 2.4. Duo-tone signal (cyan + lime)
- **Cyan `#06B6D4`** = primary flow, energy, technology.
- **Lime `#A3E635`** (opacity 0.85) = secondary signal, emphasis, life.
- Combined = "duo-tone signal" — a modern CLI/terminal vibe, not generic.

---

## 3. Palette

| Token | Hex | Used for |
|---|---|---|
| `--accent` | `#06B6D4` | Primary cyan — CTA, links, icon mark, accent headings |
| `--accent-2` | `#A3E635` | Secondary lime — restrained accent (mark path 2, success highlight) |
| `--accent-soft` | `rgba(6,182,212,0.14)` | Chip background, hover, subtle bg |
| Highlight | `#22D3EE` | Bright cyan — emphasis text on OG, headline line 3 |
| `--bg-0` | `#0a0a0b` | Main background |
| `--bg-1` | `#111113` | Card background |
| `--text` | `#f4f4f5` | Main text |
| `--text-dim` | `#a1a1aa` | Secondary text |

**Rule:** Cyan is dominant (60%), lime is only used for accents (10%), the rest is neutral. **Don't** use both colors at a 50/50 ratio — loses hierarchy.

---

## 4. Typography

| Role | Font | Weight | Notes |
|---|---|---|---|
| Wordmark (sans) | **Space Grotesk** | 600 | Geometric sans — modern SaaS vibe |
| Wordmark (mono suffix) | **JetBrains Mono** | 500 | Only used for the suffix 'flow', 'x', 'y' |
| Body | **Inter** | 400/500/600 | All reading content |
| Code / Terminal | **JetBrains Mono** | 400/500 | Only in code blocks, terminal mockups |
| Heading (landing) | **Space Grotesk** | 700 | h1, h2 — emphasizes the tech vibe |

**Principle:** Mono appears **only** where it's actually code/output. Don't overuse mono for headings/body → avoid a "generic terminal" vibe.

---

## 5. Wordmark

- **Structure:** `sonsery` (Space Grotesk 600) + `flow` (JetBrains Mono 500, cyan color)
- **All lowercase** — friendly, not formal enterprise style.
- **Spacing:** between 'sonsery' and 'flow' a 1-space gap, no dot or dash.
- **On the header:** 28px logo mark + 16px wordmark, 8px gap.
- **On OG:** 32px logo mark (3.2× scale) + 30/26px wordmark, same baseline y=108.

---

## 6. Logo variants

| Variant | File | Used for |
|---|---|---|
| Icon mark (transparent) | `assets/logo.svg` | Header, footer, any background |
| Icon mark (black rounded bg) | `assets/favicon.svg` | Browser tab favicon |
| Apple touch icon 180×180 | `assets/apple-touch-icon.png` | iOS home screen |
| Icon + horizontal wordmark | *(OG image)* | Social share |
| Icon mark full color | `assets/logo.svg` | When the original color is needed |

**Rule:** The icon mark is **always** transparent on UI. Only the favicon has a background (browsers need a background for the tab).

---

## 7. Brand extension

Parent → child brand structure:

```
Sonsery (parent)
├── Sonsery Flow      ← current product (AI ↔ Terminal automation)
├── Sonsery X         ← future
└── Sonsery Y         ← future
```

- The **icon mark** stays the same for **every** child product.
- The **wordmark suffix** changes per product: `flow`, `x`, `y`.
- The **palette** is shared across the ecosystem.
- **Don't** design a separate icon for each child product → loses the brand anchor.

---

## 8. Things NOT to do

- ❌ Change the icon mark color to a rainbow gradient.
- ❌ Rotate the icon mark more than 15° (loses the mirrored symmetry axis).
- ❌ Add a rounded black background to the logo when placed on UI (only the favicon has a background).
- ❌ Use lime as the dominant color — lime is only an accent.
- ❌ Overuse JetBrains Mono for headings/body (only code/terminal).
- ❌ Draw the icon mark with a solid fill instead of stroke (loses the line-art feel, hard to animate).
- ❌ Place the wordmark and icon mark more than 4px off baseline (Space Grotesk x-height ≠ JetBrains Mono).

---

## 9. Related files

- `landing/assets/logo.svg` — main icon mark (transparent)
- `landing/assets/favicon.svg` — favicon (black bg)
- `landing/assets/apple-touch-icon.png` — iOS icon 180×180
- `landing/assets/og-image.svg` — OG image 1200×630 (source)
- `landing/assets/og-image.png` — OG image export
- `landing/assets/demo-poster.svg` — demo video poster (same palette)
- `landing/styles.css` — design tokens
- `landing/index.html` — wordmark + meta tags

---

## 10. History

| Date | Version | Change |
|---|---|---|
| 2026-09-20 | 1.0 | Launch the new brand — replacing the old identity based on a Cursor vibe. Icon mark X-loop, cyan+lime palette, Space Grotesk wordmark. Reviewer verified DISTINCTIVE vs 20+ tech brands. |
