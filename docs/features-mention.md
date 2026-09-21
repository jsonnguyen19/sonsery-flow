# @mention File trong Chat Input — Thiết kế & Kế hoạch

> Mục tiêu: user gõ `@` trong ô chat của AI web → hiện dropdown file → chọn → chèn
> `path + nội dung file` ngay tại vị trí con trỏ, giữ nguyên prompt đã gõ.
> Ngày tạo: 2026-09-17 · Phiên bản: v0.7.0 · Trạng thái: IMPLEMENTED (MVP, DeepSeek adapter).

---

## 0. Bối cảnh

### 0.1 Vấn đề hiện tại

Cách inject context hiện tại (`injectMessage` trong `background.js`) **GHI ĐÈ toàn bộ**
ô chat. User đang gõ prompt dở → inject → mất hết. Không thể chèn file vào giữa dòng
đang viết.

### 0.2 Giải pháp

`@mention` — gõ `@` ngay trong ô chat → dropdown file → click/chọn → chèn tại vị trí
con trỏ. Giống Cursor/Copilot. Đây là **signature UX** của AI coding agent.

### 0.3 Tại sao cần kiến trúc mở rộng adapter ngay từ đầu

Dự án có 13 adapter (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Kimi, Z.ai, Duck,
Arena, HuggingFace, Ptero, ...). Mỗi site dùng editor khác nhau:

| Site | Editor / Composer |
|---|---|
| ChatGPT | ProseMirror (`#prompt-textarea`) |
| Claude | ProseMirror |
| Gemini | Quill editor |
| DeepSeek | contenteditable (React) |
| Qwen | contenteditable |
| Kimi | Lexical editor |

Nếu hardcode @mention cho từng site → bug nhân bản, maintenance khổng lồ.
**Bắt buộc trừu tượng hoá: core dùng chung + adapter cung cấp interface nhỏ.**

---

## 1. Kiến trúc — 2 tầng

```
┌─────────────────────────────────────────────────────────────┐
│  mention/core.js — KHÔNG biết gì về site                    │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionController                                    │    │
│  │  - detect @ trigger (input event + parse text)       │    │
│  │  - quản lý dropdown lifecycle                        │    │
│  │  - keyboard nav (arrow/enter/esc)                    │    │
│  │  - insert file vào composer                          │    │
│  │  - format path + content (Option B, fence động)      │    │
│  └─────────────────────────────────────────────────────┘    │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionDropdown (Shadow DOM closed)                  │    │
│  │  - render list                                       │    │
│  │  - position theo caret rect + flip                   │    │
│  │  - mousedown preventDefault                          │    │
│  └─────────────────────────────────────────────────────┘    │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionFileIndex (cache + filter + RPC fallback)     │    │
│  └─────────────────────────────────────────────────────┘    │
└────────────────────────┬────────────────────────────────────┘
                         │ gọi interface
                         ▼
┌─────────────────────────────────────────────────────────────┐
│  adapters/<site>.js — chỉ khai cái RIÊNG                │
│  {                                                       │
│    supportsMention: true,                                │
│    getChatInput(),           // bắt buộc                 │
│    getCaretRect(composer),   // optional → default core  │
│    insertText(composer, txt),// optional → default core  │
│  }                                                       │
└─────────────────────────────────────────────────────────────┘
```

### 1.1 Nguyên tắc

1. **Core không import adapter.** Adapter inject config vào core khi init.
2. **Adapter cung cấp interface tối thiểu**, không cung cấp thì core dùng default.
3. **Core có test riêng** (parse `@`, format file, filter).
4. **Adapter vỡ** → chỉ sửa adapter, core nguyên vẹn.
5. **Feature flag** `supportsMention` — adapter nào chưa hỗ trợ thì không active.

---

## 2. Interface adapter (tối thiểu)

Mỗi adapter khai các field sau. `*` = bắt buộc, còn lại optional (core có default).

