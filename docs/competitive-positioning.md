# Competitive Positioning — Sonsery Flow vs Cursor

> Nguồn sự thật duy nhất cho định vị cạnh tranh.
> Ngày tạo: 2026-09-25 · Phiên bản: v1.0 · Trạng thái: CHỐT
>
> Doc này tổng hợp từ thảo luận chiến lược (2026-09-25). Mọi nội dung
> marketing (landing, README, Product Hunt, Reddit, blog) phải khớp doc này.
> Nếu thấy mâu thuẫn → doc này thắng, doc khác phải sửa.

---

## 0. TL;DR — 6 câu chốt

1. **Sonsery Flow KHÔNG phải Cursor killer.** Là lựa chọn khác — có thể dùng cùng Cursor.
2. **Điểm thắng lớn nhất của mình là KINH TẾ**, không phải tính năng.
3. **Về chất lượng: hoà**, tuỳ user chọn web AI / model nào.
4. **Về UX: thua** Cursor ở autocomplete + codebase index — chấp nhận, không cố đua.
5. **Điểm chí mạng thật:** web AI free (DeepSeek) = **unlimited thật**, không đốt token, không hết quota. Cursor bị kẹt cost structure → buộc limit.
6. **Nếu web AI đổi policy** → mình charge user bằng Credits, không cạnh tranh với web AI mà cộng sinh.

---

## 1. Bối cảnh — tại sao cần doc này

Khi bán Sonsery Flow, câu hỏi đầu tiên user hỏi là:

> *"Tôi đang dùng Cursor rồi, có cần tool này không?"*

Câu trả lời không phải "có" hay "không" — mà là **"tuỳ"**. Doc này chuẩn hoá câu trả lời đó cho mọi người (dev, sales, marketing) dùng nhất quán.

**Nguyên tắc đạo đức:** không tô hồng. Không hứa hão. Không đe dọa Cursor. Nếu user thấy Cursor đủ dùng → **khuyên họ giữ Cursor**, không cần mua.

---

## 2. Sự thật khó nói — đa số user Cursor KHÔNG cần mình

Thẳng thắn:

| Nhóm user | Có cần Sonsery Flow? |
|---|---|
| Dev cá nhân, 1 AI, ngân sách thoải mái | ❌ Không |
| Dùng Cursor ít, không bao giờ hết quota | ❌ Không |
| Không quan tâm multi-agent | ❌ Không |
| Công ty cấp Cursor, không tự trả | ❌ Không |
| Hay hết quota giữa tháng | ✅ Có |
| Cần multi-agent Dev↔Reviewer | ✅ Có |
| Có code sensitive không gửi server ngoài | ✅ Có |
| Muốn dùng DeepSeek/Kimi/Qwen | ✅ Có |
| Ngân sách chặt, muốn giảm $20/tháng | ✅ Có |
| Muốn unlimited thật, không bị đốt token | ✅ Có |

**Hệ quả:** landing page **không nói "thay thế Cursor"**. Nói **"bù 4-5 chỗ Cursor không làm được"**.

---

## 3. Điểm chí mạng thật sự — KINH TẾ, không phải tính năng

### 3.1 Cấu trúc chi phí — mình thắng vĩnh viễn

| | Cursor | Sonsery Flow |
|---|---|---|
| User trả | $20/tháng | $39 once / $0 Free |
| AI cost ai trả | **Cursor trả Anthropic/OpenAI** | **Web AI tự trả** (DeepSeek host model của họ) |
| Cost biên mỗi request | Cao (Cursor lỗ nếu đốt nhiều) | **$0** |
| Kết quả | **Buộc phải limit** | **Không cần limit** |

**Đây không phải "mình ngon hơn" — đây là KINH TẾ KHÁC.**
Cursor bị kẹt trong cost structure (phải trả tiền cho mỗi request → phải limit user).
Mình không có cost biên → unlimited thật.

**Cursor không thể copy** vì muốn theo phải phá business model ($20/tháng subscription).

### 3.2 Request limit — sự thật Cursor không nói rõ

