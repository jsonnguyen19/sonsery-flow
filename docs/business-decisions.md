# Business Decisions — Quyết định chiến lược (chốt trước launch)

> Tổng hợp từ review chiến lược của Reviewer (2026-09-20). Đây là **nguồn sự thật duy nhất** cho các quyết định về giá, license, cam kết, slogan.
> Mọi doc khác (pricing-strategy, faq) phải khớp với doc này.

---

## 1. Giá (Pricing)

### 1.1 Quyết định

- **Giữ $39 one-time** cho Pro — không chia tier ở v1.0.
- **Không subscription** — giữ triết lý self-host.
- **Tăng giá sau 1000 sales** → Pro v1.x lên $59. Early adopters giữ $39 trọn đời.
- **Không có tier Pro+ / Team chính thức ở v1.0.** Team ≥3 người: liên hệ support, giá thương lượng ($99/máy hoặc site $299).

### 1.2 Lý lẽ

- $39 là **impulse-buy threshold** — dưới $50, dev cá nhân mua không cần suy nghĩ.
- Chia tier ở v1.0 = phân tán marketing + support phức tạp. Để v2.0 khi đã có data.
- Tăng giá sau 1000 sales = tạo urgency cho early adopters, tăng doanh thu mà không mất lòng user cũ.

### 1.3 Rủi ro

- **Maintenance cost thật** (fix adapter 2–4 tuần/lần) có thể vượt $39 nếu user dùng lâu. **Giảm thiểu:** bán Maintenance $15/năm optional sau năm đầu.
- **Nếu 3 năm sau vẫn phải fix miễn phí** cho Pro user $39 → lỗ. **Giảm thiểu:** Pro chỉ bao gồm minor updates 1 năm đầu; sau đó cần Maintenance.
- **User chờ giảm giá** thay vì mua ngay. **Giảm thiểu:** không bao giờ giảm giá Pro; chỉ thêm bonus (adapter mới, skill mới).

---

## 2. License Key

### 2.1 Quyết định

- **Free: KHÔNG cần license key.** Cài là chạy, không đăng ký, không tracking.
- **Pro: BẮT BUỘC có license key** để mở tab Project/Terminal/Skills.
- **Max 3 máy / license** (laptop + desktop + máy phụ).
- **Anti-crack:** dùng `instanceId` (UUID per máy) + check LemonSqueezy API định kỳ 7 ngày. Offline grace 14 ngày.
- **POC / công ty test 0 đồng:** cấp key `SF-POC-` (expire 30–90 ngày) qua email support. Vẫn cần key để track + upsell, nhưng không charge.

### 2.2 Lý lẽ

- Free không key = **giảm rào cản tối đa** → funnel lớn.
- Pro có key = **bảo vệ doanh thu** + track được ai dùng thật.
- POC key = **không mất cơ hội enterprise**, vẫn giữ được quan hệ.

### 2.3 Rủi ro

- **Key bị share lên GitHub / forum.** **Giảm thiểu:** instanceId lock 3 máy, revoke key khi phát hiện abuse.
- **Key bị crack (bypass check).** **Giảm thiểu:** không bao giờ gate core automation (nếu crack cũng chỉ mở UI, không phá hệ thống). Chấp nhận rủi ro — đây là self-host.
- **LemonSqueezy shutdown / tăng phí.** **Giảm thiểu:** abstract license layer (`services/license.js`) → đổi provider dễ dàng (Paddle, Gumroad, Stripe).
- **User mất mạng lâu >14 ngày** → mất Pro. **Giảm thiểu:** sau grace, vẫn giữ Pro + banner warning, không downgrade ngay.

---

## 3. Cam kết lâu dài

### 3.1 Quyết định

- **Cam kết 3 năm maintain** kể từ ngày launch v1.0 (2026-09-20 → 2029-09-20).
- **Nếu abandon tool:** release **toàn bộ source Pro** dưới MIT (hoặc license tương đương) + hướng dẫn community self-host.
- **Không cam kết pháp lý** (không CLA, không license agreement ràng buộc) — chỉ cam kết công khai trên README + landing page.
- **Kế hoạch B:** nếu đại ca bận, chuyển maintain cho community (open source Pro) hoặc bán tool cho buyer nghiêm túc.

### 3.2 Lý lẽ

