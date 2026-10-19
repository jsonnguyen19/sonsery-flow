"""Unit tests cho runctx/platform/process.py (POSIX path).

Windows branch (ctypes/msvcrt/taskkill) khong chay duoc tren Linux, nhung
van test dispatcher shape (patch is_windows=True + stub backend).

Muc tieu: catch regression khi ai sua dispatch table hoac doi hanh vi
"already dead -> success".
"""

from __future__ import annotations

import os
import signal
import subprocess
from typing import Any

import pytest

from runctx.platform import process as p

# ============ is_pid_alive / is_group_alive ============


class TestIsPidAlive:
    def test_non_positive(self):
        assert p.is_pid_alive(0) is False
        assert p.is_pid_alive(-1) is False

    def test_own_pid_alive(self):
        assert p.is_pid_alive(os.getpid()) is True

    def test_dead_pid(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_zombie", lambda pid: False)
        # PID cuc lon -> khong ton tai.
        assert p.is_pid_alive(999_999) is False

    def test_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)
        monkeypatch.setattr(p, "_is_pid_alive_windows", lambda pid: True)
        assert p.is_pid_alive(42) is True

    def test_posix_uses_is_zombie(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_zombie", lambda pid: True)
        assert p.is_pid_alive(os.getpid()) is False


class TestIsGroupAlive:
    def test_non_positive(self):
        assert p.is_group_alive(0) is False

    def test_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: True)
        assert p.is_group_alive(42) is True

    def test_linux_dispatch_uses_scan(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: True)
        # killpg(0) must be a no-op for the scan branch to run.
        monkeypatch.setattr(p.os, "killpg", lambda *a, **k: None)
        monkeypatch.setattr(p, "group_has_live_process", lambda pgid: True)
        assert p.is_group_alive(os.getpid()) is True

    def test_linux_group_lookup_error_means_dead(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: True)
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(ProcessLookupError())
        )
        assert p.is_group_alive(999_999) is False

    def test_linux_permission_error_means_alive(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: True)
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(PermissionError())
        )
        assert p.is_group_alive(1) is True

    def test_linux_proc_unreadable_treated_as_alive(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: True)
        monkeypatch.setattr(p.os, "killpg", lambda *a, **k: None)
        monkeypatch.setattr(p, "group_has_live_process", lambda pgid: None)
        assert p.is_group_alive(1) is True

    def test_posix_macos_path(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: False)
        monkeypatch.setattr(p.os, "killpg", lambda *a, **k: None)
        assert p.is_group_alive(1) is True


# ============ kill_pid / kill_group ============


class TestKillPid:
    def test_non_positive(self):
        assert p.kill_pid(0) is False
        assert p.kill_pid(-1) is False

    def test_already_dead_is_success(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(
            p.os, "kill", lambda *a, **k: (_ for _ in ()).throw(ProcessLookupError())
        )
        assert p.kill_pid(999_999) is True

    def test_other_error(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p.os, "kill", lambda *a, **k: (_ for _ in ()).throw(PermissionError()))
        assert p.kill_pid(1) is False

    def test_posix_ok(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[tuple[int, int]] = []
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p.os, "kill", lambda pid, sig: calls.append((pid, sig)))
        assert p.kill_pid(42, signal.SIGTERM) is True
        assert calls == [(42, signal.SIGTERM)]

    def test_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)

        def fake_run(args: list[str], **kwargs: Any):
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        assert p.kill_pid(42) is True


class TestKillGroup:
    def test_non_positive(self):
        assert p.kill_group(0) is False

    def test_posix_ok(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[tuple[int, int]] = []
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p.os, "killpg", lambda pid, sig: calls.append((pid, sig)))
        assert p.kill_group(42, signal.SIGKILL) is True
        assert calls == [(42, signal.SIGKILL)]

    def test_already_dead_is_success(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(ProcessLookupError())
        )
        assert p.kill_group(999_999) is True

    def test_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)

        def fake_run(args: list[str], **kwargs: Any):
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        assert p.kill_group(42) is True


# ============ terminate_pid / shutdown_pid ============


class TestTerminateShutdown:
    def test_terminate_noop_on_posix(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        # Khong raise, khong lam gi.
        p.terminate_pid(42)

    def test_shutdown_posix_graceful(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        calls: list[tuple[str, int, int]] = []
        monkeypatch.setattr(
            p, "kill_pid", lambda pid, sig=15: calls.append(("kill", pid, sig)) or True
        )
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: False)
        monkeypatch.setattr(p.time, "sleep", lambda _s: None)
        p.shutdown_pid(42)
        assert calls == [("kill", 42, p.SIGTERM)]

    def test_shutdown_posix_force_kill(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        calls: list[int] = []
        monkeypatch.setattr(p, "kill_pid", lambda pid, sig=15: calls.append(sig) or True)
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: True)
        monkeypatch.setattr(p.time, "sleep", lambda _s: None)
        p.shutdown_pid(42)
        assert calls == [p.SIGTERM, p.SIGKILL]