Cursor Pro $20/tháng:

- ~**500 fast requests/tháng** cho Claude 3.5 / GPT-4.
- Hết fast → **slow pool** (queue chờ 5-10 phút/request).
- Hoặc dùng model rẻ (Cursor-small, GPT-4o-mini) — chất lượng thấp.
- **"Unlimited" của Cursor là unlimited với model cùi.**

Max mode (Claude 3.7 thinking): tính riêng, có thể **$1-2/request**.

### 3.3 Token burn — rủi ro ngầm

Cursor tính request nhưng **không công khai token**. Composer/Agent mode:

- Mỗi lần đọc repo → 50k-200k token.
- Với Max mode → có thể đốt sạch quota **trong 1-2 tuần**.
- Power user không kiểm soát được chi phí thật.

**Sonsery Flow + DeepSeek web:** không đếm token user. Không đốt. Không quota.

### 3.4 Điểm chí mạng #1 — DeepSeek unlimited

**Đây là structural advantage — không phải feature:**

- DeepSeek **tự host model** (V3/R1) → cho user web free, monetize qua API doanh nghiệp.
- User dùng qua Sonsery Flow → **$0 AI cost, unlimited, không đốt token**.
- Cursor **không thể copy** — họ bán API của Anthropic/OpenAI, phải trả tiền mỗi request.

**Headline marketing chốt:**

> *Cursor runs out. DeepSeek doesn't.*

**Cảnh báo:** phải trung thực — **nói "hiện tại"**, không hứa "mãi mãi".
Xem §7 (rủi ro web AI đổi policy).

---

## 4. Chất lượng — HOÀ, không thắng

### 4.1 Chất lượng = 2 biến số độc lập

1. **Model AI** (Claude 3.7 vs DeepSeek V3 vs Gemini 2.0).
2. **Cách bridge** (context management, codebase index, prompt engineering).

| | Cursor | Sonsery Flow |
|---|---|---|
| **Model** | Cursor chọn giúp (Claude 3.5, GPT-4o) | **User tự chọn** (DeepSeek, Claude, Gemini, Kimi...) |
| **Context management** | ✅ Index toàn repo tự động | ❌ AI đọc file qua payload |
| **Codebase awareness** | ✅ | ❌ (trừ khi @mention / pin) |
| **Prompt engineering** | Cursor tối ưu sẵn | User tự build |

### 4.2 Kết luận thẳng

Chất lượng **phụ thuộc hoàn toàn vào user chọn gì:**

- Dùng Claude 3.7 / GPT-4o / DeepSeek R1 qua web → **ngang Cursor**.
- Dùng DeepSeek V3 default → **kém hơn** một chút (thiếu codebase index).
- Dùng Gemini 2.0 / Kimi / Qwen → **tuỳ case** (có case tốt hơn Cursor).

**Không thể hứa "chất lượng ngang Cursor".** Có thể nói:

> *Quality depends on which AI you pick. Use Claude 3.7 for max, DeepSeek for unlimited.*

---

## 5. UX — THUA, chấp nhận

Không thể chối:

| | Cursor | Sonsery Flow |
|---|---|---|
| Autocomplete inline | ✅ | ❌ |
| Tab-completion | ✅ | ❌ |
| Apply diff 1 click | ✅ | ❌ (copy-paste hoặc automation) |
| Codebase index | ✅ | ❌ |
| Cmd+K trong file | ✅ | ❌ |

**Sonsery Flow KHÔNG cố làm IDE.** Là **bridge** — nối AI web với terminal.
Đây là trade-off có chủ ý:

- Đổi UX mượt lấy self-host + unlimited + không subscription.
- User có thể dùng **cả hai** — Cursor cho autocomplete, Sonsery Flow cho unlimited agent.

---

## 6. Bảng chốt — Ai thắng ở đâu

