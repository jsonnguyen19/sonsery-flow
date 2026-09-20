# Sonsery — Brand Guide

> Cập nhật: 2026-09-20 · Version 1.0
> Đây là brand identity chính thức cho Sonsery (parent) và Sonsery Flow (sản phẩm đầu tiên).

---

## 1. Logo — Icon mark

**Hình dạng:** Hai nét gấp khúc (chevron) đối xứng gương qua trục dọc, giao nhau tại tâm tạo thành hình thoi (diamond) mở ở giữa.

```
   ╲ ╱        cyan:  ↘↙  (đi từ trên-trái → tâm → dưới-trái)
    ╳         lime:  ↙↘  (đi từ trên-phải → tâm → dưới-phải)
   ╱ ╲
```

- **Path 1 (cyan `#06B6D4`):** `M11 8 → L21 16 → L11 24` — nét chevron mở sang trái.
- **Path 2 (lime `#A3E635`, opacity 0.85):** `M21 8 → L11 16 → L21 24` — nét chevron mở sang phải.
- **Stroke:** 2.6px, round linecap + round linejoin.
- **ViewBox:** 32×32, không nền (trong suốt).
- **Điểm giao:** (16, 16) — chính giữa.

---

## 2. Ý nghĩa

### 2.1. Dòng chảy 2 chiều (AI ↔ Terminal)
Hai nét gấp đi ngược chiều nhau, chạm tại tâm — tượng trưng cho luồng dữ liệu chạy qua lại giữa **AI Web** (ChatGPT, Claude, Gemini…) và **terminal** của dev. Đây chính là giá trị cốt lõi của Sonsery Flow: tự động hóa vòng lặp copy-paste 2 chiều.

### 2.2. Vòng lặp mở (open loop)
Hình thoi ở giữa **không khép kín** — 4 góc hở. Ẩn dụ: hệ thống luôn mở, có thể mở rộng, không bị đóng khung vào một workflow cố định. Dev tự do plug thêm adapter, thêm AI, thêm tool.

### 2.3. Chữ X cách điệu (expandable mark)
Khi nhìn tổng thể, hai nét giao nhau thành chữ **X** nghiêng. Đây là **anchor mark của brand mẹ Sonsery** — dùng chung cho mọi dòng sản phẩm sau này:

- Sonsery **Flow** (sản phẩm đầu tiên)
- Sonsery **X** (tương lai)
- Sonsery **Y** (tương lai)

Chỉ cần đổi wordmark suffix, giữ nguyên icon mark → brand consistency 100%.

### 2.4. Tín hiệu duo-tone (cyan + lime)
- **Cyan `#06B6D4`** = dòng chảy chính, năng lượng, công nghệ.
- **Lime `#A3E635`** (opacity 0.85) = tín hiệu phụ, điểm nhấn, sự sống.
- Kết hợp = "duo-tone signal" — vibe CLI/terminal hiện đại, không đại trà.

---

## 3. Palette

| Token | Hex | Dùng cho |
|---|---|---|
| `--accent` | `#06B6D4` | Cyan chính — CTA, link, icon mark, heading nhấn |
| `--accent-2` | `#A3E635` | Lime phụ — accent tiết chế (mark path 2, success highlight) |
| `--accent-soft` | `rgba(6,182,212,0.14)` | Nền chip, hover, subtle bg |
| Highlight | `#22D3EE` | Cyan sáng — text nhấn trên OG, dòng 3 headline |
| `--bg-0` | `#0a0a0b` | Nền chính |
| `--bg-1` | `#111113` | Nền card |
| `--text` | `#f4f4f5` | Text chính |
| `--text-dim` | `#a1a1aa` | Text phụ |

**Quy tắc:** Cyan là chủ đạo (60%), lime chỉ dùng điểm nhấn (10%), phần còn lại trung tính. **Không** dùng cả 2 màu cùng tỉ lệ 50/50 — mất phân cấp.

---

## 4. Typography

