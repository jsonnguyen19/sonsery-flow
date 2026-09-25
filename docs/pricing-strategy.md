# Sonsery Flow — Chiến lược bán hàng (Pricing Strategy)

> Ngày tạo: 2026-09-13 · Cập nhật: 2026-09-20 · Phiên bản sản phẩm: v0.7.0

---

## 1. Sản phẩm là gì (Positioning)

**Sonsery Flow = AI coding agent bridge.**

Biến ChatGPT / Claude / Gemini / DeepSeek / Qwen / Z.ai / Kimi (bản web FREE) thành một coding agent điều khiển terminal local qua JSON payload.

**Điểm bán độc nhất (USP):**

> "Dùng AI web miễn phí như Cursor / Claude Code — không cần API key."

**Khách hàng mục tiêu:**

- Dev cá nhân, indie hacker, sinh viên IT.
- Người không muốn trả $20/tháng cho Cursor / Claude Code.
- Người dùng nhiều AI cùng lúc (ChatGPT + Claude + Gemini + DeepSeek).

---

## 2. Triết lý: Free open source core + Pro $39 (one-time)

**Nguyên tắc gốc:**

> **Tính năng cốt lõi (automation flow) miễn phí mãi mãi, open source.**
> Ai dùng cũng chạy được, không gate, không trial, không giới hạn thời gian.
> Chỉ những tính năng nâng cao (UI/UX đầy đủ, tiện ích mở rộng) mới nằm trong gói Pro $39.

**Cụ thể:**

- **Free (open source):**
  - `watchctx.py` — CLI watcher + HTTP bridge.
  - `runctx_core.py` — payload executor (4 tool: shell/read/replace/write).
  - Extension cơ bản — bật automation, detect payload, inject result, auto-send.
  - **Luồng automation bình thường chạy trọn vẹn**: copy payload → chạy → result quay lại AI → loop.
  - 2 adapter phổ biến (ChatGPT, Claude).
  - Prompt `agentctx` cơ bản.
  - **Tab Flow / Stats / Settings** (xem §5.3).
- **Pro ($39 one-time):**
  - **Các tab UI đầy đủ**: Project, Terminal, Skills (Flow/Stats/Settings vẫn FREE).
  - TẤT CẢ adapter (Gemini, DeepSeek, Qwen, Z.ai, Kimi, ...).
  - Multi-agent (Dev ↔ Reviewer) — không nằm trong scope free.
  - TẤT CẢ prompt skills (Dev / Reviewer / Payload / Test / Refactor / Debug / Project Check).
  - Diff preview trước khi apply (Roadmap — dự kiến Pro v1.x).
  - UI/UX mượt mà hơn — design tokens đầy đủ, animation, keyboard shortcut.
  - Minor updates + adapter fix **trong 1 năm đầu**.
  - Email support.

**Điểm mấu chốt về tâm lý khách:**

> Người dùng phải **chạy được tính năng cốt lõi ngay từ bản free**, không bị chặn.
> Ai thấy hợp → tự nguyện mua Pro để có UI/UX đầy đủ + tiện ích nâng cao.
> Đây là mô hình "love-driven upgrade", không phải "trial-ware".

---

## 3. Vì sao one-time thay vì subscription

Sản phẩm là **self-host** — user tự cài trên máy họ, **không có server cost** cho mình.

- Không có lý do kỹ thuật nào để charge hàng tháng.
- Dev self-host ghét subscription cho tool local.
- $39 one-time = quyết định mua nhanh.
- **Nguồn doanh thu định kỳ optional** (không bắt buộc):
  - **Maintenance plan** ($15/năm) → gia hạn minor updates + adapter mới sau năm đầu.
  - **Major upgrade** ($29) → khi ra v2.0 (vd có diff preview mạnh, cloud sync).

**Bản cũ KHÔNG bao giờ bị brick** — hết hạn maintenance vẫn dùng bình thường.

---

## 4. Bảng gói bán (Pricing Tiers)

