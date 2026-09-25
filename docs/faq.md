# FAQ — Câu hỏi thường gặp (góc nhìn khách hàng)

> Doc này tổng hợp câu hỏi từ góc nhìn khách hàng (đặt hàng vạn câu hỏi)
> + câu trả lời chính thức. Dùng cho:
> - Landing page (public FAQ).
> - Support template sau khi bán.
> - Nội bộ: định hướng viết docs/onboarding.
>
> Ngày tạo: 2026-09-20 · Phiên bản: v0.7.0

---

## A. Về sản phẩm

### A1. Sonsery Flow là gì?

Là cầu nối giữa AI Chat web (ChatGPT, Claude, Gemini, DeepSeek...) và terminal local. Bạn chat với AI như bình thường, AI sinh JSON payload, tool tự chạy lệnh trên máy bạn và trả kết quả lại cho AI — thành vòng lặp automation.

### A2. Tool này khác gì Cursor / Claude Code?

| Điểm khác | Cursor / Claude Code | Sonsery Flow |
|---|---|---|
| Cần API key? | Có | **Không** |
| Chi phí | $20/tháng | Free core / $39 one-time Pro |
| Dùng AI web free? | Không | **Có** |
| Multi-AI (ChatGPT + Claude + DS cùng lúc)? | Không | **Có** |
| Multi-agent Dev ↔ Reviewer? | Không | **Có** (Pro) |

**Tóm gọn:** Nếu bạn đã trả $20/tháng cho Cursor mà thấy ổn → không cần đổi. Nếu bạn muốn dùng AI web free mà vẫn có agent coding → Sonsery Flow là lựa chọn.

### A3. Sao tôi phải dùng cái này thay vì tự copy-paste thủ công?

Bạn copy payload → paste vào terminal → copy output → paste lại vào chat. Mỗi vòng 4 bước tay. Automation của Sonsery Flow làm hết 4 bước đó tự động, vòng lặp chạy liên tục. Tiết kiệm 80% thao tác.

### A4. Tôi dùng ChatGPT Plus / Claude Pro rồi, có cần tool này không?

Có. Plus/Pro chỉ là **bản AI mạnh hơn**, vẫn không chạy được lệnh trên máy bạn. Sonsery Flow bổ sung khả năng đó. Bạn trả $20/tháng cho AI + $39 one-time cho tool = tổng chi phí rẻ hơn Cursor nếu bạn dùng nhiều AI.

---

## B. Về giá & gói

### B1. Free có bị giới hạn thời gian không? Có phải trial không?

**Không.** Free là **open source, miễn phí vĩnh viễn**. Không trial, không watermark, không giới hạn ngày. Bạn chạy được luồng automation cốt lõi mãi mãi.

### B2. Free thiếu gì so với Pro?

- **Free:** luồng automation đầy đủ (shell/read/replace/write) + Bridge RPC 10 tool đọc + 2 adapter (ChatGPT, Claude) + prompt `agentctx` + **tab Flow, Stats, Settings, History**.
- **Pro ($39):** **tab Project, Terminal, Chat, Skills** + multi-agent Dev↔Reviewer + tất cả adapter (12, gồm cả Local LLM Ollama/LM Studio) + tất cả prompt skills + **diff preview** + **shell dry-run (safety net)** + **@mention file** + **Custom Skills** + **Payload Analytics UI** + **Adapter Health Monitor**.

> **Nguyên tắc:** Free là **edition**, không phải trial. Luồng cốt lõi chạy vĩnh viễn, không gate, không quota.

Chi tiết đầy đủ xem [`free-edition.md`](free-edition.md) — nguồn sự thật duy nhất cho bản Free. Bảng gói bán xem `pricing-strategy.md` §4–5.

### B3. Vì sao $39 one-time mà không phải subscription?

Vì tool self-host trên máy bạn — mình không có server cost. Subscription cho tool local là vô lý. $39 one-time = bạn mua, dùng mãi. Nếu muốn update sau năm đầu → mua Maintenance ($15/năm, optional).

### B4. Sau 1 năm, tool có bị khoá không?

