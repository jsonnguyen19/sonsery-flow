"""PID/PGID alive check + kill/terminate (cross-platform).

Pattern: public function = dispatcher thuan (lookup + goi private). Private
function = `_<action>_<subject>_<platform>`. Caller khong can biet OS.

Windows: taskkill /F /PID (single) va /F /T /PID (tree).
POSIX  : os.kill (single) va os.killpg (group).
"""

from __future__ import annotations

import os
import subprocess
import time

from .system import is_linux, is_windows
from .zombie import group_has_live_process, is_zombie

# Windows kernel32 consts
_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_PROCESS_TERMINATE = 0x0001

# POSIX signal numbers (dung so int de tranh import signal chi de lay const).
SIGTERM = 15
SIGKILL = 9

# Timeout cho taskkill subprocess.
_TASKKILL_TIMEOUT = 5


# ============ WINDOWS CTYPES HELPERS (private) ============


def _open_handle_windows(pid: int, access: int):
    """Mo handle Windows cho pid. Tra handle hoac None neu fail."""
    try:
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        return kernel32.OpenProcess(access, False, pid)
    except Exception:
        return None


def _close_handle_windows(handle) -> None:
    try:
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CloseHandle(handle)
    except Exception:
        pass


# ============ IS PID ALIVE (dispatcher) ============


def _is_pid_alive_windows(pid: int) -> bool:
    handle = _open_handle_windows(pid, _PROCESS_QUERY_LIMITED_INFORMATION)
    if handle:
        _close_handle_windows(handle)
        return True
    return False


def _is_pid_alive_posix(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except Exception:
        return False
    # Tren Linux: loai tru zombie.
    return not is_zombie(pid)


def is_pid_alive(pid: int) -> bool:
    """Check process con song THUC SU (khong tinh zombie). Cross-platform."""
    if pid <= 0:
        return False
    if is_windows():
        return _is_pid_alive_windows(pid)
    return _is_pid_alive_posix(pid)


# ============ IS GROUP ALIVE (dispatcher) ============


def _is_group_alive_windows(pgid: int) -> bool:
    """Windows khong co group -> fallback check pid goc."""
    return is_pid_alive(pgid)


def _is_group_alive_linux(pgid: int) -> bool:
    """Linux: kiem tra group ton tai + scan /proc loai tru zombie."""
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        # Group ton tai nhung khong co quyen -> coi nhu con song.
        return True
    except Exception:
        return False
    # Group ton tai -> scan cac PID trong group, loai tru zombie.
    result = group_has_live_process(pgid)
    if result is None:
        # Khong doc duoc /proc -> fallback coi nhu con song (an toan).
        return True
    return result


def _is_group_alive_posix(pgid: int) -> bool:
    """macOS / BSD: khong co /proc, fallback killpg 0."""
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except Exception:
        return False
    return True


def is_group_alive(pgid: int) -> bool:
    """Check con process nao trong group song THUC SU hay khong.

    Windows: fallback check pid goc.
    Linux  : killpg(0) + scan /proc loai tru zombie.
    macOS/BSD: killpg(0) (khong co /proc).
    """
    if pgid <= 0:
        return False
    if is_windows():
        return _is_group_alive_windows(pgid)
    if is_linux():
        return _is_group_alive_linux(pgid)
    return _is_group_alive_posix(pgid)


# ============ KILL PID (dispatcher) ============


def _kill_pid_windows(pid: int, sig: int) -> bool:
    """Windows: taskkill /F /PID (sig bi bo qua — Windows khong ho tro signal)."""
    try:
        subprocess.run(
            ["taskkill", "/F", "/PID", str(pid)],
            capture_output=True,
            timeout=_TASKKILL_TIMEOUT,
        )
        return True
    except Exception:
        return False


def _kill_pid_posix(pid: int, sig: int) -> bool:
    try:
        os.kill(pid, sig)
        return True
    except ProcessLookupError:
        return True  # Da chet roi -> coi nhu thanh cong.
    except Exception:
        return False


def kill_pid(pid: int, sig: int = SIGTERM) -> bool:
    """Gui signal toi 1 PID. Windows: taskkill /F /PID. Tra True neu gui thanh cong."""
    if pid <= 0:
        return False
    if is_windows():
        return _kill_pid_windows(pid, sig)
    return _kill_pid_posix(pid, sig)


# ============ KILL GROUP (dispatcher) ============


def _kill_group_windows(pgid: int, sig: int) -> bool:
    """Windows: taskkill /F /T /PID kill ca cay (sig bi bo qua)."""
    try:
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pgid)],
            capture_output=True,
            timeout=_TASKKILL_TIMEOUT,
        )
        return True
    except Exception:
        return False


