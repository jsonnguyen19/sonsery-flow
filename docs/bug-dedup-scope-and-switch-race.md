# Bug — Dedup scope sai + race khi switch tab (multi-agent)

## 1. Tóm tắt

Hai hiện tượng tưởng như độc lập, **có overlap nhỏ nhưng root cause khác biệt**:

1. **Vào lại chat cũ → automation tự chạy lại payload cũ.** Người dùng mở lại một chat đã có payload, extension copy lại payload đó và vòng lặp automation chạy tiếp. Nguyên nhân chính: `lastCodeHash` là global, không scope theo session.
2. **Multi-agent (dev ↔ reviewer) thỉnh thoảng nhảy loạn.** Khi switch từ dev sang reviewer (hoặc ngược lại), đôi khi tab đích "ăn" lại một payload `switch` cũ trong chat và nhảy ngược về tab vừa rời. Nguyên nhân chính: race timing giữa `pinnedTabId` propagation và tick của watcher, cộng với fallback ambiguity trong `getLastPayloadBlock`. Hiện tượng **không phải lúc nào cũng xảy ra** — phụ thuộc timing giữa tốc độ AI render và tick của watcher.

**Overlap:** `lastCodeHash` global làm **nặng thêm** cả hai hiện tượng (vì dedup không phân biệt được payload đến từ session nào), nhưng nó **không phải** root cause duy nhất của hiện tượng 2. Fix riêng dedup sẽ giảm tần suất hiện tượng 2 nhưng **không loại bỏ** race.

---

## 2. Phạm vi ảnh hưởng

- Extension: `runctx-extension/`
- Thành phần liên quan:
  - `content.js` — vòng lặp `startPayloadInterval`, `isPinnedToThisTab`, `handleSwitchPayload`, `getRuntimeState` / `setRuntimeState`, `getCurrentSessionId`.
  - `services/payload-watcher.js` — `copyPayloadIfNeeded` (dedup theo `lastCodeHash`).
  - `services/payload-detector.js` — `getLastPayloadBlock` (chọn payload có id lớn nhất, fallback về block bất kỳ).
  - `services/payload-stability.js` — `trackStablePayload`.
  - `background.js` — `handleSwitchTab` (set `pinnedTabId` + inject message).

Không ảnh hưởng: bridge Python (`runctx/`), popup UI thuần hiển thị, mention, diff preview.

---

## 3. Hiện tượng 1 — Vào lại chat cũ, automation chạy lại payload cũ

### 3.1. Các bước tái hiện

1. Bật automation, pin một tab đang mở chat A có payload đã xử lý.
2. Đóng tab / mở chat A ở tab khác (cùng session URL hoặc session khác).
3. Automation tự động copy payload cũ trong chat A và tiếp tục gửi.

### 3.2. Nguyên nhân

- `lastCodeHash` được lưu trong `chrome.storage.local` dưới dạng **một giá trị duy nhất, global** (xem `content.js` — khai báo state và `loadState`, cùng các chỗ ghi trong `PayloadWatcher` và `handleSwitchPayload`).
- Hash được ưu tiên tính theo **payload `id`** (timestamp) nếu payload có `id`, ngược lại mới hash toàn bộ payload.
- Vì `lastCodeHash` là global, hai tình huống sai xảy ra:
  - **Tab mới, chat mới, payload id mới** → hash khác `lastCodeHash` cũ → **không dedup**, payload bị copy lại dù đó là payload cũ trong chat.
  - **Đổi session trên cùng tab** (bấm "New chat" rồi quay lại chat cũ) → `lastCodeHash` đã bị ghi đè bởi session mới → payload cũ trong chat cũ **không khớp** → copy lại.

Nói cách khác: dedup hiện tại chỉ chống lặp **trong cùng một phiên làm việc liên tục**, không chống lặp khi user **đi vòng qua chat/tab/session khác**.

### 3.3. Tác động

- Automation "tự chạy" ngoài ý muốn khi user chỉ muốn xem lại chat cũ.
- Payload cũ (có thể là `replace` / `write`) bị đẩy lại vào bridge → side effect lên project local.
- Khó debug vì không có log phân biệt "payload đến từ session nào".

---

## 4. Hiện tượng 2 — Switch dev ↔ reviewer bị "ăn" payload switch cũ

### 4.1. Các bước tái hiện (không phải lúc nào cũng dính)

