# Sonsery Flow — Landing Page

Static landing page. No build step, no npm.

## Stack

- HTML + CSS + vanilla JS
- Google Fonts (Inter + JetBrains Mono)
- GitHub Pages / Netlify / Vercel

## Local preview

```bash
cd landing
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy (GitHub Pages)

1. Push `landing/` to the repo (or `gh-pages` branch).
2. Settings → Pages → Source: branch + folder `/landing`.
3. Custom domain (optional): add a `CNAME` file.

## Asset checklist

Provided by the boss:

- `assets/logo.svg` ✅ (fill changed to white to show on a dark background)
- `assets/demo.mp4` ✅ (compressed 28MB → 2.7MB, 720p)
- YouTube URL → **NOT YET**, edit `data-yt` in `index.html` at the line for `#ytWrap`

Created by Dev:

- `assets/demo-poster.svg` ✅
- `assets/og-image.svg` ✅ + `assets/og-image.png` ✅ (1200×630)
- `assets/favicon.svg` ✅
- `assets/apple-touch-icon.png` ✅ (180×180)

## TODO before launch

### URLs to replace

- [ ] **GitHub repo URL** — replace `https://github.com/` in 5 places in `index.html`:
  - Line ~39: nav link
  - Line ~52: hero CTA "Star on GitHub"
  - Line ~131: pricing Free card "Get Free"
  - Line ~173: final CTA "⭐ GitHub"
  - Line ~184: footer link
- [ ] **Gumroad URL** — replace the alert at `main.js:166` (function `buyPro`). Currently an alert placeholder.

### Done

- [x] YouTube video embed: `vIHw_2VjSUw` (section 6)
- [x] `og-image.svg` → `og-image.png` (1200×630)
- [x] `logo.svg` (new brand, transparent) + `apple-touch-icon.png`
- [x] `demo.mp4` (2.7MB, 720p)

### Remaining

- [ ] Test Safari iOS (typing animation + video poster)
- [ ] Lighthouse audit (target: Perf ≥ 90, A11y ≥ 90)
- [ ] Set up a custom domain (if any)
- [ ] GitHub Pages deploy (Settings → Pages → branch + folder `/landing`)
