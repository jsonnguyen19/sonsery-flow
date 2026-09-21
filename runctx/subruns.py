"""Sub-run registry + kill helpers.

Quan ly cac sub-process do tool `shell` sinh ra: xem dang chay gi, kill tung cai,
khong de orphan khi watchctx tat.

Xem docs/features-subrun-manager.md de biet thiet ke day du.

Public API:
- register / mark_status / unregister
- list_all / get_one
- kill_one / kill_all / cleanup_all / prune_stale
- subrun_paths / read_registry / write_registry

Registry file: .state/watchctx.subruns.json (atomic write + file lock).
"""

from __future__ import annotations

import json
import os
import platform
import subprocess
import time
from pathlib import Path
from typing import Any

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME

# ============ CONSTANTS ============

CONFIG_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME
STATE_DIR = CONFIG_DIR / ".state"
SUBUNS_FILE = STATE_DIR / "watchctx.subruns.json"
SUBUNS_LOCK_FILE = STATE_DIR / "watchctx.subruns.lock"
SUBUNS_TMP_FILE = STATE_DIR / "watchctx.subruns.json.tmp"

REGISTRY_VERSION = 1

# Grace period truoc khi SIGKILL.
KILL_GRACE_SECONDS = 5.0
KILL_POLL_INTERVAL = 0.2
# Doi toi da sau SIGKILL truoc khi danh dau 'stuck'.
KILL_FINAL_WAIT = 1.0
# Doi toi da cho cleanup_all (dung trong finally watcher).
CLEANUP_TIMEOUT = 10.0

# Windows creation flag: tao process group rieng (khong co killpg thuc su,
# nhung co the gui CTRL_BREAK_EVENT va taskkill /T).
if platform.system() == "Windows":
    CREATE_NEW_PROCESS_GROUP = subprocess.CREATE_NEW_PROCESS_GROUP  # type: ignore[attr-defined]
else:
    CREATE_NEW_PROCESS_GROUP = 0


# ============ FILE LOCK ============


class _FileLock:
    """Cross-platform advisory lock tren 1 file.

    POSIX: fcntl.flock. Windows: msvcrt.locking. Khong re-entrant.
    Dung context manager.
    """

    def __init__(self, path: Path, timeout: float = 2.0):
        self.path = path
        self.timeout = timeout
        self._fh = None

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._fh = open(self.path, "a+")
        deadline = time.time() + self.timeout
        while True:
            try:
                self._acquire()
                return self
            except OSError:
                if time.time() >= deadline:
                    # Khong lay duoc lock trong timeout -> van tiep tuc (best-effort).
                    # Ghi registry co the race nhung hiem khi xay ra.
                    return self
                time.sleep(0.05)

    def _acquire(self) -> None:
        assert self._fh is not None
        if platform.system() == "Windows":
            import msvcrt

            msvcrt.locking(self._fh.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

    def __exit__(self, *_exc):
        fh = self._fh
        try:
            if fh is not None:
                if platform.system() == "Windows":
                    import msvcrt

                    try:
                        msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
                    except OSError:
                        pass
                else:
                    import fcntl

                    try:
                        fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                    except OSError:
                        pass
        finally:
            try:
                if fh is not None:
                    fh.close()
            except Exception:
                pass
            self._fh = None


# ============ REGISTRY I/O ============


def _empty_registry() -> dict[str, Any]:
    return {
        "version": REGISTRY_VERSION,
        "updated_at": int(time.time() * 1000),
        "subruns": [],
    }


def read_registry() -> dict[str, Any]:
    """Doc registry. Tra empty neu file khong ton tai / corrupt."""
    if not SUBUNS_FILE.exists():
        return _empty_registry()
    try:
        raw = SUBUNS_FILE.read_text(encoding="utf-8")
        data = json.loads(raw)
        if not isinstance(data, dict) or "subruns" not in data:
            return _empty_registry()
        if not isinstance(data["subruns"], list):
            return _empty_registry()
        return data
    except Exception:
        return _empty_registry()


def write_registry(data: dict[str, Any]) -> None:
    """Atomic write: ghi tmp -> os.replace.

    Caller phai giu _FileLock truoc khi goi (xem helper `_with_lock`).
    """
    data["version"] = REGISTRY_VERSION
    data["updated_at"] = int(time.time() * 1000)
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = str(SUBUNS_TMP_FILE)
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, str(SUBUNS_FILE))