1. Tab dev đang chat. AI trả payload `{ type: "switch", target: "reviewer", ... }`.
2. Extension switch sang tab reviewer, set `pinnedTabId = reviewerTabId`, inject message vào composer reviewer, auto-send.
3. Reviewer trả lời, một lúc sau (hoặc ngay sau khi inject) extension **đôi khi** nhảy ngược về dev vì phát hiện một payload `switch → dev` **cũ** trong chat reviewer.

Đặc điểm: **bình thường mượt**, chỉ fail khi timing xấu (AI render chậm, editor chưa ready, tick của watcher rơi vào đúng khe).

### 4.2. Nguyên nhân — Race giữa 3 yếu tố

**(a) `pinnedTabId` propagation race giữa storage và tick watcher.**

Trong `background.js`, `handleSwitchTab` thực hiện theo thứ tự:

1. `chrome.tabs.update(targetTabId, { active: true })`
2. `chrome.storage.local.set({ pinnedTabId: targetTabId })`
3. Inject message vào tab đích, auto-send sau delay ngắn.

Thực tế, mỗi tick của `startPayloadInterval` (tab nguồn) đều gọi `await isPinnedToThisTab()`, hàm này đọc `chrome.storage.local.get(["pinnedTabId"])`. Sau khi bước 2 chạy, các tick **kế tiếp** trên tab nguồn sẽ thấy `pinnedTabId` mới và **tự động dừng** — đây là cơ chế đúng.

Race chỉ xảy ra trong **window hẹp** giữa hai thời điểm:
- (i) lúc `chrome.storage.local.set({ pinnedTabId })` bắt đầu ghi, và
- (ii) lúc content script tab nguồn đọc state mới trong tick kế tiếp.

Trong window đó, một tick đã **qua được** `isPinnedToThisTab()` với state cũ (vẫn thấy `pinnedTabId === ownTabId`) và đang chạy `copyPayloadIfNeeded` dở. Tick này không bị hủy — nó có thể hoàn tất việc copy payload trên tab nguồn song song với việc tab đích bắt đầu nhận message.

→ Hệ quả: trong vài trăm ms đầu sau switch, **cả hai tab** có thể cùng copy payload. Đây là mầm của hiện tượng nhảy loạn khi kết hợp với (b).

**(b) `getLastPayloadBlock` fallback về payload không có id.**

Trong `payload-detector.js`, `getLastPayloadBlock`:

- Quét **toàn document** (không scope theo assistant message cuối).
- Thu thập mọi block match, chọn block có `id` số lớn nhất.
- Nếu **không block nào có `id` số**, trả về `fallback` = block match đầu tiên gặp.

Hệ quả: khi AI mới trả lời và payload mới **chưa có `id`** (streaming, hoặc AI viết YAML thiếu id), detector có thể **trả về payload switch cũ** trong chat. Tab đích thấy `type: "switch"` → gọi `handleSwitchPayload` → nhảy ngược về tab vừa rời.

**(c) Hash collision khi AI reuse cùng id cho payload switch khác target.**

Trong `payload-watcher.js` và `handleSwitchPayload`, hash payload được tính **theo `id`** nếu payload có `id`, ngược lại theo **toàn bộ payload** (bao gồm `target`).

- Trường hợp thông thường: AI sinh id mới mỗi lần → hash khác → dedup đúng.
- Trường hợp AI viết YAML thiếu `id` → hash full payload, đã bao gồm `target` → vẫn phân biệt được hai switch khác target.
- **Collision chỉ xảy ra** khi AI **reuse cùng một timestamp id** cho hai payload switch khác `target` (hiếm, nhưng đã từng quan sát được trong multi-agent loop khi AI copy-paste template switch). Lúc này hash `id` giống nhau → dedup nhầm → switch cũ bị coi là đã xử lý (hoặc ngược lại, switch mới bị coi là trùng).

### 4.3. Tác động

- Vòng lặp ping-pong giữa dev và reviewer.
- Message switch bị gửi lặp, làm nhiễu ngữ cảnh AI.
- Trải nghiệm "không ổn định" — khó tái hiện, khó report.

---

## 5. Quan hệ giữa hai hiện tượng

Đây là **hai bug độc lập** với **overlap nhỏ**:

| | Hiện tượng 1 | Hiện tượng 2 |
|---|---|---|
| Root cause chính | `lastCodeHash` global | Race `pinnedTabId` + fallback ambiguity trong detector |
| Điều kiện kích hoạt | User đi vòng qua chat/tab/session | Automation tự switch tab, timing xấu |
| Có phụ thuộc dedup global? | Có (root cause) | Có (làm nặng thêm, không phải root cause) |
| Fix riêng dedup có đủ? | Có (fix 6.1) | Không (cần 6.2 + 6.4 + 6.5 + 6.6) |

