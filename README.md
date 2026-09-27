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
ở project root. Sau đó:

```bash
./run             # Chạy watchctx (clipboard watcher + HTTP bridge)
./sync            # Đồng bộ prompts vào extension
./run-mobile      # Mobile remote server
```

### Alias (tuỳ chọn — user tự cấu hình)

Setup **KHÔNG** tự ghi alias vào rc file. Bạn tự thêm alias/function vào
shell config nếu muốn gõ `watchctx` từ bất kỳ thư mục nào.

**Linux/macOS/WSL (bash/zsh)** — thêm vào `~/.bashrc` hoặc `~/.zshrc`:

```bash
alias watchctx='/duong/dan/toi/sonsery-flow/run'
alias watchctx-sync='/duong/dan/toi/sonsery-flow/sync'
alias watchmobile='/duong/dan/toi/sonsery-flow/run-mobile'
```

Hoặc dạng function (linh hoạt hơn, không hard-code wrapper):

```bash
watchctx()      { python3 '/duong/dan/toi/sonsery-flow/watchctx.py' "$@"; }
watchctx-sync() { python3 '/duong/dan/toi/sonsery-flow/sync-prompts.py' "$@"; }
```

**Windows (PowerShell)** — thêm vào `$PROFILE`:

```powershell
function watchctx      { & "C:\duong\dan\sonsery-flow\run.bat" @args }
function watchctx-sync { & "C:\duong\dan\sonsery-flow\sync.bat" @args }
function watchmobile   { & "C:\duong\dan\sonsery-flow\run-mobile.bat" @args }
```

Xem thêm ví dụ trong [`examples/`](examples/) (`zshrc.example`, `bashrc.example`,
`profile.ps1.example`, `config.fish.example`, `cmdrc.example.bat`).

> `watchmobile` cần `cloudflared` (tự cài: `bash mobile/install_cloudflared.sh`
> hoặc `brew install cloudflared`). Chưa có thì dùng `watchmobile --local`.

> Sau khi thêm alias, **mở terminal mới** (hoặc `source ~/.zshrc` /
> `. ~/.bashrc`) để nạp lại config.

## Thông tin tool

```bash
pnpm about                     # hoặc: python3 scripts/about.py
```

In ra version, project root, đường dẫn extension để Load unpacked, ports HTTP
bridge, và danh sách lệnh có sẵn.

## Setup (dev)

```bash
pnpm install       # Cài dev deps (husky pre-commit hook tự cài qua "prepare")
pnpm setup:dev     # Tạo .venv-test/, cài requirements-dev.txt
pnpm check         # lint + format check + typecheck + test
```

End-user chỉ cần `pnpm setup` (hoặc `python3 scripts/setup.py`) như ở section
trên. Pre-commit hook (husky + lint-staged) tự chạy ESLint + Prettier cho file JS/CSS/HTML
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
