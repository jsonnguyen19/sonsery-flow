# Adapter Debugging Guide

Hướng dẫn debug khi tích hợp một AI chat site mới (Qwen, DeepSeek, ChatGPT, Claude, Gemini...) vào `runctx-extension`.

---

## 1. Kiến trúc tổng quan

```
content script (mỗi tab AI)
  ├── AdapterRegistry           (adapters/index.js)
  │     ├── getCurrentAdapter() → chọn adapter theo hostname
  │     ├── getChatInput()      → tìm input box
  │     ├── pasteTextToChat()   → paste kết quả từ terminal vào chat
  │     └── clickSendButton()   → click nút gửi
  │
  ├── PayloadWatcher            (services/payload-watcher.js)
  │     ├── getLastPayloadBlock() → tìm code block JSON runctx mới nhất
  │     ├── hash dedup          → bỏ qua payload đã xử lý
  │     └── ClipboardTransport.write()
  │
  ├── PayloadDetector           (services/payload-detector.js)
  │     └── getCodeBlocks()     → quét DOM tìm code block
  │
  ├── ResultWatcher             (services/result-watcher.js)
  │     └── đọc result từ bridge, inject vào chat, auto-send
  │
  └── Adapters (adapters/*.js)
        mỗi adapter: matches(), getChatInput(), getSendButton(), getBusyReason(), collapseSidebar()
```

**Luồng dữ liệu 2 chiều:**
- **Chiều ra (payload):** AI trả lời chứa block JSON runctx → PayloadDetector tìm → PayloadWatcher copy → clipboard → terminal đọc.
- **Chiều vào (result):** terminal trả kết quả → bridge HTTP → ResultWatcher đọc → inject vào chat input → auto-send → AI xử lý tiếp.

---

## 2. Cách bật console log đúng cách

⚠️ **Quan trọng:** DevTools Console mặc định chạy ở **page context**, nơi `window.__RUNCTX__` là `undefined`.

Phải đổi context:
1. Mở DevTools (F12)
2. Ở tab **Console**, góc trên-trái có dropdown context
3. Chọn **"Sonsery Flow"** (tên extension)
4. Lúc này mới gọi được `window.__RUNCTX__.*`

Lọc log bằng từ khóa `Sonsery Flow` để bỏ nhiễu.

---

## 3. Quy trình debug khi thêm site mới

### Bước 1: Kiểm tra adapter có match không

```js
// Trong Console (context Sonsery Flow)
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().matches()
```

Nếu `false` → hostname trong `matches()` chưa đúng, sửa `adapters/<site>.js`.

### Bước 2: Kiểm tra tìm được chat input không

```js
window.__RUNCTX__.AdapterRegistry.getChatInput()
```

Phải trả về một `HTMLElement` (textarea hoặc contenteditable). Nếu `null`:
- Mở Inspect, click vào ô chat, xem thẻ + class thực tế
- Bổ sung selector vào `getChatInput()` của adapter

### Bước 3: Kiểm tra tìm được nút gửi không

```js
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().getSendButton()
```

Phải trả về `<button>`. Lưu ý nút gửi thường **disabled khi input rỗng** — cần paste text vào trước rồi mới check.

### Bước 4: Kiểm tra detector có thấy payload không

```js
window.__RUNCTX__.PayloadDetector.getCodeBlocks()
```

Phải trả về mảng text của các code block trong DOM. Nếu **rỗng** dù mắt thấy có code block → selector trong `getCodeBlocks()` chưa đúng. Xem mục 5 (Monaco editor).

### Bước 5: Kiểm tra detector có bắt đúng payload runctx không

```js
window.__RUNCTX__.PayloadDetector.getLastPayloadBlock()
```

Phải trả về chuỗi JSON có `"tool"` / `"type"` runctx. Nếu `null` dù `getCodeBlocks()` có block → block đó không chứa tool declaration → kiểm tra AI có thực sự trả JSON runctx không (đôi khi AI trả markdown lời văn).

---

## 4. Case study: Qwen (chat.qwen.ai)

### Đặc thù DOM

Qwen render code block bằng **Monaco editor**, KHÔNG dùng `<pre>/<code>`:

```html
<div class="qwen-markdown-code-body json">
  <div class="qwen-markdown-code-editor-viewport">
    <div class="monaco-editor">
      <div class="view-lines">
        <div class="view-line"><span>{"id": 1, "tool": "read"}</span></div>
        <div class="view-line"><span>  ...</span></div>
      </div>
    </div>
  </div>
</div>
```

Mỗi dòng code là một `div.view-line`. Text nằm trong `innerText` của các line.

Ô input:
```html
<textarea class="message-input-textarea" placeholder="Ask Qwen"></textarea>
```

Nút gửi:
```html
<div class="chat-prompt-send-button">
  <button class="send-button disabled" disabled aria-label="Send">...</button>
</div>
```
Nút có class `disabled` + attr `disabled` khi input rỗng.

### Bugs đã gặp và cách fix

**Bug 1: Không copy được payload nào.**
- Nguyên nhân: `getCodeBlocks()` chỉ tìm `pre code, pre` → Qwen dùng Monaco → không thấy.
- Fix: thêm nhánh quét `.qwen-markdown-code-body`, extract text từ `.view-line` join bằng `\n`.

