"""Unit tests cho runctx/platform/lock.py.

Chi test dispatcher shape + POSIX path (chay tren Linux CI). Windows path
(msvcrt) khong the chay tren Linux, chi assert no-raise khi release.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from runctx.platform import lock as lock_mod


@pytest.fixture
def fh(tmp_path: Path):
    p = tmp_path / "lockfile"
    f = open(p, "a+")
    yield f
    try:
        f.close()
    except Exception:
        pass


class TestPosixLock:
    def test_acquire_and_release(self, fh):
        lock_mod.acquire_lock(fh, windows=False)
        lock_mod.release_lock(fh, windows=False)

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

    def test_release_without_acquire_is_safe(self, fh):
        # best-effort: khong raise ke ca khi chua acquire.
        lock_mod.release_lock(fh, windows=False)


class TestDispatcherOnly:
    def test_acquire_windows_raises_on_linux(self, fh):
        # msvcrt khong ton tai tren Linux -> ImportError.
        with pytest.raises(ImportError):
            lock_mod.acquire_lock(fh, windows=True)

    def test_release_windows_safe_on_linux(self, fh):
        # Best-effort: ImportError (subclass cua Exception, khong phai OSError)
        # -> thuc te release_lock chi catch OSError, nen ImportError se raise.
        # Test nay assert hanh vi THAT (khong che giau loi he thong).
        with pytest.raises(ImportError):
            lock_mod.release_lock(fh, windows=True)
