# UI (NEW) — Tab Flow

> Redesign tab mặc định. Logic/hành vi giữ nguyên theo `ui-2-flow.md` gốc.

---

## 1. Cấu trúc thị giác mới (top → bottom)

```
┌────────────────────────────────────────┐
│ ⚙ AUTOMATION                           │
│  Enable full automation        [ ● ]   │  ← switch
├────────────────────────────────────────┤
│ QUICK ACTIONS   (chỉ hiện khi OFF)     │
│  [ Copy ]  [ Paste ]  [ Send ]         │  ← 3 nút đều secondary
├────────────────────────────────────────┤
│ 🎯 TAB ROLE                            │
│  [  Dev  ][ Reviewer ]                 │  ← segmented
│  ● Dev (ID: a3f1)                      │  ← role-indicator + mono ID
├────────────────────────────────────────┤
│ 📝 INJECT CONTEXT                      │
│  [ Agent ▾ ]              [ Inject ]   │  ← select + primary btn
├────────────────────────────────────────┤
│ 📌 PIN                                 │
│  [ Pin this tab ]                      │  ← secondary, full width
├────────────────────────────────────────┤
│ 🧹 DANGER ZONE                         │
│  [ Clear clipboard & result ]          │  ← ghost danger
└────────────────────────────────────────┘
```

**Sắp xếp lại hợp lý hơn bản cũ**: Automation lên đầu (vì nó là mode chính), role/inject/pin ở giữa theo mạch setup, Clear xuống cuối như "danger zone".

---

## 2. Chi tiết từng khối

### 2.1 `#manualControls`

- Wrapper có thể giữ `display` điều khiển bởi JS.
- Bên trong: grid 3 cột, gap `--sp-2`.
- `#copyBtn` / `#pasteBtn` / `#sendBtn`: **button secondary** thống nhất:
  - Nền `--bg-2`, border `--border`, text `--text`, `--fs-sm` / 500.
  - Hover: `--bg-3`, border `--border-strong`.
  - **Bỏ icon emoji**, thay bằng text thuần: `Copy` / `Paste` / `Send`.
  - Disabled: opacity 0.45, cursor not-allowed, không đổi màu.
- Section label phía trên: `QUICK ACTIONS` (`--fs-xs` uppercase, `--text-mute`).

### 2.2 Automation

- Row: label + switch.
  - Label: **Automation** (`--fs-md` / 500) + sub "Enable full automation" (`--fs-xs` `--text-mute`).
  - Switch `#automation`: track 34×20px, thumb 16px, track OFF `--border-strong`, ON `--accent`. Không glow.
- Khi ON: `#manualControls` ẩn, `#badge` chuyển trạng thái ON.

### 2.3 Tab Role

- Section header: `TAB ROLE` (uppercase).
- `.role-buttons` → **segmented control**: 1 khối `--bg-2`, radius `--r-md`, padding 2px, 2 nút chia đều.
  - `#setDevBtn`: text `Dev`, `.active` → nền `--bg-1`, text `--text`.
  - `#setReviewerBtn`: text `Reviewer`, tương tự.
  - Bỏ emoji 👨‍💻/🔍, bỏ màu xanh dương khác biệt — **cả 2 nút cùng hệ**, khác nhau chỉ ở trạng thái active.
- `#roleStatus`: mono `--fs-xs`, `--text-dim`.
  - `.role-indicator`: 8px dot.
    - `.dev` → `--accent`.
    - `.reviewer` → `--info`.
    - `.none` → `--text-mute`.
- ID hiển thị trong ngoặc dùng **mono** để tăng cảm giác technical.

### 2.4 Inject Context

- Section header: `INJECT CONTEXT`.
- Row flex: `#injectSelect` (flex 1) + `#injectBtn` (primary).
- `#injectSelect`:
  - Nền `--bg-2`, border `--border`, radius `--r-md`, padding 6px 10px, text `--fs-sm`.
  - Option value giữ nguyên: `agentctx` / `dev` / `reviewer`.
  - Label hiển thị: `Agent` / `Dev` / `Reviewer` (bỏ emoji).
- `#injectBtn`: button primary — nền `--accent`, text trắng, radius `--r-md`, padding 6px 14px, hover `--accent` sáng hơn 6%.

### 2.5 Pin

- `#pinTabBtn`: button secondary full width, text `Pin this tab` / `Unpin this tab`.
- Pinned state (JS set inline) — **map lại màu**:
  - Pinned: `background: var(--accent-soft)`, `border-color: var(--accent)`, text `--text`.
  - Unpinned: `background: var(--bg-2)`, `border-color: var(--border)`.
- Bỏ emoji 📌.

### 2.6 Clear

- Đặt cuối, section header `DANGER` (muted).
- `#clearToolsBtn`: ghost danger — nền trong suốt, border `--border`, text `--danger`.
- Hover: `background: rgba(244,63,94,0.08)`, border `--danger`.
- Text: `Clear clipboard & result`.
- Trong lúc chạy: text `Clearing…`, disabled.

---

## 3. Ràng buộc giữ nguyên

Xem `ui-2-flow.md` §4. Tất cả ID giữ nguyên; class `.active`, `.danger`, `.primary` vẫn dùng nhưng **style mới**.

> ⚠️ Khi đổi text nút (bỏ emoji), cần rà soát nơi JS set `textContent` cho `#clearToolsBtn` (đang set "🧹 Clear" / "⏳ ...") để đổi cho đồng bộ.