**Không.** Bản Pro cũ vẫn chạy bình thường. Chỉ **không nhận update mới** (adapter fix khi web AI đổi DOM, tính năng mới). Muốn update → mua Maintenance $15/năm.

### B5. Có bản dùng thử Pro không?

Hiện chưa có trial tự động. Nhưng Free đủ mạnh để bạn thử toàn bộ luồng automation trước khi quyết định mua Pro. Nếu vẫn muốn trial Pro, liên hệ email support.

### B6. Refund policy?

Hoàn tiền 14 ngày nếu tool không chạy được trên máy bạn (do lỗi kỹ thuật phía tool). Không hoàn tiền nếu bạn đổi ý sau khi đã dùng.

---

## C. Về kỹ thuật

### C1. Yêu cầu hệ thống chi tiết?

| Thành phần | Yêu cầu |
|---|---|
| OS | Windows 10+, macOS 11+, Linux (Ubuntu 20.04+ / tương đương) |
| Python | 3.8 trở lên (khuyến nghị 3.11+) |
| Trình duyệt | Chrome 100+ hoặc Edge 100+ |
| RAM | 4GB (khuyến nghị 8GB) |
| Dung lượng | ~200MB cho Python env + extension |
| Mạng | Có (để mở AI web + check license Pro) |
| Quyền | Quyền cài extension + chạy Python script trong terminal |

Không cần GPU, không cần Docker, không cần admin/root (trừ khi cài Python).

### C1b. Có hỗ trợ Firefox / Safari không?

**Hiện tại: KHÔNG.** Extension chỉ có bản Chrome/Edge (Manifest V3).

- **Firefox:** kỹ thuật khả thi (MV3 tương thích), nhưng Safari/Firefox khác API `chrome.*` → cần port + test riêng. Roadmap tương lai nếu đủ nhu cầu.
- **Safari:** khó nhất (cần Apple Developer account, khác biệt lớn về extension API) → ưu tiên thấp.
- **Workaround:** dùng Chrome/Edge cho extension + Firefox/Safari cho việc khác. Hoặc chạy terminal bridge (Python) độc lập — vẫn hoạt động với bất kỳ trình duyệt nào bạn copy/paste payload thủ công.

### C1c. Có cần Docker không?

**Không.** Tool chạy trực tiếp trên máy bạn (Python + Chrome extension). Không cần Docker, không cần container, không cần WSL.

Nếu bạn muốn cô lập môi trường → tự bọc Python env bằng Docker/venv là tuỳ bạn, nhưng tool không yêu cầu.

### C1d. Tool có hỗ trợ tiếng Việt không?

**Có.** Tool không phụ thuộc ngôn ngữ:

- **Prompt AI:** bạn chat với AI bằng tiếng Việt bình thường — AI sinh payload đúng format. Prompt `agentctx` hiện tại là tiếng Việt, có thể dịch sang tiếng Anh nếu bạn muốn.
- **UI extension:** hiện tại **tiếng Anh** (label, button, toast). Roadmap tương lai: i18n với tiếng Việt + tiếng Anh.
- **Docs:** README + docs chính là tiếng Việt, có bản tiếng Anh cho open source community (roadmap).
- **Support:** email/Discord hỗ trợ cả tiếng Việt và tiếng Anh.

### C2. Có cần API key OpenAI / Anthropic không?

**Không.** Tool dùng AI web qua browser, không gọi API. Bạn đăng nhập ChatGPT/Claude như bình thường.

### C3. Tool có gửi code của tôi lên server nào không?

**Không.** Tool chạy hoàn toàn local. Bridge chỉ bind `127.0.0.1` (localhost). Code của bạn không rời khỏi máy.

### C4. Nếu DeepSeek (hoặc AI tôi dùng) limit / bị chặn thì sao?

Bạn đổi adapter sang AI khác trong extension. Tool hỗ trợ nhiều AI (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi). Nếu 1 AI limit → chuyển tab sang AI khác, tiếp tục workflow. Không mất context vì payload/result nằm ở clipboard.

### C5. Web AI đổi giao diện (DOM) thì tool có hỏng không?

Có thể hỏng adapter. Đây là lý do có Maintenance plan — mình fix adapter khi web AI đổi DOM. Trong 1 năm đầu tiên sau khi mua Pro, adapter fix miễn phí.

