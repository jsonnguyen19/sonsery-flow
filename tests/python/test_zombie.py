"""Unit tests cho runctx/platform/zombie.py.

Coverage: _read_stat_linux (format parse, missing file, bad format, bad pgrp),
_read_stat_non_linux, _read_stat dispatcher, is_zombie (Linux/non-Linux, Z
state), group_has_live_process (non-Linux None, /proc unreadable None, live
process True, only zombies False, no match False).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from runctx.platform import zombie as z

# ============ _read_stat_linux ============


class TestReadStatLinux:
    def test_valid_zombie(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        stat = tmp_path / "stat"
        stat.write_text("1234 (bash) Z 1 100 100 0 -1\n", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        # Direct read from the /proc path, monkeypatched via fake open.
        result = z._read_stat_linux(1234)
        assert result == ("Z", 100)

    def test_valid_running(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        stat = tmp_path / "stat"
        stat.write_text("1234 (python) R 1 200 200 0 -1\n", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        assert z._read_stat_linux(1234) == ("R", 200)

    def test_missing_file(self, monkeypatch: pytest.MonkeyPatch):
        def raise_fnf(*a, **k):
            raise FileNotFoundError()

        monkeypatch.setattr(z, "open", raise_fnf, raising=False)
        assert z._read_stat_linux(99999) is None

    def test_permission_denied(self, monkeypatch: pytest.MonkeyPatch):
        def raise_perm(*a, **k):
            raise PermissionError()

        monkeypatch.setattr(z, "open", raise_perm, raising=False)
        assert z._read_stat_linux(1) is None

    def test_generic_oserror(self, monkeypatch: pytest.MonkeyPatch):
        def raise_os(*a, **k):
            raise OSError()

        monkeypatch.setattr(z, "open", raise_os, raising=False)
        assert z._read_stat_linux(1) is None

    def test_no_rparen(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        stat = tmp_path / "stat"
        stat.write_text("garbage no paren", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        assert z._read_stat_linux(1) is None

    def test_too_few_fields(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        stat = tmp_path / "stat"
        stat.write_text("123 (x) R\n", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        assert z._read_stat_linux(1) is None

    def test_bad_pgrp(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        stat = tmp_path / "stat"
        stat.write_text("1 (x) R 1 notanint 0\n", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        assert z._read_stat_linux(1) is None

    def test_comm_with_parens(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        # comm co the chua ')' -> phai lay rparen cuoi cung.
        stat = tmp_path / "stat"
        stat.write_text("1 (a)b) R 1 42 0\n", encoding="utf-8")
        monkeypatch.setattr(z, "open", lambda p, **k: open(stat, encoding="utf-8"), raising=False)
        assert z._read_stat_linux(1) == ("R", 42)


# ============ _read_stat_non_linux + dispatcher ============


class TestReadStatDispatch:
    def test_non_linux_none(self):
        assert z._read_stat_non_linux(1234) is None

    def test_dispatch_linux(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z, "_read_stat_linux", lambda pid: ("Z", 42))
        assert z._read_stat(1) == ("Z", 42)

    def test_dispatch_non_linux(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: False)
        assert z._read_stat(1) is None


# ============ is_zombie ============


class TestIsZombie:
    def test_non_linux_false(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: False)
        assert z.is_zombie(1234) is False

    def test_linux_zombie(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z, "_read_stat_linux", lambda pid: ("Z", 100))
        assert z.is_zombie(1234) is True

    def test_linux_running(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z, "_read_stat_linux", lambda pid: ("R", 100))
        assert z.is_zombie(1234) is False

    def test_linux_no_stat(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z, "_read_stat_linux", lambda pid: None)
        assert z.is_zombie(1234) is False


# ============ group_has_live_process ============


class TestGroupHasLiveProcess:
    def test_non_linux_none(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: False)
        assert z.group_has_live_process(100) is None

    def test_proc_unreadable(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)

        def raise_os(*a, **k):
            raise OSError()

        monkeypatch.setattr(z.os, "listdir", raise_os)
        assert z.group_has_live_process(100) is None

    def test_live_process_found(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z.os, "listdir", lambda p: ["1234", "5678", "notdigit"])

        def fake_stat(pid):
            return ("R", 100) if pid == 1234 else None

        monkeypatch.setattr(z, "_read_stat_linux", fake_stat)
        assert z.group_has_live_process(100) is True

    def test_only_zombies(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z.os, "listdir", lambda p: ["1234", "5678"])

        def fake_stat(pid):
            return ("Z", 100)

        monkeypatch.setattr(z, "_read_stat_linux", fake_stat)
        assert z.group_has_live_process(100) is False

    def test_no_match(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z.os, "listdir", lambda p: ["1234"])

        def fake_stat(pid):
            return ("R", 999)  # different pgid

        monkeypatch.setattr(z, "_read_stat_linux", fake_stat)
        assert z.group_has_live_process(100) is False

    def test_mixed_group_returns_true(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(z, "is_linux", lambda: True)
        monkeypatch.setattr(z.os, "listdir", lambda p: ["1", "2", "3"])
        data = {1: ("Z", 100), 2: None, 3: ("R", 100)}
        monkeypatch.setattr(z, "_read_stat_linux", lambda pid: data.get(pid))
        assert z.group_has_live_process(100) is True