**Kết luận:** fix dedup (6.1) sẽ giảm tần suất hiện tượng 2 vì giảm khả năng hash cũ ghi đè hash mới, nhưng **không loại bỏ** race. Muốn triệt để hiện tượng 2 phải fix thêm phần switch (6.2, 6.4, 6.5, 6.6).

---

## 6. Đề xuất fix (chưa implement)

### 6.1. Scope dedup theo session

- Đổi `lastCodeHash` từ giá trị đơn thành **map `sessionId → { hash, updatedAt, tabId? }`**.
- **Fallback cho chat chưa có UUID:** khi `getCurrentSessionId()` trả `null` (chat mới, URL chưa có `/s/<uuid>`), dùng key ghép `__new__:<tabId>:<timestamp-created-at>` — trong đó `timestamp-created-at` là thời điểm content script gán key lần đầu cho chat mới đó. Key này cố định cho tới khi URL chuyển sang session thật, lúc đó migrate sang key `sessionId` thật.
  - Mục đích: tránh việc chat mới (chưa có UUID) ghi đè entry của session cũ trên cùng tab.
  - Khi URL chuyển sang `/s/<uuid>`, migrate entry từ `__new__:*` sang `sessionId` mới và xoá entry cũ.
- **Cleanup entry cũ:** khi content script phát hiện session change (URL pathname đổi khác sessionId đã ghi nhớ), broadcast nội bộ để xoá entry cũ của tab trước đó. Bổ sung cleanup định kỳ (ví dụ giữ 50 entry gần nhất theo `updatedAt`) để tránh map phình to.
- `getRuntimeState` / `setRuntimeState` (content.js) đọc/ghi map này; `PayloadWatcher.copyPayloadIfNeeded` và `handleSwitchPayload` đều tra cứu hash theo `getCurrentSessionId()` hiện tại.
- **Khi `pinnedTabId` đổi:** broadcast message `RUNCTX_RESET_DEDUP` tới content script tab đích. Tab đích xoá entry dedup của session hiện tại (nếu có) trước khi detector chạy tick đầu — tránh dùng hash cũ từ phiên pin trước.

### 6.2. Chặn fallback ambiguity trong `getLastPayloadBlock`

- Nếu có **≥2 block match** và **không block nào có `id` numeric** → trả `null` (không đoán) để watcher chờ payload mới.
- Nếu có **đúng 1 block match** → **vẫn trả fallback** (case YAML payload đơn lẻ phải hoạt động bình thường).
- Nếu có **≥1 block có `id` numeric** → giữ logic hiện tại (chọn id lớn nhất).

### 6.3. Hash switch kèm `target`

- Khi payload là `switch`, hash = `hashText(id + ':' + target)` để tránh collision khi AI reuse cùng id cho target khác.
- Áp dụng thống nhất ở `payload-watcher.js` và `handleSwitchPayload`.

### 6.4. Pause tab nguồn trước khi chuyển

- Trong `handleSwitchTab` (background.js): trước khi set `pinnedTabId = targetTabId`, gửi message `RUNCTX_PAUSE` (hoặc set `pinnedTabId = null` tạm, chờ 1 tick) tới tab nguồn, rồi mới set target.
- Đảm bảo tab nguồn không có tick nào đang chạy khi `pinnedTabId` đổi.

### 6.5. Delay pin cho tới khi tab đích ổn định

- Hiện tại `pinnedTabId` set **trước** khi inject message (background.js). Đổi thứ tự: inject trước, auto-send sau delay, rồi mới set `pinnedTabId = targetTabId`.
- **Trade-off latency:** làm tăng delay switch thêm ~500ms (bằng `switchSendDelayMs`). Cần cân nhắc: có thể giữ set pin sớm nhưng kèm cờ `switching=true` để tab nguồn biết và tự pause.

### 6.6. Guard chống switch lặp

- Trong `handleSwitchPayload`: lưu `lastSwitchAt` + `lastSwitchTarget` trong memory content script.
- Nếu `target` mới **trùng target vừa switch** trong khoảng thời gian ngắn (ví dụ < 3s), **skip** — coi như ăn lại payload cũ.

---

## 7. Edge cases

