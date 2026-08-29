# Sonsery AI Workflow - Windows Support

## Quick Start

### 1. Clone repository
```bash
git clone <your-repo> C:\sonsery
cd C:\sonsery
```

### 2. Cài dependencies
```powershell
# Kiểm tra Python
python --version
# Nếu chưa có, download từ python.org

# Kiểm tra Git
git --version
# Nếu chưa có, download từ git-scm.com
```

### 3. Setup
```powershell
# Chạy setup script (nếu có)
python setup_windows.py

# Hoặc thủ công:
Copy-Item watchctx.py -Destination ~\.config\sonsery\
```

### 4. Sử dụng
```powershell
# Chạy watch mode
python watchctx.py

# Hoặc dùng các lệnh context
python ctx.py stagedctx
python ctx.py treectx . 2
python ctx.py smartctx "search term"
```

## Cross-Platform Commands

| Command | WSL/Zsh | Windows | Description |
|---------|---------|---------|-------------|
| `stagedctx` | ✓ | ✓ | Copy staged diff |
| `changesctx` | ✓ | ✓ | Copy unstaged diff |
| `treectx` | ✓ | ✓ | Copy tree structure |
| `smartctx` | ✓ | ✓ | Smart context search |
| `watchctx` | ✓ | ✓ | Watch for payloads |
| `runctx` | ✓ | ✓ | Execute payload |
| `stagechanges` | ✓ | ✓ | Git add all |
| `undochanges` | ✓ | ✓ | Git restore |
| `cnctx` | ✓ | ✓ | Clean context files |
| `helpctx` | ✓ | ✓ | Show help |

## Architecture

```
Sonsery AI Workflow
├── watchctx.py          # Main daemon (cross-platform)
├── ctx.py               # Wrapper commands (cross-platform)
├── ctx.bat              # Windows CMD wrapper
├── ctx.ps1              # Windows PowerShell wrapper
├── ctx.sh               # WSL/Linux/Mac wrapper
├── ai-dev-*.zsh         # Original Zsh scripts
├── prompts/             # AI prompts
└── e2e/                 # Test files
```

## Các lệnh tương đương

### WSL (Zsh)
```bash
stagedctx --output
changesctx --output
treectx . 2 --output
smartctx "function" --output
```

### Windows (PowerShell)
```powershell
python ctx.py stagedctx --output
python ctx.py changesctx --output
python ctx.py treectx . 2 --output
python ctx.py smartctx "function" --output
```

### Windows (CMD)
```cmd
ctx stagedctx --output
ctx changesctx --output
ctx treectx . 2 --output
ctx smartctx "function" --output
```

## Tính năng mới

### 1. Cross-platform clipboard
- **Windows:** PowerShell `Get-Clipboard` / `Set-Clipboard`
- **WSL/Linux:** `xclip` hoặc `xsel`
- **macOS:** `pbpaste` / `pbcopy`

### 2. Fallback commands
- Nếu `tree` không có sẵn → dùng `find` hoặc `dir`
- Nếu `rg` không có sẵn → dùng `grep` hoặc `findstr`

### 3. Unicode support
- UTF-8 encoding cho tất cả platforms
- Xử lý 
 line endings

## Troubleshooting

### Clipboard không hoạt động trên WSL
```bash
sudo apt install xclip
# Hoặc
export DISPLAY=:0
```

### Lỗi encoding trên Windows
```powershell
# Set PowerShell encoding
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
```

### PATH issues
```powershell
# Add Python scripts to PATH
$env:Path += ";C:\sonsery"
# Add to profile
[Environment]::SetEnvironmentVariable("Path", $env:Path + ";C:\sonsery", "User")
```

---

**Cross-platform ready! Clone và chạy ngay trên Windows, WSL, hay Linux. 🎉**
