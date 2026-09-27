"""SSH askpass helper: cung cap passphrase cho ssh khi khong co TTY.

Van de: tool shell chay subprocess voi stdin=DEVNULL + start_new_session
(khong TTY) -> ssh khong con cach nao hoi passphrase truc tiep. OpenSSH ho tro
co che SSH_ASKPASS: khi khong co TTY, ssh goi 1 chuong trinh ben ngoai de lay
passphrase. Module nay cung cap:

1. Duong dan toi helper script (duoc tu sinh khi can).
2. Helper script: in passphrase ra stdout khi ssh goi.
3. Cac nguon passphrase theo thu tu uu tien (dynamic moi may):
   - Bien moi truong SONSSH_PASSPHRASE
   - File ~/.ssh/passphrase (chmod 600)
   - Keyring he thong:
       Linux  : secret-tool (gnome-keyring)
       macOS  : security find-generic-password (Keychain)
       Windows: DPAPI qua PowerShell (cmdkey khong ho tro doc lai)

Public API:
- ensure_helper() -> Path | None    : tao helper neu chua co, tra path
- get_passphrase() -> str | None    : lay passphrase tu cac nguon
- setup_env(env) -> None            : set SSH_ASKPASS + SSH_ASKPASS_REQUIRE
- is_auth_command(cmd) -> bool      : doan lenh can auth (git push, ssh, ...)
"""

from __future__ import annotations

import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

# ============ CONSTANTS ============

SSH_DIR = Path.home() / ".ssh"
PASSPHRASE_FILE = SSH_DIR / "passphrase"
HELPER_PATH = SSH_DIR / "askpass-helper"

# Ten key trong keyring (gnome-keyring / macOS Keychain).
KEYRING_SERVICE = "ssh"
KEYRING_KEY = "github"

# Regex nhan dien lenh can auth tuong tac.
# Chi match khi command that su goi ssh/git remote (khong match 'git status').
_AUTH_CMD_RE = re.compile(
    r"(?:^|[;&|\n]\s*)"
    r"(?:"
    r"git\s+(?:push|fetch|pull|clone|ls-remote|remote\s+(?:add|set-url|update|show))"
    r"|git\s+submodule\s+(?:update|add)"
    r"|ssh\b"
    r"|scp\b"
    r"|sftp\b"
    r"|rsync\b.*::"
    r")",
    re.IGNORECASE,
)


# ============ DETECT AUTH COMMAND ============


def is_auth_command(cmd: str) -> bool:
    """True neu command co kha nang can ssh passphrase.

    Conservative: chi match khi co 'git push/fetch/pull/clone' hoac 'ssh/scp/sftp'
    o dau 1 segment. 'git status', 'git log', 'git diff' -> False.
    """
    if not cmd or not isinstance(cmd, str):
        return False
    return bool(_AUTH_CMD_RE.search(cmd))


# ============ PASSPHRASE SOURCES ============


def _from_env() -> str | None:
    val = os.environ.get("SONSSH_PASSPHRASE")
    return val if val else None


def _from_file() -> str | None:
    """Doc tu ~/.ssh/passphrase (dong dau tien, strip newline).

    Canh bao neu file co quyen qua rong (khong phai 600).
    """
    try:
        if not PASSPHRASE_FILE.exists():
            return None
        # Canh bao quyen file (POSIX only).
        if platform.system() != "Windows":
            mode = PASSPHRASE_FILE.stat().st_mode & 0o777
            if mode & 0o077:
                print(
                    f"WARN: {PASSPHRASE_FILE} co quyen {oct(mode)} "
                    f"(nen la 0o600). Chay: chmod 600 {PASSPHRASE_FILE}",
                    file=sys.stderr,
                )
        text = PASSPHRASE_FILE.read_text(encoding="utf-8", errors="replace")
        line = text.splitlines()[0] if text.strip() else ""
        return line.strip() or None
    except Exception:
        return None


