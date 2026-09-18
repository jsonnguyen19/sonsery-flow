# UI — Component Library (Style Guide)

> Hướng dẫn viết CSS cho component trong side panel. Đây là **style guide thực hành** — mọi tab mới phải theo. Token định nghĩa ở `popup/base.css`, quy ước tổng ở `ui-0-checklist.md`.

---

## 1. Nguyên tắc chung

1. **Không hard-code hex** trong component. Luôn dùng token (`var(--accent)`, `var(--bg-2)`...).
2. **Prefix class theo tab**: `.proj-*`, `.term-*`, `.skill-*`, `.stat-*`. Không thêm class global mới nếu không thực sự dùng ở ≥2 tab.
3. **Radius**: input/button `--r-md`, item nhỏ trong container `--r-sm`, container `--r-md`, badge/dot `--r-full`. **Không vượt `--r-lg`** (12px) trừ card cha.
4. **Border 1px** `--border` (mặc định) hoặc `--border-strong` (hover/emphasis). Không border 2px.
5. **Transition 100–160ms ease**. Không dùng >200ms trừ animation đặc biệt.
6. **Focus**: `border-color: var(--accent)` + `box-shadow: 0 0 0 1px var(--accent)`. Không dùng outline ngoài.
7. **Không glow** (trừ ngoại lệ `.term-live-dot.on` — xem `ui-8-terminal-tab.md` §3.2).

---

## 2. Layout primitives

### 2.1 Row (label + control)

Dùng cho mọi dòng "label bên trái, control bên phải".

```css
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
}
.label { display: grid; gap: 2px; }
.label strong { font-size: var(--fs-md); font-weight: 500; }
.label span   { font-size: var(--fs-xs); color: var(--text-mute); }
```

```html
<div class="row">
  <div class="label">
    <strong>Automation</strong>
    <span>Enable full automation</span>
  </div>
  <label class="switch"><input type="checkbox"><span class="slider"></span></label>
</div>
```

### 2.2 Section header + divider

```css
.section-header {
  font-size: var(--fs-xs);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-mute);
  font-weight: 600;
  margin-bottom: var(--sp-2);
}
.section-divider {
  border-top: 1px solid var(--border);
  padding-top: var(--sp-4);
}
```

- Dùng `.section-divider` giữa các nhóm trong cùng tab content.
- Nếu content tự có `gap` (grid/flex), `.section-header` đứng đầu nhóm là đủ.

### 2.3 Grid 2 cột / 3 cột

```css
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-2); }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: var(--sp-2); }
```

---

## 3. Button variants (`.action-btn`)

Base + modifier. **Chỉ 1 base class**, không tạo class mới.

```css
.action-btn {
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font: 500 var(--fs-sm)/1 var(--font-sans);
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.action-btn:hover:not(:disabled) { background: var(--bg-3); border-color: var(--border-strong); }
.action-btn:disabled { opacity: 0.45; cursor: not-allowed; }
```

| Variant | Khi dùng | Visual |
|---|---|---|
| (mặc định) | Secondary — Copy, Paste, Pin, Refresh | `--bg-2` + border `--border` |
| `.primary` | Primary action DUY NHẤT trong section — Inject, Save | nền `--accent`, text trắng |
| `.danger` | Destructive — Clear, Reset, Discard | nền trong suốt, text + border `--danger` |
| `.pinned` | Toggle state "đang ghim" (JS set) | nền `--accent-soft`, border `--accent` |
| `.active` | Toggle state active (như tab) | nền `--bg-1`, border `--border-strong` |

**Quy tắc**: trong 1 hàng/section, chỉ **tối đa 1 nút `.primary`**. Nhiều primary → mất phân cấp.

### 3.1 Button group

```css
.btn-group { display: flex; gap: var(--sp-2); }
.btn-group .action-btn { flex: 1; }
```

Dùng cho 2-3 nút ngang hàng (Copy/Paste/Send).

---

## 4. Segmented control

Dùng khi chọn 1 trong N mode liên tục (Dev/Reviewer, Git/Tree/Search).

**KHÁC switch** (bật/tắt boolean), **KHÁC tabs** (điều hướng view).

```css
.segmented {
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
.segmented button {
  flex: 1;
  padding: 6px 10px;
  border: none;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-dim);
  font: 500 var(--fs-sm)/1 var(--font-sans);
  cursor: pointer;
  transition: all 140ms ease;
}
.segmented button:hover { color: var(--text); }
.segmented button.active {
  background: var(--bg-1);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-1);
}
```

Các biến thể hiện có: `.role-buttons`, `.proj-subtabs`, `.proj-seg-control`.
**Khi tạo mới**: tái dùng pattern (không copy 100%, nhưng giữ công thức: container `--bg-2` + padding 2px + `--r-md`; button transparent + `.active` → `--bg-1` + shadow).

---

## 5. Switch (boolean toggle)

Dùng cho ON/OFF đơn thuần.

```css
.switch { position: relative; width: 36px; height: 20px; flex-shrink: 0; }
.switch input { display: none; }
.slider {
  position: absolute; inset: 0; cursor: pointer;
  background: var(--border-strong);
  border-radius: var(--r-full);
  transition: background 160ms ease;
}
.slider::before {
  content: ""; position: absolute;
  top: 2px; left: 2px; width: 16px; height: 16px;
  background: #fff; border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0,0,0,0.3);
  transition: transform 160ms ease;
}
input:checked + .slider { background: var(--accent); }
input:checked + .slider::before { transform: translateX(16px); }
```

