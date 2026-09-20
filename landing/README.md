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

1. Push `landing/` to repo (or `gh-pages` branch).
2. Settings → Pages → Source: branch + folder `/landing`.
3. Custom domain (optional): add `CNAME` file.

## Asset checklist

Đại ca đã cung cấp:

- `assets/logo.svg` ✅ (đã đổi fill sang trắng để hiện trên nền tối)
- `assets/logo.jpg` ✅ (554×554)
- `assets/demo-10s.mp4` ✅ (đã nén 28MB → 2.7MB, 720p)
- URL YouTube → **CHƯA CÓ**, cần sửa `data-yt` trong `index.html` dòng `#ytWrap`

Dev tự tạo:

- `assets/demo-poster.svg` ✅
- `assets/og-image.svg` ✅ + `assets/og-image.png` ✅ (1200×630)
- `assets/favicon.svg` ✅
- `assets/apple-touch-icon.png` ✅ (180×180)

## TODO trước launch

### URL cần thay

- [ ] **GitHub repo URL** — thay `https://github.com/` ở 5 chỗ trong `index.html`:
  - Dòng ~39: nav link
  - Dòng ~52: hero CTA "Star on GitHub"
  - Dòng ~131: pricing Free card "Get Free"
  - Dòng ~173: final CTA "⭐ GitHub"
  - Dòng ~184: footer link
- [ ] **Gumroad URL** — thay alert ở `main.js:166` (hàm `buyPro`). Hiện đang alert placeholder.

### Đã xong

- [x] YouTube video nhúng: `vIHw_2VjSUw` (section 6)
- [x] `og-image.svg` → `og-image.png` (1200×630)
- [x] `logo.svg` (fill trắng) + `logo.jpg` + `apple-touch-icon.png`
- [x] `demo-10s.mp4` (2.7MB, 720p)

### Còn lại

- [ ] Test Safari iOS (typing animation + video poster)
- [ ] Lighthouse audit (target: Perf ≥ 90, A11y ≥ 90)
- [ ] Setup custom domain (nếu có)
- [ ] GitHub Pages deploy (Settings → Pages → branch + folder `/landing`)
