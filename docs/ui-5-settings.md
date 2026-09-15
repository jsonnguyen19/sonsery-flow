# UI — Tab Settings

> Cấu hình chung: toast, speed, môi trường (shell/tech stack/package manager), giới hạn response.

---

## 1. Vị trí & container

- Wrapper: `<div id="tab-settings" class="tab-content">`.
- Auto-save: mọi select/checkbox lưu ngay khi `change` (không có nút Save).
- `loadSettingsToUI()` chạy khi `render()` và sau 100ms khi panel init.

---

## 2. Thành phần

### 2.1 Show Toasts

- Row: label **Show Toasts** / sub "Show/hide toast notifications during automation".
- Switch `#showToasts` (checkbox, default checked).
- Change → lưu `showToasts` (boolean) vào storage.
- `toastInTab()` trong `helpers.js` check key này trước khi hiển thị toast.

### 2.2 Automation Speed

- Row: label **Automation Speed** / sub "Adjust polling & delay timing".
- Select `#speedModeSelect`:
  - `slow` — "🐢 Slow" (factor 1.5).
  - `normal` — "⚡ Normal" (factor 1.0, default).
  - `fast` — "🚀 Fast" (factor 0.5).
- Change → `saveSpeedMode(value)` ghi `speedMode` vào storage.
- Factor được dùng bởi content script (`utils/speed.js`) và `background.js` để scale interval polling.

### 2.3 Environment Context

Section có border-top, heading "🌍 Environment Context". Gồm 3 select:

- **Shell** — `#shellSelect`:
  - `auto` "🔍 Auto-detect" (default), `bash`, `zsh`, `powershell`, `cmd`, `gitbash`.
  - Label: "Shell" / sub "Default shell for commands".
- **Tech Stack** — `#techStackSelect`:
  - `auto`, `node`, `react`, `vue`, `angular`, `python`, `dotnet`, `go`, `rust`, `java`, `php`, `ruby`, `other`.
  - Label: "Tech Stack" / sub "Primary language/framework".
- **Package Manager** — `#pmSelect`:
  - `auto`, `npm`, `pnpm`, `yarn`, `pip`, `poetry`, `pipenv`, `dotnet`, `go`, `cargo`, `gradle`, `maven`, `composer`, `bundler`, `other`.
  - Label: "Package Manager" / sub "npm, pnpm, yarn, poetry, pip, etc.".

Các select này ghi vào `envSettings` (merge với giá trị cũ). Khi inject context, `buildEnvironmentContext()` tạo suffix:

```
\n\n[ENV: shell=<name>, stack=<name>, pm=<name>, maxResponse=<n>]
```

- Chỉ thêm phần tử khi giá trị **khác `auto`** (hoặc maxResponse > 0).
- Nếu không có gì → trả chuỗi rỗng (không append).

### 2.4 Response Limit

Section con có border-top, heading "📏 Response Limit".

- Row: label **Max Response Length** / sub "Limit AI response length".
- Select `#maxResponseLength`:
  - `0` — "♾️ Unlimited" (default).
  - `300`, `600`, `1000`.
- Lưu vào `envSettings.maxResponseLength` (parse int, default 0).
- Được append vào `[ENV: ...]` dưới dạng `maxResponse=<n>` khi > 0.

---

## 3. Storage shape

`envSettings` = `{ shell, techStack, packageManager, autoInject, maxResponseLength }`.

- `autoInject` hiện có trong default nhưng UI chưa expose (giữ nguyên để không phá logic).
- Default khi chưa có gì: `{ shell: 'auto', techStack: 'auto', packageManager: 'auto', autoInject: true }`.
- `maxResponseLength` được thêm vào khi user đổi select tương ứng.

`speedMode` là key riêng (không nằm trong `envSettings`), default `normal`.

---

## 4. Ràng buộc cho redesign

- Giữ ID: `showToasts`, `speedModeSelect`, `shellSelect`, `techStackSelect`, `pmSelect`, `maxResponseLength`.
- Option `value` phải khớp map trong `settings.js` (`getShellDisplay`, `getTechDisplay`, `getPmDisplay`) và trong `background.js` (speed factors).
- Không đổi cơ chế auto-save sang nút Save trừ khi cập nhật `setupSettingsAutoSave()`.
- `buildEnvironmentContext()` chỉ đọc các giá trị khác `auto` — nếu thêm option mới phải cập nhật cả 2 phía (UI + hàm này).
