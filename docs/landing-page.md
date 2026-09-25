# Landing Page — Concept & Spec

> Ngày tạo: 2026-09-20 · Phiên bản: v1.0 (concept chốt qua 3 round Dev ↔ Reviewer)
> Đây là spec cho landing page. Mock UI + mô tả. Chưa code.

---

## 1. Concept chốt

| Hạng mục | Quyết định |
|---|---|
| Tech | HTML/CSS/JS thuần + CSS variables. Google Fonts. **Không build step, không npm.** |
| Deploy | GitHub Pages (1 lệnh push). Backup: Netlify. |
| Layout | Single-page scroll, 7 sections. |
| Vibe | Dark mode (near-black + indigo accent), **monospace heading**, body Inter. |
| Video | Hero = abstract terminal loop (desktop autoplay, mobile click-to-play). Section 3 = literal demo. Section 6 = YouTube embed dài. |
| Pricing | 2 card (Free / Pro) + modal chi tiết khi bấm "Compare". |
| CTA | Gumroad (Pro) + GitHub (Star) + Discord (Join). **Không newsletter.** |
| Responsive | Mobile-first, breakpoint 768px + 1024px. |

---

## 2. Design tokens

Kế thừa từ extension để nhất quán (xem `ui-0-checklist.md` §1):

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

**Ngoại lệ so với extension:** heading chính (h1, h2) dùng `--font-mono` thay `--font-sans`. Lý do: nhấn vibe developer tool.

---

## 3. Cấu trúc 7 sections

### 3.1 Section 1 — Hero

```
┌─────────────────────────────────────────────┐
│  [Logo] Sonsery Flow        [GitHub][Discord]│  ← sticky nav
├─────────────────────────────────────────────┤
│                                             │
│         (video loop bg mờ 20%)              │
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

**Mini trust text (dòng dưới CTA):** `▶ Demo · MIT core · 7+ AI sites` — 3 điểm nhấn ngắn, ngăn cách bằng `·`, font `--font-mono` size 12px, màu `--text-mute`. Mục đích: giảm do dự trước khi click CTA (user thấy free + open source + đa AI ngay).

**Hero visual = CSS animation (không video):**
- Khung terminal giả: `--bg-0`, border `--border`, radius `--r-md`, shadow nhẹ.
- Nội dung: dòng `$ watchctx` gõ từng ký tự (typing effect, `@keyframes typing`, ~2s), sau đó output `✓ Running...` fade in, cursor `▋` nhấp nháy loop.
- Toàn bộ CSS keyframes, không JS, không video. Loop vô hạn, im lặng.
- Mobile: giữ nguyên animation (nhẹ hơn video, không tốn data).
- **Glitch hover H1:** khi hover slogan lần đầu → 1 lần glitch (text-shadow đỏ/xanh lệch 1-2px, ~150ms), không loop. Chỉ desktop (mobile không hover).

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

- 4 card nhỏ nối bằng mũi tên (desktop) / dọc (mobile).
- Màu: card `--bg-2`, mũi tên `--text-mute`.
- Không video ở đây — chỉ icon + text.

---

### 3.3 Section 3 — Solution (video demo literal)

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
│  • No API key  • No subscription  • Local  │  ← 3 bullet
└─────────────────────────────────────────────┘
```

**Video demo (M2):** demo thật lúc dùng tool. Không autoplay — user bấm play. Attribute: `controls`, `preload="none"`, `poster="assets/demo-poster.svg"`.

**Khung video:** CSS-only browser mockup (3 chấm đỏ/vàng/xanh ở top bar, radius `--r-lg`, border `--border`).

**Poster M2:** Dev tự tạo `assets/demo-poster.svg` — mockup terminal với text tĩnh (`$ watchctx` + `✓ Running`) đồng bộ với hero animation. Hiện khi video chưa load hoặc chưa click play.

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

> ⚠️ **Mock UI ở trên chỉ minh họa layout** — placeholder `[icon]` là chỗ đặt SVG icon, KHÔNG phải emoji. Trong code thật: 6 icon SVG inline đơn sắc (Lucide: `unlock`, `plug`, `bot`, `server`, `folder-open`, `key-off`), stroke `--accent`, size 24px.

