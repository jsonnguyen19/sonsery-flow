# Hướng dẫn cài đặt Sonsery AI Workflow trên Windows

## Cách 1: Sử dụng WSL (khuyến nghị)

Nếu bạn đã có WSL với Ubuntu/Debian:

1. **Cài đặt các dependencies:**
```bash
sudo apt update
sudo apt install -y python3 python3-pip git tree ripgrep
```

2. **Clone project:**
```bash
git clone <your-repo> ~/sonsery
cd ~/sonsery
```

3. **Cấu hình:**
```bash
# Tạo symlink cho các script
mkdir -p ~/.config/sonsery
cp watchctx.py ~/.config/sonsery/

# Thêm vào ~/.zshrc
cat >> ~/.zshrc << 'EOF'
export SONSERY_CONFIG_DIR=~/sonsery
source $SONSERY_CONFIG_DIR/ai-dev-agent.zsh
source $SONSERY_CONFIG_DIR/ai-dev-help.zsh
source $SONSERY_CONFIG_DIR/ai-dev-workflow.zsh
source $SONSERY_CONFIG_DIR/watchctx.zsh
EOF

# Reload Zsh
source ~/.zshrc
```

4. **Sử dụng:**
```bash
# Trong WSL terminal
watchctx          # Chạy watch mode
stagedctx         # Copy staged changes
changesctx        # Copy unstaged changes
treectx           # Copy tree
smartctx query    # Smart search
```

## Cách 2: Native Windows (CMD / PowerShell)

### Yêu cầu:
- Python 3.8+
- Git for Windows
- Ripgrep (optional)
- Tree (optional)

### Cài đặt:

1. **Cài Python:**
   - Download từ [python.org](https://python.org)
   - Nhớ chọn "Add Python to PATH" khi cài đặt

2. **Cài Git:**
   - Download từ [git-scm.com](https://git-scm.com)
   - Chọn "Git from command line and also from 3rd-party software"

3. **Cài Ripgrep (optional):**
```powershell
# Dùng Chocolatey
choco install ripgrep

# Hoặc download từ: https://github.com/BurntSushi/ripgrep/releases
```

4. **Cài Tree (optional):**
   - Download từ: https://gnuwin32.sourceforge.net/packages/tree.htm
   - Thêm vào PATH

5. **Clone project:**
```powershell
git clone <your-repo> C:\sonsery
cd C:\sonsery
```

6. **Tạo alias cho các lệnh:**

**Trong PowerShell:**
```powershell
# Thêm vào $PROFILE (profile của PowerShell)
function watchctx { python C:\sonsery\watchctx.py }
function stagedctx { python C:\sonsery\ctx.py stagedctx }
function changesctx { python C:\sonsery\ctx.py changesctx }
function treectx { python C:\sonsery\ctx.py treectx @args }
function smartctx { python C:\sonsery\ctx.py smartctx @args }
function cnctx { python C:\sonsery\ctx.py cnctx @args }
function stagechanges { python C:\sonsery\ctx.py stagechanges }
function undochanges { python C:\sonsery\ctx.py undochanges }
function runctx { python C:\sonsery\ctx.py runctx }
function helpctx { python C:\sonsery\ctx.py helpctx }
```

**Trong CMD (Command Prompt):**
```cmd
@echo off
:: Tạo file C:\sonsery\aliases.cmd
set SONSERY_HOME=C:\sonsery

:: Các alias
watchctx.bat
stagedctx.bat
changesctx.bat
treectx.bat
smartctx.bat
cnctx.bat
stagechanges.bat
undochanges.bat
runctx.bat
helpctx.bat
```

**Trong WSL Zsh:**
```bash
# Thêm vào ~/.zshrc
export SONSERY_CONFIG_DIR=~/sonsery
export PATH=$SONSERY_CONFIG_DIR:$PATH

# Alias cho Windows-compatible commands
alias stagedctx='python3 ~/sonsery/ctx.py stagedctx'
alias changesctx='python3 ~/sonsery/ctx.py changesctx'
alias treectx='python3 ~/sonsery/ctx.py treectx'
alias smartctx='python3 ~/sonsery/ctx.py smartctx'
alias cnctx='python3 ~/sonsery/ctx.py cnctx'
alias stagechanges='python3 ~/sonsery/ctx.py stagechanges'
alias undochanges='python3 ~/sonsery/ctx.py undochanges'
alias runctx='python3 ~/sonsery/ctx.py runctx'
alias helpctx='python3 ~/sonsery/ctx.py helpctx'
```

## Sử dụng

### Cơ bản:
```bash
# Lấy staged changes
stagedctx

# Lấy unstaged changes
changesctx

# Lấy tree
# WSL: treectx . 3
# Windows: treectx . 3

# Smart search
smartctx "authentication"

# Stage all changes
stagechanges

# Undo changes
undochanges

# Clean context files
cnctx
```

### Workflow với AI:

1. **Start watch mode:**
```bash
watchctx
```

2. **Copy AI payload** từ clipboard
3. **AI sẽ tự động detect và chạy**
4. **Kết quả** được copy ngược lại clipboard

### Khắc phục sự cố:

1. **Lỗi clipboard trên WSL:**
```bash
# Cài xclip hoặc xsel
sudo apt install xclip
# Hoặc
sudo apt install xsel
```

2. **Lỗi "python not found":**
```bash
# WSL: python3 thay vì python
# Windows: thêm python vào PATH
```

3. **Lỗi git:**
```bash
# Ensure git is installed and in PATH
git --version
```

4. **Lỗi tree không có sẵn:**
```bash
# WSL
sudo apt install tree

# Windows: download từ GNUWin32
```

## Lưu ý đa nền tảng

- **WSL + Zsh:** Sử dụng script gốc (nhanh nhất)
- **WSL + Bash:** Dùng `ctx.sh`
- **PowerShell:** Dùng `ctx.ps1` hoặc `ctx.py`
- **CMD:** Dùng `ctx.bat` hoặc `ctx.py`

## Chạy watchctx trên Windows

```powershell
# PowerShell
python C:\sonsery\watchctx.py

# Hoặc dùng wrapper
watchctx
```

Lưu ý: `watchctx.py` sử dụng `powershell.exe` cho clipboard operations, nên nó hoạt động tốt trên Windows native.

---

**Happy coding with Sonsery AI workflow! 🚀**
