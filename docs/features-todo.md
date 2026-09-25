# Sonsery Flow — Feature TODO

> Đọc nhanh để phát triển. Mô tả tính năng, không đi sâu kỹ thuật.
> Ngày tạo: 2026-09-13 · Cập nhật: 2026-09-24 · Phiên bản: v0.7.0

**Chú thích trạng thái:** ✅ xong · 🔶 một phần · ⬜ chưa làm

---

## Tầng 1 — Nền tảng (đã xong)

### 1. Bridge RPC ✅
- **Là gì:** Cho phép extension hỏi backend trực tiếp (kiểu "cho tui git status") và nhận kết quả ngay, thay vì chỉ poll kết quả cuối.
- **Trạng thái:** Đã có. `runctx/bridge.py` expose `/rpc`, `runctx/rpc.py` validate path, `runctx/dispatcher.py` map 10 tool. Extension gọi qua `services/rpc-client.js` → `transports/http-bridge.js` → `background.js` (`RUNCTX_BRIDGE_RPC`).

### 2. Tool mới (chỉ đọc, an toàn) ✅
- **Git:** status, diff, log, branch.
- **List / Tree:** xem cây thư mục (depth limit + excluded dirs).
- **Search / Grep:** tìm file theo tên (glob) hoặc nội dung (rg fallback grep).
- **Stat:** thông tin nhanh 1 file.
- **Read:** đọc nội dung file (range theo dòng).
- **Trạng thái:** Đã có hết trong `runctx/readonly.py`. Wrapper đầy đủ trong `services/rpc-client.js` (kể cả `readFile`, `gitDiff`, `gitBranch`).

### 3. @mention file trong chat input 🔶
- **Là gì:** Gõ `@` trong ô chat của AI web → hiện danh sách file/folder → click là chèn vào ngay tại vị trí đang gõ. Giống Copilot/Cursor.
- **Trạng thái:** **Core đã xong** (`mention/core.js` 27KB) — có `formatFileForInsert`, `mapLangFromExt`, `pickFence`, warn cho file >8KB, RPC bridge, test vitest (`mention/__tests__/core.test.js`). **Còn thiếu:** adapter cho từng site (ChatGPT / Claude / Gemini / DeepSeek) — mới có `_mention-template.js` khung.

---

## Tầng 2 — Tạo khác biệt rõ (đã xong)

### 4. Tab Project — Git panel ✅
- **Là gì:** Trong extension có tab xem git: status, diff, log, branch, bằng nút bấm.
- **Trạng thái:** Đã có. `popup/project.js` parse staged/unstaged/untracked + branch badge; diff viewer tô màu; log/branch render danh sách; click file → diff/view.

### 5. Tab Project — File tree + Viewer ✅
- **Là gì:** Xem cây file của project, click 1 file là đọc được nội dung ngay.
- **Trạng thái:** Đã có. Tree collapsible + depth L1/L2/L3/All + expand-all; click file → `RpcClient.readFile` → viewer có line number.

### 6. Quick file search ✅
- **Là gì:** Ô tìm kiếm file nhanh (gõ vài ký tự là ra).
- **Trạng thái:** Đã có. 2 mode Name (glob) / Grep (content), chạy global qua `handle_search`. Click kết quả → mở file trong viewer.

### 7. Add context nâng cấp 🔶
- **Là gì:** Pin file/folder vào context của phiên làm việc. AI luôn thấy các file đang pin, không cần inject lại.
- **Trạng thái:** **Mention 1 lần đã có** (chèn nội dung file vào composer). **Pin dạng context động** (tự inject vào mọi prompt) chưa làm — hiện chỉ có `#pinTabBtn` để pin tab trong watcher, không phải pin file.

---

## Tầng 3 — Giữ chân người dùng

### 8. Lịch sử payload / result ✅
- **Là gì:** Log lại mọi payload đã chạy và kết quả, xem lại / chạy lại được.
- **Trạng thái:** Đã có MVP. Backend: `runctx/history.py` (ring buffer file JSON, atomic write, thread-safe, cap configurable 20–1000, default 100). Hook tại `runctx/watcher.py` sau `_publish_result`. 4 RPC tool: `get_history` (list summary, có pagination), `get_history_detail` (full row), `clear_history`, `set_history_cap`. UI: tab History (secondary — rơi vào overflow ⋯ khi popup <450px), list row + click mở detail drawer, nút Refresh/Clear all. Settings có ô History Cap.
- **Không làm (chủ ý, MVP):** nút Re-copy payload (đại ca chốt bỏ). Filter/search theo tool/status/time.
- **Scale path:** nếu >1000 rows hoặc cần filter mạnh → chuyển sang SQLite (schema hiện tại đủ metadata).

