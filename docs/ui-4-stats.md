# UI — Tab Stats

> Thống kê token theo session + số thao tác. Dữ liệu tự refresh mỗi 5s khi tab đang mở.

---

## 1. Vị trí & container

- Wrapper: `<div id="tab-stats" class="tab-content">`.
- `renderTokenStats()` chạy khi: click tab Stats, panel interval 5s (nếu tab active), và sau khi `resetTokenSession()`.

---

## 2. Thành phần

### 2.1 Stats grid (`.stats-grid`)

Grid 2 cột, gap 10px. Các ô `.stat` (padding 10px, border, radius 14px, background rgba):

- **This Session** — `grid-column: span 2`.
  - Label nhỏ muted: "This Session".
  - Giá trị lớn (18px/800): `#sessionTokens` — tổng token session hiện tại (`state.session`).
- **Input**
  - Label: "Input".
  - `#inputTokens` — `<số> (P%)`, sub span 11px muted.
  - `.stat-bar` chứa `#inputBar` (`.fill.input`), width = `inputPct%`. Màu `#a78bfa`. Khi 0% → thêm class `.zero` → màu `#334155`.
- **Output**
  - Label: "Output".
  - `#outputTokens` — `<số> (P%)`.
  - `.stat-bar` chứa `#outputBar` (`.fill.output`), width = `outputPct%`. Màu `#34d399`. Khi 0% → class `.zero`.
- Cách tính %: `input / (input+output)`, `output / (input+output)`; nếu tổng = 0 → dùng 1 để tránh chia 0.

### 2.2 Operations row

- Row có border-top.
- Label: **Operations** / sub `#opCount` — "N total operations".
- Bên phải: `#avgTokens` — "N avg" (14px/600), = `round(session / operations.length)` hoặc 0.

### 2.3 Reset button

- `.btn-group` chứa `#resetTokensBtn` `.action-btn danger` — "🔄 Reset Session".
- Bấm → `confirm("Reset session token count?")` → `resetTokenSession()` → reset `session`, `input`, `output`, `operations = []`, `sessionStart = Date.now()` → `renderTokenStats()`.
- KHÔNG reset `total` (tổng all-time).

---

## 3. Nguồn dữ liệu

- Storage key: `tokenTracking`.
- Shape: `{ total, session, input, output, operations: [], sessionStart }`.
- `operations` là mảng các bản ghi thao tác (được push bởi background khi nhận `RUNCTX_TRACK_PAYLOAD`).
- Ước lượng token: `estimateTokens(text) = max(1, ceil(len/4))` (trong `popup/tokens.js`).

---

## 4. Ràng buộc cho redesign

- Giữ các ID: `sessionTokens`, `inputTokens`, `outputTokens`, `inputBar`, `outputBar`, `opCount`, `avgTokens`, `resetTokensBtn`.
- `.stat-bar .fill` phải giữ width động (JS set inline). Có thể đổi màu/hình dạng nhưng cần class `.input` / `.output` / `.zero`.
- Cấu trúc `.stats-grid` hiện dùng `grid-column: span 2` cho ô đầu — nếu đổi layout phải cập nhật inline style hoặc CSS tương ứng.
