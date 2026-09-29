"""Linux zombie detection.

Zombie la process da chet nhung chua duoc reap boi cha. No van chiem PID slot
nen os.kill(pid, 0) van thanh cong -> can loai tru de tranh detect sai la
'con song'.

Pattern: public function = dispatcher thuan, private = `_<action>_<platform>`.
Tren non-Linux, `_read_stat_*` va `group_has_live_process_*` deu tra None/False
ngay (khong doc /proc).
"""

from __future__ import annotations

import os

from .system import is_linux

# ============ /proc READ (private, Linux-only) ============


def _read_stat_linux(pid: int) -> tuple[str, int] | None:
    """Doc /proc/<pid>/stat, tra (state, pgrp) hoac None neu khong doc duoc.

    Format: `pid (comm) state ppid pgrp ...` -> state la ky tu don sau dau ) cuoi cung,
    pgrp la field thu 3 trong phan con lai (0-indexed: 0=state, 1=ppid, 2=pgrp).
    """
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8") as f:
            content = f.read()
    except (FileNotFoundError, PermissionError, OSError):
        return None
    rparen = content.rfind(")")
    if rparen == -1:
        return None
    rest = content[rparen + 2 :]
    fields = rest.split()
    if len(fields) < 3:
        return None
    state = fields[0]
    try:
        pgrp = int(fields[2])
    except ValueError:
        return None
    return state, pgrp


def _read_stat_non_linux(pid: int) -> tuple[str, int] | None:
    """Non-Linux: khong co /proc -> luon None."""
    return None


def _read_stat(pid: int) -> tuple[str, int] | None:
    if is_linux():
        return _read_stat_linux(pid)
    return _read_stat_non_linux(pid)


# ============ PUBLIC API (dispatcher) ============


def is_zombie(pid: int) -> bool:
    """Tren Linux: True neu process la zombie. Non-Linux: False."""
    if not is_linux():
        return False
    info = _read_stat_linux(pid)
    return info is not None and info[0] == "Z"


def group_has_live_process(pgid: int) -> bool | None:
    """Scan /proc de tim process thuc su con song (khong tinh zombie) trong group.

    Tra:
    - True  : co it nhat 1 process state != 'Z' trong group
    - False : group chi con zombie (hoac khong co process nao)
    - None  : khong doc duoc /proc (caller nen coi nhu 'con song' cho an toan)

    Chi co y nghia tren Linux. Non-Linux -> None.
    """
    if not is_linux():
        return None
    try:
        entries = os.listdir("/proc")
    except OSError:
        return None
    for entry in entries:
        if not entry.isdigit():
            continue
        info = _read_stat_linux(int(entry))
        if info is None:
            continue
        state, pgrp = info
        if pgrp != pgid:
            continue
        if state == "Z":
            continue
        return True
    return False
