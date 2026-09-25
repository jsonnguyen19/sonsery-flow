# Free Edition — Bản miễn phí vĩnh viễn

> Nguồn sự thật duy nhất cho bản Free của Sonsery Flow.
> Ngày tạo: 2026-09-25 · Phiên bản: v1.0 · Trạng thái: CHỐT
>
> **Nguyên tắc tối thượng:** Free là **sản phẩm thật**, không phải trial.
> Ai cài cũng chạy được luồng automation cốt lõi **mãi mãi**, không giới hạn ngày,
> không watermark, không tracking, không license key.

---

## 0. TL;DR

| | Free | Pro ($39 one-time) |
|---|---|---|
| **Giá** | $0 forever | $39 once |
| **License key** | Không cần | Bắt buộc (max 3 máy) |
| **Luồng automation** | ✅ Đầy đủ | ✅ Đầy đủ |
| **Tool cơ bản** | ✅ shell/read/replace/write | ✅ Như Free |
| **Bridge RPC** | ✅ 10 tool đọc | ✅ Như Free |
| **Adapters AI web** | 2 (ChatGPT, Claude) | 12 (tất cả) |
| **Tab UI** | Flow · Stats · Settings · History | + Project · Terminal · Chat · Skills |
| **Multi-agent Dev↔Reviewer** | ❌ | ✅ |
| **Diff preview** | ❌ | ✅ (Pro v1.x) |
| **Shell dry-run (safety)** | ❌ | ✅ |
| **@mention file** | ❌ | ✅ |
| **Custom Skills** | ❌ | ✅ |
| **Local LLM adapter (Ollama)** | ❌ | ✅ |
| **Email support** | Cộng đồng (Discord/GitHub Issues) | Priority + email 1 năm |

**Cam kết cốt lõi:** luồng automation chạy trọn vẹn ở Free, KHÔNG gate.
Ai thấy hợp → tự nguyện mua Pro vì UI/UX + safety + đa AI.

---

## 1. Triết lý — tại sao Free phải "ngon lành"

Học từ 3 ông lớn:

| Ông lớn | Mô hình | Bài học cho Sonsery Flow |
|---|---|---|
| **VSCode** | Core editor MIT, extension marketplace miễn phí | Free phải là **sản phẩm hoàn chỉnh**, không phải demo |
| **Obsidian** | App free, sync/publish trả tiền | Free **không giới hạn tính năng cốt lõi**; Pro = convenience |
| **Cursor** | Free tier có giới hạn, Pro $20/tháng | **KHÔNG copy mô hình này** — đây là đối thủ, không phải hình mẫu |

**Nguyên tắc rút ra cho Sonsery Flow:**

1. **Free = sản phẩm thật.** Ai cài xong phải nói "cái này miễn phí hả? ngon vậy".
2. **Free không gate luồng cốt lõi.** Automation chạy full, không giới hạn payload/tháng.
3. **Pro = convenience + safety + đa dạng AI**, KHÔNG phải "mở khoá".
4. **Không trial-ware.** Không có "hết 14 ngày mất tính năng". Free mãi mãi free.
5. **Open source core.** Free là MIT — fork được, audit được, không lock-in.

**Câu định vị (dùng cho README + landing):**

> *Free forever. No key. No trial. Pro = more AI + full UI + safety net.*

---

## 2. Free có gì — danh sách CHỐT CỨNG

### 2.1 Backend (Python, MIT)

| Thành phần | Mô tả |
|---|---|
| `watchctx.py` + `runctx/` | Clipboard watcher + HTTP bridge (127.0.0.1:8765) |
| `runctx_core.py` | Executor payload (facade) |
| Tool cơ bản | `shell`, `read`, `replace`, `write` — đầy đủ semantics |
| Bridge RPC | 10 tool đọc: `git`, `git_write` (stage/unstage/discard), `list`, `tree`, `search`, `grep`, `stat`, `read`, `roots`, `git_root` |
| Sub-run manager | Xem/kill sub-process từ CLI hoặc qua RPC thô |
| History backend | Ring buffer file JSON, cap configurable 20–1000 (default 100) |
| Analytics backend | Thu thập metadata (tool/success/duration/tokens/ai_role) — chưa có UI |
| Safety layer | Module `runctx/safety.py` tồn tại — nhưng **mode mặc định `off`** ở Free (Pro mới bật `block`) |

