"""Process helpers: check pid running, shutdown previous watcher.

Logic cross-platform da duoc day xuong runctx.platform.*; module nay chi
goi ham (facade), khong tu check platform nua.
"""

from __future__ import annotations

from pathlib import Path

from ..platform import is_pid_alive
from ..platform.process import shutdown_pid

# Giu lai API cu de backward-compat (tests + watcher import).
is_process_running = is_pid_alive


def shutdown_old_watchctx(pid_file: Path) -> None:
    """Shutdown previous watchctx process if exists. Cross-platform.

    Logic OS (Windows: OpenProcess/TerminateProcess + taskkill fallback,
    POSIX: SIGTERM -> doi -> SIGKILL) nam o runctx.platform.process.shutdown_pid.
    """
    if not pid_file.exists():
        return

    try:
        old_pid = int(pid_file.read_text(encoding="utf-8").strip())
        if is_pid_alive(old_pid):
            print(f"Shutting down old watchctx process (PID: {old_pid})...")
            shutdown_pid(old_pid)
    except (ValueError, FileNotFoundError) as e:
        print(f"WARN: Failed to read PID file: {e}")

    # Remove stale PID file
    try:
        pid_file.unlink(missing_ok=True)
    except Exception:
        pass
