#!/usr/bin/env python3
"""
End-user setup script cho Sonsery Flow.

Cai dat:
- venv/ (virtual environment)
- Runtime dependencies (tu requirements.txt)
- Wrapper scripts `run` / `sync` o project root
- README neu thieu
- Huong dan cai Chrome extension

Dev nen dung `pnpm setup` (chay `scripts/setup-dev.sh`) de co day du
tooling (pytest, ruff, basedpyright).

Chay:
    python3 scripts/setup.py
"""

import os
import platform
import subprocess
import sys
import venv
from pathlib import Path


class Setup:
    def __init__(self):
        # scripts/setup.py -> project root = parent cua scripts/
        self.project_root = Path(__file__).resolve().parent.parent
        self.venv_dir = self.project_root / "venv"
        self.venv_bin = self.venv_dir / ("Scripts" if platform.system() == "Windows" else "bin")
        self.pip = self.venv_bin / ("pip.exe" if platform.system() == "Windows" else "pip")

    def log(self, msg, level="INFO"):
        print(f"[{level}] {msg}")

    def run_cmd(self, cmd, cwd=None, env=None):
        """Chay lenh va tra ve output."""
        try:
            result = subprocess.run(
                cmd,
                shell=True,
                cwd=cwd or self.project_root,
                env=env or os.environ,
                check=True,
                capture_output=True,
                text=True,
            )
            return result.stdout.strip()
        except subprocess.CalledProcessError as e:
            self.log(f"Lenh that bai: {cmd}", "ERROR")
            self.log(f"Output: {e.stdout}", "ERROR")
            self.log(f"Loi: {e.stderr}", "ERROR")
            raise

    def check_python(self) -> bool:
        """Kiem tra Python 3.8+ co san khong (thu python3, roi python)."""
        self.log("Kiem tra Python...")
        for candidate in ("python3", "python"):
            try:
                output = subprocess.check_output([candidate, "--version"], text=True)
            except Exception:
                continue

            version = output.strip().split()[1]
            try:
                major, minor = map(int, version.split(".")[:2])
            except ValueError:
                continue

            if major < 3 or (major == 3 and minor < 8):
                self.log(f"Can Python 3.8+, ban dang dung {version}", "ERROR")
                return False

            self.log(f"Python {version} OK ({candidate})")
            return True

        self.log("Khong tim thay Python. Can cai Python 3.8+", "ERROR")
        return False

    def create_venv(self) -> bool:
        """Tao virtual environment neu chua co."""
        if self.venv_dir.exists():
            self.log(f"Virtual env da ton tai tai {self.venv_dir}")
            return True

        self.log("Tao virtual environment...")
        try:
            venv.create(self.venv_dir, with_pip=True)
            self.log(f"Virtual env da tao tai {self.venv_dir}")
            return True
        except Exception as e:
            self.log(f"Loi tao virtual env: {e}", "ERROR")
            return False

    def install_pip_deps(self) -> bool:
        """Cai runtime deps tu requirements.txt."""
        self.log("Cai dat dependencies Python...")

        req_file = self.project_root / "requirements.txt"
        if not req_file.exists():
            self.log(f"Khong tim thay {req_file}", "ERROR")
            return False

        self.run_cmd(f'"{self.pip}" install -r "{req_file}"')
        self.log("Dependencies da cai dat")
        return True

    def setup_hooks(self) -> bool:
        """Tao wrapper scripts `run` / `sync` o project root."""
        self.log("Tao script run/sync...")

        is_windows = platform.system() == "Windows"

        if is_windows:
            run_script = self.project_root / "run.bat"
            run_content = (
                "@echo off\n"
                "setlocal\n"
                "if not defined WATCHCTX_NOPROMPT (\n"
                '  set "WATCHCTX_NOPROMPT=1"\n'
                '  <nul call "%~f0" %*\n'
                "  exit /b\n"
                ")\n"
                'set "ROOT=%~dp0"\n'
                'set "VENV=%ROOT%venv"\n'
                'set "PY=%VENV%\\Scripts\\python.exe"\n'
                'set "STAMP=%VENV%\\requirements.stamp"\n'
                "set PYTHONUTF8=1\n"
                "\n"
                'if exist "%PY%" goto check_deps\n'
                "\n"
                "echo [watchctx] First run - creating virtual environment...\n"
                "where py >nul 2>nul\n"
                'if not errorlevel 1 (py -3 -m venv "%VENV%") else (python -m venv "%VENV%")\n'
                'if not exist "%PY%" (\n'
                "  echo [watchctx] ERROR: cannot create venv. Install Python 3.8 or newer "
                "from python.org and tick Add Python to PATH.\n"
                "  exit /b 1\n"
                ")\n"
                "\n"
                ":check_deps\n"
                'fc /b "%ROOT%requirements.txt" "%STAMP%" >nul 2>nul && goto run\n'
                "\n"
                "echo [watchctx] Installing dependencies...\n"
                '"%PY%" -m pip install -q -r "%ROOT%requirements.txt"\n'
                "if errorlevel 1 (\n"
                "  echo [watchctx] ERROR: pip install failed.\n"
                "  exit /b 1\n"
                ")\n"
                'copy /y "%ROOT%requirements.txt" "%STAMP%" >nul\n'
                "\n"
                ":run\n"
                '"%PY%" "%ROOT%watchctx.py" %*\n'
            )
            sync_script = self.project_root / "sync.bat"
            sync_content = (
                '@echo off\ncd /d "%~dp0"\n"venv\\Scripts\\python.exe" sync-prompts.py %*\n'
            )
        else:
            run_script = self.project_root / "run"
            run_content = (
                '#!/bin/bash\ncd "$(dirname "$0")"\n"$PWD/venv/bin/python" watchctx.py "$@"\n'
            )
            sync_script = self.project_root / "sync"
            sync_content = (
                '#!/bin/bash\ncd "$(dirname "$0")"\n"$PWD/venv/bin/python" sync-prompts.py "$@"\n'
            )

        for path, content in ((run_script, run_content), (sync_script, sync_content)):
            if is_windows and path.name == "run.bat" and path.exists():
                self.log(f"  Giu nguyen wrapper co san: {path}")
                continue
            path.write_text(content, encoding="utf-8")
            if not is_windows:
                os.chmod(path, 0o755)
            self.log(f"  Tao wrapper: {path}")

        return True

    def setup_chrome_extension(self) -> bool:
        """In huong dan cai Chrome extension."""
        self.log("")
        self.log("=" * 60)
        self.log("CHROME EXTENSION")
        self.log("=" * 60)
        self.log("De cai dat extension:")
        self.log("1. Mo Chrome va vao chrome://extensions/")
        self.log("2. Bat 'Developer mode'")
        self.log("3. Chon 'Load unpacked' va chon thu muc runctx-extension/")
        self.log("4. Extension se xuat hien voi ten 'Sonsery Flow'")
        self.log(f"   Path: {self.project_root / 'runctx-extension'}")
        self.log("5. Shortcut mac dinh: Ctrl+Shift+Space")
        self.log("=" * 60)
        return True

    def run(self):
        """Chay toan bo setup."""
        self.log("=" * 60)
        self.log("SONSERY FLOW - SETUP (end-user)")
        self.log("=" * 60)

        if not self.check_python():
            sys.exit(1)

        if not self.create_venv():
            sys.exit(1)

        if not self.install_pip_deps():
            sys.exit(1)

        self.setup_hooks()
        self.setup_chrome_extension()

        self.log("")
        self.log("=" * 60)
        self.log("SETUP HOAN TAT!")
        self.log("=" * 60)
        self.log("")
        self.log("Da tao:")
        self.log(f"  - {self.project_root}/run        # Chay watchctx")
        self.log(f"  - {self.project_root}/sync       # Dong bo prompts")
        self.log("")
        if platform.system() == "Windows":
            self.log("De go 'watchctx' tu bat ky thu muc project, them vao PowerShell profile:")
            self.log("  notepad $PROFILE    # neu chua co file: New-Item -Force $PROFILE")
            self.log("  Them dong sau vao file do roi mo lai PowerShell:")
            self.log(f'  function watchctx {{ & "{self.project_root}\\run.bat" @args }}')
        else:
            self.log("De go 'watchctx' tu bat ky dau, them alias:")
            shell_rc = "~/.zshrc" if Path.home().joinpath(".zshrc").exists() else "~/.bashrc"
            self.log(f"  echo 'alias watchctx=\"{self.project_root}/run\"' >> {shell_rc}")
            self.log(f"  source {shell_rc}")
        self.log("")
        self.log("Chay thu:")
        self.log("  ./run          # Hoac watchctx neu da them alias")
        self.log("  ./sync         # Dong bo prompts")
        self.log("")
        self.log("Dev: dung `pnpm setup` de cai day du tooling (pytest, ruff, basedpyright).")
        self.log("")


def main():
    Setup().run()


if __name__ == "__main__":
    main()
