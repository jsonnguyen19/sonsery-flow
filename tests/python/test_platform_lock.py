"""Unit tests cho runctx/platform/lock.py.

Chi test dispatcher shape + POSIX path (chay tren Linux CI). Windows path
(msvcrt) khong the chay tren Linux, nen stub msvcrt qua sys.modules.
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path

import pytest

from runctx.platform import lock as lock_mod

posix_only = pytest.mark.skipif(os.name == "nt", reason="fcntl is POSIX-only")


@pytest.fixture
def fh(tmp_path: Path):
    p = tmp_path / "lockfile"
    f = open(p, "a+")
    yield f
    try:
        f.close()
    except Exception:
        pass


@pytest.fixture
def fake_msvcrt(monkeypatch: pytest.MonkeyPatch):
    """Stub msvcrt.locking — msvcrt khong ton tai tren Linux/macOS CI."""
    calls: list[tuple[int, int, int]] = []
    fake = types.SimpleNamespace(
        LK_NBLCK=2,
        LK_UNLCK=0,
        locking=lambda fd, mode, n: calls.append((fd, mode, n)),
    )
    monkeypatch.setitem(sys.modules, "msvcrt", fake)  # type: ignore[arg-type]
    return calls


class TestPosixLock:
    @posix_only
    def test_acquire_and_release(self, fh):
        lock_mod.acquire_lock(fh, windows=False)
        lock_mod.release_lock(fh, windows=False)

    @posix_only
    def test_acquire_twice_different_files(self, tmp_path: Path):
        f1 = open(tmp_path / "a", "a+")
        f2 = open(tmp_path / "b", "a+")
        try:
            lock_mod.acquire_lock(f1, windows=False)
            lock_mod.acquire_lock(f2, windows=False)
            lock_mod.release_lock(f1, windows=False)
            lock_mod.release_lock(f2, windows=False)
        finally:
            f1.close()
            f2.close()

    @posix_only
    def test_release_without_acquire_is_safe(self, fh):
        # best-effort: khong raise ke ca khi chua acquire.
        lock_mod.release_lock(fh, windows=False)


class TestDispatcherWindows:
    def test_acquire_windows_uses_msvcrt(self, fh, fake_msvcrt):
        lock_mod.acquire_lock(fh, windows=True)
        assert fake_msvcrt and fake_msvcrt[0][1] == 2  # LK_NBLCK

    def test_release_windows_uses_msvcrt(self, fh, fake_msvcrt):
        lock_mod.release_lock(fh, windows=True)
        assert fake_msvcrt and fake_msvcrt[0][1] == 0  # LK_UNLCK

    def test_release_windows_swallows_oserror(self, fh, monkeypatch: pytest.MonkeyPatch):
        def boom(*a, **k):
            raise OSError("release failed")

        fake = types.SimpleNamespace(LK_NBLCK=2, LK_UNLCK=0, locking=boom)
        monkeypatch.setitem(sys.modules, "msvcrt", fake)  # type: ignore[arg-type]
        lock_mod.release_lock(fh, windows=True)  # khong raise
