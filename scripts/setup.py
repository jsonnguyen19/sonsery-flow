#!/usr/bin/env python3
"""
End-user setup script cho Sonsery Flow.

Cai dat:
- venv/ (virtual environment)
- Runtime dependencies (tu requirements.txt)
- Wrapper scripts `run` / `sync` o project root
- Tu dong cau hinh alias `watchctx` / `watchctx-sync` cho shell dang dung
  (bash/zsh/git-bash tren Linux/macOS/WSL, PowerShell tren Windows).
  Neu phat hien alias thu cong da co san -> comment lai de tranh trung lap.
- Huong dan cai Chrome extension

Dev nen dung `pnpm setup` (chay `scripts/setup-dev.sh`) de co day du
tooling (pytest, ruff, basedpyright).

Chay:
    python3 scripts/setup.py
"""

import os
import platform
import re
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
        # Shim trung tam (on dinh, khong doi khi move project). Alias trong rc file
        # tro ve day, con shim nay doc pointer file de biet project root thuc te.
        # Dat trong thu muc con rieng `.shims/` de khong bao gio trung voi project
        # root (truong hop project root chinh la ~/.config/sonsery).
        self.shim_dir = Path.home() / ".config" / "sonsery" / ".shims"
        self.pointer_file = Path.home() / ".config" / "sonsery" / ".state" / "active-project"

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
            run_script = self.project_root / "run"
            run_content = (
                '#!/bin/bash\ncd "$(dirname "$0")"\n"$PWD/venv/bin/python" watchctx.py "$@"\n'
            )
            sync_script = self.project_root / "sync"
            sync_content = (
                '#!/bin/bash\ncd "$(dirname "$0")"\n"$PWD/venv/bin/python" sync-prompts.py "$@"\n'
            )
            mobile_script = self.project_root / "run-mobile"
            mobile_content = (
                "#!/bin/bash\n"
                "# Mac dinh: Cloudflare tunnel. Dung --local de chi chay LAN.\n"
                'cd "$(dirname "$0")"\n'
                'exec bash mobile/run_with_tunnel.sh "$@"\n'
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

    # Marker comment de tranh ghi alias trung lap khi chay setup nhieu lan
    MARKER = "# >>> sonsery-flow watchctx alias >>>"
    MARKER_END = "# <<< sonsery-flow watchctx alias <<<"

    def _add_to_user_path_windows(self, shim_dir: Path) -> bool:
        r"""Them shim_dir vao User PATH tren Windows (khong can admin).

        Doc User PATH tu registry HKCU\Environment, them neu chua co,
        ghi lai qua registry (persistent, khong lam hong PATH he thong).
        """
        try:
            import winreg
        except ImportError:
            self.log("  Khong import duoc winreg -> bo qua buoc them PATH", "WARN")
            return False

        shim_str = str(shim_dir)
        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                "Environment",
                0,
                winreg.KEY_READ,
            ) as key:
                try:
                    current_path, _ = winreg.QueryValueEx(key, "Path")
                except FileNotFoundError:
                    current_path = ""
        except OSError as e:
            self.log(f"  Khong doc duoc User PATH: {e}", "WARN")
            return False

        # Kiem tra da co chua (case-insensitive, tranh them trung)
        parts = [p.strip() for p in current_path.split(";") if p.strip()]
        if any(p.lower() == shim_str.lower() for p in parts):
            self.log(f"  Thu muc shim da co trong PATH: {shim_str}")
            return True

        new_path = ";".join([*parts, shim_str])
        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                "Environment",
                0,
                winreg.KEY_WRITE,
            ) as key:
                winreg.SetValueEx(key, "Path", 0, winreg.REG_EXPAND_SZ, new_path)
            self.log(f"  Da them vao User PATH: {shim_str}")
            return True
        except OSError as e:
            self.log(f"  Khong ghi duoc User PATH: {e}", "WARN")
            self.log("  Them thu cong: System Properties > Environment Variables")
            return False

    def write_pointer_file(self) -> bool:
        """Ghi pointer file tro ve project root hien tai.

        Shim trung tam (~/.config/sonsery/run, sync, run-mobile) doc file nay
        de biet project root thuc te. Nho do alias trong rc file khong bao gio
        bi hard-code project path -> move project di dau cung chay duoc.
        """
        try:
            self.pointer_file.parent.mkdir(parents=True, exist_ok=True)
            self.pointer_file.write_text(str(self.project_root), encoding="utf-8")
            self.log(f"  Ghi pointer: {self.pointer_file} -> {self.project_root}")
            return True
        except Exception as e:
            self.log(f"  Khong ghi duoc pointer file: {e}", "WARN")
            return False

    def ensure_central_shims(self) -> bool:
        """Tao/cap nhat 3 shim trung tam trong ~/.config/sonsery/.

        Shim nay on dinh (khong doi khi move project), doc pointer file
        de resolve project root, roi exec wrapper cua project.
        Phai ton tai thi alias trong rc file moi hoat dong.
        """
        self.shim_dir.mkdir(parents=True, exist_ok=True)

        shim_template = (
            "#!/bin/bash\n"
            "# Shim trung tam: resolve project root tu pointer file, roi exec wrapper cua project.\n"
            "# Muc dich: alias trong rc file chi tro ve file nay (on dinh), khong bao gio\n"
            "# bi hard-code project path -> move project di dau cung chay duoc mien la\n"
            "# chay lai `python3 scripts/setup.py` 1 lan de update pointer.\n"
            "set -e\n\n"
            "# Shim nam trong ~/.config/sonsery/.shims/ -> pointer o ../.state/active-project\n"
            'SELF_DIR="$(cd "$(dirname "$0")" && pwd)"\n'
            'POINTER="$SELF_DIR/../.state/active-project"\n\n'
            'if [ ! -f "$POINTER" ]; then\n'
            '  echo "[NAME] Chua co pointer file: $POINTER" >&2\n'
            "  echo \"[NAME] Chay 'python3 scripts/setup.py' trong project root truoc.\" >&2\n"
            "  exit 1\n"
            "fi\n\n"
            'PROJECT_ROOT="$(cat "$POINTER")"\n\n'
            'if [ ! -d "$PROJECT_ROOT" ]; then\n'
            '  echo "[NAME] Project root khong ton tai: $PROJECT_ROOT" >&2\n'
            "  echo \"[NAME] Project da bi move/xoa. Chay lai 'python3 scripts/setup.py' trong project moi.\" >&2\n"
            "  exit 1\n"
            "fi\n\n"
            'if [ ! -x "$PROJECT_ROOT/WRAPPER" ]; then\n'
            "  echo \"[NAME] Khong tim thay wrapper '$PROJECT_ROOT/WRAPPER'.\" >&2\n"
            "  echo \"[NAME] Chay lai 'python3 scripts/setup.py' trong project de tao wrapper.\" >&2\n"
            "  exit 1\n"
            "fi\n\n"
            'exec "$PROJECT_ROOT/WRAPPER" "$@"\n'
        )

        shims = (
            ("run", "run", "watchctx"),
            ("sync", "sync", "watchctx-sync"),
            ("run-mobile", "run-mobile", "watchmobile"),
        )

        for name, wrapper, label in shims:
            path = self.shim_dir / name
            content = shim_template.replace("NAME", label).replace("WRAPPER", wrapper)
            path.write_text(content, encoding="utf-8")
            os.chmod(path, 0o755)
            self.log(f"  Tao shim trung tam: {path}")

        # Doc lap voi project root: neu project root trung shim_dir thi khong
        # duoc ghi de wrapper thuc cua project. Truong hop nay da duoc tranh
        # bang cach dat shim trong `.shims/` (khac voi project root).
        return True

    def check_venv_portability(self) -> bool:
        """Kiem tra venv hien tai co bi move (shebang mismatch) khong.

        Venv Python tao bang `python -m venv` co shebang absolute tro ve path cu.
        Neu project root da doi (vd: venv duoc tao o /old/path, gio o /new/path),
        shebang se gay. Ham nay detect va bao user chay lai setup de recreate.
        """
        py = self.venv_bin / ("python.exe" if platform.system() == "Windows" else "python")
        if not py.exists():
            return True  # chua co venv, khong phai van de portability

        # Cach chac chan nhat: kiem tra xem venv co chay duoc khong bang cach
        # chay `python -c 'import sys; print(sys.prefix)'` va so sanh voi
        # venv_dir hien tai. Neu mismatch -> venv da bi move.
        try:
            out = subprocess.check_output(
                [str(py), "-c", "import sys; print(sys.prefix)"],
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
        except Exception:
            self.log(
                "  Venv hien tai KHONG chay duoc (co the da bi move tu path khac).",
                "WARN",
            )
            self.log(
                "  -> Xoa thu muc venv/ va chay lai 'python3 scripts/setup.py' de tao moi.",
                "WARN",
            )
            return False

        expected = str(self.venv_dir.resolve())
        actual = str(Path(out).resolve()) if out else ""
        if actual and actual != expected:
            self.log(
                f"  Venv bi move: expected={expected}, actual={actual}",
                "WARN",
            )
            self.log(
                "  -> Xoa thu muc venv/ va chay lai 'python3 scripts/setup.py' de tao moi.",
                "WARN",
            )
            return False

        return True

    def _alias_block_posix(self) -> str:
        """Tra ve noi dung block alias cho bash/zsh/git-bash.

        QUAN TRONG: alias tro ve SHIM TRUNG TAM (~/.config/sonsery/run),
        KHONG tro ve project root. Nho do move project di dau cung chay
        duoc, mien la chay lai setup 1 lan de update pointer file.
        """
        shim = self.shim_dir
        return (
            f"{self.MARKER}\n"
            f'alias watchctx="{shim}/run"\n'
            f'alias watchctx-sync="{shim}/sync"\n'
            f'alias watchmobile="{shim}/run-mobile"\n'
            f"{self.MARKER_END}\n"
        )

    def _alias_block_powershell(self) -> str:
        """Tra ve noi dung block alias cho PowerShell profile.

        Cung nguyen tac: tro ve shim trung tam, khong hard-code project root.
        """
        # Tren Windows, shim .bat nam trong `~/.config/sonsery/bin/`
        # (khac voi POSIX shim dir la `.shims/`).
        bin_dir = Path.home() / ".config" / "sonsery" / "bin"
        return (
            f"{self.MARKER}\n"
            f'function watchctx {{ & "{bin_dir}\\watchctx.bat" @args }}\n'
            f'function watchctx-sync {{ & "{bin_dir}\\watchctx-sync.bat" @args }}\n'
            f'function watchmobile {{ & "{bin_dir}\\watchmobile.bat" @args }}\n'
            f"{self.MARKER_END}\n"
        )

    # Regex bat cac dong alias/function watchctx/watchmobile do user tu them
    # thu cong (khong co marker cua script). Bao gom:
    #   alias watchctx=...        (bash/zsh)
    #   alias watchmobile=...     (bash/zsh)
    #   function watchmobile ...  (bash/zsh/PowerShell)
    #   watchmobile() { ... }     (bash/zsh)
    #   doskey watchmobile=...    (cmd)
    #   Set-Alias ... watchmobile (PowerShell)
    _CMD_NAME = r"(?:watchctx|watchmobile)(?:-sync)?"
    MANUAL_ALIAS_PATTERNS = (
        re.compile(rf"^\s*alias\s+{_CMD_NAME}\s*=", re.MULTILINE),
        re.compile(rf"^\s*function\s+{_CMD_NAME}\b", re.MULTILINE),
        re.compile(rf"^\s*{_CMD_NAME}\s*\(\s*\)\s*\{{", re.MULTILINE),
        re.compile(rf"^\s*doskey\s+{_CMD_NAME}\s*=", re.MULTILINE),
        re.compile(rf"^\s*Set-Alias\b.*\b{_CMD_NAME}\b", re.MULTILINE),
    )

    def _comment_out_manual_aliases(self, content: str, label: str) -> tuple[str, int]:
        """Comment cac dong alias/function watchctx thu cong (khong co marker).

        Tra ve (content_moi, so_dong_da_comment).
        """
        lines = content.splitlines(keepends=True)
        commented = 0
        out = []
        for line in lines:
            # Bo qua dong da la comment
            stripped = line.lstrip()
            if stripped.startswith("#"):
                out.append(line)
                continue

            is_manual = any(p.search(line) for p in self.MANUAL_ALIAS_PATTERNS)
            if is_manual:
                # Giu nguyen indent, comment dong do
                indent = line[: len(line) - len(line.lstrip())]
                body = line[len(indent) :]
                newline = ""
                if body.endswith("\n"):
                    newline = "\n"
                    body = body[:-1]
                out.append(f"{indent}# [sonsery-flow] disabled manual alias: {body}{newline}")
                commented += 1
            else:
                out.append(line)

        if commented:
            self.log(
                f"  Phat hien {commented} dong alias 'watchctx' thu cong trong {label} "
                f"-> da comment lai de tranh trung lap",
                "WARN",
            )

        return "".join(out), commented

    def _inject_alias(self, rc_path: Path, block: str, label: str) -> bool:
        """Ghi block alias vao rc_path, idempotent.

        - Neu da co block do script ghi (co marker) -> xoa roi ghi lai.
        - Neu phat hien alias/function watchctx thu cong (khong marker)
          -> comment lai de tranh trung lap.
        """
        try:
            rc_path.parent.mkdir(parents=True, exist_ok=True)
            existing = rc_path.read_text(encoding="utf-8") if rc_path.exists() else ""

            # Xoa block cu do script ghi (neu co)
            if self.MARKER in existing and self.MARKER_END in existing:
                start = existing.index(self.MARKER)
                end = existing.index(self.MARKER_END) + len(self.MARKER_END)
                # An luon newline ngay sau marker end neu co
                while end < len(existing) and existing[end] == "\n":
                    end += 1
                existing = existing[:start] + existing[end:]

            # Comment alias thu cong (khong co marker) de tranh trung lap
            existing, _ = self._comment_out_manual_aliases(existing, label)

            # Dam bao ket thuc bang newline truoc khi append
            if existing and not existing.endswith("\n"):
                existing += "\n"

            rc_path.write_text(existing + block, encoding="utf-8")
            self.log(f"  Da cau hinh alias trong {label}: {rc_path}")
            return True
        except Exception as e:
            self.log(f"  Khong the ghi alias vao {rc_path}: {e}", "WARN")
            return False

    def setup_shell_alias(self) -> bool:
        """Tu dong cau hinh alias `watchctx` cho shell dang dung.

        - Linux/macOS/WSL (bash/zsh/git-bash): ghi vao ~/.bashrc, ~/.zshrc
          va ~/.bash_profile neu la git-bash.
        - Windows: ghi vao PowerShell profile (CurrentUserAllHosts) va
          goi y cach them cho cmd.
        """
        self.log("Cau hinh alias 'watchctx'...")
        home = Path.home()
        is_windows = platform.system() == "Windows"
        configured = []

        if is_windows:
            # Windows khong co co che alias persistent cho cmd nhu bash/zsh.
            # Giai phap gom 2 lop:
            #  A) Wrapper .cmd dat NGAY trong project root (canh watchctx.py).
            #     PATHEXT uu tien .CMD truoc .PY -> go 'watchctx' trong project
            #     se chay wrapper thay vi mo file .py. Zero-config, khong can PATH.
            #  B) Shim .bat trong thu muc rieng + them vao User PATH -> go
            #     'watchctx' tu BAT KY thu muc nao khac.
            run_bat = self.project_root / "run.bat"
            sync_bat = self.project_root / "sync.bat"
            mobile_bat = self.project_root / "run-mobile.bat"

            # (name, target_bat) cho tung lenh
            commands = (
                ("watchctx", run_bat),
                ("watchctx-sync", sync_bat),
                ("watchmobile", mobile_bat),
            )

            # (A) Wrapper ngay trong project root
            for name, target in commands:
                wrapper = self.project_root / f"{name}.cmd"
                wrapper.write_text(
                    f'@echo off\ncall "{target}" %*\n',
                    encoding="utf-8",
                )
                self.log(f"  Tao wrapper: {wrapper}")

            # (B) Shim trong thu muc rieng + them vao PATH.
            # Shim doc pointer file (~/.config/sonsery/.state/active-project)
            # de biet project root -> move project di dau cung chay duoc.
            bin_dir = home / ".config" / "sonsery" / "bin"
            bin_dir.mkdir(parents=True, exist_ok=True)

            for name, _target in commands:
                shim = bin_dir / f"{name}.bat"
                shim.write_text(
                    "@echo off\n"
                    "setlocal\n"
                    'set "POINTER=%USERPROFILE%\\.config\\sonsery\\.state\\active-project"\n'
                    'if not exist "%POINTER%" (\n'
                    f"  echo [{name}] Chua co pointer file: %POINTER%\n"
                    f"  echo [{name}] Chay 'python scripts\\setup.py' trong project root truoc.\n"
                    "  exit /b 1\n"
                    ")\n"
                    'set /p PROJECT_ROOT=<"%POINTER%"\n'
                    'if not exist "%PROJECT_ROOT%" (\n'
                    f"  echo [{name}] Project root khong ton tai: %PROJECT_ROOT%\n"
                    f"  echo [{name}] Chay lai 'python scripts\\setup.py' trong project moi.\n"
                    "  exit /b 1\n"
                    ")\n"
                    f'call "%PROJECT_ROOT%\\{name}.bat" %*\n',
                    encoding="utf-8",
                )
                self.log(f"  Tao shim: {shim}")

            if self._add_to_user_path_windows(bin_dir):
                configured.append(f"PATH: {bin_dir}")

            # PowerShell: them function vao profile (backup, phong khi PATH chua reload)
            ps_profile = home / "Documents" / "PowerShell" / "profile.ps1"
            if self._inject_alias(ps_profile, self._alias_block_powershell(), "PowerShell"):
                configured.append(f"PowerShell: {ps_profile}")
        else:
            # POSIX: bash + zsh. Ghi ca 2 neu ton tai (hoac tao .bashrc moi).
            bashrc = home / ".bashrc"
            zshrc = home / ".zshrc"
            bash_profile = home / ".bash_profile"

            block = self._alias_block_posix()

            # .bashrc: luon ghi (bash default tren Linux/WSL)
            if self._inject_alias(bashrc, block, "bash"):
                configured.append(f"bash: {bashrc}")

            # .zshrc: chi ghi neu zsh da duoc dung (file ton tai) hoac shell hien tai la zsh
            current_shell = os.environ.get("SHELL", "")
            if (zshrc.exists() or "zsh" in current_shell) and self._inject_alias(
                zshrc, block, "zsh"
            ):
                configured.append(f"zsh: {zshrc}")

            # Git-bash tren Windows thuong doc .bash_profile
            if bash_profile.exists() and self._inject_alias(bash_profile, block, "bash_profile"):
                configured.append(f"bash_profile: {bash_profile}")

        if configured:
            self.log("  Da cau hinh alias 'watchctx' tai:")
            for item in configured:
                self.log(f"    - {item}")

            # Goi y cach nap lai config ngay trong terminal hien tai
            self.log("")
            self.log("  " + "!" * 56, "WARN")
            self.log("  LUU Y: Alias chi co hieu luc sau khi shell nap lai config.", "WARN")
            self.log("  Terminal dang mo hien tai CHUA biet 'watchctx' la gi.", "WARN")
            self.log("  " + "!" * 56, "WARN")
            self.log("")
            self.log("  Cach kich hoat (chon 1):")
            self.log("    1. Mo terminal MOI (de nhat, khuyen nghi)")

            # Goi y cach nap lai theo tung shell
            if is_windows:
                self.log("    Windows: PATH chi duoc nap khi MO TERMINAL MOI.")
                self.log("    Khong the 'source' PATH nhu bash/zsh.")
                self.log("    -> Dong het cua so cmd/PowerShell dang mo, mo lai.")
                self.log("    (Neu van khong duoc, dang xuat/dang nhap lai Windows.)")
            else:
                current_shell = os.environ.get("SHELL", "")
                if "zsh" in current_shell:
                    self.log("    2. Nap lai config trong zsh hien tai:")
                    self.log("         source ~/.zshrc")
                    self.log("       Hoac restart shell: exec zsh")
                else:
                    self.log("    2. Nap lai config trong bash hien tai:")
                    self.log("         source ~/.bashrc")
                    self.log("       Hoac restart shell: exec bash")
            self.log("")
        else:
            self.log("  Khong detect duoc shell. Them thu cong:")
            if is_windows:
                bin_dir = home / ".config" / "sonsery" / "bin"
                self.log(f'    function watchctx {{ & "{bin_dir}\\watchctx.bat" @args }}')
            else:
                self.log(f"    alias watchctx='{self.shim_dir}/run'")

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

        # Kiem tra venv co bi move khong (shebang absolute). Chi warn, khong exit.
        self.check_venv_portability()

        self.setup_hooks()
        self.ensure_central_shims()
        self.write_pointer_file()
        self.setup_shell_alias()
        self.setup_chrome_extension()

        self.log("")
        self.log("=" * 60)
        self.log("SETUP HOAN TAT!")
        self.log("=" * 60)
        self.log("")
        is_windows = platform.system() == "Windows"

        self.log("Da tao:")
        if is_windows:
            self.log(f"  - {self.project_root}\\watchctx.cmd       # Goi duoc ngay trong project")
            self.log(f"  - {self.project_root}\\watchctx-sync.cmd  # Dong bo prompts")
            self.log(f"  - {self.project_root}\\watchmobile.cmd    # Mobile remote server")
        else:
            self.log(f"  - {self.project_root}/run        # Chay watchctx")
            self.log(f"  - {self.project_root}/sync       # Dong bo prompts")
            self.log(f"  - {self.project_root}/run-mobile     # Mobile remote server")
        self.log(f"  - shim trung tam: {self.shim_dir}/{{run,sync,run-mobile}}")
        self.log(f"  - pointer file:  {self.pointer_file} -> {self.project_root}")
        self.log("  - alias 'watchctx' + 'watchctx-sync' + 'watchmobile' (tro ve shim trung tam)")
        self.log("")
        self.log("  " + "=" * 56)
        self.log("  MOVE/CLONE PROJECT?")
        self.log("  " + "=" * 56)
        self.log("  Chi can chay lai 'python3 scripts/setup.py' trong project moi.")
        self.log("  Setup se tu dong update pointer file -> alias cu van hoat dong.")
        self.log("  Khong can sua ~/.bashrc / ~/.zshrc / PowerShell profile.")
        self.log("  " + "=" * 56)
        self.log("")
        self.log("Chay thu:")
        self.log("  watchctx       # Clipboard watcher + bridge (127.0.0.1:8765)")
        self.log("  watchctx-sync  # Dong bo prompts vao extension")
        self.log("  watchmobile    # Mobile remote server (0.0.0.0:8899)")
        self.log("")

        if is_windows:
            # Windows co 2 lop: wrapper .cmd trong project chay ngay,
            # con PATH shim can mo terminal moi de nap PATH.
            self.log("  " + "*" * 60)
            self.log("  * Windows:")
            self.log("  *  - Trong project: go 'watchctx' chay NGAY (wrapper .cmd)")
            self.log("  *  - Tu thu muc KHAC: can MO TERMINAL MOI de nap PATH")
            self.log("  *    (hoac dang xuat/dang nhap lai neu van chua nhan)")
            self.log("  " + "*" * 60)
        else:
            self.log("  " + "*" * 56)
            self.log("  * QUAN TRONG: Phai MO TERMINAL MOI de alias co hieu luc!  *")
            current_shell = os.environ.get("SHELL", "")
            if "zsh" in current_shell:
                self.log("  * Hoac trong zsh hien tai: source ~/.zshrc            *")
            else:
                self.log("  * Hoac trong bash hien tai: source ~/.bashrc          *")
            self.log("  " + "*" * 56)
        self.log("")
        self.log("Dev: dung `pnpm setup` de cai day du tooling (pytest, ruff, basedpyright).")
        self.log("")


def main():
    Setup().run()


if __name__ == "__main__":
    main()