**Bug 2: Chỉ copy được cục đầu, cục sau im ru.**
- Nguyên nhân: `getCodeBlocks()` dùng `root = getLatestAssistantMessage()` → selector message khớp nhầm container cũ → message mới nằm ngoài root → không quét tới.
- Fix: **luôn quét `document`**, bỏ phụ thuộc `root`. Dedup bằng `Set` để tránh `pre` lồng `pre code` và trùng Monaco.

**Bug 3: JSON parse fail do ký tự `\u00a0` (non-breaking space).**
- Nguyên nhân: Monaco dùng `&nbsp;` cho leading whitespace → `innerText` giữ `\u00a0` → `JSON.parse` fail.
- Fix: trong `extractMonacoCodeText()`, replace `/\u00a0/g` → `" "`.

---

## 5. Xử lý Monaco editor (nhiều site dùng)

Monaco có 2 điểm cần lưu ý:

**a) Virtual scroll:** Monaco chỉ render các dòng đang visible. Nếu code block dài và bị scroll, `querySelectorAll('.view-line')` chỉ trả về các dòng đang hiển thị → text thiếu → JSON invalid.

→ Với payload runctx ngắn (vài chục dòng) thì thường không dính. Nếu dính, phải scroll cho Monaco render hết, hoặc đọc trực tiếp từ Monaco model qua `monaco.editor.getModels()` (khó vì extension chạy trong isolated world).

**b) `&nbsp;`:** Luôn normalize `\u00a0` → space trước khi `JSON.parse`.

---

## 6. Log có sẵn để debug

Các log nghiệp vụ (không phải debug) đã có trong code, dùng để theo dõi luồng:

| Log | File | Ý nghĩa |
|-----|------|---------|
| `Payload copied after stable wait` | payload-watcher.js | Payload đã copy thành công |
| `Bridge result received` | result-watcher.js | Nhận được result từ terminal |
| `New result detected` | result-watcher.js | Result mới, sắp inject |
| `DOM inject finished` | result-watcher.js | Đã paste vào chat input |
| `Auto send finished` | result-watcher.js | Đã click nút gửi |
| `Payload clipboard write failed` | payload-watcher.js | Copy thất bại |
| `Result injection failed` | result-watcher.js | Không tìm thấy chat input |

### Cách bật debug tạm thời

Khi cần debug sâu, chèn `window.__RUNCTX__.Logger?.debug(...)` vào chỗ cần xem. **Nhớ gỡ trước khi commit.**

Các điểm hay chèn log:

```js
// payload-watcher.js - đầu hàm copyPayloadIfNeeded
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] enabled?", state.enabled);

// payload-watcher.js - sau getLastPayloadBlock
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] candidate:", {
  length: payload?.length,
  preview: payload?.slice(0, 80),
});

// payload-watcher.js - nhánh hash trùng
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] hash skip", {
  hash: payloadHash,
  payloadId,
});

// payload-detector.js - cuối getCodeBlocks
window.__RUNCTX__.Logger?.debug("[PayloadDetector] blocks:", {
  count: blocks.length,
  previews: blocks.map((b) => b.slice(0, 60)),
});
```

Chạy `npm run lint:js` trước khi commit để chắc không sót log.

---

## 7. Checklist khi thêm site mới

- [ ] Tạo `adapters/<site>.js` với `matches()`, `getChatInput()`, `getSendButton()`, `getBusyReason()`, `collapseSidebar()`
- [ ] Thêm hostname vào `manifest.json`: `host_permissions`, `content_scripts.matches`, và load `adapters/<site>.js`
- [ ] Thêm hostname vào allowlist trong `popup/helpers.js` (`autoCollapseSidebar`, `runInTab`)
- [ ] Nếu site render code bằng Monaco/CodeMirror (không dùng `pre`), thêm nhánh vào `getCodeBlocks()` trong `payload-detector.js`
- [ ] Test: gửi 3 payload liên tiếp, xác nhận cả 3 đều được copy
- [ ] Reload extension + F5 tab trước khi test

---

## 8. Lệnh hữu ích trong Console (context Sonsery Flow)

```js
// Xem state hiện tại
chrome.storage.local.get(["enabled", "payloadCount", "resultCount"])

// Force bật automation
chrome.storage.local.set({ enabled: true })

// Reset queue dedup payload để test lại payload cũ.
// Queue là per-tab, RAM-only (Set trong content script).
// Cách nhanh nhất: F5 (reload tab) hoặc chạy trong console của tab đó:
//   (chỉ chạy được trong context content script — nếu không thấy biến thì reload tab)
//   window.__RUNCTX__?.PayloadWatcher // chỉ để check còn sống
// KHÔNG còn storage key `lastCodeHash` để reset — dedup giờ nằm hoàn toàn trong RAM.

// Xem toàn bộ code block detector thấy
window.__RUNCTX__.PayloadDetector.getCodeBlocks()

// Xem block runctx cuối cùng
window.__RUNCTX__.PayloadDetector.getLastPayloadBlock()

// Kiểm tra adapter match
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().matches()
```
