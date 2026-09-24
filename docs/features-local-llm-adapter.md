# Local LLM Adapter — Ollama / LM Studio

> Cho phép dùng AI local (Ollama, LM Studio, llama.cpp) làm fallback khi web AI hết quota. Ngày tạo: 2026-09-24 · Trạng thái: DESIGN (chưa chốt hướng)

---

## 1. Bối cảnh

Extension hiện chỉ hoạt động bằng cách inject/paste vào **DOM của web AI** (ChatGPT, Claude, DeepSeek, ...). Mỗi adapter đảm nhận:

- `getChatInput()` → tìm composer.
- `getSendButton()` → click send.
- `pasteTextToChat()` → inject text.
- Detect response, detect payload trong code block.

AI local (Ollama, LM Studio) chạy dạng **server HTTP local** (`http://localhost:11434` / `http://localhost:1234`), không có DOM web để adapter bám vào → cần hướng tiếp cận khác.

---

## 2. Mục tiêu

1. User chat được với model local trong cùng workflow automation (payload → clipboard → terminal → result → inject).
2. Dùng làm **fallback** khi web AI limit / lỗi / mất mạng.
3. Không phá kiến trúc adapter hiện tại.
4. **Không yêu cầu Chrome luôn** — nhưng nếu dùng Chrome thì phải hoạt động như ChatGPT trong workflow.

---

## 3. Ba hướng tiếp cận

### Hướng A — Extension render trang chat local

**Ý tưởng:** Extension có 1 page `chrome-extension://<id>/ollama.html` — giao diện chat đơn giản (input + history + send). Adapter `ollama` match URL này, hoạt động y hệt adapter web AI.

```
┌────────────────────────────────┐
│ Ollama Chat                     │
│ ┌────────────────────────────┐ │
│ │ You: refactor auth.js      │ │
│ │ AI: {tool: shell, ...}     │ │  ← code block chứa payload
│ │                            │ │
│ └────────────────────────────┘ │
│ [ input box          ] [Send]  │
└────────────────────────────────┘
```

**Backend:** `ollama.html` gọi `fetch('http://localhost:11434/api/chat')` → stream response → render.

**Ưu:**
- Tận dụng 100% pipeline: adapter `ollama` chỉ cần `getChatInput`, `getSendButton`, `matches`.
- PayloadDetector + ResultWatcher hoạt động y hệt.
- Multi-agent, switch tab, diff preview — tất cả free.
- Không cần thêm RPC trong `runctx/bridge.py`.

**Nhược:**
- Phải viết UI chat (~200 dòng HTML/JS/CSS).
- Phải thêm host permission `chrome-extension://*/*` cho chính extension (thực ra đã có sẵn).
- Stream response → phải tự viết renderer markdown (không cần full, chỉ cần `<pre><code>` cho payload).

**Công sức:** ~2-3 ngày cho MVP, ~1 tuần cho polish.

### Hướng B — Gọi API từ background, render trong side panel

**Ý tưởng:** Không cần tab chat. Side panel có tab mới `Local` — chat ngay trong side panel, gọi `fetch` từ background.

**Ưu:**
- Không cần tab riêng.
- Gọn hơn về UI (chỉ 1 panel).

**Nhược:**
- Lệch kiến trúc — mọi adapter khác dựa trên DOM web, giờ phải làm nhánh đặc biệt.
- PayloadDetector/ResultWatcher phải sửa để nhận payload từ nguồn không phải DOM.
- Streaming UI phải tự viết trong side panel (khó hơn tab riêng vì side panel chật ~360px).
- Multi-agent switch không dùng được (không có tab để switch).

**Công sức:** ~3-5 ngày, rủi ro cao hơn.

### Hướng C — Không tích hợp, chỉ document cho user dùng thủ công

**Ý tưởng:** User mở LM Studio (có chat UI sẵn), copy payload thủ công → paste vào terminal.

**Ưu:** 0 công sức.
**Nhược:** Mất toàn bộ giá trị automation. Không phải feature, chỉ là workaround.

---

## 4. So sánh & đề xuất

| Tiêu chí | Hướng A | Hướng B | Hướng C |
|---|---|---|---|
| Tận dụng pipeline hiện có | ★★★★★ | ★★ | — |
| Công sức | 2–3 ngày | 3–5 ngày | 0 |
| Rủi ro kỹ thuật | Thấp | Trung | — |
| Multi-agent support | Có | Không | — |
| Switch tab | Có | Không | — |
| UI chat cần viết | Có (đơn giản) | Có (phức tạp) | Không |
| Tương lai mở rộng (llama.cpp, vLLM) | Dễ | Khó | — |

**Đề xuất:** Hướng A. Lý do:
- Tái dùng tối đa hạ tầng đã có (adapter, detector, watcher, switch, diff-preview).
- Rủi ro thấp, công sức vừa.
- Mở rộng dễ: muốn support llama.cpp/vLLM chỉ cần đổi endpoint trong `ollama.html`.
- Trang chat có thể share CSS với side panel (design tokens), đồng bộ vibe.

---

## 5. Chi tiết Hướng A

### 5.1 Trang `ollama.html`