def _with_lock(fn):
    """Decorator: chay fn trong _FileLock."""

    def wrapper(*args, **kwargs):
        with _FileLock(SUBUNS_LOCK_FILE):
            return fn(*args, **kwargs)

    return wrapper


# ============ PROCESS HELPERS ============


def _is_zombie_linux(pid: int) -> bool:
    """Tren Linux: doc /proc/<pid>/stat, kiem tra state co phai 'Z' (zombie).

    Zombie la process da chet nhung chua duoc reap boi cha. No van chiem PID
    slot nen os.kill(pid, 0) van thanh cong -> can loai tru de tranh detect sai
    la 'con song'.

    Tra False neu khong doc duoc (khong phai Linux, hoac process khong ton tai).
    """
    if platform.system() != "Linux":
        return False
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8") as f:
            content = f.read()
        # Format: pid (comm) state ...  -> state la ky tu don sau dau ) cuoi cung
        rparen = content.rfind(")")
        if rparen == -1:
            return False
        rest = content[rparen + 2 :]
        state = rest[0] if rest else ""
        return state == "Z"
    except (FileNotFoundError, PermissionError, OSError):
        return False


def _is_pid_alive(pid: int) -> bool:
    """Check process con song THUC SU (khong tinh zombie). Cross-platform."""
    if pid <= 0:
        return False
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
    try:
        os.kill(pid, 0)
    except Exception:
        return False
    # Tren Linux: loai tru zombie.
    return not _is_zombie_linux(pid)


def _group_alive(pgid: int) -> bool:
    """Check con process nao trong group song THUC SU hay khong.

    POSIX: killpg(pgid, 0) -> khong raise = con process trong group.
    NHUNG killpg khong phan biet duoc zombie. Tren Linux, phai scan tung
    PID trong group va loai tru zombie.

    Windows: fallback check pid goc.
    """
    if pgid <= 0:
        return False
    if platform.system() == "Windows":
        return _is_pid_alive(pgid)
    # Kiem tra group co ton tai khong truoc.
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
    # Tren Linux, doc /proc de tim process cung PGID.
    if platform.system() == "Linux":
        live_found = False
        try:
            for entry in os.listdir("/proc"):
                if not entry.isdigit():
                    continue
                pid = int(entry)
                try:
                    with open(f"/proc/{pid}/stat", encoding="utf-8") as f:
                        content = f.read()
                    rparen = content.rfind(")")
                    if rparen == -1:
                        continue
                    rest = content[rparen + 2 :]
                    fields = rest.split()
                    # fields[0] = state, fields[2] = pgrp (vi tri 5 trong stat goc)
                    if len(fields) < 3:
                        continue
                    state = fields[0]
                    pgrp = int(fields[2])
                    if pgrp != pgid:
                        continue
                    if state == "Z":
                        continue  # zombie -> coi nhu da chet
                    live_found = True
                    break
                except (FileNotFoundError, PermissionError, ValueError, OSError):
                    continue
        except OSError:
            # Khong doc duoc /proc -> fallback coi nhu con song (an toan).
            return True
        return live_found
    # macOS / BSD: khong co /proc, fallback killpg 0.
    return True


def _killpg(pgid: int, sig: int) -> bool:
    """Gui signal cho ca process group. Tra True neu gui thanh cong."""
    if pgid <= 0:
        return False
    if platform.system() == "Windows":
        # Windows: taskkill /F /T /PID <pid> kill ca cay.
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(pgid)],
                capture_output=True,
                timeout=5,
            )
            return True
        except Exception:
            return False
    try:
        os.killpg(pgid, sig)
        return True
    except ProcessLookupError:
        return True  # Da chet roi -> coi nhu thanh cong.
    except Exception:
        return False