| Gói | Giá | Nội dung |
|---|---|---|
| **Free / Open Source** | $0 | - `watchctx.py` + `runctx_core.py` (mã nguồn mở)<br>- Extension cơ bản: automation toggle, payload detect, result inject, auto-send<br>- **Tab Flow / Stats / Settings**<br>- 2 adapter: ChatGPT, Claude<br>- Prompt `agentctx` cơ bản<br>- Không có tab Project/Terminal/Skills, không multi-agent<br>- Không hỗ trợ chính thức (cộng đồng tự giúp) |
| **Pro** (bán chạy) | **$39** (1 lần) | - Full extension UI: **Project / Terminal / Skills** (Flow/Stats/Settings vẫn FREE)<br>- TẤT CẢ adapter (GPT/Claude/Gemini/DS/Qwen/Z.ai/Kimi)<br>- Multi-agent (Dev ↔ Reviewer) + switch tab tự động<br>- TẤT CẢ prompt skills<br>- Diff preview trước khi apply (Roadmap — dự kiến Pro v1.x)<br>- Minor updates + adapter fix **trong 1 năm**<br>- Email support |
| **Maintenance** (optional) | **$15 / năm** | - Gia hạn minor updates + adapter mới sau năm đầu<br>- Priority support<br>- Bản Pro cũ vẫn chạy nếu không gia hạn |
| **Major Upgrade** (optional) | **$29** | - Lên major version mới (vd v2.0)<br>- Không bắt buộc — bản cũ vẫn dùng được |

**Ghi chú quan trọng:**

- **Free không phải trial**: không có giới hạn ngày, không có watermark.
- Free vẫn chạy được luồng automation chuẩn; chỉ **thiếu các tab UI & tính năng nâng cao**.
- Minor updates (bug fix, adapter fix khi web AI đổi DOM) = miễn phí **trong 1 năm đầu** cho Pro.
- Sau 1 năm: minor updates cần Maintenance plan, major cần Major Upgrade.
- **Không có subscription bắt buộc** — mọi thứ đều optional.

---

## 5. Ranh giới Free vs Pro — chi tiết

### 5.1 Thuộc FREE (open source)

> Nguồn sự thật duy nhất cho bản Free: [`free-edition.md`](free-edition.md).
> Mọi thay đổi ranh giới phải cập nhật ở đó trước, rồi sync về đây.

| Thành phần | Ghi chú |
|---|---|
| `watchctx.py`, `runctx/` (watcher, bridge, handlers) | Mã nguồn mở, ai cũng đọc/sửa được |
| `runctx_core.py` + `runctx/dispatcher.py` + 4 tool cơ bản | shell / read / replace / write |
| Extension: automation toggle, payload watcher, result watcher | Luồng automation cốt lõi |
| Bridge RPC (10 tool đọc) | git, git_write, list, tree, search, grep, stat, read, roots, git_root |
| Adapter: ChatGPT, Claude | 2 site phổ biến nhất |
| Prompt: `agentctx.txt` | Prompt nền tảng để AI sinh payload |
| Tab Flow / Stats / Settings / **History** | Bật/tắt automation, pin tab, inject context, xem token, cấu hình, xem lịch sử payload/result |
| Sub-run manager (CLI) | Xem/kill sub-process từ CLI (UI Terminal là Pro) |
| Analytics backend | Thu thập metadata local (UI đầy đủ là Pro) |

### 5.2 Thuộc PRO ($39)