| Field | Type | Bắt buộc | Mô tả | Default core |
|---|---|---|---|---|
| `supportsMention` | bool | * | Bật/tắt feature cho site này | `false` |
| `getChatInput()` | fn → Element | * | Trả composer element | (không có — phải khai) |
| `getCaretRect(composer)` | fn → DOMRect \| null | | Trả rect caret để neo dropdown | `getSelection().getRangeAt(0).getBoundingClientRect()` |
| `insertText(composer, text)` | fn → bool | | Chèn text tại caret, trả true nếu OK | `execCommand('insertText')` + fallback Range |
| `onDropdownOpen` | fn (optional) | | Callback khi dropdown MỞ (analytics/pause autosave) | no-op |
| `onDropdownClose` | fn (optional) | | Callback khi dropdown ĐÓNG | no-op |

### 2.1 Ví dụ: DeepSeek adapter

```js
// adapters/deepseek.js
{
  supportsMention: true,
  getChatInput() {
    return document.querySelector('div[contenteditable="true"]');
  },
  // getCaretRect, insertText: dùng default của core
}
```

### 2.2 Bảng: Editor type → method PHẢI override

Dev đọc bảng này TRƯỚC khi thêm adapter mới. Cột "Override" ghi rõ method nào bắt buộc
hoặc khuyến nghị override so với default của core.

| Editor type | Site | getCaretRect | insertText | Ghi chú |
|---|---|---|---|---|
| textarea | DeepSeek (2026) | **BẮT BUỘC** override | **BẮT BUỘC** override | Thực tế DeepSeek dùng `<textarea>`, KHÔNG phải contenteditable. execCommand không hỗ trợ textarea → set value + selectionStart/End + dispatch input. getCaretRect đo bằng mirror div. |
| contenteditable thuần | Qwen | default OK | default OK | React contenteditable — execCommand đi qua input pipeline, sync đúng |
| ProseMirror | ChatGPT (`#prompt-textarea`), Claude | KHUYẾN NGHỊ override | KHUYẾN NGHỊ override | ProseMirror đôi khi không sync DOM selection; execCommand có thể lệch internal state. Nên dùng API ProseMirror nếu truy cập được. |
| Quill | Gemini | **BẮT BUỘC** override | **BẮT BUỘC** override | Quill dùng Delta model riêng, KHÔNG nhận execCommand sạch. Dùng `quill.insertText(index, text, 'user')`. |
| Lexical | Kimi | KHUYẾN NGHỊ override | **BẮT BUỘC** override | Lexical có API riêng, không nhận execCommand sạch. |

**Nguyên tắc:** nếu test default fail → override. Bảng trên là dự đoán từ hiểu biết editor, KHÔNG phải kết quả test thực tế trên site — khi thêm adapter mới, PHẢI test default trước, chỉ override nếu fail.

### 2.3 Ví dụ: adapter đặc biệt (Gemini/Quill)

```js
// adapters/gemini.js
{
  supportsMention: true,
  getChatInput() {
    return document.querySelector('rich-textarea .ql-editor');
  },
  getCaretRect(composer) {
    // Quill có API riêng để lấy caret rect
    const sel = composer.__quill?.getSelection();
    return sel ? sel.getBounds() : null;
  },
  insertText(composer, text) {
    // Quill không nhận execCommand → dùng API
    composer.__quill?.insertText(composer.__quill.getSelection().index, text, 'user');
    return true;
  },
}
```

---

## 3. Core — chi tiết hành vi

### 3.1 Trigger `@`

- Lắng nghe `input` event trên composer (KHÔNG dùng `keydown` — miss paste + IME).
- Parse text TRƯỚC caret:
  1. Lấy `range.startContainer` + `startOffset`.
  2. Quét ngược tìm `@` gần nhất, dừng ở whitespace/newline/đầu node.
  3. **Skip email**: nếu ký tự ngay TRƯỚC `@` là word char `[A-Za-z0-9._%+-]` → không trigger.
  4. Query = text giữa `@` và caret.
  5. Đóng dropdown khi query chứa whitespace.

