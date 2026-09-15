# UI (NEW) — Tab Stats

> Chuyển sang dạng **số liệu kỹ thuật**: số dùng mono, label uppercase nhỏ, bar mảnh.

---

## 1. Layout mới

```
┌──────────────────────────────────────┐
│ THIS SESSION                         │
│ 12,480                               │  ← mono, --fs-xl
├──────────────────┬───────────────────┤
│ INPUT            │ OUTPUT            │
│ 3,210  (26%)     │ 9,270  (74%)      │
│ ▬▬▬▬░░░░░░░░░░░  │ ▬▬▬▬▬▬▬▬▬▬░░░░░   │
├──────────────────┴───────────────────┤
│ OPERATIONS                           │
│ 42 total                     210 avg │
├──────────────────────────────────────┤
│ [ Reset session ]                    │
└──────────────────────────────────────┘
```

---

## 2. Chi tiết

### 2.1 `.stats-grid`

- Grid 2 cột, gap `--sp-2`.
- Ô `.stat`:
  - Nền `--bg-2`, border `--border`, radius `--r-md`, padding `--sp-3`.
  - **Bỏ padding 10px + radius 14px** cũ.
- Ô "This Session": `grid-column: span 2` (giữ nguyên hành vi).
  - Label: `THIS SESSION` — `--fs-xs` uppercase, `--text-mute`, letter-spacing 0.06em.
  - `#sessionTokens`: `--fs-xl` / 600 / mono / `--text`. Hiển thị số có phân cách nghìn (nếu JS chưa format → giữ raw, nhưng style mono đủ "technical").
- Ô Input/Output:
  - Label: `INPUT` / `OUTPUT` (uppercase, `--fs-xs`, `--text-mute`).
  - `#inputTokens` / `#outputTokens`: `--fs-md` / 600 / mono / `--text`. Phần `(P%)` dùng `<span>` `--fs-xs` `--text-mute`.
  - `.stat-bar`: height 4px, radius `--r-full`, nền `--bg-3`, `overflow: hidden`, margin-top 6px.
  - `.fill.input`: nền `--accent` (indigo) — **bỏ `#a78bfa`**.
  - `.fill.output`: nền `--success` (emerald) — giữ tinh thần `#34d399` nhưng map về token.
  - `.fill.zero`: nền `--border-strong` (thay `#334155`).

### 2.2 Operations row

- Border-top `--border`, padding-top `--sp-3`, margin-top `--sp-3`.
- Label: `OPERATIONS` uppercase `--fs-xs` `--text-mute`.
- `#opCount`: `--fs-sm` `--text-dim` — "42 total operations".
- `#avgTokens`: `--fs-md` / 600 / mono / `--text` — "210 avg".

### 2.3 Reset button

- `#resetTokensBtn`: ghost danger (giống Clear bên Flow), full width.
- Text: `Reset session`.
- Bỏ emoji 🔄.

---

## 3. Ràng buộc giữ nguyên

- ID: `sessionTokens`, `inputTokens`, `outputTokens`, `inputBar`, `outputBar`, `opCount`, `avgTokens`, `resetTokensBtn`.
- Class: `.stats-grid`, `.stat`, `.stat-bar`, `.fill.input`, `.fill.output`, `.fill.zero`.
- JS set `width` inline cho `.fill` — **không đổi**.
- `grid-column: span 2` cho ô đầu — giữ, có thể thay bằng CSS class `.stat.wide` nếu muốn sạch hơn (nhớ update HTML tương ứng).
