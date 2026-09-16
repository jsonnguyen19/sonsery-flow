# Sonsery Flow — Chiến lược bán hàng (Pricing Strategy)

> Ngày tạo: 2026-09-13 · Cập nhật: 2026-09-16 · Phiên bản sản phẩm: v0.6.7

---

## 1. Sản phẩm là gì (Positioning)

**Sonsery Flow = AI coding agent bridge.**

Biến ChatGPT / Claude / Gemini / DeepSeek (bản web FREE) thành một coding agent điều khiển terminal local qua JSON payload.

**Điểm bán độc nhất (USP):**

> "Dùng AI web miễn phí như Cursor / Claude Code — không cần API key."

**Khách hàng mục tiêu:**

- Dev cá nhân, indie hacker, sinh viên IT.
- Người không muốn trả $20/tháng cho Cursor / Claude Code.
- Người dùng nhiều AI cùng lúc (ChatGPT + Claude + Gemini).

---

## 2. Mô hình khuyến nghị: Open-core + Lai (Hybrid)

Mô hình tốt nhất = **kết hợp cả hai**:

- **(a) Lifetime one-time** → tạo volume, review, viral.
- **(b) Subscription** → doanh thu định kỳ, lý do chính đáng:
  các web AI UI thay đổi liên tục → adapter phải update liên tục → đây là lý do charge subscription.

**Chiến thuật open-core:**

- **Open source:** `watchctx.py` (Python CLI) → lấy trust + GitHub stars.
- **Trả phí:** extension + prompt skills + adapter mới + cloud sync.

---

## 3. Bảng gói bán (Pricing Tiers)

| Gói                          | Giá                | Nội dung                                                                                                                                               |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Free / Trial**             | $0                 | - watchctx.py cơ bản<br>- Extension cơ bản<br>- 2 adapter (ChatGPT, Claude)<br>- Giới hạn 1 project<br>- Không hỗ trợ                                  |
| **Lifetime Solo** (bán chạy) | **$39** (1 lần)    | - Full extension<br>- TẤT CẢ adapter (GPT/Claude/Gemini/DS)<br>- TẤT CẢ prompt skills<br>- Cập nhật minor miễn phí mãi mãi<br>- Không giới hạn project |
| **Pro**                      | $7 / tháng         | - Mọi thứ của Lifetime, CỘNG:<br>- Cập nhật MAJOR version<br>- Cloud prompt sync<br>- Adapter mới sớm (early access)<br>- Priority support             |
| **Team**                     | $19 / tháng / seat | - Mọi thứ của Pro, CỘNG:<br>- Shared prompt library<br>- SSO<br>- Admin dashboard<br>- Usage analytics                                                 |

**Ghi chú quan trọng:**

- Lifetime **KHÔNG** bao gồm major updates (để còn bán Pro).
- Minor updates (bug fix, adapter mới) miễn phí cho Lifetime.
- Major version (v1.0 → v2.0) thu phí nâng cấp hoặc yêu cầu Pro.

---

## 4. Lý do chọn mô hình lai

1. **Lifetime = mồi (bait):** giá rẻ, dễ mua, tạo review + word-of-mouth.
2. **Subscription = doanh thu định kỳ:** giữ chân khách hàng cần update.
3. Web AI UI thay đổi liên tục (ChatGPT/Claude đổi DOM thường xuyên) → adapter phải update → đây là lý do **chính đáng** để charge sub.
4. Open-core lấy GitHub stars → marketing miễn phí → funnel về bản trả phí.

---

## 5. Kênh bán (Sales Channels)

| Kênh            | Mục đích                                               |
| --------------- | ------------------------------------------------------ |
| Gumroad         | Bán Lifetime (đơn giản, hỗ trợ license key)            |
| LemonSqueezy    | Bán Subscription (có license key API sẵn, VAT handled) |
| GitHub Sponsors | Open-core funding                                      |
| Product Hunt    | Launch viral (miễn phí)                                |
| Reddit          | r/ChatGPT, r/ClaudeAI, r/LocalLLaMA, r/SideProject     |
| Twitter/X       | Build in public, demo video                            |
| YouTube         | Tutorial "dùng AI web như Cursor"                      |

---

## 6. License Key Implementation (gợi ý kỹ thuật)

- Dùng **LemonSqueezy License API** (có sẵn, miễn phí).
- Extension gọi API check license khi khởi động + định kỳ 7 ngày.
- **Offline grace period:** 14 ngày (tránh khó khăn khi mất mạng).
- Lifetime key: prefix `SF-LT-`.
- Pro key: prefix `SF-PR-` (có expire date).
- Team key: prefix `SF-TM-` (có seat count).

---

## 7. Lộ trình triển khai (Roadmap)

**Phase 1 (Tuần 1–2):**

- Viết landing page (Gumroad)
- Setup license key API
- Launch Product Hunt

**Phase 2 (Tuần 3–4):**

- Mở GitHub repo `watchctx.py` (open-core)
- Viết demo video
- Post Reddit + Twitter

**Phase 3 (Tháng 2):**

- Ra mắt gói Pro (subscription)
- Thêm adapter Cursor / Windsurf

**Phase 4 (Tháng 3+):**

- Ra mắt gói Team
- Cloud prompt sync
- Affiliate program (30% commission)

---

## 8. KPI mục tiêu (3 tháng đầu)

- 500 GitHub stars
- 100 Lifetime sales ($3,900)
- 30 Pro subscribers ($210/tháng recurring)
- 5 Team seats ($95/tháng recurring)

**→ Tháng 3:** ~$4,200 one-time + ~$305 MRR

---

## Kết luận

> **Lifetime ($39)** làm gói chủ đạo để lấy volume.
> **Pro ($7/tháng)** làm gói giữ chân doanh thu định kỳ.
> **Open-core `watchctx.py`** để marketing miễn phí.
