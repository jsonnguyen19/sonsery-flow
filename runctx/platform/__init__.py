"""Cross-platform primitives.

Tap trung MOI logic phan biet OS (platform.system(), ctypes Windows, /proc Linux,
Posix signal vs taskkill). Caller chi goi ham, khong tu check platform nua.

Modules:
- system.py   : detect OS, process group flags, spawn kwargs.
- process.py  : is_pid_alive, is_group_alive, terminate/kill pid/group.
- zombie.py   : Linux /proc zombie detection (dung boi process.py).

Public API (re-export o day de `from runctx.platform import X` cho gon):
- current_os / is_windows / is_linux / is_macos
- spawn_kwargs / create_new_process_group_flag / get_pgid
- is_pid_alive / is_group_alive
- kill_pid / kill_group / terminate_pid
- SIGTERM / SIGKILL
"""

from __future__ import annotations

from .process import (
    SIGKILL,
    SIGTERM,
    is_group_alive,
    is_pid_alive,
    kill_group,
    kill_pid,
    terminate_pid,
)
from .system import (
    create_new_process_group_flag,
    current_os,
    get_pgid,
    is_linux,
    is_macos,
    is_windows,
    spawn_kwargs,
)

__all__ = [
    "SIGKILL",
    "SIGTERM",
    "create_new_process_group_flag",
    "current_os",
    "get_pgid",
    "is_group_alive",
    "is_linux",
    "is_macos",
    "is_pid_alive",
    "is_windows",
    "kill_group",
    "kill_pid",
    "spawn_kwargs",
    "terminate_pid",
]