- 6 card, grid 3×2 (desktop) / 1×6 (mobile).
- Card `--bg-1`, hover `--bg-2`.
- **Không dùng emoji** trong code thật (kể cả heading, button, bullet). Chỉ SVG icon đơn sắc.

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

- 2 card, Pro card có border `--accent` + badge `[★] Most popular` (icon SVG, không emoji).
- Nút "Compare →" mở **modal** chứa bảng so sánh đầy đủ.

> **Nguồn dữ liệu cho card Free + modal Compare:** [`free-edition.md`](free-edition.md) — nguồn sự thật duy nhất. Không tự bịa nội dung; copy từ đó (bảng §0 + bảng Pro §4).
>
> **Copy card Free (chốt):**
> - Headline: `Free forever`
> - Sub: `No key. No trial. Full automation.`
> - Bullets: `Full automation flow`, `2 adapters (ChatGPT, Claude)`, `4 tabs (Flow/Stats/Settings/History)`, `MIT core`
> - CTA: `Get Free` → GitHub repo
>
> **Copy card Pro (chốt):**
> - Headline: `Pro`
> - Sub: `$39 one-time. Lifetime.`
> - Bullets: `12 adapters`, `Project/Terminal/Chat/Skills`, `Multi-agent Dev↔Reviewer`, `Diff preview + Shell dry-run`, `@mention file`, `Custom Skills + Local LLM`
> - CTA: `Get Pro — $39` → Gumroad
>
> **Modal Compare:** dùng bảng §0 của `free-edition.md`. Khi update ranh giới → update doc đó trước, sync sang đây.

**Modal interaction (chốt):**
- Mở: click "Compare →" → thêm class `.is-open` vào `#pricingModal`.
- Đóng: **3 cách** (đủ để không trap user):
  1. Click nút X (góc phải trên).
  2. Click overlay (vùng ngoài card).
  3. Nhấn `Escape`.
- Focus trap: khi mở, focus vào nút X; khi đóng, trả focus về nút "Compare →".
- **Tab / Shift+Tab cycle:** JS query tất cả focusable elements trong modal (`a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])`) → giữ mảng `focusables`. Khi user nhấn Tab ở phần tử cuối → wrap về phần tử đầu; Shift+Tab ở phần tử đầu → wrap về phần tử cuối. Ngăn focus thoát ra overlay.
- `aria-modal="true"` + `role="dialog"` + `aria-labelledby` trỏ tới heading modal.
- Không dùng library — CSS-only (`:target` không đủ linh hoạt) + ~20 dòng JS thuần.
- Backdrop `rgba(0,0,0,0.6)`, card `--bg-1`, radius `--r-lg`, max-width 720px, max-height 90vh, scroll bên trong.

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

- Lazy-load YouTube: chỉ load iframe khi user click poster (tránh nặng trang).
- Poster = thumbnail YouTube.
- Fallback: link "Watch on YouTube" nếu iframe bị block.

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

- Full-width, padding `--sp-12`.
- Footer: 1 dòng copyright + 4 link.

---

## 4. Media inventory (theo tài nguyên thật)

| # | Vị trí | Loại | Nguồn | Ghi chú |
|---|---|---|---|---|
| M1 | Hero bg | **CSS animation** (không phải video) | Dev tự làm | Terminal typing effect + cursor nhấp nháy, keyframes CSS, không video |
| M2 | Section 3 | **Video 10 giây** | Đại ca cung cấp | Demo literal lúc dùng tool. Poster = SVG mockup terminal do Dev tạo |
| M3 | Section 6 | **YouTube embed** | Đại ca cung cấp URL | Demo dài + hướng dẫn setup. Lazy-load khi user click poster |
| M4 | Nav + Footer + Favicon | **Logo SVG** | Đại ca cung cấp | Scale tốt, dùng cho mọi kích thước |
| M5 | OG image | **SVG design → export PNG** | Dev thiết kế SVG, đại ca export PNG 1 lần | 1200×630, logo + slogan + terminal mockup |

