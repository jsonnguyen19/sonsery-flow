"""Shell execution helpers (cross-platform).

Moi lan spawn co the duoc dang ky vao subrun registry (neu caller truyen
sub_id). Viec dang ky la OPTIONAL — khong truyen sub_id thi hanh vi y het
ban cu (backward compat).

Spawn luon tao process group rieng (POSIX: start_new_session, Windows:
CREATE_NEW_PROCESS_GROUP) de co the kill ca cay sau nay.

Tren Linux: chi source NVM khi command thuc su can Node (npm/pnpm/yarn/node/...).
Cac command khac chay truc tiep -> tranh overhead ~3s/lan load NVM.

Xem docs/features-subrun-manager.md.
"""

import os
import platform
import re
import subprocess
from typing import List, Optional, Tuple

from . import subruns
from .utils import askpass
from .utils.output import lowercase_first

# Pattern nhan dien command can Node runtime. Neu match -> phai source NVM.
# Word-boundary de tranh match nham (vd 'nodemon' cung match 'node' neu khong \b).
_NODE_CMD_RE = re.compile(r"\b(npm|pnpm|yarn|npx|node|bun|deno)\b")

# Windows flag: tao process group rieng cho tung lan spawn.
_CREATE_NEW_PROCESS_GROUP = (
    getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) if platform.system() == "Windows" else 0
)


def _spawn_kwargs() -> dict:
    """Kwargs chung cho Popen de tao process group rieng."""
    if platform.system() == "Windows":
        return {"creationflags": _CREATE_NEW_PROCESS_GROUP}
    return {"start_new_session": True}


def _get_pgid(pid: int) -> int:
    """Lay PGID cua process. Windows khong co -> fallback dung PID."""
    if platform.system() == "Windows":
        return pid
    try:
        return os.getpgid(pid)
    except Exception:
        return pid


def _run_popen(
    args: List[str],
    env=None,
    *,
    sub_id: Optional[str] = None,
    payload_id: Optional[int] = None,
    mode: str = "sequential",
    display_command: Optional[str] = None,
) -> Tuple[int, str]:
    """Spawn subprocess, stream stdout to console, return (exit_code, output).

    Shared helper cho moi backend shell (zsh/bash/sh/Windows).

    Khi `sub_id` duoc truyen (khac None), process duoc dang ky vao subrun
    registry de co the quan ly/kill tu ben ngoai. Khong truyen -> khong register
    (giu nguyen hanh vi cu).

    `display_command`: command goc user viet (khong co prefix `source ~/.nvm/...`).
    Dung lam label trong registry de UI hien thi dep. Fallback ve args[-1] neu None.
    """
    process = subprocess.Popen(
        args,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        bufsize=1,
        env=env,
        **_spawn_kwargs(),
    )

    # Dang ky sub-run (optional). Loi register khong duoc lam chet command.
    if sub_id is not None:
        try:
            label = display_command or (args[-1] if args else " ".join(args))
            subruns.register(
                sub_id,
                payload_id=payload_id,
                tool="shell",
                label=label,
                command=label,
                mode=mode,
                pid=process.pid,
                pgid=_get_pgid(process.pid),
            )
        except Exception as exc:
            print(f"WARN: subrun register failed for {sub_id}: {exc}")

    chunks = []
    assert process.stdout is not None
    try:
        for line in process.stdout:
            # Console: ha chu cai dau xuong chu thuong cho de doc.
            # Giu nguyen `line` goc trong chunks -> khong pha du lieu tra ve.
            print(lowercase_first(line), end="")
            chunks.append(line)
    finally:
        code = process.wait()
        if sub_id is not None:
            try:
                status = "done" if code == 0 else "error"
                subruns.mark_status(sub_id, status, exit_code=code)
            except Exception as exc:
                print(f"WARN: subrun mark_status failed for {sub_id}: {exc}")

    return code, "".join(chunks)


def run_shell(
    cmd: str,
    *,
    sub_id: Optional[str] = None,
    payload_id: Optional[int] = None,
    mode: str = "sequential",
) -> Tuple[int, str]:
    """Execute a shell command and return (exit_code, output). Cross-platform."""
    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    env["FORCE_COLOR"] = "1"
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"

    # Lenh can auth (git push/fetch/pull/clone, ssh, scp, sftp): ssh khong the
    # hoi passphrase truc tiep vi stdin=DEVNULL + khong TTY. Set SSH_ASKPASS de
    # ssh goi helper lay passphrase tu env/file/keyring. Cac lenh khac khong
    # dung den -> giu nguyen hanh vi cu.
    if askpass.is_auth_command(cmd):
        askpass.setup_env(env)

    system = platform.system()
    # `display_command` = command goc user viet, truyen xuong de lam label dep.
    common = {
        "sub_id": sub_id,
        "payload_id": payload_id,
        "mode": mode,
        "display_command": cmd,
    }

    # Choose shell based on OS
    if system == "Windows":
        # Use PowerShell or cmd
        return _run_popen(["powershell.exe", "-NoProfile", "-Command", cmd], env=env, **common)

    if system == "Darwin":
        # macOS - use zsh (default on modern macOS)
        return _run_popen(["zsh", "-ic", cmd], env=env, **common)

    # Linux - source NVM chi khi command can Node runtime.
    # Tranh overhead ~3s moi lan load NVM cho cac command khong lien quan.
    needs_nvm = bool(_NODE_CMD_RE.search(cmd))

    try:
        if needs_nvm:
            wrapped = f"source ~/.nvm/nvm.sh && {cmd}"
        else:
            wrapped = cmd
        return _run_popen(["zsh", "-l", "-c", wrapped], env=env, **common)
    except FileNotFoundError:
        # Fallback to bash if zsh not found
        pass

    # Fallback to bash/sh
    for shell in ["bash", "sh"]:
        try:
            if needs_nvm:
                wrapped = f"source ~/.nvm/nvm.sh 2>/dev/null && {cmd}"
            else:
                wrapped = cmd
            return _run_popen([shell, "-c", wrapped], env=env, **common)
        except FileNotFoundError:
            continue

    # If all shells fail
    return 127, "No shell found to execute command"


def run_args(
    args: List[str],
    *,
    sub_id: Optional[str] = None,
    payload_id: Optional[int] = None,
    mode: str = "sequential",
) -> Tuple[int, str]:
    """Execute a command with args and return (exit_code, output)."""
    return _run_popen(args, sub_id=sub_id, payload_id=payload_id, mode=mode)