### 3.2 Dropdown UI

- Floating div + **Shadow DOM closed**, gắn `document.body` (không gắn vào composer — React reconciliation sẽ xoá).
- Position: `absolute`, neo theo caret rect.
- **Flip**: nếu `caret.rect.bottom + dropdownHeight > window.innerHeight` → hiện lên trên caret.
- Reposition khi: `input`, `scroll` (capture phase), `resize` — throttle bằng `requestAnimationFrame`.

### 3.3 Lifecycle & cleanup

**Bind mention khi DOM ready KHÔNG đủ cho SPA.** ChatGPT/Claude/Gemini/DeepSeek đều là
SPA — composer bị REPLACE khi user đổi chat. Bind 1 lần khi DOM ready → mention chết
sau khi đổi chat vì composer cũ đã bị xoá.

**Giải pháp:** `MutationObserver`:

- Observe `document.body` (hoặc container composer), `childList + subtree`.
- Debounce 200ms.
- Composer mới ≠ composer cũ → gọi `controller.destroy()` rồi re-init.
- KHÔNG dùng poll URL (fragile với SPA dùng history API).

**`MentionController.destroy()`:**

- Đóng dropdown + remove shadow host.
- Clear pending rAF reposition.
- KHÔNG cần abort RPC (stateless — response về thì bỏ).

**Callback lifecycle (optional, adapter override nếu cần):**

- `onDropdownOpen` — dùng khi site cần pause autosave hoặc ẩn panel phụ.
- `onDropdownClose` — đối xứng.

### 3.4 Chèn file tại caret

Thứ tự thử:
1. `adapter.insertText(composer, text)` nếu adapter cung cấp.
2. `document.execCommand('insertText', false, text)` — Chrome support rộng, tự dispatch `beforeinput`/`input` qua pipeline → React state sync đúng.
3. Fallback Range thuần: `Range + Selection` → `deleteContents()` → `insertNode(textNode)` → tự dispatch `beforeinput` + `input`.

**Ràng buộc:** composer PHẢI đang focus + selection nằm trong composer. `mousedown + preventDefault` trên dropdown item là BẮT BUỘC để giữ focus.

### 3.5 Format chèn (Option B)

Với file `src/auth/login.js` nội dung 2KB:

```
@src/auth/login.js
\n\n```js
<nội dung file>
```
```

Quy tắc:
- Có `\n\n` TRƯỚC fence nếu caret không ở đầu dòng; KHÔNG có `\n` SAU fence.
- Language từ extension: map rút gọn ~20 ext (`.js`→`js`, `.py`→`python`, `.md`→`markdown`,
  `.json`→`json`), fallback rỗng.
