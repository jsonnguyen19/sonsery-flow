"""Tests cho các nhánh WINDOWS của runctx/platform/process.py.

Chạy được trên Linux CI bằng cách stub `ctypes.WinDLL` + `subprocess.run`.
Coverage: _open_handle_windows, _close_handle_windows, _is_pid_alive_windows,
_is_group_alive_windows, _kill_pid_windows, _kill_group_windows,
_terminate_pid_windows (OpenProcess ok + still alive + dead + exception),
_shutdown_pid_windows, terminate_pid/shutdown_pid dispatcher.
"""

from __future__ import annotations

import subprocess
import sys
import types
from typing import Any

import pytest

from runctx.platform import process as p

# ============ fake ctypes.WinDLL ============


class _FakeKernel32:
    def __init__(
        self,
        *,
        open_handle: Any = 1,
        terminate_raises: bool = False,
        open_raises: bool = False,
        close_raises: bool = False,
    ) -> None:
        self.open_handle = open_handle
        self.terminate_raises = terminate_raises
        self.open_raises = open_raises
        self.close_raises = close_raises
        self.calls: list[tuple] = []

    def OpenProcess(self, access: int, inherit: bool, pid: int) -> Any:
        self.calls.append(("OpenProcess", access, inherit, pid))
        if self.open_raises:
            raise OSError("open failed")
        return self.open_handle

    def TerminateProcess(self, handle: Any, code: int) -> None:
        self.calls.append(("TerminateProcess", handle, code))
        if self.terminate_raises:
            raise OSError("terminate failed")

    def CloseHandle(self, handle: Any) -> None:
        self.calls.append(("CloseHandle", handle))
        if self.close_raises:
            raise OSError("close failed")


def _install_fake_ctypes(monkeypatch: pytest.MonkeyPatch, kernel32: _FakeKernel32) -> None:
    """Cài ctypes.WinDLL giả trả về kernel32 cho mọi lần gọi."""
    fake_ctypes = types.SimpleNamespace(WinDLL=lambda *a, **k: kernel32)
    monkeypatch.setitem(sys.modules, "ctypes", fake_ctypes)  # type: ignore[arg-type]


# ============ _open_handle_windows / _close_handle_windows ============


