"""Shell execution helpers (cross-platform).

Moi lan spawn co the duoc dang ky vao subrun registry (neu caller truyen
sub_id). Viec dang ky la OPTIONAL — khong truyen sub_id thi hanh vi y het
ban cu (backward compat).

Spawn luon tao process group rieng (POSIX: start_new_session, Windows:
CREATE_NEW_PROCESS_GROUP) de co the kill ca cay sau nay — chi tiet trong
runctx.platform.system.spawn_kwargs().

Tren Linux: chi source NVM khi command thuc su can Node (npm/pnpm/yarn/node/...).
Cac command khac chay truc tiep -> tranh overhead ~3s/lan load NVM.

Xem docs/features-subrun-manager.md.
"""

import os
import re
import subprocess
from typing import List, Optional, Tuple

from . import subruns
from .platform import get_pgid, spawn_kwargs
from .platform.shell import build_shell_candidates
from .platform.system import is_windows
from .utils import askpass
from .utils.output import lowercase_first

# Pattern nhan dien command can Node runtime. Neu match -> phai source NVM.
# Word-boundary de tranh match nham (vd 'nodemon' cung match 'node' neu khong \b).
_NODE_CMD_RE = re.compile(r"\b(npm|pnpm|yarn|npx|node|bun|deno)\b")


def _run_popen(
    args: List[str],
    env=None,
    *,
    sub_id: Optional[str] = None,
    payload_id: Optional[int] = None,
    mode: str = "sequential",
    display_command: Optional[str] = None,
    interactive_tty: bool = False,
) -> Tuple[int, str]:
    """Spawn subprocess, stream stdout to console, return (exit_code, output).

    Shared helper cho moi backend shell (zsh/bash/sh/Windows).

    Khi `sub_id` duoc truyen (khac None), process duoc dang ky vao subrun
    registry de co the quan ly/kill tu ben ngoai. Khong truyen -> khong register
    (giu nguyen hanh vi cu).

    `display_command`: command goc user viet (khong co prefix `source ~/.nvm/...`).
    Dung lam label trong registry de UI hien thi dep. Fallback ve args[-1] neu None.

    `interactive_tty=True` (POSIX): KHONG dung stdin=DEVNULL va KHONG
    start_new_session -> process con ke thua controlling terminal cua watcher,
    nho do ssh/git co the prompt user nhap passphrase truc tiep nhu terminal
    binh thuong. Chi dung cho auth command khi KHONG co passphrase tu dong.
    Khi bat interactive_tty, bo qua subrun register (khong the killpg an toan
    vi process con dung chung pgid voi watcher).
    """
    if interactive_tty and not is_windows():
        # Inherit stdin (TTY that) + khong tao session moi -> giu controlling
        # terminal. ssh se prompt user nhap passphrase truc tiep.
        process = subprocess.Popen(
            args,
            text=True,
            encoding="utf-8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=None,
            bufsize=1,
            env=env,
        )
    else:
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
            **spawn_kwargs(),
        )

    # Khi interactive_tty: bo qua register de tranh killpg nham vao pgid cua
    # watcher (process con khong tao session rieng).
    if interactive_tty and not is_windows():
        sub_id = None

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
                pgid=get_pgid(process.pid),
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

    # Lenh can auth (git push/fetch/pull/clone, ssh, scp, sftp):
    # - Neu user DA setup passphrase tu dong (env/file/keyring) -> set SSH_ASKPASS
    #   de ssh goi helper, push chay khong can hoi.
    # - Neu CHUA co passphrase -> KHONG set SSH_ASKPASS; chay command voi TTY
    #   ke thua tu watcher de ssh prompt user nhap passphrase truc tiep (nhu
    #   terminal binh thuong). Tranh truong hop helper exit 1 lam ssh fail ngay
    #   ma khong cho user co hoi nhap pass.
    # Cac lenh khac khong dung den -> giu nguyen hanh vi cu.
    interactive_tty = False
    if askpass.is_auth_command(cmd):
        if askpass.get_passphrase():
            askpass.setup_env(env)
        elif not is_windows():
            interactive_tty = True

    # `display_command` = command goc user viet, truyen xuong de lam label dep.
    common = {
        "sub_id": sub_id,
        "payload_id": payload_id,
        "mode": mode,
        "display_command": cmd,
        "interactive_tty": interactive_tty,
    }

    # Linux - source NVM chi khi command can Node runtime.
    # Tranh overhead ~3s moi lan load NVM cho cac command khong lien quan.
    needs_nvm = bool(_NODE_CMD_RE.search(cmd))

    # Candidate shell argv cho OS hien tai. Windows/macOS: 1 candidate (khong
    # fallback — giu nguyen hanh vi cu). Linux: zsh -> bash -> sh.
    candidates = build_shell_candidates(cmd, needs_nvm)

    if len(candidates) == 1:
        # Single candidate: goi truc tiep, khong catch FileNotFoundError
        # (giu nguyen hanh vi cu tren Windows/macOS).
        return _run_popen(candidates[0], env=env, **common)

    # Multi-candidate (Linux): fallback khi shell khong tim thay.
    for argv in candidates:
        try:
            return _run_popen(argv, env=env, **common)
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