# ============ PUBLIC API ============


def register(
    sub_id: str,
    *,
    payload_id: int | None,
    tool: str,
    label: str,
    command: str,
    mode: str,
    pid: int,
    pgid: int,
) -> None:
    """Them entry `running` vao registry."""
    with _FileLock(SUBUNS_LOCK_FILE):
        data = read_registry()
        # Dedup: neu sub_id da ton tai (race/retry), update thay vi them moi.
        data["subruns"] = [r for r in data["subruns"] if r.get("sub_id") != sub_id]
        data["subruns"].append(
            {
                "sub_id": sub_id,
                "payload_id": payload_id,
                "tool": tool,
                "label": label,
                "command": command,
                "mode": mode,
                "pid": pid,
                "pgid": pgid,
                "started_at": int(time.time() * 1000),
                "status": "running",
                "exit_code": None,
            }
        )
        write_registry(data)


def mark_status(sub_id: str, status: str, exit_code: int | None = None) -> None:
    """Cap nhat status (va exit_code neu co) cua 1 sub-run.

    Khi status la 'done' / 'error' / 'stuck' -> ghi them finished_at (epoch ms)
    de UI hien thi elapsed dung (dung yen, khong tang mai).
    """
    with _FileLock(SUBUNS_LOCK_FILE):
        data = read_registry()
        for r in data["subruns"]:
            if r.get("sub_id") == sub_id:
                r["status"] = status
                if exit_code is not None:
                    r["exit_code"] = int(exit_code)
                if status in ("done", "error", "stuck"):
                    r["finished_at"] = int(time.time() * 1000)
                break
        write_registry(data)


def unregister(sub_id: str) -> None:
    """Xoa entry khoi registry."""
    with _FileLock(SUBUNS_LOCK_FILE):
        data = read_registry()
        before = len(data["subruns"])
        data["subruns"] = [r for r in data["subruns"] if r.get("sub_id") != sub_id]
        if len(data["subruns"]) != before:
            write_registry(data)


def list_all() -> list[dict[str, Any]]:
    """Tra list sub-run (khong lock doc — chi doc).

    Sort on dinh theo (payload_id, index trong payload) de UI hien thi dung
    thu tu command user viet. Parse tu sub_id format '<payload_id>:<index>'.
    Fallback ve started_at neu sub_id khong dung format.
    """
    data = read_registry()
    runs = list(data.get("subruns", []))

    def _sort_key(r: dict[str, Any]):
        sub_id = r.get("sub_id", "")
        if ":" in sub_id:
            pid_part, _, idx_part = sub_id.rpartition(":")
            try:
                return (0, int(pid_part) if pid_part.isdigit() else 0, int(idx_part))
            except ValueError:
                pass
        return (1, r.get("started_at", 0), 0)

    runs.sort(key=_sort_key)
    return runs


def get_one(sub_id: str) -> dict[str, Any] | None:
    for r in read_registry().get("subruns", []):
        if r.get("sub_id") == sub_id:
            return r
    return None