- Layout: header (model selector + settings) + message list + input box.
- Model selector: fetch `GET /api/tags` từ Ollama → dropdown.
- Settings: `baseUrl` (default `http://localhost:11434`), `model`, `systemPrompt`.
- Messages: render markdown cơ bản (heading, list, code, bold/italic). Payload JSON bọc trong `<pre><code>` y hệt ChatGPT.
- Input: `<textarea>` + nút Send.
- Stream: `POST /api/chat` với `stream: true` → đọc chunk → append.

### 5.2 Adapter `ollama.js`

```js
{
  matches() {
    return location.protocol === "chrome-extension:" && location.pathname.endsWith("ollama.html");
  },
  getChatInput() { return document.querySelector("#ollamaInput"); },
  getSendButton() { return document.querySelector("#ollamaSend"); },
  getBusyReason() { return document.querySelector("#ollamaSend")?.disabled ? "busy" : null; },
  collapseSidebar() { return false; },
}
```

### 5.3 Manifest

- `content_scripts.matches`: thêm `chrome-extension://<id>/ollama.html` (dùng `web_accessible_resources` pattern hoặc `content_scripts.matches` với scheme `chrome-extension`).
  - **Lưu ý:** Chrome MV3 **không cho phép** `content_scripts.matches` với scheme `chrome-extension` trực tiếp. Phải dùng `chrome.scripting.executeScript` khi page load, HOẶC load script trực tiếp trong `ollama.html` qua `<script src="content-scripts-bundle.js">`.
  - **Giải pháp thực tế:** `ollama.html` tự load 1 bundle `local-chat.js` — bundle này import các module cần thiết từ `services/` qua ES modules hoặc copy-paste script tag cho từng file.
  - Đây là **điểm khó nhất** của Hướng A — cần cẩn thận khi wire script.
- `host_permissions`: thêm `http://localhost:11434/*` + `http://localhost:1234/*` cho fetch.

### 5.4 Model compatibility

Ollama models yếu hơn web AI — format payload JSON có thể sai:

- Dùng prompt `agentctx.txt` chặt hơn (few-shot example trong prompt).
- Có thể cần fine-tune prompt riêng cho model local.
- Khuyến nghị: user dùng model ≥7B cho payload JSON (Qwen2.5-coder-7b, DeepSeek-coder-v2-lite, CodeLlama-13b).

---

## 6. Bất biến

- `ollama.html` là trang extension, không phải trang bên thứ ba — không có CSP bên ngoài.
- Fetch chỉ tới `http://localhost:*` hoặc `http://127.0.0.1:*`.
- Không gửi code user lên server ngoài (khác Ollama local).
- Adapter `ollama` là optional — nếu không cài Ollama, extension vẫn chạy bình thường.

---

## 7. File sẽ chạm (Hướng A)

| File | Thay đổi |
|---|---|
| `runctx-extension/ollama.html` | **Mới** — trang chat UI |
| `runctx-extension/ollama.js` | **Mới** — chat logic + stream |
| `runctx-extension/ollama.css` | **Mới** — style dùng design tokens |
| `runctx-extension/adapters/ollama.js` | **Mới** — adapter cho trang extension |
| `runctx-extension/adapters/index.js` | Đăng ký adapter mới |
| `runctx-extension/manifest.json` | Thêm `host_permissions`, `web_accessible_resources`, wire script cho `ollama.html` |
| `runctx-extension/popup.html` | (optional) thêm link "Open local chat" |

---

## 8. Test plan

**Setup:**
- Cài Ollama + pull model `qwen2.5-coder:7b`.
- Load extension → mở `chrome-extension://<id>/ollama.html`.
- Chat 1 câu đơn giản → stream trả về.

**Automation:**
- Prompt "cho tôi payload shell ls" → AI trả code block JSON → PayloadWatcher copy → clipboard có payload.
- Terminal chạy → result → ResultWatcher inject ngược → AI nhận result.
- 3 vòng loop không lỗi.

**Multi-agent:**
- Set role Dev cho tab ollama, Reviewer cho tab ChatGPT → switch payload từ ollama → ChatGPT switch OK.

**Edge case:**
- Ollama không chạy → toast error rõ ràng.
- Model chưa pull → error 404 → hiện hướng dẫn `ollama pull`.
- Network timeout → retry hoặc báo lỗi.

---

## 9. Việc cần làm (nếu chốt Hướng A)

- [ ] Chốt hướng với đại ca.
- [ ] Prototype `ollama.html` + chat basic.
- [ ] Adapter `ollama` + wire vào `content_scripts` đúng cách.
- [ ] Test automation loop end-to-end.
- [ ] Prompt tuning cho model local.
- [ ] Docs user guide.

---

## 10. Không nằm trong scope

- Hỗ trợ llama.cpp / vLLM / Text Generation WebUI (Phase 2, cùng cơ chế).
- Streaming tools (function calling API của Ollama).
- Embedding / RAG.
- Model downloader trong extension.
- Auto-detect Ollama có chạy hay không.

---

## 11. Link chéo

- `ai-web-adapters.md` — danh sách adapter hiện tại.
- `adapter-debugging.md` — quy trình debug adapter.
- `features-mention.md` — nếu muốn `@file` trong ollama chat.
- `features-multi-agent.md` — switch tab.