| Thành phần | Ghi chú |
|---|---|
| Tab **Project** | Git panel, file tree, search, viewer |
| Tab **Terminal** | Log viewer, semantic line, liveness indicator, sub-run panel |
| Tab **Chat** | Mirror DOM chat DeepSeek (view-only) |
| Tab **Skills** | 7 skill: Dev / Reviewer / Payload / Test / Refactor / Debug / Project Check |
| **Multi-agent** (Dev ↔ Reviewer) | Switch tab tự động, role binding |
| Adapter còn lại | Gemini, DeepSeek, Qwen, Z.ai, Kimi, Duck.ai, Arena.ai, HuggingFace, Ptero, AI Studio, **Local LLM (Ollama/LM Studio)** |
| Prompt skills | `dev.txt`, `reviewer.txt`, `*-skill.txt` |
| **Diff preview** trước khi apply | Roadmap — dự kiến có trong Pro v1.x |
| **Shell dry-run** (safety net) | Chặn command nguy hiểm + confirm modal |
| **@mention** file trong chat input | Signature UX của coding agent |
| **Custom Skills** (user tự định nghĩa) | Power-user feature |
| **Payload Analytics UI** | Sub-tab By Tool / By AI / Timeline / Failure breakdown |
| **Adapter Health Monitor** | Tự phát hiện adapter vỡ khi web AI đổi DOM |

### 5.3 Quyết định đã chốt (v1.0)

Để tránh mơ hồ ranh giới Free/Pro, chốt cứng như sau:

- **Tab Stats**: **FREE** (giữ làm hook — user thấy token tiết kiệm được → muốn mua Pro để xem UI đầy đủ hơn ở tab khác).
- **Tab Settings**: **FREE toàn bộ** (đơn giản, không phải selling point; gate Settings chỉ gây khó chịu).
- **Tab Flow**: **FREE** (bao gồm automation toggle, pin tab, inject context).
- **Tab Project / Terminal / Skills**: **PRO** (đây là UI đầy đủ, là lý do chính để mua).
- **Bridge RPC**: server (`runctx/bridge.py`) **open source** trong core. UI consume RPC (tab Project) nằm trong **PRO**. Free user có thể tự gọi RPC qua CLI/script nếu muốn.
- **Multi-agent (Dev↔Reviewer)**: **PRO** — không nằm trong scope free.
- **Diff preview**: **PRO** — dự kiến ra mắt Pro v1.x.

Danh sách này là nguồn sự thật duy nhất cho ranh giới Free/Pro; mọi doc khác phải khớp.

---

## 6. Vì sao chọn mô hình này

1. **Khớp bản chất self-host:** user tự chạy, không phải SaaS → không có cơ sở charge tháng.
2. **Open source lấy trust + GitHub stars** → marketing miễn phí.
3. **Free core chạy tốt** → user dùng thấy hợp → sẵn sàng trả $39 cho UI/UX đầy đủ.
4. **Không gate cốt lõi** → tránh cảm giác "trial-ware", tăng word-of-mouth.
5. **Maintenance cost thật = update adapter** → chính đáng để bán Maintenance plan hoặc Major Upgrade.
6. **Pro = UX + tiện ích**, không phải "mở khoá tính năng cốt lõi" → khách mua vì thích, không vì bị ép.

---

## 7. Kênh bán (Sales Channels)

| Kênh | Mục đích |
|---|---|
| GitHub (repo public) | Open source core, lấy stars, funnel về Pro |
| Gumroad | Bán Pro $39 (đơn giản, hỗ trợ license key) |
| LemonSqueezy | Bán Maintenance / Major Upgrade (license API) |
| GitHub Sponsors | Open-core funding |
| Product Hunt | Launch viral (miễn phí) |
| Reddit | r/ChatGPT, r/ClaudeAI, r/LocalLLaMA, r/SideProject |
| Twitter/X | Build in public, demo video |
| YouTube | Tutorial "dùng AI web như Cursor" |

---

## 8. License Key Implementation (chi tiết kỹ thuật)

**Nguồn license:** LemonSqueezy License API (`https://api.lemonsqueezy.com/v1/licenses/`).

**Key format** (4 loại, phân biệt bằng prefix):

| Prefix | Loại | Expire | Renew |
|---|---|---|---|
| `SF-PR-` | Pro (perpetual) | Không | Không cần |
| `SF-MT-` | Maintenance | Có (1 năm) | Cần gia hạn để nhận update |
| `SF-UP-` | Major Upgrade | Không (perpetual cho major đó) | Không |
| `SF-POC-` | POC / công ty test | Có (30–90 ngày) | Không charge |