HTML:
```html
<label class="switch"><input id="automation" type="checkbox"><span class="slider"></span></label>
```

---

## 6. Select & input

### 6.1 Select

```css
select {
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font-size: var(--fs-sm);
  cursor: pointer;
}
select:hover { border-color: var(--border-strong); background: var(--bg-3); }
select:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
```

**Quy tắc**: option value **KHÔNG đổi**, chỉ đổi text hiển thị. Xem `ui-5-settings.md` §2.2.

### 6.2 Text input

```css
input[type="text"] {
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg-2);
  color: var(--text);
  font-size: var(--fs-sm);
}
input[type="text"]:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
```

---

## 7. Card / Stat / Viewer

### 7.1 Card cơ bản

```css
.card-item {
  padding: var(--sp-3);
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
```

### 7.2 Stat card (Tab Stats)

Xem `stats.css`. Recipe:
- Container `.stats-grid` (2 cột, gap `--sp-2`).
- Ô `.stat`: nền `--bg-2`, border `--border`, radius `--r-md`, padding `--sp-3`.
- Label `.stat-title`: uppercase, `--fs-xs`, `--text-mute`.
- Số `.stat-value`: mono, weight 600.
- Ô rộng: thêm class `.wide` → `grid-column: span 2`, số `--fs-xl`.
- Bar `.stat-bar` height 4px + `.fill.input/.output/.zero`.

### 7.3 Viewer card (Tab Project / Terminal)

Dùng cho vùng nội dung có header + tools + body scroll.

```css
.viewer-card {
  display: flex; flex-direction: column;
  flex: 1; min-height: 0;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  overflow: hidden;
}
.viewer-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 10px;
  background: var(--bg-2);
  border-bottom: 1px solid var(--border);
  font-size: var(--fs-xs);
}
.viewer-body {
  flex: 1; min-height: 0; overflow: auto;
  font-size: var(--fs-xs);
}
```

Tool button trong header: `.viewer-tool-btn` — padding 2px 7px, `--fs-*` cỡ 10px, radius `--r-sm`, border `--border`, nền `--bg-3`. Active → `--accent-soft` + `--accent`.

Xem `project.css` (`.proj-viewer-*`) làm reference đầy đủ.

---

## 8. Badge / Dot / Indicator

### 8.1 Badge header (ON/OFF)

```css
.badge {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 2px 8px;
  border-radius: var(--r-full);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  border: 1px solid var(--border);
}
.badge::before {
  content: ""; width: 6px; height: 6px; border-radius: 50%;
  background: currentColor;
}
.badge.on { color: var(--success); border-color: rgba(16,185,129,0.3); background: rgba(16,185,129,0.1); }
.badge.off { color: var(--text-mute); background: var(--bg-2); }
```

### 8.2 Status dot

```css
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.dot.dev      { background: var(--accent); }
.dot.reviewer { background: var(--info); }
.dot.none     { background: var(--text-mute); }
```

### 8.3 Liveness dot (glow — ngoại lệ)

Chỉ `.term-live-dot.on`. Không dùng cho component khác.

---

## 9. Skill / List row

Dùng cho danh sách row phẳng (không phải card rời).

```css
.list {
  display: flex; flex-direction: column;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  overflow: hidden;
}
.list-item {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  transition: background 120ms ease;
}
.list-item:last-child { border-bottom: none; }
.list-item:hover { background: var(--bg-3); }
```

Reference: `skills.css` (`.skill-item`).

---

## 10. Checklist khi thêm tab mới

1. Đặt `data-tab="<name>"`, content `id="tab-<name>"` trong `popup.html`.
2. Tạo file `popup/<name>.css`, prefix `.name-*` cho mọi class riêng.
3. Tạo file `popup/<name>.js`, expose `setup<Name>Tab()` vào `window.__RUNCTX_POPUP__`.
4. Thêm `<link>` CSS **sau** `buttons.css` (theo thứ tự load hiện tại — xem `ui-0-checklist.md` §3).
5. Thêm `<script>` JS **sau** `tabs.js`, **trước** `popup.js`.
6. `popup.js` gọi `setup<Name>Tab()` với guard `if`.
7. `tabs.js` đăng ký `#tab-<name>` (thường là generic — không cần sửa nếu đã loop qua `.tab-btn`).
8. Viết doc `docs/ui-N-<name>.md` theo template `ui-2-flow.md`.
9. Update `ui-0-checklist.md` §3 load order (CSS + JS).
10. Test dark-only, width ~360–400px.

---

## 11. Anti-patterns (KHÔNG làm)

- ❌ Emoji rải rác trong heading/section (dùng text uppercase hoặc icon đơn sắc).
- ❌ Nút primary với glow (`box-shadow` màu accent).
- ❌ Border-left 4px màu (kiểu alert cũ).
- ❌ Radius > `--r-lg` (12px) cho component.
- ❌ Hard-code `#38bdf8` (cyan cũ) hoặc bất kỳ hex nào không qua token.
- ❌ Font weight 700/800 (max 600).
- ❌ Đổi option value `<select>` khi redesign.
- ❌ Nhiều primary button trong 1 section.
- ❌ Transition > 200ms cho hover.
