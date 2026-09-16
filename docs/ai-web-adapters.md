# Danh sách Web AI hỗ trợ (adapters)

Tổng hợp từ `runctx-extension/adapters/`. Mỗi adapter tương ứng 1 web AI có thể paste prompt + bấm gửi tự động.

## Danh sách adapter

| # | Adapter | Host / URL | Ghi chú |
|---|---------|-----------|---------|
| 1 | `chatgpt` | chatgpt.com | Ổn định, selector rõ |
| 2 | `claude` | claude.ai | Contenteditable, cần click focus |
| 3 | `gemini` | gemini.google.com | Quill editor |
| 4 | `aistudio` | aistudio.google.com | Angular, nhiều model free |
| 5 | `deepseek` | chat.deepseek.com | Có collapse sidebar |
| 6 | `qwen` | chat.qwen.ai | Có collapse sidebar |
| 7 | `kimi` | kimi.ai / kimi.com | Lexical editor |
| 8 | `zai` | chat.z.ai | GLM |
| 9 | `duck` | duck.ai | Free, ẩn danh |
| 10 | `arena` | arena.ai | So sánh model |
| 11 | `huggingface` | huggingface.co | Nhiều model open |
| 12 | `ptero` | ptero.pro | Selector theo id, khá chắc |
| 13 | `fallback` | mọi host khác | Chỉ dùng khi không match |

## Xếp hạng ưu tiên theo nhu cầu

### 1. Code hằng ngày (general coding, script, bug nhỏ)
1. **ChatGPT** — ổn định nhất, context tốt, ít lỗi format.
2. **Claude** — code sạch, reasoning tốt, hay dùng cho refactor.
3. **DeepSeek** — mạnh code, miễn phí, tốc độ tốt.
4. **Qwen** — backup ổn khi hết quota.
5. **Gemini** — backup, đôi khi chậm.

### 2. Code frontend (React/Vue/CSS/UI)
1. **Claude** — viết component, style, refactor JSX rất tốt.
2. **ChatGPT** — mạnh UI copy, giải thích layout.
3. **Gemini** — tốt khi cần vision (ảnh design → code).
4. **Qwen** — backup.
5. **Kimi** — backup khi cần context dài.

### 3. Code backend (API, DB, system, logic nặng)
1. **DeepSeek** — mạnh thuật toán, backend logic, giá rẻ.
2. **ChatGPT** — ổn định đa ngôn ngữ.
3. **Claude** — tốt cho refactor kiến trúc lớn.
4. **Qwen** — backup.
5. **Z.ai (GLM)** — backup, đôi khi reasoning ngon.

### 4. Review code / audit
1. **Claude** — review kỹ, bắt bug tinh tế, comment rõ.
2. **ChatGPT** — review nhanh, tổng quát.
3. **DeepSeek** — review logic, edge case.
4. **Gemini** — review tổng thể, đôi khi hời hợt.
5. **Kimi** — review file dài.

### 5. Debug / tìm nguyên nhân lỗi
1. **DeepSeek** — suy luận logic tốt.
2. **ChatGPT** — debug nhanh, gợi ý log.
3. **Claude** — đọc stack trace kỹ.
4. **Qwen** — backup.
5. **Z.ai** — backup.

### 6. Hỏi đáp nhanh / tra cứu (không cần code nặng)
1. **Duck.ai** — nhanh, ẩn danh, free.
2. **ChatGPT** — chuẩn.
3. **Gemini** — tốt khi cần search.
4. **Kimi** — tốt khi cần đọc link dài.
5. **Arena** — khi muốn so 2 model cùng lúc.

### 7. So sánh model / test prompt
1. **Arena** — chuyên so sánh side-by-side.
2. **AI Studio** — nhiều model Google free.
3. **HuggingFace** — model open source.
4. **ChatGPT** — baseline.
5. **Claude** — baseline.

### 8. Context siêu dài (file lớn, repo nhiều)
1. **Kimi** — context dài, đọc link tốt.
2. **Gemini** — context lớn (1M+).
3. **Claude** — context lớn, chất lượng cao.
4. **Qwen** — khá ổn.
5. **DeepSeek** — trung bình.

### 9. Free / tiết kiệm quota
1. **Duck.ai** — free, ẩn danh.
2. **DeepSeek** — rẻ, mạnh code.
3. **Qwen** — free tier tốt.
4. **Z.ai** — free tier.
5. **AI Studio** — free tier Google.

### 10. Khi web chính bị lỗi / adapter fail
Thứ tự fallback đề xuất:
`ChatGPT → Claude → DeepSeek → Qwen → Gemini → Kimi → Z.ai → Duck → HuggingFace → Ptero → Arena → AI Studio`

## Bảng tóm tắt nhanh

| Nhu cầu | Ưu tiên 1 | Ưu tiên 2 | Ưu tiên 3 |
|---------|-----------|-----------|-----------|
| Code hằng ngày | ChatGPT | Claude | DeepSeek |
| Frontend | Claude | ChatGPT | Gemini |
| Backend | DeepSeek | ChatGPT | Claude |
| Review code | Claude | ChatGPT | DeepSeek |
| Debug | DeepSeek | ChatGPT | Claude |
| Hỏi nhanh | Duck.ai | ChatGPT | Gemini |
| So sánh model | Arena | AI Studio | HuggingFace |
| Context dài | Kimi | Gemini | Claude |
| Tiết kiệm quota | Duck.ai | DeepSeek | Qwen |

## Lưu ý
- `fallback` chỉ chạy khi không host nào match — không chủ động chọn.
- `deepseek` và `qwen` có `collapseSidebar` — dùng khi muốn gọn UI.
- `claude` cần click focus contenteditable trước khi paste (đã xử lý trong `index.js`).
- Các adapter không có `collapseSidebar` sẽ trả `false` — không lỗi.