### 2.2 Extension (Chrome/Edge, Manifest V3)

| Thành phần | Mô tả |
|---|---|
| Automation toggle | Bật/tắt full automation |
| Payload watcher | Phát hiện payload trong message AI, auto-copy clipboard |
| Result watcher | Phát hiện result mới, inject ngược composer, auto-send |
| Adapter ChatGPT | Ổn định nhất, selector rõ |
| Adapter Claude | Contenteditable, click focus trước paste |
| Adapter fallback | Cho host lạ, dùng selector generic |
| Tab **Flow** | Toggle automation, pin tab, inject agentctx, role setup |
| Tab **Stats** | sessionTokens, inputTokens, outputTokens, opCount, avgTokens + reset |
| Tab **Settings** | showToasts, speedMode, shell, techStack, pm, maxResponseLength |
| Tab **History** | Danh sách payload/result, click xem detail, refresh, clear all |
| Toast system | In-tab toast cho payload sent, result received, lỗi |
| Role binding | Set tab làm Dev/Reviewer — **chỉ set được, không switch được ở Free** (switch dùng multi-agent → Pro) |

### 2.3 Prompt

| File | Dùng cho |
|---|---|
| `prompts/agentctx.txt` | Prompt nền — AI sinh payload đúng format |

**Không bao gồm:** `dev.txt`, `reviewer.txt`, `*-skill.txt` (thuộc Pro).

### 2.4 Cộng đồng

- GitHub repo public (MIT) — đọc/sửa/fork được.
- Discord channel chung.
- GitHub Issues cho bug/feature request.
- Không email support riêng.

---

## 3. Free làm được gì — use case cụ thể

Không liệt kê feature trần trụi. Đây là **câu chuyện user thật**:

### 3.1 "Sinh viên IT, không có tiền mua Cursor"

- Chat với ChatGPT web free để học code, muốn AI tự chạy lệnh trong terminal
  để test bài tập → Free đủ dùng.
- Dùng 1 adapter (ChatGPT), Flow + Stats, chạy được mọi payload shell/read/write.
- Khi nào cần Claude làm reviewer → nâng cấp Pro.

### 3.2 "Indie dev, muốn thử trước khi trả tiền"

- Cài Free, chạy 1 tuần, thấy workflow hợp.
- Muốn UI xem project + git panel + multi-agent → mua Pro.
- **Free không có dead-line** — thử bao lâu cũng được.

### 3.3 "Dev đang dùng Cursor, tò mò muốn so sánh"

- Cài Free, chạy thử 10 phút, thấy "ồ dùng được AI web free thay vì API key".
- So sánh với Cursor $20/tháng → quyết định chuyển hoặc không.
- Free đủ để ra quyết định, không cần Pro trial.

### 3.4 "Người dùng AI web, không biết code"

- **Không phải target.** Sonsery Flow là tool cho dev/technical user.
- Free vẫn cài được nhưng sẽ thấy khó dùng → thấy Pro còn khó hơn → bỏ.
- **Chấp nhận.** Không optimize cho non-dev.

---

## 4. Free KHÔNG có gì — và tại sao

| Tính năng | Gói | Lý do |
|---|---|---|
| Tab Project (git/tree/search/file viewer) | Pro | UI nặng, cần Bridge RPC đầu tư → xứng đáng trả tiền |
| Tab Terminal (log viewer) | Pro | Liên quan debug workflow chuyên sâu |
| Tab Chat (mirror DeepSeek DOM) | Pro | Convenience, không essential |
| Tab Skills (7 skill) | Pro | Skill = workflow đã refine → giá trị cao |
| Multi-agent Dev↔Reviewer | Pro | Tính năng killer, đúng chỗ trả tiền |
| Adapters 3–12 (Gemini, DeepSeek, Qwen, Kimi, Z.ai, Duck, Arena, HuggingFace, Ptero, AI Studio) | Pro | Maintain adapter rất tốn công (web AI đổi DOM liên tục) |
| Diff preview trước khi apply | Pro | Safety premium |
| Shell dry-run (chặn `rm -rf`) | Pro | Safety premium |
| @mention file trong chat input | Pro | Signature UX của coding agent |
| Custom Skills (user tự định nghĩa) | Pro | Power-user feature |
| Local LLM adapter (Ollama/LM Studio) | Pro | Setup phức tạp, cần support |
| Adapter Health Monitor | Pro | Tự phát hiện adapter vỡ — pro support feature |
| Payload Analytics UI (sub-tab By Tool / By AI / Timeline) | Pro | Power-user insight |
| Email + priority support | Pro | Dịch vụ |
| Prompt skills (`dev.txt`, `reviewer.txt`, ...) | Pro | Đã refine nhiều vòng |