def _kill_group_posix(pgid: int, sig: int) -> bool:
    try:
        os.killpg(pgid, sig)
        return True
    except ProcessLookupError:
        return True  # Da chet roi -> coi nhu thanh cong.
    except Exception:
        return False


def kill_group(pgid: int, sig: int = SIGTERM) -> bool:
    """Gui signal cho ca process group. Windows: taskkill /F /T /PID.

    Tra True neu gui thanh cong (hoac da chet roi).
    """
    if pgid <= 0:
        return False
    if is_windows():
        return _kill_group_windows(pgid, sig)
    return _kill_group_posix(pgid, sig)


# ============ TERMINATE PID (dispatcher) ============


def _terminate_pid_windows(pid: int) -> None:
    """Terminate 1 process tren Windows (best-effort, taskkill fallback).

    Giu NGUYEN hanh vi ban cu (OpenProcess / TerminateProcess / taskkill fallback):
    1. OpenProcess(PROCESS_TERMINATE) -> TerminateProcess -> CloseHandle
    2. sleep(0.5)
    3. Neu con song -> taskkill /F /PID
    4. print 'Successfully shut down old process (PID: ...)'
    Fallback khi OpenProcess fail: taskkill /F /PID truc tiep.
    Exception: print WARN + taskkill last resort.
    """
    try:
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        handle = kernel32.OpenProcess(_PROCESS_TERMINATE, False, pid)
        if handle:
            kernel32.TerminateProcess(handle, 0)
            kernel32.CloseHandle(handle)
            time.sleep(0.5)
            if is_pid_alive(pid):
                subprocess.run(
                    ["taskkill", "/F", "/PID", str(pid)],
                    capture_output=True,
                    timeout=_TASKKILL_TIMEOUT,
                )
            print(f"Successfully shut down old process (PID: {pid})")
        else:
            # Fallback to taskkill
            subprocess.run(
                ["taskkill", "/F", "/PID", str(pid)],
                capture_output=True,
                timeout=_TASKKILL_TIMEOUT,
            )
    except Exception as e:
        print(f"WARN: Failed to terminate process: {e}")
        # Last resort
        try:
            subprocess.run(
                ["taskkill", "/F", "/PID", str(pid)],
                capture_output=True,
                timeout=_TASKKILL_TIMEOUT,
            )
        except Exception:
            pass


def terminate_pid(pid: int) -> None:
    """Terminate 1 process (best-effort). Windows: OpenProcess/TerminateProcess
    + taskkill fallback. Non-Windows: no-op (caller khong nen goi).
    """
    if is_windows():
        _terminate_pid_windows(pid)


# ============ SHUTDOWN PID (dispatcher) ============
#
# Y nghia: tat 1 process da cu (vd watcher phien truoc). Windows dung
# OpenProcess/TerminateProcess + taskkill fallback (giu nguyen hanh vi cu).
# POSIX dung SIGTERM -> doi 0.5s -> SIGKILL neu con song.


_SIGTERM_GRACE_SECONDS = 0.5


def _shutdown_pid_windows(pid: int) -> None:
    _terminate_pid_windows(pid)


def _shutdown_pid_posix(pid: int) -> None:
    kill_pid(pid, SIGTERM)
    time.sleep(_SIGTERM_GRACE_SECONDS)
    if is_pid_alive(pid):
        kill_pid(pid, SIGKILL)
        print(f"Force killed old process (PID: {pid})")
    else:
        print(f"Successfully shut down old process (PID: {pid})")


def shutdown_pid(pid: int) -> None:
    """Shutdown 1 process da cu (best-effort). Windows: _shutdown_pid_windows,
    POSIX: _shutdown_pid_posix. Caller khong can biet OS.
    """
    if is_windows():
        _shutdown_pid_windows(pid)
    else:
        _shutdown_pid_posix(pid)
