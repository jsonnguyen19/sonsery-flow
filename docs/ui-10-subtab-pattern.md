# UI — Sub-tab Pattern

> Khi nào cần sub-tab, khi nào không. Áp dụng cho tab có nhiều "mode" hiển thị khác nhau (Tab Project: Git/Tree/Search).

---

## 1. Phân biệt 3 tầng điều hướng

| Tầng | Component | Khi nào dùng | Ví dụ |
|---|---|---|---|
| **Tab chính** | `.tabs` + `.tab-btn` | Điều hướng **view cấp cao**, thay đổi toàn bộ nội dung panel | Flow / Project / Terminal / Skills / Stats / Settings |
| **Sub-tab** | `.proj-subtabs` + `.proj-subtab-btn` | Chia **mode trong 1 tab**, mỗi mode là 1 panel riêng | Git / Tree / Search (trong Tab Project) |
| **Segmented** | `.proj-seg-control` / `.role-buttons` | Chọn **option nhỏ trong 1 panel**, không đổi panel | Depth L1/L2/L3/All; Staged/Unstaged; Dev/Reviewer |

**Quy tắc:**
- Nếu đổi sub-tab → **toàn bộ panel nội dung thay đổi** → dùng sub-tab.
- Nếu đổi segmented → **panel giữ nguyên, chỉ đổi filter/view nhỏ** → dùng segmented.
- Nếu tab chỉ có 1 chế độ hiển thị → **không cần sub-tab**.

---

## 2. Cấu trúc visual

### 2.1 Tab chính (`.tabs`)

- Container: `margin: var(--sp-3) var(--sp-4) 0`, padding 3px, nền `--bg-2`, border `--border`, radius `--r-md`.
- Button: padding 6px 8px, `--fs-sm`, weight 500.
- Active: nền `--bg-1`, text `--text`, shadow `--shadow-1`.

### 2.2 Sub-tab (`.proj-subtabs`)

**Khác biệt có chủ đích:**

| Thuộc tính | Tab chính | Sub-tab |
|---|---|---|
| Radius container | `--r-md` (8px) | `--r-md` |
| Radius button | `--r-sm` (6px) | `--r-sm` |
| Font size button | `--fs-sm` (12px) | `--fs-xs` (11px) |
| Padding button | 6px 8px | 5px 8px |
| Gap container | 2px | 2px |
| Padding container | 3px | 2px |
| Margin ngoài | `var(--sp-3) var(--sp-4) 0` | 0 (nằm trong tab content) |
| Weight active | (không set, 500) | 600 |
| Gap giữa icon + text | — | 4px |

→ Sub-tab **nhỏ hơn** tab chính 1 bậc để tạo phân cấp thị giác rõ ràng.

### 2.3 CSS recipe

```css
.proj-subtabs {
  flex-shrink: 0;
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
}
.proj-subtab-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 8px;
  border: none;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-weight: 500;
  cursor: pointer;
  transition: all 120ms ease;
}
.proj-subtab-btn:hover { color: var(--text); background: var(--bg-3); }
.proj-subtab-btn.active {
  background: var(--bg-1);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-1);
}
```

### 2.4 Panel tương ứng

```css
.proj-panel { display: none; flex-direction: column; gap: var(--sp-2); }
.proj-panel.active { display: flex; flex-shrink: 0; }
```

- Mỗi panel có `id="proj-panel-<name>"`.
- Chỉ panel của sub-tab đang active có `.active`.
- Panel **không scroll riêng** — scroll nằm ở viewer card bên dưới (nếu có).

---

## 3. Khi nào KHÔNG cần sub-tab

- Tab chỉ có 1 chế độ (Tab Flow, Skills, Stats, Settings) → không cần.
- Tab có 2-3 nút hành động độc lập (không phải mode) → dùng `.btn-group`.
- Tab có option nhỏ (filter, sort, depth) → dùng `.proj-seg-control`.

**Ví dụ:** Tab Terminal chỉ có **một** chế độ xem log → không có sub-tab. Các action (Clear/Copy/Auto-scroll) là `.term-actions` — row button, không phải mode.

---

## 4. State management

- JS dùng **cùng pattern** như tab chính: event delegation trên container sub-tabs, toggle `.active` cho button + panel.
- Xem `popup/project.js` để reference (`switchSubtab(name)`).
- **Không** lưu state sub-tab vào storage — khi mở lại panel, mặc định sub-tab đầu tiên.
- Khi đổi tab chính, sub-tab **giữ nguyên** state cũ (không reset) — tránh mất context user.

---

## 5. Ràng buộc

- Sub-tab **luôn nằm trong** `#tab-<name>` (không ra ngoài card chính).
- Prefix class theo tab (`.proj-subtab-*`, không dùng `.subtab-*` global).
- Không dùng emoji trong sub-tab label (giống tab chính).
- Nếu sub-tab ≥5 cái → cân nhắc lại kiến trúc (nên tách thành tab chính).

---

## 6. Reference thực tế

- `popup/project.css` §"Sub-tabs / mode switcher" — pattern đầy đủ.
- `popup/project.js` — logic `switchSubtab`, `switchGitView` (segmented trong Git).
- `docs/ui-7-project.md` §3 — cấu trúc tab Project.
