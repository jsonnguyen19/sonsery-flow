# Sonsery Flow — Chiến lược bán hàng (Pricing Strategy)

> Ngày tạo: 2026-09-13 · Cập nhật: 2026-09-17 · Phiên bản sản phẩm: v0.6.7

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

## 2. Mô hình: Open-core + One-time (mua 1 lần)

**Gói chủ đạo: bán 1 lần $39.**

Sản phẩm là **self-host** — user tự cài trên máy họ, không có server cost cho mình. Đây là lý do
**KHÔNG** dùng subscription:

- Không có lý do kỹ thuật nào để charge hàng tháng.
- Dev self-host ghét subscription cho tool local.
- $39 one-time = quyết định mua nhanh, không phải suy nghĩ "tháng này có dùng không".

**Chiến thuật open-core:**

- **Open source:** `watchctx.py` (Python CLI) → lấy trust + GitHub stars.
- **Trả phí:** extension + prompt skills + adapter mới + support.

**Nguồn doanh thu định kỳ (thay cho subscription):**

- **Maintenance plan** ($15/năm, optional) → gia hạn minor updates + adapter mới.
- **Major upgrade** ($29) → khi ra v2.0, không bắt buộc mua, bản cũ vẫn chạy.

---

## 3. Bảng gói bán (Pricing Tiers)

| Gói                          | Giá                    | Nội dung                                                                                                                                                    |
| ---------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free / Trial**             | $0                     | - watchctx.py cơ bản<br>- Extension cơ bản<br>- 2 adapter (ChatGPT, Claude)<br>- Không hỗ trợ                                                              |
| **Solo** (bán chạy)          | **$39** (1 lần)        | - Full extension<br>- TẤT CẢ adapter (GPT/Claude/Gemini/DS)<br>- TẤT CẢ prompt skills<br>- Minor updates + adapter fix **trong 1 năm**<br>- Email support     |
| **Maintenance** (optional)   | **$15 / năm**          | - Gia hạn minor updates + adapter mới sau năm đầu<br>- Priority support<br>- Bản cũ vẫn chạy nếu không gia hạn                                               |
| **Major Upgrade** (optional) | **$29**                | - Lên major version mới (vd v2.0)<br>- Không bắt buộc — bản cũ vẫn dùng được                                                                                 |

**Ghi chú quan trọng:**

- **Bản cũ KHÔNG bao giờ bị brick** — hết hạn maintenance vẫn dùng bình thường.
- Minor updates (bug fix, adapter fix khi web AI đổi DOM) = miễn phí **trong 1 năm đầu**.
- Sau 1 năm: minor updates cần Maintenance plan, major cần Major Upgrade.
- **Không có subscription bắt buộc** — mọi thứ đều optional.

---

## 4. Vì sao chọn one-time

1. **Khớp bản chất self-host:** user tự chạy, không phải SaaS → không có cơ sở charge tháng.
2. **Khớp tâm lý khách:** dev cá nhân/indie ghét subscription, sẵn sàng trả $39 một lần.
3. **Maintenance cost thật = update adapter** → chính đáng để bán Maintenance plan hoặc Major Upgrade,
   KHÔNG phải bán subscription.
4. **Open-core lấy GitHub stars** → marketing miễn phí → funnel về bản trả phí.

---

## 5. Kênh bán (Sales Channels)

| Kênh            | Mục đích                                        |
| --------------- | ----------------------------------------------- |
| Gumroad         | Bán Solo $39 (đơn giản, hỗ trợ license key)     |
| LemonSqueezy    | Bán Maintenance / Major Upgrade (license API)   |
| GitHub Sponsors | Open-core funding                               |
| Product Hunt    | Launch viral (miễn phí)                         |
| Reddit          | r/ChatGPT, r/ClaudeAI, r/LocalLLaMA, r/SideProject |
| Twitter/X       | Build in public, demo video                     |
| YouTube         | Tutorial "dùng AI web như Cursor"               |

---

## 6. License Key Implementation (gợi ý kỹ thuật)

- Dùng **LemonSqueezy License API** (có sẵn, miễn phí).
- Extension gọi API check license khi khởi động + định kỳ 7 ngày.
- **Offline grace period:** 14 ngày (tránh khó khăn khi mất mạng).
- Solo key: prefix `SF-SO-` (perpetual, không expire).
- Maintenance key: prefix `SF-MT-` (có expire date — hết hạn thì ngừng nhận update, KHÔNG brick).
- Major Upgrade key: prefix `SF-UP-` (perpetual cho major version đó).

---

## 7. Lộ trình triển khai (Roadmap)

**Phase 1 (Tuần 1–2):**

- Viết landing page (Gumroad)
- Setup license key API
- Viết setup script 1 lệnh + video hướng dẫn 3 phút
- Launch Product Hunt

**Phase 2 (Tuần 3–4):**

- Mở GitHub repo `watchctx.py` (open-core)
- Viết demo video
- Post Reddit + Twitter

**Phase 3 (Tháng 2):**

- Thêm adapter Cursor / Windsurf
- Bắt đầu bán Maintenance plan cho khách đã mua

**Phase 4 (Tháng 3+):**

- Affiliate program (30% commission)
- Chuẩn bị major version kế tiếp

---

## 8. KPI mục tiêu (3 tháng đầu)

- 500 GitHub stars
- 100 Solo sales ($3,900)
- 20 Maintenance renewals ($300/năm)

**→ Tháng 3:** ~$4,200 one-time, tỷ lệ renew maintenance ~20%.

---

## 9. Giảm rào cản setup (quan trọng)

Vì là self-host, mỗi bước cài đặt là 1 chỗ để user bỏ cuộc. Đây là thứ justify $39,
không phải tính năng:

- **Setup script 1 lệnh** (`bash setup.sh`) làm hết: Python env, bridge, extension load.
- **Video hướng dẫn 3 phút**, có timestamp từng bước.
- **Troubleshooting guide** cho lỗi thường gặp (bridge không chạy, extension không load...).
- **Kênh support** (Discord/Telegram) cho người mua.

> "User phải biết cài" KHÔNG phải điều kiện lọc — mà là **rào cản cần giảm tối đa**.

---

## Kết luận

> **Solo ($39) one-time** là gói chủ đạo để lấy volume.
> **Maintenance ($15/năm)** + **Major Upgrade ($29)** là nguồn doanh thu định kỳ optional.
> **Open-core `watchctx.py`** để marketing miễn phí.
> **Không subscription bắt buộc** — khớp bản chất self-host.