**Flow check license** (trong `background.js`):

1. **Khi extension khởi động** (`chrome.runtime.onStartup` + `onInstalled`):
   - Đọc `storage.license = { key, status, lastCheck, expiresAt, plan }`.
   - Nếu chưa có key → set `status: "free"`.
   - Nếu có key → gọi `POST /v1/licenses/activate` (lần đầu) hoặc `POST /v1/licenses/validate` (các lần sau).
2. **Định kỳ 7 ngày:** alarm `license-check` re-validate.
   - `status: "active"` → giữ Pro.
   - `status: "expired"` (Maintenance hết hạn) → **vẫn cho dùng Pro cũ**, chỉ disable auto-update + hiện banner "Renew Maintenance".
   - `status: "invalid"` (key sai/bị revoke) → downgrade về Free, ẩn tab Pro.
3. **Offline grace period 14 ngày:**
   - Nếu không gọi được API (mất mạng), dùng `lastCheck` + 14 ngày.
   - Trong grace → vẫn Pro.
   - Hết grace → giữ Pro nhưng hiện banner "Cannot verify license, please connect to internet". **KHÔNG downgrade ngay** (tránh phạt user mất mạng).
4. **Gate UI:**
   - `checkLicense()` trả `plan: "free" | "pro" | "maintenance" | "upgrade" | "poc"`.
   - Tab Project/Terminal/Skills render màn "Upgrade to Pro" khi `plan === "free"`.
   - **KHÔNG gate tab Flow, Stats, Settings** (xem §5.3).
   - **KHÔNG gate luồng automation cốt lõi** — dù license invalid, automation vẫn chạy.

**Storage shape:**

```json
{
  "license": {
    "key": "SF-PR-xxxx-xxxx",
    "plan": "pro",
    "status": "active",
    "lastCheck": <unix_ms_now>,
    "expiresAt": null,
    "instanceId": "abc-123"
  }
}
```

**Deactivate:** gọi `POST /v1/licenses/deactivate` → clear `storage.license` → về Free.

**Bảo mật:**
- Không nhúng secret vào extension (public repo).
- Chỉ dùng public endpoint `activate`/`validate`/`deactivate` của LemonSqueezy.
- Verify response signature nếu LemonSqueezy hỗ trợ.
- Abstract license layer (`services/license.js`) → đổi provider (Paddle, Gumroad, Stripe) trong 1 tuần nếu cần.

---

## 9. Lộ trình triển khai (Roadmap)

**Phase 1 (Tuần 1–2):**

- Tách rõ ranh giới Free vs Pro trong code (feature flag).
- Viết landing page (Gumroad) + trang so sánh Free vs Pro.
- Setup license key API.
- Viết setup script 1 lệnh + video hướng dẫn 3 phút.
- Launch Product Hunt.

**Phase 2 (Tuần 3–4):**

- Mở GitHub repo public (open source core `watchctx.py` + extension cơ bản).
- Viết demo video.
- Post Reddit + Twitter.

**Phase 3 (Tháng 2):**

- Thêm adapter Cursor / Windsurf (Pro).
- Bắt đầu bán Maintenance plan cho khách đã mua Pro.
- Viết FAQ công khai (xem `docs/faq.md`).

**Phase 4 (Tháng 3+):**

- Affiliate program (30% commission).
- Chuẩn bị major version kế tiếp (diff preview, cloud sync).

---

## 10. KPI mục tiêu (3 tháng đầu)

- 1,000 GitHub stars (vì core miễn phí, dễ viral hơn)
- 150 Pro sales ($5,850)
- 30 Maintenance renewals ($450/năm)

**→ Tháng 3:** ~$6,300 one-time, tỷ lệ renew maintenance ~20%.

---

## 11. Giảm rào cản setup (quan trọng)

Vì là self-host, mỗi bước cài đặt là 1 chỗ để user bỏ cuộc.