def _from_keyring_linux() -> str | None:
    """Dung secret-tool (gnome-keyring). Tra None neu khong co."""
    if not shutil.which("secret-tool"):
        return None
    try:
        proc = subprocess.run(
            ["secret-tool", "lookup", "service", KEYRING_SERVICE, "key", KEYRING_KEY],
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode == 0:
            return proc.stdout.strip() or None
        return None
    except Exception:
        return None


def _from_keyring_macos() -> str | None:
    """Dung security find-generic-password (Keychain). Tra None neu khong co."""
    if not shutil.which("security"):
        return None
    try:
        proc = subprocess.run(
            [
                "security",
                "find-generic-password",
                "-s",
                KEYRING_SERVICE,
                "-a",
                KEYRING_KEY,
                "-w",
            ],
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode == 0:
            return proc.stdout.strip() or None
        return None
    except Exception:
        return None


def _from_keyring_windows() -> str | None:
    """Windows: khong co keyring CLI chuan. Bo qua (fallback file/env).

    Co the dung DPAPI qua PowerShell nhung phuc tap; tam thoi tra None.
    """
    return None


def get_passphrase() -> str | None:
    """Lay passphrase theo thu tu uu tien. Tra None neu khong co nguon nao."""
    # 1. Env var (override cao nhat, cho CI/dai ca muon custom).
    val = _from_env()
    if val:
        return val

    # 2. File ~/.ssh/passphrase.
    val = _from_file()
    if val:
        return val

    # 3. Keyring theo OS.
    system = platform.system()
    if system == "Linux":
        val = _from_keyring_linux()
    elif system == "Darwin":
        val = _from_keyring_macos()
    elif system == "Windows":
        val = _from_keyring_windows()
    else:
        val = None
    return val


# ============ HELPER SCRIPT ============

_HELPER_CONTENT_POSIX = """#!/bin/sh
# Auto-generated by runctx.utils.askpass. Do not edit manually.
# ssh goi script nay khi khong co TTY de lay passphrase.
exec "{python}" -m runctx.utils.askpass "$@"
"""

_HELPER_CONTENT_WINDOWS = """@echo off
"{python}" -m runctx.utils.askpass %*
"""


def _helper_content() -> str:
    python = sys.executable or "python3"
    if platform.system() == "Windows":
        return _HELPER_CONTENT_WINDOWS.format(python=python)
    return _HELPER_CONTENT_POSIX.format(python=python)


def ensure_helper() -> Path | None:
    """Tao (hoac cap nhat) helper script. Tra path hoac None neu khong tao duoc.

    Dynamic theo interpreter hien tai: neu file da ton tai nhung tro toi
    python khac (vd doi venv), regenerate de helper luon goi dung module
    `runctx.utils.askpass` trong moi truong dang chay tool.
    """
    try:
        SSH_DIR.mkdir(parents=True, exist_ok=True)
        desired = _helper_content()
        if HELPER_PATH.exists():
            try:
                current = HELPER_PATH.read_text(encoding="utf-8", errors="replace")
            except Exception:
                current = ""
            if current == desired:
                return HELPER_PATH
        HELPER_PATH.write_text(desired, encoding="utf-8", newline="\n")
        if platform.system() != "Windows":
            HELPER_PATH.chmod(0o700)
        return HELPER_PATH
    except Exception:
        return None


def setup_env(env: dict) -> None:
    """Set SSH_ASKPASS + SSH_ASKPASS_REQUIRE vao env dict (in-place).

    Chi set neu chua co SSH_ASKPASS (khong ghi de cau hinh cua user).
    SSH_ASKPASS_REQUIRE=force: bat ssh dung askpass ngay ca khi co DISPLAY
    (tranh ssh co gang mo GUI askpass khong ton tai).
    """
    if env.get("SSH_ASKPASS"):
        return
    helper = ensure_helper()
    if helper is None:
        return
    env["SSH_ASKPASS"] = str(helper)
    env["SSH_ASKPASS_REQUIRE"] = "force"
    # ssh can DISPLAY khac rong de kich hoat askpass tren 1 so phien ban.
    # Tren Linux headless, dat gia tri gia de dam bao askpass duoc goi.
    if not env.get("DISPLAY"):
        env["DISPLAY"] = ":0"


# ============ CLI (duoc goi boi helper script) ============


def _cli_main() -> int:
    """Entry point khi ssh goi helper: in passphrase ra stdout.

    ssh se doc dong dau tien tu stdout lam passphrase.
    Neu khong co passphrase -> in thong bao ra stderr, exit 1.
    """
    val = get_passphrase()
    if val:
        print(val)
        return 0
    print(
        "runctx askpass: chua co passphrase. Setup 1 trong cac cach sau:\n"
        f"  1. chmod 600 va ghi passphrase vao {PASSPHRASE_FILE}\n"
        "  2. secret-tool store --label='github ssh' service ssh key github\n"
        "  3. export SONSSH_PASSPHRASE=<passphrase>\n",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(_cli_main())