### C6. Tool có tự động sửa file của tôi không?

Có, nhưng có kiểm soát:
- Tool `replace` chỉ match **đúng 1 lần** — nếu match nhiều hoặc không match, tool báo lỗi thay vì sửa bừa.
- Tool `write` ghi đè file — cẩn thận.
- **Diff preview** (Pro, roadmap) sẽ cho bạn duyệt trước khi apply.

### C7. Tôi có thể tự thêm tool mới không?

**Core là open source (MIT)** → bạn có thể fork và thêm handler trong `runctx/handlers.py`. Custom tool UI (user tự định nghĩa qua giao diện) là roadmap tương lai.

Xem thêm E2 về license và quyền fork.

### C8. Multi-agent Dev/Reviewer hoạt động thế nào?

Bạn mở 2 tab AI (vd ChatGPT + Claude), set 1 tab là Dev, 1 tab là Reviewer. Dev code xong → gửi payload `switch` → tool tự chuyển tab sang Reviewer + inject message. Reviewer review → gửi ngược lại Dev. Loop tự động. Chi tiết xem `docs/features-multi-agent.md`.

### C9. Tôi dùng nhiều AI cùng lúc được không?

Được. Mở nhiều tab, mỗi tab 1 AI, tool detect payload từ tab đang active (pinned). Bạn có thể chuyển qua lại giữa các AI mà không mất workflow.

### C10. Tool có dùng được với AI local (Ollama, LM Studio) không?

Hiện chỉ hỗ trợ AI web. Local AI cần adapter riêng — roadmap tương lai nếu đủ nhu cầu.

---

## D. Về vận hành & support

### D1. Setup có khó không?

Có setup script 1 lệnh: `bash setup.sh` — tự tạo Python env, cài deps, tạo wrapper. Video hướng dẫn 3 phút có timestamp từng bước.

### D2. Tôi gặp lỗi thì hỏi ai?

- Free: cộng đồng (Discord/GitHub Issues).
- Pro: email support (trong 1 năm đầu) hoặc Discord priority channel.
- Maintenance: priority support.

### D3. Có Discord/Telegram không?

Có. Link trong landing page + README. Free user vào chung, Pro user có channel riêng.

### D4. Bao lâu có update mới?

Minor update (bug fix, adapter fix): 2–4 tuần/lần khi cần. Major update (tính năng lớn): 6–12 tháng.

### D5. Tôi mua Pro rồi, được dùng bao nhiêu máy?

License key cá nhân — dùng trên các máy của bạn (laptop + desktop OK). Không share cho người khác.

### D6. Nếu tôi mất license key?

Liên hệ email support kèm proof of purchase → cấp lại.

---

## E. Về open source

### E1. Cái gì open source, cái gì không?

- **Open source (MIT):** `watchctx.py`, `runctx/` (watcher, bridge, handlers), extension cơ bản (tab Flow/Stats/Settings + automation flow).
- **Đóng (Pro):** tab Project/Terminal/Skills, multi-agent Dev↔Reviewer, tất cả adapter ngoài ChatGPT/Claude, prompt skills, diff preview.
- Chi tiết ranh giới xem `pricing-strategy.md` §5.3.

### E2. Tôi có thể fork và bán lại không?

**License core: MIT** (đã chốt cho v1.0).

- **Được phép:** fork, sửa, dùng thương mại, nhúng vào sản phẩm khác, phân phối lại — miễn giữ copyright notice gốc.
- **Không được phép:** dùng tên "Sonsery Flow" cho bản fork của bạn (trademark), bán lại **extension Pro** (phần đóng) như sản phẩm của mình.
- **Phần Pro (extension UI đầy đủ):** proprietary, không open source. Bạn có thể viết UI riêng dựa trên core MIT — hoàn toàn hợp pháp.

**Vì sao MIT thay vì Apache 2.0?** MIT đơn giản hơn, phù hợp cho tool nhỏ; Apache 2.0 thêm patent grant nhưng không cần thiết ở scale này. Nếu cộng đồng yêu cầu, có thể chuyển sang Apache 2.0 ở v2.0 (tương thích ngược).