| Tiêu chí | Cursor | Sonsery Flow | Ai thắng |
|---|---|---|---|
| **Kinh tế** (chi phí, limit) | ❌ $20/tháng + limit | ✅ $39 once + unlimited | **Mình** |
| **Chất lượng model** | Cursor chọn | User chọn | **Hoà** (tuỳ user) |
| **Chất lượng workflow** | Index sẵn, prompt tối ưu | User tự build | **Cursor** |
| **UX** | IDE tích hợp | Bridge rời | **Cursor** |
| **Multi-AI** | 1 model | 12 model | **Mình** |
| **Self-host** | ❌ | ✅ | **Mình** |
| **Open source core** | ❌ | ✅ | **Mình** |
| **Không lock-in nhà cung cấp** | ❌ | ✅ (đổi web AI bất cứ lúc nào) | **Mình** |

**Tổng kết:** thắng **4 hàng**, thua **2 hàng**, hoà **1 hàng**.

Không phải "thay thế Cursor". Là **"thắng ở kinh tế + tự do + self-host,
thua ở UX + workflow có sẵn"**.

---

## 7. Kịch bản xấu — web AI đổi policy

### 7.1 Sự thật

DeepSeek free hiện tại nhưng **không cam kết free mãi**. Có thể:

- Thêm rate limit (100 requests/ngày).
- Bắt trả tiền vượt free tier.
- Chặn tool (anti-bot) → adapter vỡ.

**Hệ quả:** business model hiện tại **phụ thuộc vào web AI tiếp tục free**.
Đây là rủi ro structural — phải có plan B.

### 7.2 Plan B — mô hình Credits (cộng sinh, không cạnh tranh)

**Insight chốt:** Sonsery Flow **không cạnh tranh với web AI**. **Cộng sinh.**
Nếu web AI limit/charge → **mình charge lại user**, chia phần, cả hai cùng lời.

**Kịch bản A (hiện tại): Web AI free unlimited**

- User dùng free → Sonsery Flow $39 one-time.
- DeepSeek hưởng data + marketing, mình hưởng $39.
- Win-win.

**Kịch bản B (tương lai): Web AI limit hoặc charge**

- DeepSeek đổi policy: free 100 requests/ngày, vượt → trả $X.
- **Sonsery Flow trở thành trung gian thanh toán** — user trả tiền qua mình,
  mình trả DeepSeek, ăn margin.
- User không phải tự đăng ký API key, không phải quản lý quota.
- Win-win-win: user (convenience) + mình (margin) + DeepSeek (volume).

**Kết quả:** trong kịch bản B, **API key và Cursor trở thành "đắt + phiền"**,
còn Sonsery Flow vẫn **rẻ + tiện**.

### 7.3 So sánh khi web AI đổi policy

| | API key (OpenAI/Anthropic) | Sonsery Flow metered |
|---|---|---|
| Setup | Đăng ký, thẻ tín dụng, tạo key | 1 click trong extension |
| Billing | Tính theo token, khó ước lượng | Tính theo request, dễ hiểu |
| Model | Lock vào 1 provider | Chuyển web AI bất cứ lúc nào |
| Rate limit | Cứng (RPM/TPM) | Theo web AI, thường mềm hơn |
| Free tier | Không có | Web AI vẫn có free tier nền |
| Chi phí | $10-30/tháng cho user nặng | Margin mỏng hơn, user dễ chịu hơn |

**Kết luận:** API key không chết — nhưng **kém hấp dẫn**. Sonsery Flow có thể
định giá **rẻ hơn 20-30%** so với API key trực tiếp.

### 7.4 Ba tầng rủi ro của mô hình Credits

**Rủi ro 1 — Không thể "mua bulk" từ web AI dễ dàng.**
DeepSeek web không có API thương mại cho reseller. Muốn làm Credits, cần:

- **Hoặc** tự host model (DeepSeek V3 mở source → self-host cần GPU).
- **Hoặc** thỏa thuận với DeepSeek (khó với cá nhân).
- **Hoặc** dùng API DeepSeek (rẻ hơn OpenAI) → bán lại.

**Rủi ro 2 — User kỹ thuật có thể "tự làm".**
Họ tự mua API key DeepSeek (rẻ), tự setup. Tại sao trả mình?