### 9. License key gate ⬜
- **Là gì:** Check license key (LemonSqueezy API) khi khởi động + định kỳ 7 ngày, offline grace 14 ngày.
- **Vì sao cần:** Pricing `SF-SO-` / `SF-MT-` / `SF-UP-` đã định nghĩa, nhưng **chưa có code check** — đây là blocker doanh thu.

### 10. Diff preview trước khi apply ⬜
- **Là gì:** Chặn payload `replace`/`write` trước khi ghi file, hiện diff cho user duyệt.
- **Trạng thái:** Chưa làm. Xem `docs/ui-7-project.md` §9.1 để biết chi tiết.

---

## Tầng 4 — Làm sau (nice-to-have)

| # | Tính năng | Gói | Trạng thái |
|---|---|---|---|
| 11 | Terminal output viewer (nhúng vào Project) | — | ⬜ (tab Terminal riêng đã có) |
| 12 | Custom tool — user tự định nghĩa tool mới | Team+ | ⬜ |
| 13 | Team shared prompt library + admin dashboard | Team | ⬜ |
| 14 | Adapter cho Cursor / Windsurf | Pro+ | ⬜ |
| 15 | Cloud prompt / context sync | Pro | ⬜ |
| 16 | Usage analytics dashboard | Team | ⬜ (design: `features-analytics.md`) |
| 17 | Voice → payload | Sau | ⬜ |

### Tầng 5 — Đề xuất mới (2026-09-24)

| # | Tính năng | Gói | Trạng thái | Doc |
|---|---|---|---|---|
| 18 | Shell dry-run — chặn command nguy hiểm, confirm trước khi chạy | **Pro** | ⬜ design | `features-shell-dryrun.md` |
| 19 | Custom Skills — user tự thêm/sửa/xoá skill qua UI tab Skills | **Pro** | ⬜ design | `features-custom-skills.md` |
| 20 | Local LLM Adapter (Ollama / LM Studio) — fallback khi hết quota | **Pro** | ⬜ design | `features-local-llm-adapter.md` |
| 21 | Adapter Health Monitor — tự phát hiện adapter vỡ khi web AI đổi DOM | Pro | ⬜ note | (chưa có doc) |

> **Ghi chú phân gói (2026-09-25):** Ranh giới Free/Pro chốt cứng tại
> [`free-edition.md`](free-edition.md). Ba mục #18–20 đã chuyển từ Free → **Pro**
> để giữ Free tối giản, funnel rõ. Lý do chi tiết xem `free-edition.md` §4.

---

## Thứ tự triển khai đề xuất (còn lại)

| Ưu tiên | Việc | Trạng thái |
|---|---|---|
| P0 | **License key gate** | ⬜ Chặn doanh thu |
| P1 | **@mention adapter** cho ChatGPT / Claude / Gemini / DeepSeek | 🔶 Core xong |
| P1 | **Shell dry-run** (#18) | ⬜ design |
| P2 | **Custom Skills UI** (#19) | ⬜ design |
| P2 | Pin file context động | ⬜ |
| P2 | **Payload Analytics** (#16) | ⬜ design |
| P3 | **Local LLM Adapter** (#20) | ⬜ design |
| P3 | **Adapter Health Monitor** (#21) | ⬜ note |
| — | ~~**Diff preview** trước khi apply~~ | ✅ |
| — | ~~**Lịch sử payload/result**~~ | ✅ |
| — | ~~**Sub-run Manager**~~ | ✅ (verify 2026-09-24) |

---

## Ghi chú

- Bridge RPC đã chạy end-to-end với 10 tool — nền tảng cho mọi tính năng UI tương tác.
- Tab Project v0.7.0 **vượt skeleton gốc**: có history nav, visual viewer, tree collapsible, file content viewer.
- Tab Terminal (log viewer) đã có, xem `docs/ui-terminal-logs.md`.
- @mention khó hơn tưởng tượng vì mỗi AI web dùng editor khác nhau — core xong, chỉ còn adapter site-specific.