> ⚠️ **Chốt quan trọng:** Shell dry-run **chuyển từ Free → Pro**.
> Lý do: đây là safety net premium, giữ Free tối giản để funnel rõ. Free user
> vẫn tự chịu trách nhiệm khi chạy lệnh AI sinh — họ đã đọc cảnh báo trong README.

---

## 5. Funnel Free → Pro — 7 trigger tự nhiên

Không push. Chỉ để user **tự thấy thiếu** khi workflow lớn dần:

| # | Khi user... | Họ nhận ra... | Gợi ý upgrade ở đâu |
|---|---|---|---|
| 1 | Mở tab thứ 3 (DeepSeek) | Chỉ ChatGPT + Claude chạy được | Adapter list trong tab Flow |
| 2 | Muốn AI tự xem git status | Phải gõ lệnh thủ công | Nút disabled "Open Project → Upgrade" |
| 3 | AI sửa file sai, mất code | Ước gì có diff preview | Toast gợi ý "Diff Preview có ở Pro" |
| 4 | AI sinh `rm -rf` | Ước gì có cảnh báo | Toast "Shell Dry-run có ở Pro" |
| 5 | Lặp lại prompt dài | Ước gì có Skill | Empty state tab Skills |
| 6 | Muốn 2 AI review lẫn nhau | Không làm được ở Free | Empty state multi-agent |
| 7 | Đọc log dài để debug | Ước gì có Terminal tab | Banner trong History tab |

**Nguyên tắc hiển thị upgrade:**
- **Không che giấu** — tab bị gate vẫn hiện trong UI, click vào → empty state rõ ràng.
- **Không dark pattern** — không đếm ngược, không "chỉ còn 3 slot", không giả urgent.
- **Không nag** — chỉ hiện 1 toast / session khi gặp feature gate lần đầu.
- **CTA rõ** — empty state có nút `Get Pro — $39` → Gumroad checkout.

---

## 6. Khi nào KHÔNG cần mua Pro

Đây là câu hỏi khó nhất. Trả lời thẳng:

- Bạn dùng **chỉ ChatGPT hoặc Claude** → Free đủ.
- Bạn **không dùng git panel** trong IDE (dùng terminal quen rồi) → Free đủ.
- Bạn **1 mình, 1 AI, 1 workflow đơn giản** → Free đủ.
- Bạn **không cần safety net** (đã quen AI, biết đọc payload) → Free đủ.

**Ngược lại, mua Pro khi:**
- Dùng **≥2 AI** thường xuyên.
- Muốn UI xem project ngay trong extension.
- Làm việc với **code production** cần safety.
- Dùng **multi-agent** cho review workflow.

> *Nếu bạn thấy Free đủ dùng — không cần mua, không sao cả.*
> *Đây là upgrade tự nguyện, không phải bắt buộc. Chúng tôi thà có 1000 user
> Free hạnh phúc còn hơn 100 user Pro bực mình vì bị ép.*

---

## 7. Free và Open Source — ranh giới

Chi tiết license: `faq.md` §E2. Tóm tắt:

| Phần | License | Fork được? |
|---|---|---|
| Backend `watchctx.py` + `runctx/` | MIT | ✅ |
| Extension core (Flow/Stats/Settings/History + automation flow) | MIT | ✅ |
| Extension Pro UI (Project/Terminal/Chat/Skills) | Proprietary | ❌ (nhưng viết UI riêng dựa trên core MIT thì OK) |
| Adapters ChatGPT + Claude | MIT | ✅ |
| Adapters 3–12 | Proprietary | ❌ |
| Prompt `agentctx.txt` | MIT | ✅ |
| Prompt skills | Proprietary | ❌ |