**Quyết định thay thế:**
- **V1 hero video → CSS animation.** Lý do: nhẹ hơn, không bug autoplay Safari iOS, không cần quay, không cần nén. Vẫn đẹp + vibe tech nếu làm kỹ (typing effect + cursor nhấp nháy + scanline nhẹ).
- **Poster M2 → SVG mockup terminal** do Dev tạo. Lý do: đại ca không cần extract frame, không cần FFmpeg, đồng bộ vibe với hero.
- **OG image → SVG design 1 lần.** Lý do: không cần Puppeteer/headless browser, không phụ thuộc độ phân giải màn hình.

**Format video M2:** MP4 (H.264). Nếu đại ca có WebM thì tốt, không bắt buộc.
**Dung lượng mục tiêu:** M2 < 3MB. Nếu vượt → dùng lazy-load attribute `preload="none"`.

---

## 5. Responsive strategy

| Breakpoint | Layout |
|---|---|
| < 768px (mobile) | 1 cột, video hero = poster + play, features 1×6, pricing stack dọc |
| 768-1024px (tablet) | 2 cột features, pricing 2 card cạnh nhau |
| > 1024px (desktop) | Full 3 cột features, hero video autoplay, nav sticky |

**Mobile-first CSS:** viết base cho mobile, dùng `@media (min-width: 768px)` để mở rộng.

**Mobile-specific:**
- **Nav:** hamburger menu. **Dùng JS đơn giản (~10 dòng)** thay vì CSS-only checkbox trick. Lý do: checkbox trick kém accessibility (không đóng được bằng Escape, screen reader khó hiểu), trong khi 10 dòng JS cho phép `aria-expanded`, `aria-controls`, đóng bằng Escape. Bug risk thấp hơn về lâu dài.
  - Nút hamburger có `aria-label="Menu"` + `aria-expanded="true|false"`.
  - Menu có `role="navigation"` + `aria-hidden` toggle theo trạng thái.
  - Đóng menu khi click ngoài (1 listener trên `document`, check `event.target.closest('nav')`).
  - ~10 dòng bao gồm: toggle class, toggle aria attributes, đóng khi Escape, đóng khi click ngoài.
- Hero: bỏ video bg, thay bằng gradient `--bg-0` → `--bg-1`.
- Pricing: 2 card stack dọc, Pro card highlight nhẹ.

---

## 6. Tech decisions

| Quyết định | Lý do |
|---|---|
| HTML thuần, không Vite | 1 trang, không cần build. Push GitHub Pages = deploy. |
| CSS variables | Kế thừa extension, dễ đổi theme. |
| Google Fonts (Inter + JetBrains Mono) | Miễn phí, preconnect, subset. |
| Inline SVG icons | Không phụ thuộc Lucide CDN. Copy 6-10 icon cần dùng. |
| Vanilla JS < 200 dòng | Chỉ dùng cho: modal pricing, lazy YouTube, mobile menu toggle. |
| Icon quản lý tập trung | Tất cả SVG icon đặt trong `assets/icons/` (1 file `.svg`/icon) rồi inline qua build-time copy, HOẶC 1 file `icons.js` export object `{free: '<svg>...', multiAi: '<svg>...'}`. Chọn **cách 2** (`icons.js`): dễ copy, không cần build step, main.js import trực tiếp. |
| icons.js an toàn | v1.0: icon là **static string** (không dynamic từ user input) → dùng `innerHTML` an toàn. Nếu sau này có dynamic content (vd user-generated icon) → phải sanitize qua `DOMPurify` hoặc `textContent` cho text node. Ghi chú trong `icons.js` header comment. |
| Không framework CSS | Tailwind CDN được nhưng thêm dependency. CSS thuần 400-600 dòng kiểm soát tốt hơn. |
| Không analytics ở v1.0 | Tránh GDPR, thêm sau nếu cần. |

**File structure:**