### E3. Tôi có thể contribute không?

Có. Pull request cho core (`watchctx.py` + `runctx/`) được welcome. Adapter mới cũng nhận nếu chất lượng tốt.

---

## F. Câu hỏi khó / phản đối (objection handling)

### F1. "Sao tôi không dùng thẳng API ChatGPT rồi tự build?"

Bạn có thể. Nhưng: (1) API tốn tiền theo token, (2) bạn phải tự viết bridge + UI + adapter cho từng AI, (3) phải tự maintain khi AI đổi. Sonsery Flow làm sẵn hết, $39 one-time rẻ hơn nhiều giờ code.

### F2. "Tool này có bị AI web phát hiện và ban không?"

Tool chạy như extension bình thường, không inject gì lạ vào trang AI. Rủi ro thấp, nhưng không bằng 0 — dùng có trách nhiệm.

### F3. "$39 có đắt không?"

**ROI cụ thể:**

- **So với Cursor:** $20/tháng × 12 = $240/năm. $39 one-time = **tiết kiệm $201 năm đầu**, $240/năm tiếp theo.
- **So với thời gian của bạn:** nếu bạn tính lương $15/giờ (mức junior VN), $39 ≈ **2.6 giờ làm việc**. Nếu tool tiết kiệm 10 phút/ngày → **hoà vốn sau 16 ngày**.
- **So với tự build:** bridge + adapter cho 2 AI + UI cơ bản ≈ 40–60 giờ code. Ở mức $15/giờ = $600–900. $39 = **1/15 chi phí**.
- **So với API:** dùng API ChatGPT 4o cho 1000 request/ngày ≈ $10–30/tháng. Free web AI = $0.

Nếu bạn thấy Free đủ dùng → không cần mua, không sao cả. Đây là upgrade tự nguyện, không phải bắt buộc.

### F4. "Nếu tool bị abandon thì sao?"

Core là open source → cộng đồng có thể fork và tiếp tục. Bạn không bị lock-in.

### F5. "Sao không làm SaaS cho dễ dùng?"

Vì self-host rẻ hơn cho user (không trả server cost hàng tháng) và an toàn hơn cho code (không rời máy). SaaS là roadmap xa nếu đủ nhu cầu.

---

## G. Câu hỏi sau khi mua (support scenario)

### G1. Tôi cài Pro rồi nhưng tab Project không hiện

Kiểm tra: (1) license key đã activate chưa, (2) extension đã reload chưa (`chrome://extensions/` → Reload), (3) bridge đang chạy chưa (`./run`). Nếu vẫn lỗi → gửi log Terminal tab cho support.

### G2. Adapter DeepSeek không detect payload

Có thể DeepSeek đổi DOM. Báo qua email/Discord kèm screenshot. Mình fix trong bản update kế tiếp (miễn phí trong 1 năm đầu).

### G3. Tôi muốn chuyển license sang máy mới

Deactivate máy cũ (trong Settings), activate máy mới. Nếu không deactivate được → liên hệ support.

### G4. Tôi muốn dùng Pro trên nhiều máy / cho team

**Cá nhân (mặc định):** 1 license Pro dùng được trên **tối đa 3 máy của bạn** (laptop + desktop + máy phụ). Deactivate máy cũ trước khi activate máy mới nếu vượt 3.

**Team (từ 3 người trở lên):** hiện **chưa có gói team chính thức**. Liên hệ email support kèm số lượng + nhu cầu → mình cấp license team với giá thương lượng (dự kiến $99/máy one-time cho team ≥3, hoặc license site $299). Sẽ có gói team chính thức trong roadmap.

**Miễn phí chuyển máy:** không giới hạn số lần deactivate/activate, miễn không share key cho người ngoài.

---

## H. Ghi chú nội bộ

- FAQ này sẽ được rút gọn thành 10–15 câu cho landing page.
- Các câu F1–F5 là **objection handling** — dùng trong sales copy + demo video.
- Câu hỏi mới phát sinh sau khi bán → append vào mục G.
- Link chéo: `free-edition.md` (nguồn sự thật cho Free) + `pricing-strategy.md` §5 cho ranh giới Free/Pro; `features-multi-agent.md` cho câu C8.