**Brand:** tên "Sonsery Flow" là trademark — fork được nhưng đổi tên.

---

## 8. Setup Free — 3 bước, 3 phút

```bash
# 1. Clone repo
git clone https://github.com/<org>/sonsery-flow.git
cd sonsery-flow

# 2. Setup (tự tạo venv + wrapper + alias)
python3 scripts/setup.py

# 3. Mở terminal mới + chạy
watchctx
```

Sau đó load extension `runctx-extension/` vào `chrome://extensions/` (Developer mode).

**Không cần:**
- Đăng ký tài khoản
- Nhập license key
- Kết nối mạng (ngoài ChatGPT/Claude)
- Cấu hình gì thêm

Chi tiết đầy đủ: `README.md` §Setup.

---

## 9. Câu hỏi thường gặp (dành riêng cho Free)

### Free có bị giới hạn số payload/tháng không?
**Không.** Không đếm, không quota, không rate limit. Chạy bao nhiêu cũng được.

### Free có thu thập dữ liệu của tôi không?
**Không.** Bridge chỉ bind `127.0.0.1`. Code không rời máy bạn. Analytics (nếu bật) chỉ lưu local `.state/analytics.json`.

### Sau này các ông có bỏ Free không?
**Không.** Free là MIT, ai cũng fork được. Kể cả chúng tôi abandon tool, Free vẫn sống trong cộng đồng. Xem `business-decisions.md` §3.

### Tôi có thể tự code thêm tính năng Pro cho Free không?
**Được.** Core MIT cho phép bạn fork và viết UI riêng. Nhưng đừng dùng tên "Sonsery Flow" cho bản fork. Xem §7.

### Free có update không?
**Có** — bug fix, adapter fix cho ChatGPT/Claude luôn miễn phí. Chỉ tính năng mới của Pro mới cần trả tiền.

### Tôi cài Free, sau muốn nâng Pro thì làm sao?
Mua key trên Gumroad → nhập vào Settings → mở khoá ngay, không cần cài lại.

### Free có phải trial không?
**Không.** Free là **edition**, không phải **trial**. Khác biệt:
- Trial: hết hạn → mất tính năng.
- Edition: vĩnh viễn có gì đó, không bao giờ mất.

### Nếu DeepSeek (hoặc web AI khác) ngừng free thì sao?

Chúng tôi **không kiểm soát policy của web AI**. DeepSeek, ChatGPT, Gemini có thể
đổi chính sách bất cứ lúc nào. Nếu điều đó xảy ra:

1. **Bạn không bị bỏ rơi.** Adapter khác vẫn chạy — Gemini, Qwen, Kimi, Claude,
   ChatGPT free tier vẫn còn. Đổi web AI 1 click.
2. **Sonsery Flow sẽ có Credits model** — bạn trả tiền dùng web AI vượt limit
   **qua chúng tôi**, không cần tự mua API key, không cần tự quản lý quota.
   - Ví dụ: DeepSeek free 100 requests/ngày. Vượt → bạn trả $X/tháng qua
     Sonsery Flow, chúng tôi lo phần backend. Không đăng ký API key.
   - Giá dự kiến **rẻ hơn 20-30%** so với tự mua API key trực tiếp.
3. **Bản Pro $39 của bạn vẫn dùng được** — Credits chỉ là **add-on optional**,
   không bắt buộc.

Chi tiết mô hình Credits: xem [`competitive-positioning.md`](competitive-positioning.md) §7.

### Nếu web AI chặn tool (anti-bot) thì sao?

Có thể xảy ra với bất kỳ web AI nào. Khi đó:
- Adapter đó tạm hỏng → bạn đổi sang web AI khác (12 adapter).
- Chúng tôi fix adapter trong bản update tiếp theo (miễn phí trong 1 năm đầu cho Pro).
- Nếu web AI chặn vĩnh viễn → adapter bị remove khỏi danh sách, bạn không mất gì.