```
landing/
├── index.html          # ~400 dòng
├── styles.css          # ~600 dòng
├── main.js             # ~150 dòng
├── icons.js            # ~80 dòng — export object SVG icon
├── assets/
│   ├── logo.svg        # A1 — đại ca cung cấp
│   ├── demo.mp4        # A3 — đại ca cung cấp
│   ├── demo-poster.svg # B2 — Dev tự tạo
│   ├── og-image.svg    # B3 — Dev thiết kế
│   ├── og-image.png    # export từ B3 (1 lần)
│   └── favicon.svg     # B6 — Dev tạo từ logo
├── robots.txt          # B7
├── sitemap.xml         # B7
├── 404.html            # B7
└── README.md           # hướng dẫn deploy
```

---

## 7. Asset checklist (theo tài nguyên thật)

### 7.1 Đại ca cung cấp

| # | Asset | Format | Ghi chú |
|---|---|---|---|
| A1 | Logo SVG | `.svg` | Nav + footer + favicon |
| A2 | Logo JPG | `.jpg` | Fallback + OG image backup |
| A3 | Video demo | `.mp4` < 3MB | Section 3 |
| A4 | URL YouTube | string | Section 6 |

### 7.2 Dev (em) tự làm

| # | Asset | Ghi chú |
|---|---|---|
| B1 | Hero CSS animation | Keyframes typing + cursor + scanline, không video |
| B2 | `assets/demo-poster.svg` | Mockup terminal tĩnh cho video M2 |
| B3 | `assets/og-image.svg` | 1200×630, logo + slogan + terminal mockup |
| B4 | Copy text | Em viết → đại ca approve trước khi đưa vào HTML |
| B5 | `icons.js` | 6-10 SVG icon từ Lucide |
| B6 | Favicon SVG | Từ A1 |
| B7 | 404 page + robots.txt + sitemap.xml | Cơ bản |

### 7.3 Sau khi có asset

- **OG image:** đại ca export `assets/og-image.svg` → PNG qua cloudconvert/svgomg (1 lần duy nhất), hoặc em hướng dẫn.
- **Video M2:** đại ca để file vào `landing/assets/demo.mp4` (hoặc gửi link, em tự tải nếu được).
- **Logo:** `landing/assets/logo.svg` (brand mới, transparent).

---

## 8. Việc KHÔNG làm ở v1.0

- ❌ Blog / changelog (chỉ link GitHub Releases).
- ❌ Newsletter signup.
- ❌ Multi-language (chỉ tiếng Anh ở v1.0, tiếng Việt sau).
- ❌ Dark/light toggle (chỉ dark).
- ❌ Animation phức tạp (scroll-triggered, parallax).
- ❌ Analytics / tracking.
- ❌ Cookie banner (không có cookie).
- ❌ Chat widget / support bubble.

---

## 9. Checklist trước khi deploy

- [ ] HTML valid (W3C validator).
- [ ] Test trên Chrome / Firefox / Safari mobile + desktop.
- [ ] **Test Safari iOS:** hero CSS animation chạy mượt (không giật). Video M2 hiện poster SVG đúng, nút play hoạt động.
- [ ] **Test Safari macOS:** check `backdrop-filter` (nếu dùng cho nav sticky) có cần prefix `-webkit-` không.
- [ ] Lighthouse score: Performance ≥ 90, Accessibility ≥ 90.
- [ ] Video M2 < 3MB.
- [ ] Hero CSS animation không dùng `will-change` quá nhiều (tránh tốn GPU).
- [ ] Glitch hover H1 chỉ chạy 1 lần (không loop).
- [ ] Tất cả link CTA đúng (Gumroad, GitHub, Discord).
- [ ] Meta tags: og:title, og:image, twitter:card.
- [ ] Favicon.
- [ ] 404 page redirect về index.
- [ ] `robots.txt` + `sitemap.xml`.

---

## 10. Link chéo

- `free-edition.md` — copy cho card Free + modal Compare (nguồn sự thật).
- `pricing-strategy.md` §4 (bảng gói), §12 (so sánh đối thủ), §15 (slogan).
- `business-decisions.md` §4 (slogan), §6 (quyết định).
- `faq.md` §A-F (nội dung cho section FAQ nếu thêm).
- `ui-0-checklist.md` §1 (design tokens).
