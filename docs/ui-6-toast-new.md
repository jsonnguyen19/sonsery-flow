# UI (NEW) — In-Tab Toast System

> Thiết kế hệ thống Toast thông báo hiển thị trên trang AI chat (`runctx-extension/utils/toast.js`).

---

## 1. Vấn đề của toast cũ

- **Bố cục cồng kềnh**: Header chữ to "Sonsery Flow" chiếm diện tích vô ích ở mọi toast.
- **Kiểu dáng lỗi thời (phèn)**: Dải màu `borderLeft: 4px` thô kệch phong cách alert cũ, text căn giữa (center), nền xanh slate `rgba(15, 23, 42, 0.96)`.
- **Animation cứng**: Drop 8px đơn điệu.

---

## 2. Triết lý thiết kế mới

- **Tối giản, trực diện (Sonner / Raycast style)**: Bỏ tiêu đề thừa thãi, tập trung vào message nội dung.
- **Cấu trúc ngang (Row Flex)**: `[ Status Indicator / Spinner ] [ Message Content ]`.
- **Dark Neutral & Mảnh mai**:
  - Nền: `rgba(17, 17, 19, 0.92)` kèm `backdrop-filter: blur(12px)`.
  - Viền: 1px `rgba(255, 255, 255, 0.08)` hoặc `#27272a`.
  - Bo góc: `8px` (`--r-md`).
  - Đổ bóng: `0 8px 24px rgba(0, 0, 0, 0.45)`.
- **Typography**: 12.5px, weight 500, color `#f4f4f5`, font mono nhẹ cho các con số/ID.
- **Status Dot thay thế dải viền to**:
  - `success`: dot `#10b981` (emerald)
  - `warn`: dot `#f59e0b` (amber)
  - `error`: dot `#f43f5e` (rose)
  - `info`: dot `#6366f1` (indigo)
- **Sticky Toast (Processing)**: Dot có hiệu ứng pulse nhịp thở hoặc mini ring spinner mềm mại thay vì đứng im.

---

## 3. Ràng buộc kỹ thuật (API giữ nguyên 100%)

- Module: `window.__RUNCTX__`.
- Hàm `window.__RUNCTX__.shouldShowToasts()`
- Hàm `window.__RUNCTX__.showToast(message, variant = "info")`
- Hàm `window.__RUNCTX__.showStickyToast(id, message, variant = "info")`
- Hàm `window.__RUNCTX__.hideStickyToast(id)`
- Root element id: `#runctx-bridge-toast-root`.
