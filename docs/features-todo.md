# Sonsery Flow — Feature TODO

> Đọc nhanh để phát triển. Mô tả tính năng, không đi sâu kỹ thuật.
> Ngày tạo: 2026-09-13 · Phiên bản: v0.6.2

---

## Tầng 1 — Nền tảng (làm trước, mở khóa mọi thứ khác)

### 1. Bridge RPC
- **Là gì:** Cho phép extension hỏi backend trực tiếp (kiểu "cho tui git status") và nhận kết quả ngay, thay vì chỉ poll kết quả cuối.
- **Vì sao cần:** Mọi tính năng UI tương tác (Project tab, @mention, search) đều cần cái này. Không có thì không làm được gì.

### 2. Tool mới (chỉ đọc, an toàn)
- **Git:** xem status, diff, log, branch.
- **List / Tree:** xem cây thư mục.
- **Search / Grep:** tìm file theo tên hoặc nội dung.
- **Stat:** thông tin nhanh 1 file.
- **Vì sao cần:** Là "nguyên liệu" cho Project tab và @mention.

### 3. @mention file trong chat input
- **Là gì:** Gõ `@` trong ô chat của AI web → hiện danh sách file/folder → click là chèn vào ngay tại vị trí đang gõ. Giống Copilot/Cursor.
- **Vì sao cần:**
  - Hiện tại inject context ghi đè toàn bộ ô chat, đang gõ dở là mất hết.
  - Chèn tại chỗ, giữ nguyên phần đã gõ.
  - Là tính năng dễ gây "wow" để quay demo / launch.

---

## Tầng 2 — Tạo khác biệt rõ (đáng làm)

### 4. Tab Project — Git panel
- **Là gì:** Trong extension có tab xem git: status, diff, log, branch, bằng nút bấm.
- **Vì sao cần:** Hạn chế phải switch về code editor, tập trung code trong browser.

### 5. Tab Project — File tree + Viewer
- **Là gì:** Xem cây file của project, click 1 file là đọc được nội dung ngay.
- **Vì sao cần:** Tiện xem AI vừa sửa file gì mà không cần mở editor.

### 6. Quick file search
- **Là gì:** Ô tìm kiếm file nhanh (gõ vài ký tự là ra).
- **Vì sao cần:** Dùng chung với @mention, tìm file nhanh không cần nhớ đường dẫn.

### 7. Add context nâng cấp
- **Là gì:** Pin file/folder vào context của phiên làm việc. AI luôn thấy các file đang pin, không cần inject lại.
- **Vì sao cần:** Biến inject 1 lần thành context động, dùng lâu dài.

### 8. Diff preview trước khi apply
- **Là gì:** Trước khi AI ghi/sửa file, hiện preview thay đổi để user duyệt.
- **Vì sao cần:** An toàn, tránh AI phá code. Đây là tính năng tạo niềm tin để bán.

---

## Tầng 3 — Giữ chân người dùng (nuôi subscription)

### 9. Undo / Rollback theo phiên
- **Là gì:** Tự động lưu snapshot trước mỗi lần ghi/sửa file. Cần thì rollback lại.
- **Vì sao cần:** Cứu mạng user. Lý do chính đáng để trả phí hàng tháng.

### 10. Lịch sử payload / result
- **Là gì:** Log lại mọi payload đã chạy và kết quả, xem lại / chạy lại được.
- **Vì sao cần:** Debug dễ, rất hợp với tab Stats hiện có.

### 11. Multi-project workspace
- **Là gì:** Mở nhiều project cùng lúc, switch qua lại nhanh.
- **Vì sao cần:** Bản Free giới hạn 1 project → đây là lý do rõ ràng để nâng cấp Pro.

### 12. Cloud prompt / context sync
- **Là gì:** Đồng bộ prompt và context lên cloud, dùng nhiều máy.
- **Vì sao cần:** Đã ghi trong pricing Pro, cần làm thật để justify subscription.

### 13. Terminal output viewer
- **Là gì:** Xem output của shell command ngay trong tab Project.
- **Vì sao cần:** Bổ trợ tab Project, giảm switch sang terminal.

---

## Tầng 4 — Làm sau (nice-to-have)

| # | Tính năng | Gói |
|---|---|---|
| 14 | Custom tool — user tự định nghĩa tool mới | Team+ |
| 15 | Team shared prompt library + admin dashboard | Team |
| 16 | Adapter cho Cursor / Windsurf | Pro+ |
| 17 | Usage analytics dashboard | Team |
| 18 | Voice → payload | Sau |

---

## Thứ tự triển khai đề xuất

**Sprint 1 — Nền tảng**
1. Bridge RPC
2. Tool git / list / search (chỉ đọc)
3. Tab Project skeleton: Git status + File tree

**Sprint 2 — Tính năng bán**
4. @mention trong chat input
5. Diff preview trước khi apply

**Sprint 3 — Giữ chân**
6. Undo / Rollback + lịch sử payload
7. Multi-project + license key

---

## Ghi chú

- Ba tính năng quyết định doanh thu: **@mention** (demo viral), **Diff preview** (niềm tin để trả tiền), **Multi-project** (ép nâng cấp Pro).
- Phải làm **Bridge RPC trước** — không có nó thì Project tab và @mention không chạy được đúng cách.
- @mention khó hơn tưởng tượng vì mỗi AI web dùng editor khác nhau — cần làm riêng cho từng site (ChatGPT / Claude / Gemini / DeepSeek).