- Cam kết pháp lý = rủi ro kiện tụng, không cần thiết cho indie tool.
- Release source khi abandon = **bảo hiểm cho user** → tăng trust, không làm mất doanh thu (vì đã abandon thì không còn bán).
- 3 năm là con số realistic cho indie tool, không phải bánh vẽ.

### 3.3 Rủi ro

- **Cam kết 3 năm nhưng burnout sau 1 năm.** **Giảm thiểu:** có kế hoạch B rõ ràng; community fork được core.
- **User hiểu nhầm 'abandon' = 'không update 1 tháng'.** **Giảm thiểu:** định nghĩa rõ trong FAQ: abandon = không có commit/update trong 6 tháng liên tục + không phản hồi support 30 ngày.

---

## 4. Slogan / Tagline

### 4.1 Bảng so sánh 10 slogan

| # | Slogan | Tone | Độ mạnh | Kênh phù hợp |
|---|---|---|---|---|
| 1 | **Your AI chats. Your terminal obeys.** | Technical, punchy | ⭐⭐⭐⭐⭐ | Product Hunt, Twitter |
| 2 | Cursor without API keys. | Benefit-driven | ⭐⭐⭐⭐⭐ | Landing page hero |
| 3 | Free AI web + local terminal = coding agent. | Formula | ⭐⭐⭐⭐ | README, docs |
| 4 | **Stop copy-pasting. Start automating.** | Emotional, action | ⭐⭐⭐⭐⭐ | Landing page sub-hero |
| 5 | The bridge between AI chat and your code. | Descriptive | ⭐⭐⭐ | SEO, meta description |
| 6 | Use ChatGPT like Cursor. Free. | Benefit + price | ⭐⭐⭐⭐ | Ads, Reddit title |
| 7 | Your AI. Your machine. Your rules. | Emotional, ownership | ⭐⭐⭐⭐ | Landing page, brand |
| 8 | No API. No subscription. No BS. | Humorous, blunt | ⭐⭐⭐⭐ | Reddit, HackerNews |
| 9 | Code at the speed of chat. | Poetic | ⭐⭐⭐ | Twitter bio |
| 10 | AI web in, commits out. | Technical, minimal | ⭐⭐⭐⭐ | GitHub description |

### 4.2 Quyết định (cập nhật 2026-09-25 theo `competitive-positioning.md`)

> ⚠️ **Đọc `competitive-positioning.md` trước khi dùng slogan.**
> Doc đó là nguồn sự thật cho positioning. Slogan dưới đây phải khớp.