Ba edge case quan trọng cần lưu ý khi implement fix (đặc biệt 6.1 và 6.2):

### 7.1. Tab reload giữ tabId nhưng session có thể đổi

- Chrome **giữ nguyên `tabId`** khi user reload tab (F5, hoặc `chrome.tabs.reload`).
- Nhưng nếu user reload khi đang ở một chat khác (ví dụ URL đã đổi trước khi reload) → session có thể khác session lúc trước.
- Nếu fix chỉ dùng `tabId` làm key → dedup sai sau reload.
- **Hệ quả cho fix 6.1:** phải dùng `sessionId` làm key chính, `tabId` chỉ là fallback cho chat chưa có UUID. Khi reload, content script load lại state theo sessionId hiện tại → dedup đúng.

### 7.2. Nhiều tab cùng mở 1 session URL

- User có thể mở cùng một chat ở 2 tab (copy URL, mở tab mới).
- Nếu dedup key chỉ là `sessionId` → cả 2 tab cùng đọc/ghi 1 entry → có thể xảy ra tranh chấp: tab A xử lý payload id X (ghi hash X), tab B cũng thấy payload X nhưng entry đã là hash X → tab B bỏ qua (đúng). Nhưng nếu tab B vào sau khi tab A đã ghi, tab B sẽ **không** copy payload X dù user có thể muốn chạy ở tab B.
- **Hệ quả cho fix 6.1:** entry có thể cần thêm chiều `tabId` để phân biệt: key = `sessionId::tabId`. Nhưng như vậy lại làm tăng số entry. Cần quyết định rõ: dedup theo **session** (coi 2 tab là 1 luồng) hay theo **tab** (coi 2 tab là 2 luồng độc lập).
  - Đề xuất: **theo session** là hợp lý cho workflow hiện tại (mỗi chat chỉ nên chạy 1 lần bất kể mở bao nhiêu tab). Nếu sau này cần multi-tab cùng chat chạy độc lập thì mở rộng key.

### 7.3. SPA navigation không reload tab nhưng `location.pathname` thay đổi

- DeepSeek là SPA: khi user click chat khác trong sidebar, `location.pathname` đổi nhưng tab **không reload** và content script **không được re-inject**.
- Content script hiện tại chỉ đọc `getCurrentSessionId()` khi cần → luôn đúng, nhưng state in-memory (`lastCodeHash` trong `content.js`) **không tự reset** khi session đổi.
- **Hệ quả cho fix 6.1:** nếu chỉ dựa vào state in-memory load 1 lần lúc content script init → sai sau SPA navigation. Phải **đọc lại `getCurrentSessionId()` mỗi tick** (regex nhẹ, chạy 700ms/lần không đáng kể), hoặc listen `popstate` + patch `history.pushState` để bắt sự kiện đổi session.
  - Đề xuất: đọc `getCurrentSessionId()` mỗi tick, tra map theo key đó — đơn giản, không cần patch history.

---

## 8. Kiểm thử đề xuất

- **Repro 1:** mở chat A có payload id X, xử lý xong, đóng tab, mở lại chat A ở tab mới — payload phải **không** bị copy lại.
- **Repro 2:** mở chat A, bấm "New chat" (session mới), quay lại chat A — payload cũ phải **không** chạy.
- **Repro 3:** chạy multi-agent dev → reviewer → dev vài vòng, quan sát log — không có lần nào reviewer tự nhảy ngược về dev khi chưa có payload switch mới.
- **Repro 4:** cố tình inject chậm (giả lập AI render chậm) — tab đích không được phát hiện payload switch cũ trong chat.
- **Repro 5:** mở cùng một session URL ở 2 tab. Chạy automation ở 1 tab, tab còn lại phải **không** copy lại payload đã xử lý. Sau đó xác nhận: nếu muốn chạy độc lập ở tab kia thì cần thiết kế lại key (xem edge case 7.2).
- **Repro 6:** mở chat A ở tab T (session S1). Reload tab (vẫn session S1) → payload cũ không chạy lại. Sau đó SPA navigate sang chat B (session S2) **không reload** → payload cũ của chat B không chạy lại; quay lại chat A (S1) → payload cũ của chat A cũng không chạy lại.

---

## 9. Link chéo

- `docs/features-automation-flow.md` — luồng automation tổng quan.
- `docs/features-multi-agent.md` — mô hình dev ↔ reviewer.
- `docs/features-bridge-rpc.md` — giao tiếp extension ↔ bridge.