- File không phải code (README, .gitignore) → vẫn fence, lang rỗng nếu không map.
- Content chứa ``` → đếm backtick dài nhất trong content, dùng fence dài hơn ít nhất 1
  (CommonMark). KHÔNG dùng `~~~`.
- Cap 8KB: file > 8KB → chỉ chèn path + `(file too large, N KB)`.

### 3.6 File index (cache + filter)

- Lúc composer active: gọi RPC `tree('.', depth=3)` 1 lần, cache `Map<path, meta>`.
- Cap 2000 entries (khớp `MAX_TREE_ENTRIES`).
- Khi user gõ: client-side filter (prefix + substring), debounce 150ms. KHÔNG gọi RPC mỗi keystroke.
- Fallback server search (`search(query, mode=name)`) CHỈ khi: cache miss HOẶC query > 3 ký tự và client-filter trả < 5 kết quả.
- Cache chưa load: hiện spinner + gọi RPC song song, KHÔNG chặn gõ. Cache xong → merge, dedup theo path.

### 3.7 Đóng dropdown

Đóng khi:
- Chọn file (click/Enter).
- `Esc`.
- Gõ space (query chứa whitespace).
- Xoá `@`.
- Click ngoài dropdown.

### 3.8 Warn (không block)

- Token: ước lượng `chars/4`. Nếu tổng content extension chèn > 30.000 chars → warn 1 lần/session. Không đếm text user gõ.
- Số file: > 5 file HOẶC > 50KB → warn. Đếm bằng biến extension, reset khi gửi.

---

## 4. Keyboard nav (BẮT BUỘC có trong MVP)

- `ArrowUp` / `ArrowDown`: di chuyển selection trong dropdown.
- `Enter`: chọn item đang highlight.
- `Esc`: đóng dropdown.
- `Tab`: không dùng (có thể gây mất focus composer).
- Click chuột: fallback song song, dùng `mousedown + preventDefault`.

---

## 5. MVP scope

### 5.1 Làm

- Core + adapter interface.
- DeepSeek adapter với `getChatInput()` riêng.
- Dropdown Shadow DOM + caret anchor + flip.
- Detect `@`, parse, skip email.
- Insert qua execCommand + fallback Range.
- Format Option B + cap 8KB + fence động.
- Cache tree + client filter + RPC fallback.
- Keyboard nav + `mousedown preventDefault`.
- Warn nhẹ (token/số file).

### 5.2 KHÔNG làm (defer)

- Preview nội dung file trong dropdown.
- Fuzzy search.
- Multi-select (chọn nhiều file 1 lúc).
- Chip/tag styling (chỉ chèn text thuần).
- Adapter khác ngoài DeepSeek (ChatGPT, Claude, Gemini... làm sau).
- Syntax highlight trong dropdown.

---

## 6. Rủi ro & giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| DeepSeek đổi DOM → dropdown sai chỗ | Cao | Health check mỗi lần mở; không tìm thấy composer → ẩn dropdown + log warning, KHÔNG throw. ACCEPT: dropdown có thể sai vị trí đến khi update adapter. |
| Mất focus composer khi click dropdown | Cao | `mousedown + preventDefault` BẮT BUỘC. |
| IME (Trung/Nhật) gõ `@` timing sai | Trung | Test riêng. Có thể ACCEPT limitation MVP. |
| `execCommand` deprecated | Thấp | Đã có fallback Range. |
| RPC chậm | Trung | Cache + optimistic render + spinner. |
| `@` ở giữa ô chat | Thấp | Parse text trước caret, không chỉ đầu. |
| Dropdown che text | Thấp | Flip lên trên khi gần đáy. |
| Nhiều `@` trong 1 đoạn | Thấp | Chỉ xử lý `@` gần caret nhất (quét ngược dừng ở `@` đầu tiên). |
| Content chứa ``` phá markdown | Thấp | Đếm backtick dài nhất, fence dài hơn 1. |

---

## 7. Đo lường thành công (MVP)

- Gõ `@` → dropdown hiện < 300ms (cold start có thể 500ms, accept).
- Insert file KHÔNG phá prompt đã gõ:
  - Test: gõ `hello world` → caret giữa `hello` và `world` → gõ `@auth` → chọn → verify
    `hello @src/auth.js world` (text cũ nguyên vẹn).
- Không crash khi DeepSeek update DOM (degrade gracefully).

---

## 8. Thứ tự implement

1. `mention/core.js` — interface + skeleton.
2. `adapters/deepseek.js` — thêm `getChatInput()` riêng + `supportsMention: true`.
3. `insertAtCaret()` — execCommand + fallback Range.
4. Detect `@` + parse query (test email case).
5. `MentionDropdown` — Shadow DOM + caret anchor + flip.
6. `MentionFileIndex` — cache tree + client filter + RPC fallback.
7. Keyboard nav + `mousedown preventDefault`.
8. Format Option B + cap 8KB + fence động + `\n\n` trước fence.
9. Đóng dropdown: chọn/Esc/space/xoá `@`/click ngoài.
10. Warn token/số file.