- **Setup script 1 lệnh** (`bash setup.sh`) làm hết: Python env, bridge, extension load.
- **Video hướng dẫn 3 phút**, có timestamp từng bước.
- **Troubleshooting guide** cho lỗi thường gặp (bridge không chạy, extension không load...).
- **Kênh support** (Discord/Telegram) cho người mua Pro.
- **Free tier cũng phải setup dễ** — vì free là cửa vào.

---

## 12. Đối thủ & so sánh nhanh

| Tiêu chí | Sonsery Flow Free | Sonsery Flow Pro | Cursor | Claude Code |
|---|---|---|---|---|
| Giá | $0 | $39 one-time | $20/tháng | $20/tháng |
| **Self-host (code không rời máy)** | **Có** | **Có** | Không (cloud) | Không (cloud) |
| Cần API key | Không | Không | Có | Có |
| Dùng AI web free | Có | Có | Không | Không |
| Multi-AI | Có (2 adapter) | Có (7+ adapter) | Không | Không |
| Multi-agent Dev/Reviewer | Không | Có | Không | Không |
| UI đầy đủ (git tree, log, search) | Không | Có | Có | Một phần |
| Open source core | Có | Có | Không | Không |
| Lock-in | Không (fork được) | Không (fork được) | Cao | Cao |

---

## 13. Quyết định chiến lược (chốt từ review 2026-09-20)

> Chi tiết xem `docs/business-decisions.md`. Tóm tắt tại đây để pricing-strategy self-contained.

- **Giá:** giữ $39 one-time, không chia tier v1.0. Tăng lên $59 sau 1000 sales (early adopters giữ $39 trọn đời).
- **License:** Free KHÔNG cần key. Pro BẮT BUỘC key, max 3 máy. POC key `SF-POC-` (expire 30–90 ngày) cho công ty test 0 đồng.
- **Anti-crack:** instanceId + check LemonSqueezy 7 ngày, không DRM nặng. Chấp nhận rủi ro self-host.
- **Refund:** 14 ngày nếu lỗi kỹ thuật phía tool. Không refund sau 14 ngày.
- **Tax:** LemonSqueezy merchant-of-record (họ lo VAT quốc tế). Tư vấn kế toán khi doanh thu >$10k/năm.
- **Provider lock-in:** abstract license layer → đổi provider (Paddle, Gumroad, Stripe) trong 1 tuần.

---

## 14. Cam kết lâu dài

- **3 năm maintain** kể từ 2026-09-20 (→ 2029-09-20).
- **Nếu abandon tool:** release toàn bộ source Pro dưới MIT + hướng dẫn community self-host.
- **Định nghĩa abandon:** không commit/update trong 6 tháng liên tục + không phản hồi support 30 ngày.
- **Không cam kết pháp lý** — chỉ công khai trên README + landing page. User được bảo hiểm bằng open source core + kế hoạch release Pro source.
- **Kế hoạch B:** chuyển maintain cho community hoặc bán tool cho buyer nghiêm túc.

---

## 15. Slogan chính thức

| Kênh | Slogan |
|---|---|
| Product Hunt | **Your AI chats. Your terminal obeys.** |
| Landing page hero | **Cursor without API keys.** |
| Landing page sub-hero | **Stop copy-pasting. Start automating.** |
| GitHub repo description | **AI web in, commits out.** |
| Twitter bio | **Your AI. Your machine. Your rules.** |

---

## Kết luận

> **Free open source core** = automation flow chạy trọn vẹn, 2 adapter, prompt cơ bản, không cần key.
> **Pro ($39) one-time** = full UI (Project/Terminal/Skills) + multi-agent + tất cả adapter + skills, cần license key (max 3 máy).
> **Maintenance ($15/năm)** + **Major Upgrade ($29)** = doanh thu định kỳ optional.
> **Cam kết:** 3 năm maintain, release source Pro nếu abandon.
> **Triết lý:** ai dùng cũng chạy được tính năng cốt lõi; ai thấy hợp → tự nguyện mua Pro vì UI/UX đầy đủ.