- Giá trị mình bán: convenience + unified billing + fallback tự động + prompt tuning.
- Chỉ bán được cho non-technical + người không muốn quản lý.

**Rủi ro 3 — Phụ thuộc 1 web AI quá nhiều.**
Giảm thiểu: đa dạng hoá adapter (12 web AI). Nếu DeepSeek đổi → user chuyển Gemini/Qwen/Kimi.

---

## 8. Business model evolution — 3 giai đoạn

### Giai đoạn 1 (hiện tại — 2026-09)

```
Free ($0)  →  Pro ($39 one-time)  →  Maintenance ($15/năm)
```

Phụ thuộc: web AI free (DeepSeek, ChatGPT free).

### Giai đoạn 2 (khi web AI limit lần đầu)

```
Free ($0)
  ↓
Pro ($39 one-time)
  ↓
Pro + Credits ($5-15/tháng, dùng vượt free tier)  ← MỚI
```

**Kích hoạt:** chỉ khi user vượt free tier của web AI.
Trước đó Free/Pro đủ dùng.

### Giai đoạn 3 (khi có đủ volume)

```
Free ($0)
  ↓
Pro ($39 one-time)
  ↓
Pro + Credits ($5-15/tháng)
  ↓
Pro + Multi-AI Credits ($20-30/tháng, dùng nhiều AI)  ← MỚI
  ↓
Enterprise ($999/năm)  ← MỚI
```

**Điểm đẹp:** transition không phá vỡ cam kết cũ.

- Pro $39 vẫn **lifetime**, dùng được mãi.
- Credits là **add-on optional**, không bắt buộc.
- User không bị ép mua — chỉ mua nếu thấy cần.

---

## 9. Positioning statement — 3 giai đoạn

### Giai đoạn 1 (bây giờ — dùng cho landing/Product Hunt/Reddit)

**Headline chính:**

> **Use DeepSeek like Cursor. Unlimited. $39 once.**

**Sub-hero:**

> Bridge any web AI to your terminal. Quality depends on which AI you pick —
> use Claude 3.7 for max, DeepSeek for unlimited. Not an IDE.
> Works alongside Cursor.

**Bullets:**

- No subscription · No request limit · 12 models · Self-host · Open source core

**Product Hunt tagline:**

> *Cursor runs out. DeepSeek doesn't.*

### Giai đoạn 2 (khi web AI limit lần đầu)

**Headline:**

> **Still unlimited. Now with Credits.**

**Body:**

> DeepSeek limits free? Sonsery Flow Credits keep you running.
> Pay-as-you-go. Switch AI anytime. No lock-in.

### Giai đoạn 3 (khi có đủ credits volume)

**Headline:**

> **All AI. One bridge. One bill.**

**Body:**

> Unified access to 12 AI models. Better than API keys. Cheaper than Cursor.

---

## 10. Cách nói chuyện với user Cursor

### 10.1 Nói gì

> **Đang dùng Cursor? Tốt. Giữ nó.**
>
> Sonsery Flow không thay thế Cursor. Nó bù 4-5 chỗ Cursor không làm được:
>
> - Hết quota giữa tháng → vẫn có AI agent.
> - Cần AI khác review code → multi-agent tự động.
> - Code không được rời máy → self-host.
> - Muốn DeepSeek/Kimi/Qwen → 12 adapter.
> - Muốn unlimited thật, không đốt token → DeepSeek web free.
>
> **$39 one-time. Dùng cùng Cursor.**

### 10.2 KHÔNG nói gì

- ❌ "Bỏ Cursor, dùng Sonsery Flow!" → flame war, refund.
- ❌ "Sonsery Flow thay thế Cursor." → tự sát vì thiếu autocomplete.
- ❌ "Chất lượng ngang Cursor." → hứa hão, user thất vọng khi model yếu.
- ❌ "Unlimited forever." → DeepSeek có thể đổi policy, mất uy tín.
- ❌ "Cursor limit vì họ tham." → sai, họ bị kẹt cost structure.

