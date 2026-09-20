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
| Video | Hero = abstract terminal loop (desktop autoplay, mobile click-to-play). Section 3 = literal 10s demo. Section 6 = YouTube embed dài. |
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
│    ▶ 10s demo · MIT core · 7+ AI sites      │  ← mini trust
│                                             │
└─────────────────────────────────────────────┘
```

**Mini trust text (dòng dưới CTA):** `▶ 10s demo · MIT core · 7+ AI sites` — 3 điểm nhấn ngắn, ngăn cách bằng `·`, font `--font-mono` size 12px, màu `--text-mute`. Mục đích: giảm do dự trước khi click CTA (user thấy free + open source + đa AI ngay).

**Video hero:** abstract terminal — chữ `$` nhấp nháy, dòng lệnh `ls` chạy, output fade in. Loop 2-3s, im lặng, không UI chat. Desktop autoplay (`muted` `loop` `playsinline`). Mobile: hiện poster + nút play.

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

### 3.3 Section 3 — Solution (video 10s literal)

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

**Video 10s:** record thật — chat AI bên trái, terminal bên phải, payload tự chạy, result quay lại. Không autoplay — user bấm play.

**Khung video:** CSS-only browser mockup (3 chấm đỏ/vàng/xanh ở top bar, radius `--r-lg`, border `--border`).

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
│  │ FREE       │      │ PRO ★      │        │
│  │ $0         │      │ $39 once   │        │
│  │ forever    │      │ lifetime   │        │
│  ├────────────┤      ├────────────┤        │
│  │ ✓ core     │      │ ✓ full UI  │        │
│  │ ✓ 2 adapt  │      │ ✓ 7+ adapt │        │
│  │ ✓ Flow/    │      │ ✓ Multi-   │        │
│  │   Stats/   │      │   agent    │        │
│  │   Settings │      │ ✓ Skills   │        │
│  ├────────────┤      ├────────────┤        │
│  │[Get Free]  │      │[Get Pro $39]│        │
│  └────────────┘      └────────────┘        │
│                                             │
│  Maintenance $15/yr optional · [Compare →]  │
└─────────────────────────────────────────────┘
```

- 2 card, Pro card có border `--accent` + badge `[★] Most popular` (icon SVG, không emoji).
- Nút "Compare →" mở **modal** chứa bảng so sánh đầy đủ (từ pricing-strategy.md §12).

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

## 4. Video inventory

| # | Vị trí | Độ dài | Loại | Autoplay | Ghi chú |
|---|---|---|---|---|---|
| V1 | Hero bg | 2-3s loop | Abstract terminal | Desktop: có (muted). Mobile: không (poster + play) | Không UI chat, chỉ text terminal |
| V2 | Section 3 | 10s | Literal demo | Không (user bấm) | Chat AI + terminal side-by-side, record thật |
| V3 | Section 6 | 3-5 phút | YouTube | Không (lazy-load) | Hướng dẫn setup + demo đầy đủ |

**Format video:** MP4 (H.264) + WebM (VP9) cho V1/V2. Poster JPG cho mobile.
**Dung lượng mục tiêu:** V1 < 500KB, V2 < 2MB. Nếu vượt → dùng WebM + lazy load.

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
│   ├── hero-loop.mp4   # V1
│   ├── hero-loop.webm  # V1 fallback
│   ├── demo-10s.mp4    # V2
│   ├── demo-10s.webm   # V2 fallback
│   ├── hero-poster.jpg # poster mobile
│   ├── demo-poster.jpg
│   └── og-image.jpg    # 1200×630 cho social share
└── README.md           # hướng dẫn deploy
```

---

## 7. Content cần chuẩn bị

| # | Asset | Ai làm | Ghi chú |
|---|---|---|---|
| 1 | Logo SVG | Đại ca | Đơn sắc, 1 file |
| 2 | V1 hero loop | Đại ca quay | Abstract terminal, 2-3s |
| 3 | V2 10s demo | Đại ca quay | Literal, chat + terminal |
| 4 | V3 YouTube | Đại ca quay | 3-5 phút setup guide |
| 5 | Poster JPG × 2 | Đại ca | Từ frame video |
| 6 | Screenshot extension | Đại ca | Cho section Features (nếu muốn) |
| 7 | Copy text | Dev (em) viết → đại ca approve | Slogan, feature desc, FAQ. Dev viết xong gửi đại ca duyệt trước khi đưa vào HTML. |
| 8 | Icon SVG | Dev (em) | 6-10 icon inline trong `icons.js` |
| 9 | OG image 1200×630 | Đại ca | Screenshot hero + slogan, dùng cho social share |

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
- [ ] **Test Safari iOS:** video hero KHÔNG autoplay (Safari iOS chặn autoplay trừ khi muted + playsinline). Verify poster hiện đúng + nút play hoạt động.
- [ ] **Test Safari macOS:** check `backdrop-filter` (nếu dùng cho nav sticky) có cần prefix `-webkit-` không.
- [ ] Lighthouse score: Performance ≥ 90, Accessibility ≥ 90.
- [ ] Video V1 + V2 < 2.5MB tổng.
- [ ] Tất cả link CTA đúng (Gumroad, GitHub, Discord).
- [ ] Meta tags: og:title, og:image, twitter:card.
- [ ] Favicon.
- [ ] 404 page redirect về index.
- [ ] `robots.txt` + `sitemap.xml`.

---

## 10. Link chéo

- `pricing-strategy.md` §4 (bảng gói), §12 (so sánh đối thủ), §15 (slogan).
- `business-decisions.md` §4 (slogan), §6 (quyết định).
- `faq.md` §A-F (nội dung cho section FAQ nếu thêm).
- `ui-0-checklist.md` §1 (design tokens).