### Unlimited có phải hứa vĩnh viễn không?

**Không.** Chúng tôi nói **"hiện tại unlimited"** — chính xác về mặt sự thật.
- **Bây giờ (2026-09):** DeepSeek web free, không đếm request → unlimited thật.
- **Tương lai:** nếu DeepSeek đổi policy → chúng tôi có plan B (Credits).
- **Cam kết:** không bao giờ **âm thầm** đổi model kinh doanh. Có thay đổi →
  thông báo trước 30 ngày, giải thích rõ.

> Xem thêm: [`competitive-positioning.md`](competitive-positioning.md) §7 (rủi ro web AI đổi policy).

---

## 10. Roadmap Free — cái gì sẽ thêm, cái gì không

### Sẽ thêm vào Free (đã cân nhắc)

| Tính năng | Lý do |
|---|---|
| Adapter DeepSeek | Phổ biến ở VN, thêm để Free mạnh hơn |
| Analytics UI đơn giản (chỉ total ops + success rate) | Hook nhẹ, không phải full By Tool/By AI |
| Basic safety warning (log warning, không block) | Cảnh báo user nhưng không gate |

### KHÔNG thêm vào Free (đã chốt)

| Tính năng | Lý do |
|---|---|
| Tab Project / Terminal / Chat / Skills | Đây là Pro value chính |
| Multi-agent | Killer feature của Pro |
| Diff preview / Shell dry-run | Safety premium |
| Custom Skills / Local LLM | Power-user feature |
| Adapters 3–12 | Maintain cost cao |
| Email support | Dịch vụ |

### Có thể thương lượng (future)

Nếu sau 1000 sales thấy Free quá yếu hoặc quá mạnh, có thể:
- Nâng 1 adapter mới vào Free (vd DeepSeek) để tăng funnel.
- Hoặc chuyển Shell dry-run về Free nếu thấy nó cần thiết cho an toàn cộng đồng.
- Quyết định dựa trên data, không dựa trên cảm tính.

---

## 11. Liên kết

| Doc | Nội dung |
|---|---|
| `pricing-strategy.md` | Chiến lược giá đầy đủ, bảng gói, so sánh đối thủ |
| `business-decisions.md` | Quyết định chiến lược chốt (giá, license, cam kết) |
| `faq.md` | FAQ chung cho cả Free + Pro |
| `features-todo.md` | Danh sách feature và gói tương ứng |
| `landing-page.md` | Spec landing page (có 2 card Free / Pro) |
| `README.md` | Setup Free — 3 bước |

---

## 12. Việc cần làm (sau khi doc này chốt)

- [ ] **Update `pricing-strategy.md` §5** — đồng bộ bảng Free vs Pro với doc này (5 tính năng mới: History, Chat, Shell dry-run, Custom Skills, Local LLM, Analytics).
- [ ] **Update `features-todo.md`** — đổi gói của Shell dry-run (Free → Pro), thêm gói cho Chat tab / History / Analytics.
- [ ] **Update `faq.md` §B2** — bổ sung 5 tính năng mới vào bảng Free thiếu gì.
- [ ] **Update `landing-page.md` §3.5** — bảng so sánh Free vs Pro trong modal phải khớp doc này.
- [ ] **Implement license gate** (P0 blocker doanh thu) — xem `pricing-strategy.md` §8.
- [ ] **Viết blog post** "Why our free tier is forever" — nội dung có thể rút từ §1 + §6.
- [ ] **Landing page hero copy** — dùng câu định vị ở §1.
- [ ] **README badge** — thêm badge "Free forever · MIT core" ở đầu README.

---

## 13. Changelog

- **2026-09-25 (v1.0):** Doc mới. Chốt ranh giới Free/Pro v1.0.
  - Chuyển `Shell dry-run` từ Free → Pro (safety premium).
  - Thêm 5 tính năng chưa phân gói vào Pro: Tab Chat, Payload Analytics UI, Custom Skills, Local LLM adapter, Adapter Health Monitor.
  - Thêm §5 Funnel 7 trigger.
  - Thêm §6 "Khi nào không cần mua Pro" — chống dark pattern.
  - Thêm §10 Roadmap Free.
