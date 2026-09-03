#!/usr/bin/env python3
"""
Setup script cho dự án Sonsery Flow
Cài đặt môi trường và dependencies tự động
"""

import os
import sys
import subprocess
import platform
import venv
from pathlib import Path
import shutil
import json


class Setup:
    def __init__(self):
        self.project_root = Path(__file__).parent.absolute()
        self.venv_dir = self.project_root / "venv"
        self.venv_bin = self.venv_dir / ("Scripts" if platform.system() == "Windows" else "bin")
        self.python = self.venv_bin / ("python.exe" if platform.system() == "Windows" else "python")
        self.pip = self.venv_bin / ("pip.exe" if platform.system() == "Windows" else "pip")
        
    def log(self, msg, level="INFO"):
        print(f"[{level}] {msg}")
    
    def run_cmd(self, cmd, cwd=None, env=None):
        """Chạy lệnh và trả về output"""
        try:
            result = subprocess.run(
                cmd,
                shell=True,
                cwd=cwd or self.project_root,
                env=env or os.environ,
                check=True,
                capture_output=True,
                text=True
            )
            return result.stdout.strip()
        except subprocess.CalledProcessError as e:
            self.log(f"Lệnh thất bại: {cmd}", "ERROR")
            self.log(f"Output: {e.stdout}", "ERROR")
            self.log(f"Lỗi: {e.stderr}", "ERROR")
            raise
    
    def check_python(self):
        """Kiểm tra phiên bản Python"""
        self.log("Kiểm tra Python...")
        try:
            output = subprocess.check_output(["python3", "--version"], text=True)
            version = output.strip().split()[1]
            major, minor = map(int, version.split('.')[:2])
            if major < 3 or (major == 3 and minor < 8):
                self.log(f"Cần Python 3.8+, bạn đang dùng {version}", "ERROR")
                return False
            self.log(f"Python {version} OK")
            return True
        except Exception:
            self.log("Không tìm thấy python3, thử python...", "WARN")
            try:
                output = subprocess.check_output(["python", "--version"], text=True)
                version = output.strip().split()[1]
                major, minor = map(int, version.split('.')[:2])
                if major < 3 or (major == 3 and minor < 8):
                    self.log(f"Cần Python 3.8+, bạn đang dùng {version}", "ERROR")
                    return False
                self.log(f"Python {version} OK")
                return True
            except Exception:
                self.log("Không tìm thấy Python. Cần cài Python 3.8+", "ERROR")
                return False
    
    def create_venv(self):
        """Tạo virtual environment"""
        if self.venv_dir.exists():
            self.log(f"Virtual env đã tồn tại tại {self.venv_dir}", "INFO")
            return True
        
        self.log("Tạo virtual environment...")
        try:
            venv.create(self.venv_dir, with_pip=True)
            self.log(f"Virtual env đã tạo tại {self.venv_dir}")
            return True
        except Exception as e:
            self.log(f"Lỗi tạo virtual env: {e}", "ERROR")
            return False
    
    def install_pip_deps(self):
        """Cài đặt dependencies qua pip"""
        self.log("Cài đặt dependencies Python...")
        
        # Các thư viện cần thiết
        deps = [
            "pyyaml>=6.0",
            "requests>=2.28.0"
        ]
        
        # Cài đặt từ requirements.txt nếu có
        req_file = self.project_root / "requirements.txt"
        if req_file.exists():
            self.log("Tìm thấy requirements.txt, cài đặt...")
            self.run_cmd(f'"{self.pip}" install -r "{req_file}"')
            return True
        
        # Cài đặt từng thư viện
        for dep in deps:
            self.log(f"Cài đặt {dep}...")
            self.run_cmd(f'"{self.pip}" install {dep}')
        
        self.log("Dependencies đã cài đặt")
        return True
    
    def create_wrapper_scripts(self):
        """Tạo script wrapper để chạy các tool"""
        self.log("Tạo script wrapper...")
        
        wrapper_content = '''#!/usr/bin/env python3
import sys
import subprocess
from pathlib import Path

project_root = Path(__file__).parent.absolute()
venv_python = project_root / "venv" / ("Scripts" if sys.platform == "win32" else "bin") / "python"

if not venv_python.exists():
    print("Virtual environment not found. Run: python setup.py")
    sys.exit(1)

# Run the tool with the virtual environment's python
cmd = [str(venv_python)] + sys.argv[1:]
subprocess.run(cmd)
'''
        
        tools = ["watchctx.py", "runctx_core.py", "sync-prompts.py"]
        for tool in tools:
            tool_path = self.project_root / tool
            if not tool_path.exists():
                continue
            
            tool_name = Path(tool).stem
            wrapper_path = self.project_root / tool_name
            if platform.system() == "Windows":
                wrapper_path = wrapper_path.with_suffix(".bat")
                content = f'''@echo off
set PYTHONPATH=%CD%\\venv\\Lib\\site-packages;%PYTHONPATH%
"%~dp0venv\\Scripts\\python.exe" "%~dp0{tool}" %*
'''
            else:
                content = f'''#!/bin/bash
PYTHONPATH="$PWD/venv/lib/python3.*/site-packages:$PYTHONPATH"
"$PWD/venv/bin/python" "$PWD/{tool}" "$@"
'''
            
            with open(wrapper_path, 'w', encoding='utf-8') as f:
                f.write(content)
            
            # Thêm execute permission cho Unix
            if platform.system() != "Windows":
                os.chmod(wrapper_path, 0o755)
            
            self.log(f"  Tạo wrapper: {wrapper_path}")
        
        return True
    
    def setup_chrome_extension(self):
        """Hướng dẫn cài đặt Chrome extension"""
        self.log("")
        self.log("=" * 60)
        self.log("CHROME EXTENSION")
        self.log("=" * 60)
        self.log("Để cài đặt extension:")
        self.log("1. Mở Chrome và vào chrome://extensions/")
        self.log("2. Bật 'Developer mode'")
        self.log("3. Chọn 'Load unpacked' và chọn thư mục runctx-extension/")
        self.log("4. Extension sẽ xuất hiện với tên 'Sonsery Flow'")
        self.log(f"   Path: {self.project_root / 'runctx-extension'}")
        self.log("5. Shortcut mặc định: Ctrl+Shift+Space")
        self.log("=" * 60)
        return True
    
    def setup_hooks(self):
        """Tạo script run để chạy các lệnh nhanh"""
        self.log("Tạo script run...")
        
        if platform.system() == "Windows":
            run_script = self.project_root / "run.bat"
            content = f'''@echo off
cd /d "%~dp0"
"venv\\Scripts\\python.exe" watchctx.py %*
'''
        else:
            run_script = self.project_root / "run"
            content = f'''#!/bin/bash
cd "$(dirname "$0")"
"$PWD/venv/bin/python" watchctx.py "$@"
'''
        
        with open(run_script, 'w', encoding='utf-8') as f:
            f.write(content)
        
        if platform.system() != "Windows":
            os.chmod(run_script, 0o755)
        
        self.log(f"  Tạo script run: {run_script}")
        
        # Script sync prompts
        if platform.system() == "Windows":
            sync_script = self.project_root / "sync.bat"
            content = f'''@echo off
cd /d "%~dp0"
"venv\\Scripts\\python.exe" sync-prompts.py %*
'''
        else:
            sync_script = self.project_root / "sync"
            content = f'''#!/bin/bash
cd "$(dirname "$0")"
"$PWD/venv/bin/python" sync-prompts.py "$@"
'''
        
        with open(sync_script, 'w', encoding='utf-8') as f:
            f.write(content)
        
        if platform.system() != "Windows":
            os.chmod(sync_script, 0o755)
        
        self.log(f"  Tạo script sync: {sync_script}")
        
        return True
    
    def create_readme(self):
        """Tạo README nếu chưa có"""
        readme_path = self.project_root / "README.md"
        if readme_path.exists():
            return True
        
        self.log("Tạo README.md...")
        content = f"""# Sonsery Flow

Công cụ quản lý clipboard và tự động hóa AI workflow.

## Cài đặt

```bash
# Clone dự án
git clone <repo-url>
cd sonsery-flow

# Chạy setup (tự động cài dependencies)
python3 setup.py
```

## Sử dụng

### Chạy watchctx
```bash
./run           # Linux/macOS
run.bat         # Windows
```

### Đồng bộ prompts
```bash
./sync          # Linux/macOS
sync.bat        # Windows
```

### Cài đặt Chrome Extension

1. Mở Chrome, vào `chrome://extensions/`
2. Bật Developer mode
3. Chọn Load unpacked
4. Chọn thư mục `{self.project_root / 'runctx-extension'}`

## Cấu trúc dự án

- `runctx_core.py` - Core engine xử lý payload
- `watchctx.py` - Clipboard watcher và HTTP bridge
- `sync-prompts.py` - Đồng bộ prompts vào extension
- `runctx-extension/` - Chrome extension
- `prompts/` - Template prompts

## Yêu cầu

- Python 3.8+
- Chrome/Edge browser

## License

MIT
"""
        with open(readme_path, 'w', encoding='utf-8') as f:
            f.write(content)
        self.log(f"  Tạo {readme_path}")
        return True
    
    def run(self):
        """Chạy setup"""
        self.log("=" * 60)
        self.log("SONSERY FLOW - SETUP")
        self.log("=" * 60)
        
        # Step 1: Check Python
        if not self.check_python():
            sys.exit(1)
        
        # Step 2: Create virtual environment
        if not self.create_venv():
            sys.exit(1)
        
        # Step 3: Install dependencies
        self.install_pip_deps()
        
        # Step 4: Create wrapper scripts
        self.create_wrapper_scripts()
        
        # Step 5: Setup run scripts
        self.setup_hooks()
        
        # Step 6: Create README
        self.create_readme()
        
        # Step 7: Chrome extension guide
        self.setup_chrome_extension()
        
        # Thêm alias suggestion
        self.log("")
        self.log("=" * 60)
        self.log("✅ SETUP HOÀN TẤT!")
        self.log("=" * 60)
        self.log("")
        self.log("📁 Đã tạo:")
        self.log(f"  - {self.project_root}/run        # Script chạy watchctx")
        self.log(f"  - {self.project_root}/sync       # Đồng bộ prompts")
        self.log(f"  - {self.project_root}/README.md  # Hướng dẫn")
        self.log("")
        self.log("⚡ Để gõ 'watchctx' từ bất kỳ đâu, tự thêm alias:")
        shell_rc = "~/.zshrc" if platform.system() != "Windows" and Path.home().joinpath(".zshrc").exists() else "~/.bashrc"
        self.log(f"  echo 'alias watchctx=\"{self.project_root}/run\"' >> {shell_rc}")
        self.log(f"  source {shell_rc}")
        self.log("  (Hoặc copy dòng trên và tự thêm vào shell config)")
        self.log("")
        self.log("🧪 Chạy thử:")
        self.log("  ./run          # Hoặc watchctx nếu đã thêm alias")
        self.log("  ./sync         # Đồng bộ prompts")
        self.log("")
        self.log("🔧 Cài đặt Chrome extension như hướng dẫn trên")
        self.log("")


def main():
    setup = Setup()
    setup.run()


if __name__ == "__main__":
    main()