class TestOpenCloseHandle:
    def test_open_returns_handle(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=123)
        _install_fake_ctypes(monkeypatch, k)
        assert p._open_handle_windows(42, p._PROCESS_QUERY_LIMITED_INFORMATION) == 123
        assert k.calls[0] == ("OpenProcess", p._PROCESS_QUERY_LIMITED_INFORMATION, False, 42)

    def test_open_returns_zero(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=0)
        _install_fake_ctypes(monkeypatch, k)
        assert p._open_handle_windows(42, p._PROCESS_TERMINATE) == 0

    def test_open_raises(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_raises=True)
        _install_fake_ctypes(monkeypatch, k)
        assert p._open_handle_windows(42, 0) is None

    def test_close_ok(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32()
        _install_fake_ctypes(monkeypatch, k)
        p._close_handle_windows(123)
        assert k.calls == [("CloseHandle", 123)]

    def test_close_raises_swallowed(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(close_raises=True)
        _install_fake_ctypes(monkeypatch, k)
        p._close_handle_windows(123)  # không raise


# ============ _is_pid_alive_windows ============


class TestIsPidAliveWindows:
    def test_alive(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=1)
        _install_fake_ctypes(monkeypatch, k)
        assert p._is_pid_alive_windows(42) is True

    def test_dead(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=0)
        _install_fake_ctypes(monkeypatch, k)
        assert p._is_pid_alive_windows(42) is False


class TestIsGroupAliveWindows:
    def test_delegates_to_is_pid_alive(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: True)
        assert p._is_group_alive_windows(42) is True


# ============ _kill_pid_windows / _kill_group_windows ============


class TestKillWindows:
    def test_kill_pid_runs_taskkill(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[list[str]] = []

        def fake_run(args: list[str], **k: Any):
            calls.append(args)
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        assert p._kill_pid_windows(42, p.SIGTERM) is True
        assert calls[0] == ["taskkill", "/F", "/PID", "42"]

    def test_kill_pid_failure(self, monkeypatch: pytest.MonkeyPatch):
        def boom(*a: Any, **k: Any):
            raise OSError("taskkill failed")

        monkeypatch.setattr(p.subprocess, "run", boom)
        assert p._kill_pid_windows(42, p.SIGTERM) is False

    def test_kill_group_runs_taskkill_tree(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[list[str]] = []

        def fake_run(args: list[str], **k: Any):
            calls.append(args)
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        assert p._kill_group_windows(99, p.SIGKILL) is True
        assert calls[0] == ["taskkill", "/F", "/T", "/PID", "99"]

    def test_kill_group_failure(self, monkeypatch: pytest.MonkeyPatch):
        def boom(*a: Any, **k: Any):
            raise OSError("nope")

        monkeypatch.setattr(p.subprocess, "run", boom)
        assert p._kill_group_windows(99, p.SIGKILL) is False


# ============ _terminate_pid_windows ============


class TestTerminatePidWindows:
    def test_openprocess_ok_and_dead(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        k = _FakeKernel32(open_handle=1)
        _install_fake_ctypes(monkeypatch, k)
        monkeypatch.setattr(p.time, "sleep", lambda _s: None)
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: False)
        p._terminate_pid_windows(42)
        assert ("TerminateProcess", 1, 0) in k.calls
        assert ("CloseHandle", 1) in k.calls
        assert "Successfully shut down" in capsys.readouterr().out

    def test_openprocess_ok_and_still_alive_runs_taskkill(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=1)
        _install_fake_ctypes(monkeypatch, k)
        monkeypatch.setattr(p.time, "sleep", lambda _s: None)
        monkeypatch.setattr(p, "is_pid_alive", lambda pid: True)
        runs: list[list[str]] = []

        def fake_run(args: list[str], **kw: Any):
            runs.append(args)
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        p._terminate_pid_windows(42)
        assert runs == [["taskkill", "/F", "/PID", "42"]]

    def test_openprocess_zero_falls_back_to_taskkill(self, monkeypatch: pytest.MonkeyPatch):
        k = _FakeKernel32(open_handle=0)
        _install_fake_ctypes(monkeypatch, k)
        runs: list[list[str]] = []

        def fake_run(args: list[str], **kw: Any):
            runs.append(args)
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        p._terminate_pid_windows(42)
        assert runs == [["taskkill", "/F", "/PID", "42"]]

    def test_openprocess_raises_falls_back_to_taskkill(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        k = _FakeKernel32(open_raises=True)
        _install_fake_ctypes(monkeypatch, k)
        runs: list[list[str]] = []

        def fake_run(args: list[str], **kw: Any):
            runs.append(args)
            return subprocess.CompletedProcess(args, 0, b"", b"")

        monkeypatch.setattr(p.subprocess, "run", fake_run)
        p._terminate_pid_windows(42)
        assert runs and runs[0] == ["taskkill", "/F", "/PID", "42"]
        assert "WARN" in capsys.readouterr().out

    def test_final_fallback_swallows(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        k = _FakeKernel32(open_raises=True)
        _install_fake_ctypes(monkeypatch, k)

        def boom(*a: Any, **kw: Any):
            raise OSError("still failing")

        monkeypatch.setattr(p.subprocess, "run", boom)
        # Không raise dù cả 2 lần taskkill fail.
        p._terminate_pid_windows(42)
        assert "WARN" in capsys.readouterr().out


# ============ dispatcher ============


class TestDispatcherWindows:
    def test_terminate_pid_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)
        called: list[int] = []
        monkeypatch.setattr(p, "_terminate_pid_windows", lambda pid: called.append(pid))
        p.terminate_pid(42)
        assert called == [42]

    def test_terminate_pid_posix_noop(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        called: list[int] = []
        monkeypatch.setattr(p, "_terminate_pid_windows", lambda pid: called.append(pid))
        p.terminate_pid(42)
        assert called == []

    def test_shutdown_pid_windows_dispatch(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: True)
        called: list[int] = []
        monkeypatch.setattr(p, "_terminate_pid_windows", lambda pid: called.append(pid))
        p.shutdown_pid(42)
        assert called == [42]


# ============ extra POSIX branches chưa cover ============


class TestPosixExtraBranches:
    def test_is_group_alive_linux_generic_exception(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(p, "is_windows", lambda: False)
        monkeypatch.setattr(p, "is_linux", lambda: True)
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("weird"))
        )
        assert p._is_group_alive_linux(1) is False

    def test_is_group_alive_posix_generic_exception(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("weird"))
        )
        assert p._is_group_alive_posix(1) is False

    def test_is_group_alive_posix_process_lookup(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(ProcessLookupError())
        )
        assert p._is_group_alive_posix(1) is False

    def test_is_group_alive_posix_permission(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(PermissionError())
        )
        assert p._is_group_alive_posix(1) is True

    def test_kill_group_posix_generic_exception(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            p.os, "killpg", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("weird"))
        )
        assert p._kill_group_posix(1, p.SIGTERM) is False
