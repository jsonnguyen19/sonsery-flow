# UI — In-Tab Toast System

> Design of the Toast notification system displayed on the AI chat page (`runctx-extension/utils/toast.js`).

---

## 1. Problems with the old toast

- **Bulky layout**: A large "Sonsery Flow" title header wastes space on every toast.
- **Dated style (cheap)**: A rough `borderLeft: 4px` color strip, old alert style, centered text, slate-blue background `rgba(15, 23, 42, 0.96)`.
- **Stiff animation**: A monotonous 8px drop.

---

## 2. New design philosophy

- **Minimal, direct (Sonner / Raycast style)**: Drop the unnecessary title, focus on the message content.
- **Row Flex structure**: `[ Status Indicator / Spinner ] [ Message Content ]`.
- **Dark Neutral & Thin**:
  - Background: `rgba(17, 17, 19, 0.92)` with `backdrop-filter: blur(12px)`.
  - Border: 1px `rgba(255, 255, 255, 0.08)` or `#27272a`.
  - Corner rounding: `8px` (`--r-md`).
  - Shadow: `0 8px 24px rgba(0, 0, 0, 0.45)`.
- **Typography**: 12.5px, weight 500, color `#f4f4f5`, light mono for numbers/IDs.
- **Status Dot instead of a thick border strip**:
  - `success`: dot `#10b981` (emerald)
  - `warn`: dot `#f59e0b` (amber)
  - `error`: dot `#f43f5e` (rose)
  - `info`: dot `#6366f1` (indigo)
- **Sticky Toast (Processing)**: The dot has a breathing pulse effect or a soft mini ring spinner instead of standing still.

---

## 3. Technical constraints (API 100% unchanged)

- Module: `window.__RUNCTX__`.
- Function `window.__RUNCTX__.shouldShowToasts()`
- Function `window.__RUNCTX__.showToast(message, variant = "info")`
- Function `window.__RUNCTX__.showStickyToast(id, message, variant = "info")`
- Function `window.__RUNCTX__.hideStickyToast(id)`
- Root element id: `#runctx-bridge-toast-root`.
