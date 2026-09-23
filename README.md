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

Script sẽ tạo `venv/`, cài runtime deps, tạo wrapper `run` / `sync`,
và **tự động cấu hình alias `watchctx` / `watchctx-sync`** cho shell đang dùng
(bash/zsh/git-bash trên Linux/macOS/WSL, PowerShell trên Windows).

Sau khi setup xong, mở terminal mới và dùng:

```bash
watchctx          # Chạy từ bất kỳ thư mục nào
watchctx-sync     # Đồng bộ prompts vào extension
```

Hoặc chạy trực tiếp trong project:

```bash
./run             # Chạy watchctx
./sync            # Đồng bộ prompts vào extension
```

> Alias được đánh dấu bằng comment `# >>> sonsery-flow watchctx alias >>>` trong rc file,
> nên chạy lại setup nhiều lần không bị trùng lặp.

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