def kill_one(sub_id: str) -> dict[str, Any]:
    """Kill 1 sub-run: SIGTERM -> grace -> SIGKILL.

    Idempotent: neu entry khong ton tai / da chet -> tra ok.
    Tra {ok, sub_id, exit_code?, reason?}.
    """
    entry = get_one(sub_id)
    if entry is None:
        return {"ok": False, "sub_id": sub_id, "reason": "not found"}

    status = entry.get("status")
    pgid = int(entry.get("pgid") or 0)

    if status in ("done", "error"):
        return {"ok": True, "sub_id": sub_id, "exit_code": entry.get("exit_code")}

    mark_status(sub_id, "killing")

    # Neu group da chet tu truoc -> mark done luon.
    if not _group_alive(pgid):
        mark_status(sub_id, "done", exit_code=0)
        return {"ok": True, "sub_id": sub_id, "exit_code": 0}

    # SIGTERM
    _killpg(pgid, 15)  # 15 = SIGTERM

    deadline = time.time() + KILL_GRACE_SECONDS
    while time.time() < deadline:
        if not _group_alive(pgid):
            mark_status(sub_id, "done", exit_code=143)  # 128 + 15
            return {"ok": True, "sub_id": sub_id, "exit_code": 143}
        time.sleep(KILL_POLL_INTERVAL)

    # SIGKILL
    _killpg(pgid, 9)  # 9 = SIGKILL
    time.sleep(KILL_FINAL_WAIT)
    if not _group_alive(pgid):
        mark_status(sub_id, "done", exit_code=137)  # 128 + 9
        return {"ok": True, "sub_id": sub_id, "exit_code": 137}

    # Van con song -> danh dau stuck.
    mark_status(sub_id, "stuck")
    return {"ok": False, "sub_id": sub_id, "reason": "stuck (group still alive after SIGKILL)"}


def kill_all() -> dict[str, Any]:
    """Kill tat ca sub-run. Kill tuan tu (don gian, it khi > 10 cai).

    Tra {ok, killed: [sub_id], failed: [{sub_id, reason}]}.
    """
    killed: list[str] = []
    failed: list[dict[str, Any]] = []
    for entry in list_all():
        sub_id = entry.get("sub_id")
        if not sub_id:
            continue
        if entry.get("status") in ("done", "error"):
            continue
        res = kill_one(sub_id)
        if res.get("ok"):
            killed.append(sub_id)
        else:
            failed.append({"sub_id": sub_id, "reason": res.get("reason", "unknown")})
    return {"ok": True, "killed": killed, "failed": failed}


def cleanup_all(timeout: float = CLEANUP_TIMEOUT) -> None:
    """Goi trong finally cua watcher: kill het sub-run, doi toi da `timeout`.

    Best-effort — khong raise du co loi. Xoa registry file khi xong.
    """
    deadline = time.time() + timeout
    try:
        for entry in list_all():
            if time.time() >= deadline:
                break
            sub_id = entry.get("sub_id")
            if not sub_id or entry.get("status") in ("done", "error"):
                continue
            try:
                kill_one(sub_id)
            except Exception:
                pass
    finally:
        # Xoa registry file — tranh carry-over sang phien khac.
        try:
            SUBUNS_FILE.unlink(missing_ok=True)
        except Exception:
            pass
        try:
            SUBUNS_TMP_FILE.unlink(missing_ok=True)
        except Exception:
            pass


def prune_stale() -> dict[str, Any]:
    """Khi watcher start: kill PGID con song trong registry cu, xoa file.

    Tra {killed: [...], pruned: N}.
    """
    killed: list[str] = []
    pruned = 0
    try:
        for entry in list_all():
            sub_id = entry.get("sub_id")
            pgid = int(entry.get("pgid") or 0)
            status = entry.get("status")
            if not sub_id:
                pruned += 1
                continue
            if status in ("done", "error"):
                pruned += 1
                continue
            if _group_alive(pgid) and kill_one(sub_id).get("ok"):
                killed.append(sub_id)
            pruned += 1
    finally:
        try:
            SUBUNS_FILE.unlink(missing_ok=True)
        except Exception:
            pass
        try:
            SUBUNS_TMP_FILE.unlink(missing_ok=True)
        except Exception:
            pass
    return {"killed": killed, "pruned": pruned}


def make_sub_id(payload_id: int | None, index: int) -> str:
    """Format sub_id chuan: '<payload_id>:<index>'. Fallback 'x' neu khong co id."""
    pid_part = str(payload_id) if payload_id is not None else "x"
    return f"{pid_part}:{index}"
