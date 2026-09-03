# Sonsery Flow - AI Workflow Automation

Công cụ giúp tự động hóa workflow giữa AI Chat (ChatGPT, Claude, Gemini, DeepSeek) và terminal.

## Cách hoạt động

1. Copy payload từ AI Chat vào clipboard
2. `watchctx` tự động phát hiện, thực thi lệnh
3. Kết quả được copy lại clipboard để dán vào AI Chat

## Setup nhanh

```bash
# Clone và cài đặt
python3 setup.py

# Thêm alias vào ~/.bashrc hoặc ~/.zshrc
alias watchctx='$PWD/run'
```

## Sử dụng

```bash
watchctx          # Chạy clipboard watcher
./sync            # Đồng bộ prompts vào extension
```

## Chrome Extension

Cài extension từ thư mục `runctx-extension/`:
- Mở `chrome://extensions/`
- Bật Developer mode
- Load unpacked → chọn `runctx-extension/`
- Shortcut: `Ctrl+Shift+Space`

## Yêu cầu

- Python 3.8+
- Chrome/Edge