### 10.3 Nguyên tắc giao tiếp

1. **Trung thực về điểm yếu** — UX kém, chất lượng tuỳ model.
2. **Cụ thể về điểm mạnh** — kinh tế, unlimited, self-host.
3. **Không đe dọa** — Cursor là complement, không phải enemy.
4. **Không hứa hão** — "hiện tại" thay vì "mãi mãi".
5. **Cho user tự quyết** — nếu thấy Cursor đủ → không cần mua.

---

## 11. Những gì cần chuẩn bị TRƯỚC khi kịch bản B xảy ra

### 11.1 Kỹ thuật

- [ ] **Abstract AI access layer** — hiện tại extension gọi web AI qua DOM.
  Cần thêm abstraction cho phép inject API key/credit flow vào cùng interface.
- [ ] **Usage tracking** — đếm request/ngày per user, per adapter.
- [ ] **Fallback chain** — tự động chuyển web AI khi 1 cái hết.
- [ ] **Credits system (backend)** — Stripe + tracking + auto-recharge.

### 11.2 Business

- [ ] **Legal** — hợp đồng reseller với web AI (nếu có thể).
- [ ] **Pricing model** — quyết $X/tháng hoặc $Y/1000 requests.
- [ ] **Communication** — thông báo trước cho user rằng mô hình có thể thay đổi.

### 11.3 Marketing

- [ ] **Message hiện tại** — **không hứa "free mãi"**. Nói "hiện tại free".
- [ ] **Docs** — `free-edition.md` §9 thêm câu:
  *"Chúng tôi không kiểm soát policy của web AI. Nếu họ limit,
  chúng tôi sẽ có giải pháp — không bỏ rơi user."*
- [ ] **FAQ** — thêm câu hỏi: *"Nếu DeepSeek ngừng free thì sao?"*
  → trả lời bằng mô hình Credits.

---

## 12. Câu hỏi mở — cần đại ca quyết

1. **Target user chính là ai?**
   - (A) Người **không thể trả $20/tháng** (sinh viên, dev nước đang phát triển).
   - (B) Người **đã có Cursor nhưng muốn unlimited**.
   - (C) Cả hai.

2. **Có dám hứa "chất lượng ngang" không?**
   - Đề xuất: **KHÔNG**. Nói "tuỳ model".

3. **Khi web AI limit/đổi policy → plan B đã sẵn sàng chưa?**
   - Đề xuất: chuẩn bị abstraction layer + usage tracking **ngay từ bây giờ**,
     không đợi đến lúc cần.

4. **Positioning chính: "add-on cho Cursor" hay "alternative cho Cursor"?**
   - Đề xuất: **add-on** (giai đoạn 1-2), có thể reposition sang **alternative**
     ở giai đoạn 3 nếu đủ tính năng.

---

## 13. Link chéo

| Doc | Nội dung |
|---|---|
| `business-decisions.md` §4 | Slogan chính thức (sẽ sync theo doc này) |
| `pricing-strategy.md` §12 | Bảng so sánh đối thủ (cần update theo doc này) |
| `free-edition.md` §1, §3 | Triết lý Free + use case |
| `faq.md` §F1-F5 | Objection handling |
| `landing-page.md` §3.1, §3.5 | Hero copy + pricing card |

---

## 14. Changelog

- **2026-09-25 (v1.0):** Doc mới. Tổng hợp thảo luận chiến lược với đại ca.
  - Chốt positioning: **add-on cho Cursor, không phải alternative**.
  - Điểm thắng chính: **kinh tế** (unlimited via DeepSeek web), không phải tính năng.
  - Điểm chí mạng thật: **structural cost advantage** — Cursor buộc limit, mình không.
  - Plan B: **Credits model** — cộng sinh với web AI, không cạnh tranh.
  - 3 giai đoạn positioning (free unlimited → metered credits → unified bill).
  - Chuẩn bị trước: abstraction layer + usage tracking + credits backend.
  - Nguyên tắc giao tiếp: **trung thực, cụ thể, không đe dọa, không hứa hão**.
