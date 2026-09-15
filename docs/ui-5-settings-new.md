# UI (NEW) — Tab Settings

> Settings theo nhóm, dùng select native style hoá. Bỏ emoji trong label option.

---

## 1. Cấu trúc nhóm

```
┌──────────────────────────────────────────┐
│ GENERAL                                  │
│  Show toasts                  [ ● ]      │
│  Automation speed        [ Normal ▾ ]    │
├──────────────────────────────────────────┤
│ ENVIRONMENT                              │
│  Shell                   [ Auto ▾ ]      │
│  Tech stack              [ Auto ▾ ]      │
│  Package manager         [ Auto ▾ ]      │
├──────────────────────────────────────────┤
│ RESPONSE                                 │
│  Max response length     [ 600 ▾ ]       │
└──────────────────────────────────────────┘
```

- Mỗi nhóm: section header uppercase `--fs-xs` `--text-mute`, cách nhau `--sp-4` bằng border-top.
- Mỗi row: label (trái) + control (phải), `align-items: center`, gap `--sp-3`.
- Sub text dưới label: `--fs-xs` `--text-mute` (giữ nếu cần, có thể bỏ để gọn).

---

## 2. Component

### 2.1 Switch `#showToasts`

- Như switch Automation (track 34×20, thumb 16, ON `--accent`).
- Không glow.

### 2.2 Select (5 cái)

- Style chung:
  - Nền `--bg-2`, border `--border`, radius `--r-md`.
  - Padding 6px 10px, `--fs-sm`, text `--text`.
  - Focus: ring `--accent`.
  - `appearance: none` + custom arrow SVG (mono, `--text-mute`).
- `#speedModeSelect`:
  - Option label mới: `Slow` / `Normal` / `Fast` — **bỏ emoji 🐢⚡🚀**.
  - Value giữ: `slow` / `normal` / `fast`.
- `#shellSelect`: label `Auto-detect` / `Bash` / `Zsh` / `PowerShell` / `Cmd` / `Git Bash` — bỏ emoji 🔍.
- `#techStackSelect`: `Auto` / `Node` / `React` / `Vue` / `Angular` / `Python` / `.NET` / `Go` / `Rust` / `Java` / `PHP` / `Ruby` / `Other`.
- `#pmSelect`: `Auto` / `npm` / `pnpm` / `yarn` / `pip` / `poetry` / `pipenv` / `.NET` / `Go` / `Cargo` / `Gradle` / `Maven` / `Composer` / `Bundler` / `Other`.
- `#maxResponseLength`: `Unlimited` (value `0`) / `300` / `600` / `1000` — bỏ emoji ♾️.

> ⚠️ **Value giữ nguyên tuyệt đối.** Chỉ đổi text hiển thị (bỏ emoji, chuẩn hoá hoa/thường).

---

## 3. Ràng buộc giữ nguyên

- ID: `showToasts`, `speedModeSelect`, `shellSelect`, `techStackSelect`, `pmSelect`, `maxResponseLength`.
- Option value khớp map trong `settings.js` và `background.js`.
- Auto-save on `change` — **không đổi** sang nút Save.
- `envSettings` shape giữ nguyên; `buildEnvironmentContext()` không đổi.

---

## 4. Ghi chú thẩm mỹ

- Settings là nơi dễ "lỏ" nhất — nên **ít màu nhất**: chỉ switch dùng accent khi ON, select trung tính hoàn toàn.
- Khoảng cách dọc giữa các nhóm nên rộng (`--sp-5`) để không bí.
- Không dùng border trái màu, không dùng icon màu.
