#!/usr/bin/env python3
"""
End-user setup script cho Sonsery Flow.

Cai dat:
- venv/ (virtual environment)
- Runtime dependencies (tu requirements.txt)
- Wrapper scripts `run` / `sync` / `run-mobile` o project root
- In huong dan cau hinh alias `watchctx` / `watchctx-sync` / `watchmobile`
  (user TU cau hinh — setup KHONG tu ghi vao rc file)
- Huong dan cai Chrome extension

Dev nen dung `pnpm setup:dev` (chay `scripts/setup-dev.sh`) de co day du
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
        """Tao wrapper scripts `run` / `sync` / `run-mobile` o project root."""
        self.log("Tao script run/sync/run-mobile...")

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
            mobile_script = self.project_root / "run-mobile.bat"
            # Mac dinh: Cloudflare tunnel. Dung --local de chi chay LAN.
            mobile_content = (
                "@echo off\n"
                "setlocal enabledelayedexpansion\n"
                'set "ROOT=%~dp0"\n'
                'set "PY=%ROOT%venv\\Scripts\\python.exe"\n'
                "set PYTHONUTF8=1\n"
                'if not exist "%PY%" (\n'
                "  echo [watchmobile] Chua co venv. Chay 'python scripts\\setup.py' truoc.\n"
                "  exit /b 1\n"
                ")\n"
                'cd /d "%ROOT%"\n'
                "\n"
                "REM --local: chay LAN-only, khong tunnel\n"
                'if "%~1"=="--local" (\n'
                '  "%PY%" "%ROOT%mobile\\server.py"\n'
                "  exit /b\n"
                ")\n"
                "\n"
                "REM Tim cloudflared.exe: PATH truoc, roi shim dir\n"
                'set "CLOUDFLARED="\n'
                'for %%I in (cloudflared.exe) do if not "%%~$PATH:I"=="" set "CLOUDFLARED=%%~$PATH:I"\n'
                'if not defined CLOUDFLARED if exist "%USERPROFILE%\\.config\\sonsery\\bin\\cloudflared.exe" set "CLOUDFLARED=%USERPROFILE%\\.config\\sonsery\\bin\\cloudflared.exe"\n'
                "if not defined CLOUDFLARED (\n"
                "  echo [watchmobile] cloudflared chua cai. Cai bang:\n"
                "  echo   - Tai cloudflared.exe tu https://github.com/cloudflare/cloudflared/releases\n"
                "  echo   - Dat vao %USERPROFILE%\\.config\\sonsery\\bin\\cloudflared.exe\n"
                "  echo   Hoac chay LAN-only: run-mobile.bat --local\n"
                "  exit /b 1\n"
                ")\n"
                "\n"
                "echo [watchmobile] Dang khoi dong Cloudflare Tunnel...\n"
                'start /b "" "%CLOUDFLARED%" tunnel --url "http://localhost:8899" --no-autoupdate > "%TEMP%\\sf_tunnel.log" 2>&1\n'
                "\n"
                "REM Cho URL tunnel xuat hien (toi da 30s)\n"
                'set "TUNNEL_URL="\n'
                "for /l %%i in (1,1,60) do (\n"
                "  if not defined TUNNEL_URL (\n"
                '    for /f "tokens=*" %%u in (\'findstr /r /c:"https://[a-z0-9-]*\\.trycloudflare\\.com" "%TEMP%\\sf_tunnel.log" 2^>nul\') do (\n'
                '      if not defined TUNNEL_URL set "TUNNEL_URL=%%u"\n'
                "    )\n"
                "    if not defined TUNNEL_URL timeout /t 1 /nobreak >nul\n"
                "  )\n"
                ")\n"
                "\n"
                "if not defined TUNNEL_URL (\n"
                "  echo [watchmobile] Khong lay duoc URL tunnel sau 30s.\n"
                "  echo   Chay LAN-only: run-mobile.bat --local\n"
                "  exit /b 1\n"
                ")\n"
                "\n"
                "echo [watchmobile] Tunnel: !TUNNEL_URL!\n"
                "set MOBILE_PUBLIC_URL=!TUNNEL_URL!\n"
                "set MOBILE_ALLOWED_ORIGINS=!TUNNEL_URL!\n"
                '"%PY%" "%ROOT%mobile\\server.py"\n'
            )
        else:
            # QUAN TRONG: KHONG `cd` vao project root.
            # watchctx ghi `Path.cwd()` vao watchctx.pwd lam base root (PWD
            # cua user). Neu wrapper cd thi tree/git/read/write luon resolve
            # ve project root -> sai. Thay vao do: resolve project root bang
            # dirname $0 (khong doi PWD), set PYTHONPATH de import runctx,
            # roi exec python bang path tuyet doi.
            run_script = self.project_root / "run"
            run_content = (
                "#!/bin/bash\n"
                "# KHONG cd: giu nguyen PWD cua user lam project root cho watchctx.\n"
                'PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"\n'
                'export PYTHONPATH="$PROJECT_ROOT${PYTHONPATH:+:$PYTHONPATH}"\n'
                'exec "$PROJECT_ROOT/venv/bin/python" "$PROJECT_ROOT/watchctx.py" "$@"\n'
            )
            sync_script = self.project_root / "sync"
            sync_content = (
                "#!/bin/bash\n"
                'PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"\n'
                'export PYTHONPATH="$PROJECT_ROOT${PYTHONPATH:+:$PYTHONPATH}"\n'
                'exec "$PROJECT_ROOT/venv/bin/python" "$PROJECT_ROOT/sync-prompts.py" "$@"\n'
            )
            mobile_script = self.project_root / "run-mobile"
            mobile_content = (
                "#!/bin/bash\n"
                "# Mac dinh: Cloudflare tunnel. Dung --local de chi chay LAN.\n"
                'PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"\n'
                'exec bash "$PROJECT_ROOT/mobile/run_with_tunnel.sh" "$@"\n'
            )

        wrappers = (
            (run_script, run_content),
            (sync_script, sync_content),
            (mobile_script, mobile_content),
        )
        for path, content in wrappers:
            if is_windows and path.name == "run.bat" and path.exists():
                self.log(f"  Giu nguyen wrapper co san: {path}")
                continue
            path.write_text(content, encoding="utf-8")
            if not is_windows:
                os.chmod(path, 0o755)
            self.log(f"  Tao wrapper: {path}")

        return True

    def print_alias_hint(self) -> bool:
        """In huong dan user TU cau hinh alias.

        Setup KHONG tu ghi vao rc file hay tao shim/pointer. User tu chon
        cach cau hinh phu hop (alias tro thang wrapper, hoac function goi
        python3 truc tiep).
        """
        self.log("")
        self.log("=" * 60)
        self.log("CAU HINH ALIAS (TU CHON)")
        self.log("=" * 60)
        self.log("Setup KHONG tu ghi alias vao rc file. Ban tu cau hinh neu muon")
        self.log("go 'watchctx' / 'watchctx-sync' / 'watchmobile' tu bat ky thu muc nao.")
        self.log("")

        is_windows = platform.system() == "Windows"
        root = self.project_root

        if is_windows:
            self.log("Windows (PowerShell) - them vao $PROFILE:")
            self.log(f'  function watchctx      {{ & "{root}\\run.bat" @args }}')
            self.log(f'  function watchctx-sync {{ & "{root}\\sync.bat" @args }}')
            self.log(f'  function watchmobile   {{ & "{root}\\run-mobile.bat" @args }}')
            self.log("")
            self.log("Windows (cmd) - them vao AutoRun hoac go truc tiep trong project:")
            self.log(f"  doskey watchctx={root}\\run.bat $*")
            self.log("")
            self.log("Hoac chay truc tiep trong project:")
            self.log("  .\\run.bat")
            self.log("  .\\run-mobile.bat")
        else:
            self.log("Linux/macOS/WSL (bash/zsh) - them vao ~/.bashrc hoac ~/.zshrc:")
            self.log(f"  alias watchctx='{root}/run'")
            self.log(f"  alias watchctx-sync='{root}/sync'")
            self.log(f"  alias watchmobile='{root}/run-mobile'")
            self.log("")
            self.log("Hoac function (linh hoat hon, khong hard-code wrapper):")
            self.log(f"  watchctx()      {{ python3 '{root}/watchctx.py' \"$@\"; }}")
            self.log(f"  watchctx-sync() {{ python3 '{root}/sync-prompts.py' \"$@\"; }}")
            self.log("")
            self.log("Hoac chay truc tiep trong project:")
            self.log("  ./run")
            self.log("  ./run-mobile")
        self.log("")
        self.log(">> Xem them vi du trong examples/ (zshrc, bashrc, profile.ps1, ...)")
        self.log(">> Xem thong tin tool + lenh co san: pnpm about (hoac python3 scripts/about.py)")
        self.log("=" * 60)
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
        self.print_alias_hint()
        self.setup_chrome_extension()

        self.log("")
        self.log("=" * 60)
        self.log("SETUP HOAN TAT!")
        self.log("=" * 60)
        self.log("")
        is_windows = platform.system() == "Windows"

        self.log("Da tao:")
        if is_windows:
            self.log(f"  - {self.project_root}\\run.bat          # Chay watchctx")
            self.log(f"  - {self.project_root}\\sync.bat         # Dong bo prompts")
            self.log(f"  - {self.project_root}\\run-mobile.bat   # Mobile remote server")
        else:
            self.log(f"  - {self.project_root}/run          # Chay watchctx")
            self.log(f"  - {self.project_root}/sync         # Dong bo prompts")
            self.log(f"  - {self.project_root}/run-mobile   # Mobile remote server")
        self.log("")
        self.log("Chay thu:")
        if is_windows:
            self.log("  .\\run.bat            # Clipboard watcher + bridge (127.0.0.1:8765)")
            self.log("  .\\sync.bat           # Dong bo prompts vao extension")
            self.log("  .\\run-mobile.bat     # Mobile remote server (0.0.0.0:8899)")
        else:
            self.log("  ./run                 # Clipboard watcher + bridge (127.0.0.1:8765)")
            self.log("  ./sync                # Dong bo prompts vao extension")
            self.log("  ./run-mobile          # Mobile remote server (0.0.0.0:8899)")
        self.log("")
        self.log("Xem thong tin tool + tat ca lenh: pnpm about")
        self.log("")
        self.log("Dev: dung `pnpm setup:dev` de cai day du tooling (pytest, ruff, basedpyright).")
        self.log("")


def main():
    Setup().run()


if __name__ == "__main__":
    main()