---

## 9. Checklist thêm adapter mới

Khi thêm @mention cho site mới (ChatGPT, Claude, Gemini, Qwen, Kimi...), làm theo 6 bước:

1. **Xác định editor type** — contenteditable / ProseMirror / Quill / Lexical (xem §2.2).
2. **Khai `getChatInput()`** — selector CỤ THỂ cho site, không dùng fallback chung.
3. **Test default caret rect** — mở dropdown, verify neo đúng caret. Nếu sai → override `getCaretRect()`.
4. **Test default insert** — gõ `hello world`, đặt caret giữa, gõ `@x`, chọn file → verify text cũ nguyên vẹn. Nếu sai/lệch → override `insertText()`.
5. **Set `supportsMention: true`** trong adapter.
6. **Test manual** — gõ `@`, filter, arrow/enter, Esc, click ngoài, email không trigger.

Template: `runctx-extension/mention/adapters/_mention-template.js` (copy khi thêm site mới).

---

## 10. Files dự kiến

### Extension (mới)

| File | Vai trò |
|---|---|
| `runctx-extension/mention/core.js` | `MentionController`, `MentionDropdown`, `MentionFileIndex`, `insertAtCaret()`, `formatFileForInsert()` — KHÔNG biết gì về site, KHÔNG import chrome API (nhận `rpcFn` qua init để testable trong Node) |
| `runctx-extension/mention/rpc-bridge.js` | Wrapper Promise quanh `chrome.runtime.sendMessage({type: 'RUNCTX_BRIDGE_RPC'})` — tách riêng để core không biết `chrome.runtime` |
| `runctx-extension/mention/mention.css` | CSS cho Shadow DOM. Fetch qua `chrome.runtime.getURL()` lúc init, cache sau lần đầu (không delay mỗi lần mở dropdown) |
| `runctx-extension/mention/adapters/_mention-template.js` | Template adapter cho site mới — comment TODO, KHÔNG nạp vào manifest |

### Extension (sửa)

| File | Thay đổi |
|---|---|
| `runctx-extension/adapters/deepseek.js` | + `getChatInput()` riêng, + `supportsMention: true` |
| `runctx-extension/adapters/index.js` | khởi tạo `MentionController` khi adapter có `supportsMention` |
| `runctx-extension/content.js` | khởi tạo `MentionController` + `MutationObserver` watch composer replacement |
| `runctx-extension/manifest.json` | + `web_accessible_resources` cho `mention/mention.css` |
| `runctx-extension/popup.html` | (không đổi — mention chạy trong content script) |

### RPC path — ĐÃ CHỐT

Content script gửi `chrome.runtime.sendMessage({type: 'RUNCTX_BRIDGE_RPC', tool, params})`
→ background fetch `http://127.0.0.1:8765/rpc` → trả về. Handler `RUNCTX_BRIDGE_RPC`
**ĐÃ CÓ** trong `background.js` → tái dùng, không viết mới.

KHÔNG dùng fetch trực tiếp từ content script (bị CORS + PNA chặn).

Wrapper Promise đặt ở `mention/rpc-bridge.js`, KHÔNG inline trong `core.js` — để core
không biết `chrome.runtime` (testable trong Node qua dependency injection `rpcFn`).

---

## 11. Không nằm trong scope

- Không sửa luồng inject context hiện tại (chỉ THÊM mention).
- Không hỗ trợ adapter khác ngoài DeepSeek ở MVP (làm sau theo cùng interface).
- Không auth / không server-side — chạy hoàn toàn trong content script.
- Không persist cache giữa các session (mỗi lần mở tab gọi tree lại).

---

## 12. Test plan

**Core (vitest — pure functions, ~15-20 case):**