- **Product Hunt tagline:** **`Cursor runs out. DeepSeek doesn't.`** (mới — capture điểm kinh tế chí mạng).
- **Landing page hero:** **`Use DeepSeek like Cursor. Unlimited. $39 once.`** (mới).
  - Variant B để A/B test: `Cursor without API keys.` (#2 cũ).
- **Landing page sub-hero:** `Bridge any web AI to your terminal. Quality depends on which AI you pick — use Claude 3.7 for max, DeepSeek for unlimited. Not an IDE. Works alongside Cursor.`
- **GitHub repo description:** #10 `AI web in, commits out.` (giữ nguyên — ngắn gọn, technical).
- **Twitter bio:** #7 `Your AI. Your machine. Your rules.` (giữ nguyên — brand ownership).

**Slogan phụ (dùng cho Reddit, Ads, blog):**
- #4 `Stop copy-pasting. Start automating.` (sub-hero cũ, giữ làm variant).
- #6 `Use ChatGPT like Cursor. Free.` (dùng cho Ads — cụ thể, benefit + price).
- #8 `No API. No subscription. No BS.` (Reddit/HN — blunt).

### 4.3 Rủi ro

- **Headline nhắc "Cursor" và "DeepSeek"** → có thể bị coi là copycat hoặc bám đuôi. **Giảm thiểu:** dùng ở landing (context rõ), không dùng trên Product Hunt.
- **Hứa "unlimited"** → rủi ro nếu DeepSeek đổi policy. **Giảm thiểu:** nói "hiện tại" thay vì "mãi mãi", plan B Credits (xem `competitive-positioning.md` §7).
- **#8 hơi aggressive** → có thể gây phản ứng từ fan Cursor. **Giảm thiểu:** chỉ dùng trên Reddit/HN, không dùng chính thức.
- **Không hứa "chất lượng ngang Cursor"** → vì phụ thuộc model user chọn. Xem `competitive-positioning.md` §4.

---

## 5. Câu hỏi hóc búa + hướng trả lời

| # | Câu hỏi | Hướng trả lời |
|---|---|---|
| Q1 | Nếu Anthropic/OpenAI ra feature tương tự miễn phí thì sao? | Pivot sang multi-AI (đã hỗ trợ 7+ AI). Nếu 1 AI tích hợp sẵn → user vẫn cần bridge cho AI khác. |
| Q2 | User mua $39 rồi đòi refund sau 2 năm? | Không refund sau 14 ngày (ghi rõ trong policy). Nếu lỗi kỹ thuật phía tool → xem xét từng case. |
| Q3 | LemonSqueezy tăng phí hoặc shutdown? | Abstract license layer → đổi provider trong 1 tuần. Đã có backup: Paddle + Gumroad. |
| Q4 | Thuế VAT / thu nhập cá nhân khi bán quốc tế? | Đăng ký hộ kinh doanh cá thể VN, dùng LemonSqueezy merchant-of-record (họ lo VAT). Tư vấn kế toán trước khi doanh thu >$10k/năm. |
| Q5 | User crack key hoặc share key? | Chấp nhận rủi ro (self-host). Bảo vệ bằng instanceId + revoke. Không đầu tư DRM nặng. |
| Q6 | Chrome policy thay đổi cấm extension inject? | Fallback sang manual mode (copy/paste). Core vẫn chạy qua CLI. |
| Q7 | Đối thủ undercut giá ($19, $9)? | Không đua giá. Nhấn mạnh open source core + self-host + multi-AI. |
| Q8 | User bị ban account AI web vì dùng tool? | Ghi rõ trong FAQ: tool không inject gì lạ, rủi ro thấp nhưng không bằng 0. User tự chịu trách nhiệm. |
| Q9 | Enterprise muốn on-prem / audit / SLA? | Chưa hỗ trợ v1.0. Roadmap v2.0: enterprise license $999/năm + SLA. Liên hệ support. |
| Q10 | Đại ca burnout, không maintain được? | Kế hoạch B: open source Pro + handoff community. Đã ghi trong §3. |

---

## 6. 10 quyết định cần chốt trước launch

| # | Quyết định | Trạng thái |
|---|---|---|
| 1 | Giá Pro = $39 one-time | ✅ Chốt |
| 2 | Free không cần license key | ✅ Chốt |
| 3 | Pro bắt buộc key, max 3 máy | ✅ Chốt |
| 4 | POC key `SF-POC-` cho công ty test 0 đồng | ✅ Chốt |
| 5 | Cam kết 3 năm maintain + release Pro source nếu abandon | ✅ Chốt |
| 6 | Không cam kết pháp lý, chỉ công khai | ✅ Chốt |
| 7 | Slogan Product Hunt = #1, landing = #2 | ✅ Chốt |
| 8 | Refund 14 ngày, không refund sau đó | ✅ Chốt |
| 9 | Anti-crack: instanceId + revoke, không DRM nặng | ✅ Chốt |
| 10 | Tax: LemonSqueezy merchant-of-record, tư vấn kế toán >$10k/năm | ✅ Chốt |

---

## 7. Việc cần làm tiếp

- [ ] Implement license layer (`services/license.js`) với abstraction cho phép đổi provider.
- [ ] Implement `SF-POC-` key flow (expire 30–90 ngày, không charge).
- [ ] Viết license agreement public (dù không ràng buộc pháp lý, vẫn cần cho minh bạch).
- [ ] Setup landing page với slogan #2 + sub-hero #4.
- [ ] Chuẩn bị Product Hunt launch với slogan #1.
- [ ] Đăng ký hộ kinh doanh cá thể + tư vấn kế toán.
- [ ] Viết bài blog 'Why we chose MIT for core' + 'Our 3-year commitment'.

---

## 8. Link chéo

- `free-edition.md` — nguồn sự thật duy nhất cho bản Free (ranh giới, funnel, roadmap).
- `pricing-strategy.md` §4 (bảng gói), §5 (ranh giới Free/Pro), §8 (license key), §13 (quyết định), §14 (slogan), §15 (cam kết).
- `faq.md` B1–B6 (giá), E2 (license), G4 (multi-machine).
- `features-todo.md` — trạng thái feature + gói tương ứng.
