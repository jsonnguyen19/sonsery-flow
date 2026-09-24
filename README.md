# Sonsery Flow - AI Workflow Automation

Công cụ giúp tự động hóa workflow giữa AI Chat (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi) và terminal.

## Cách hoạt động

1. Copy payload từ AI Chat vào clipboard
2. `watchctx` tự động phát hiện, thực thi lệnh
3. Kết quả được copy lại clipboard để dán vào AI Chat

## Setup (end-user)

```bash
python3 scripts/setup.py
```

Script sẽ tạo `venv/`, cài runtime deps, tạo wrapper `run` / `sync` / `run-mobile`
ở project root, và **tự động cấu hình 3 lệnh `watchctx` / `watchctx-sync` /
`watchmobile`** cho shell đang dùng.

### Cơ chế shim trung tâm (portable — move/clone ở đâu cũng chạy)

Alias trong rc file **KHÔNG** trỏ thẳng vào project root. Thay vào đó:

1. Setup tạo 3 **shim trung tâm** (path cố định, không đổi khi move project):
   - POSIX: `~/.config/sonsery/.shims/{run,sync,run-mobile}`
   - Windows: `~/.config/sonsery/bin/{watchctx,watchctx-sync,watchmobile}.bat`
2. Setup ghi **pointer file** `~/.config/sonsery/.state/active-project`
   chứa absolute path của project root hiện tại.
3. Alias/function trong rc file trỏ về shim trung tâm. Shim đọc pointer file
   → `exec` wrapper thực trong project root.

**Hệ quả**: muốn **move/clone project sang thư mục khác**, chỉ cần chạy lại
`python3 scripts/setup.py` **một lần** trong project mới. Setup tự update
pointer file → alias cũ tiếp tục hoạt động. **Không cần sửa `~/.bashrc`,
`~/.zshrc`, hay PowerShell profile.**

- **Linux/macOS/WSL** (bash/zsh/git-bash): ghi alias vào `~/.bashrc`, `~/.zshrc`,
  `~/.bash_profile`
- **Windows**: tạo 2 lớp để gọi được từ mọi nơi:
  1. `watchctx.cmd` + `watchctx-sync.cmd` + `watchmobile.cmd` **ngay trong
     project root** — nhờ Windows ưu tiên `.CMD` trước `.PY`, gõ `watchctx`
     trong project sẽ chạy đúng thay vì mở file `watchctx.py`
  2. Shim `.bat` trong `~\.config\sonsery\bin\` + tự thêm thư mục đó vào
     User PATH (qua registry, không cần admin) — gọi được từ **bất kỳ** thư mục nào

Sau khi setup xong, **mở terminal mới** (để nạp lại config/PATH) và dùng:

```bash
watchctx          # Clipboard watcher + bridge (127.0.0.1:8765)
watchctx-sync     # Đồng bộ prompts vào extension
watchmobile       # Mobile remote — Cloudflare Tunnel + server + QR (mặc định)
watchmobile --local  # Mobile remote — chỉ LAN (cùng WiFi)
```

Hoặc chạy trực tiếp trong project:

```bash
./run             # Chạy watchctx (Linux/macOS/WSL)
./run-mobile      # Chạy mobile server + tunnel (Linux/macOS/WSL)
.\run.bat         # Chạy watchctx (Windows)
.\run-mobile.bat  # Chạy mobile server + tunnel (Windows)
```

> `watchmobile` cần `cloudflared` (tự cài: `bash mobile/install_cloudflared.sh`
> hoặc `brew install cloudflared`). Chưa có thì dùng `watchmobile --local`.

> Trên Linux/macOS/WSL, alias được đánh dấu bằng comment
> `# >>> sonsery-flow watchctx alias >>>` trong rc file, trỏ về `.shims/`.
> Trên Windows, shim `.bat` nằm trong thư mục riêng đã thêm vào PATH.
> Cả hai cơ chế đều **idempotent** — chạy lại setup nhiều lần không bị trùng lặp,
> và alias thủ công cũ (nếu có) sẽ tự động được comment lại.
>
> **Move/clone project?** Chạy `python3 scripts/setup.py` trong project mới
> để update pointer file. Nếu `venv/` bị move cùng và shebang gãy, setup sẽ
> cảnh báo → xóa `venv/` và chạy lại setup để tạo mới.
>
> **Lưu ý về pointer file**: nếu shim báo `Project root khong ton tai`,
> nghĩa là pointer đang trỏ tới path đã bị xóa/move. Chạy lại setup trong
> project mới để fix.

## Setup (dev)

```bash
pnpm install      # Cài dev deps (husky pre-commit hook tự cài qua "prepare")
pnpm setup        # Tạo .venv-test/, cài requirements-dev.txt
pnpm check        # lint + format check + typecheck + test
```

Pre-commit hook (husky + lint-staged) tự chạy ESLint + Prettier cho file JS/CSS/HTML
thuộc `runctx-extension/`, và ruff check + format cho file `.py` được staged.

Chi tiết xem [`scripts/README.md`](scripts/README.md).

## Sử dụng

```bash
./run             # Chạy clipboard watcher + HTTP bridge
./sync            # Đồng bộ prompts vào extension
```

## Chrome Extension

Cài extension từ thư mục `runctx-extension/`:
- Mở `chrome://extensions/`
- Bật Developer mode
- Load unpacked → chọn `runctx-extension/`
- Shortcut: `Ctrl+Shift+Space`

## Cấu trúc

- `watchctx.py` — entrypoint (facade): clipboard watcher + HTTP bridge
- `runctx_core.py` — entrypoint (facade): xử lý payload
- `runctx/` — package chính
- `runctx-extension/` — Chrome extension
- `scripts/` — setup scripts (xem `scripts/README.md`)
- `prompts/` — template prompts
- `tests/python/` — pytest test suite

## Yêu cầu

- Python 3.8+
- Chrome/Edge