- `parseMentionTrigger`: gõ `@` đầu/giữa, query rỗng, query có space, email không trigger.
- `formatFileForInsert`: Option B, file `.md` chứa ` ``` ` bên trong, file không phải code, cap 8KB.
- `mapLangFromExt`: `.js`→`js`, `.py`→`python`, ext lạ → rỗng.
- `filterIndex`: prefix, substring, empty query.

Đặt `runctx-extension/mention/__tests__/core.test.js`. Setup vitest = 1 config + 1 devDep.
Lý do: core pure logic, bug ở đây nhân bản ra MỌI site — test core rẻ hơn manual từng site.

**Manual (mỗi adapter):**

- Gõ `@` → dropdown < 300ms.
- Caret giữa câu + `@auth` → insert đúng chỗ, text cũ nguyên vẹn.
- File `.md` chứa ` ``` ` → fence động đúng.
- Email `user@example.com` không trigger.
- Cache chưa load → spinner + vẫn gõ được.
- SPA đổi chat → composer mới được bind lại (MutationObserver).

---

## 13. Ghi chú

- Đây là **doc thiết kế**, chưa code. Khi implement xong, cập nhật trạng thái ở đầu file.
- **Interface adapter là hợp đồng cứng** — khi thêm site mới, chỉ cần khai interface, KHÔNG sửa core.
- Nếu sau này thấy interface thiếu method → mở rộng core với default, KHÔNG bắt buộc adapter cũ update.

---

## 14. `@@prompt` — chèn prompt template (IMPLEMENTED)

### 14.1 Mục tiêu

Cho phép chèn nhanh nội dung prompt template (các file `.txt` trong `prompts/`)
ngay tại caret, KHÔNG cần rời chat để copy từ popup. Ví dụ gõ `@@dev` → chọn
`dev.txt` → chèn nguyên nội dung prompt đó vào composer.

### 14.2 Cú pháp

| Trigger | Nguồn              | Item hiển thị    | Khi chọn                                              |
|---------|--------------------|------------------|-------------------------------------------------------|
| `@`     | tree toàn project  | đường dẫn file   | bọc fence + header `@path` (hành vi cũ)               |
| `@@`    | `prompts/*.txt`    | `@<name>.txt`    | chèn RAW content, KHÔNG bọc fence, KHÔNG header       |

`parseMentionTrigger` trả thêm 2 field: `kind: "file" | "prompt"` và
`atLen` (1 cho `@`, 2 cho `@@`) để `_removeTrigger()` xoá đúng số ký tự.

### 14.3 Nguồn dữ liệu

Dùng lại RPC `tree` (path=`prompts`) để liệt kê file `.txt`, và RPC `read` để
lấy nội dung khi user chọn. **Không cần thêm endpoint RPC mới.**

`MentionPromptIndex` (`core.js`) đảm nhận load + filter + `pathOf(name)`.

### 14.4 Ví dụ flow

1. User gõ `@@dev` trong composer.
2. `parseMentionTrigger` trả `{active: true, query: "dev", kind: "prompt", atLen: 2}`.
3. `_openDropdown(query, "prompt", 2)` render dropdown từ `promptIndex.filter("dev")`
   → hiện `@dev.txt`, `@dev-skill.txt`, ...
4. User Enter → `_onDropdownSelect("dev.txt")` → `_insertPrompt("dev.txt")`:
   - RPC `read` với path `prompts/dev.txt`.
   - `formatPromptForInsert` trả raw content (trimEnd).
   - `_removeTrigger()` xoá `@@dev` (2 + query.length ký tự) trước khi chèn.

### 14.5 Cách test nhanh

- Gõ `@@` → dropdown hiện header "Prompts", item màu accent.
- Gõ `@@dev` → lọc còn các file khớp.
- Chọn → nội dung prompt chèn raw, KHÔNG có ```` ``` ```` hay `@path`.
- Gõ `@dev` (một `@`) → vẫn là file mode, tìm file `dev...` trong project.
- Email `a@@b` hoặc `@` trước whitespace → không trigger.