| Vai trò | Font | Weight | Ghi chú |
|---|---|---|---|
| Wordmark (sans) | **Space Grotesk** | 600 | Geometric sans — vibe SaaS hiện đại |
| Wordmark (mono suffix) | **JetBrains Mono** | 500 | Chỉ dùng cho suffix 'flow', 'x', 'y' |
| Body | **Inter** | 400/500/600 | Toàn bộ nội dung đọc |
| Code / Terminal | **JetBrains Mono** | 400/500 | Chỉ trong code block, terminal mockup |
| Heading (landing) | **Space Grotesk** | 700 | h1, h2 — nhấn vibe tech |

**Nguyên tắc:** Mono **chỉ** xuất hiện ở nơi thực sự là code/output. Không lạm dụng mono cho heading body → tránh vibe "generic terminal".

---

## 5. Wordmark

- **Cấu trúc:** `sonsery` (Space Grotesk 600) + `flow` (JetBrains Mono 500, màu cyan)
- **Viết thường toàn bộ** — thân thiện, không trang trọng kiểu enterprise.
- **Khoảng cách:** giữa 'sonsery' và 'flow' cách 1 space, không dùng dấu chấm hay gạch.
- **Trên header:** logo mark 28px + wordmark 16px, gap 8px.
- **Trên OG:** logo mark 32px (scale 3.2×) + wordmark 30/26px, cùng baseline y=108.

---

## 6. Biến thể logo

| Biến thể | File | Dùng cho |
|---|---|---|
| Icon mark (trong suốt) | `assets/logo.svg` | Header, footer, mọi nền |
| Icon mark (nền đen bo góc) | `assets/favicon.svg` | Favicon browser tab |
| Apple touch icon 180×180 | `assets/apple-touch-icon.png` | iOS home screen |
| Icon + wordmark ngang | *(OG image)* | Social share |
| Icon mark full màu | `assets/logo.svg` | Khi cần màu gốc |

**Quy tắc:** Icon mark **luôn** trong suốt khi đặt trên UI. Chỉ favicon mới có nền (do browser cần nền cho tab).

---

## 7. Mở rộng thương hiệu

Cấu trúc brand mẹ → con:

```
Sonsery (parent)
├── Sonsery Flow      ← sản phẩm hiện tại (AI ↔ Terminal automation)
├── Sonsery X         ← tương lai
└── Sonsery Y         ← tương lai
```

- **Icon mark** giữ nguyên cho **mọi** sản phẩm con.
- **Suffix wordmark** đổi theo sản phẩm: `flow`, `x`, `y`.
- **Palette** dùng chung toàn hệ sinh thái.
- **Không** thiết kế icon riêng cho từng sản phẩm con → mất brand anchor.

---

## 8. Điều KHÔNG làm

- ❌ Đổi màu icon mark sang gradient cầu vồng.
- ❌ Xoay icon mark quá 15° (mất trục đối xứng gương).
- ❌ Thêm nền đen bo góc cho logo khi đặt trên UI (chỉ favicon mới có nền).
- ❌ Dùng lime làm màu chủ đạo — lime chỉ là điểm nhấn.
- ❌ Lạm dụng JetBrains Mono cho heading/body (chỉ code/terminal).
- ❌ Vẽ icon mark bằng fill đặc thay vì stroke (mất tính line-art, khó animate).
- ❌ Đặt wordmark và icon mark lệch baseline quá 4px (x-height Space Grotesk ≠ JetBrains Mono).

---

## 9. Files liên quan

- `landing/assets/logo.svg` — icon mark chính (trong suốt)
- `landing/assets/favicon.svg` — favicon (nền đen)
- `landing/assets/apple-touch-icon.png` — icon iOS 180×180
- `landing/assets/og-image.svg` — OG image 1200×630 (source)
- `landing/assets/og-image.png` — OG image export
- `landing/assets/demo-poster.svg` — poster video demo (dùng cùng palette)
- `landing/styles.css` — design tokens
- `landing/index.html` — wordmark + meta tags

---

## 10. Lịch sử

| Ngày | Version | Thay đổi |
|---|---|---|
| 2026-09-20 | 1.0 | Ra mắt brand mới — thay thế identity cũ bám vibe Cursor. Icon mark X-loop, palette cyan+lime, wordmark Space Grotesk. Reviewer verified DISTINCTIVE vs 20+ brand tech. |
