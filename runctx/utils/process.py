"""Process helpers: check pid running, shutdown previous watcher."""

import os
import platform
import signal
import subprocess
import time
from pathlib import Path


def is_process_running(pid: int) -> bool:
    """Check if a process with given PID is running."""
    if platform.system() == "Windows":
        try:
            import ctypes

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if handle:
                kernel32.CloseHandle(handle)
                return True
            return False
        except Exception:
            return False
    else:
        try:
            os.kill(pid, 0)
            return True
        except Exception:
            # OSError (khong ton tai / khong quyen) hoac bat ky loi nao khac
            return False


def _terminate_windows(old_pid: int) -> None:
    """Terminate a process on Windows (best-effort, taskkill fallback)."""
    try:
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        PROCESS_TERMINATE = 0x0001
        handle = kernel32.OpenProcess(PROCESS_TERMINATE, False, old_pid)
        if handle:
            kernel32.TerminateProcess(handle, 0)
            kernel32.CloseHandle(handle)
            time.sleep(0.5)
            if is_process_running(old_pid):
                subprocess.run(
                    ["taskkill", "/F", "/PID", str(old_pid)],
                    capture_output=True,
                    timeout=5,
                )
            print(f"Successfully shut down old process (PID: {old_pid})")
        else:
            # Fallback to taskkill
            subprocess.run(
                ["taskkill", "/F", "/PID", str(old_pid)],
                capture_output=True,
                timeout=5,
            )
    except Exception as e:
        print(f"WARN: Failed to terminate process: {e}")
        # Last resort
        try:
            subprocess.run(
                ["taskkill", "/F", "/PID", str(old_pid)],
                capture_output=True,
                timeout=5,
            )
        except Exception:
            pass


def shutdown_old_watchctx(pid_file: Path) -> None:
    """Shutdown previous watchctx process if exists. Cross-platform."""
    if not pid_file.exists():
        return

    try:
        old_pid = int(pid_file.read_text(encoding="utf-8").strip())
        if is_process_running(old_pid):
            print(f"Shutting down old watchctx process (PID: {old_pid})...")

            if platform.system() == "Windows":
                _terminate_windows(old_pid)
            else:
                # UNIX/Linux/macOS
                try:
                    os.kill(old_pid, signal.SIGTERM)
                    time.sleep(0.5)
                    if is_process_running(old_pid):
                        os.kill(old_pid, signal.SIGKILL)
                        print(f"Force killed old process (PID: {old_pid})")
                    else:
                        print(f"Successfully shut down old process (PID: {old_pid})")
                except OSError:
                    pass
    except (ValueError, FileNotFoundError) as e:
        print(f"WARN: Failed to read PID file: {e}")

    # Remove stale PID file
    try:
        pid_file.unlink(missing_ok=True)
    except Exception:
        pass
