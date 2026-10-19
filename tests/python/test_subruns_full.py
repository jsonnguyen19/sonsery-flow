"""Unit tests for runctx/subruns.py — registry + kill flow not yet covered.

Supplements test_subruns.py (old file) and test_term.py (real spawn).
Tests here stub is_group_alive / kill_group to control the branch taken.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from runctx import subruns


@pytest.fixture(autouse=True)
def _isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(subruns, "SUBUNS_FILE", tmp_path / "subruns.json")
    monkeypatch.setattr(subruns, "SUBUNS_LOCK_FILE", tmp_path / "subruns.lock")
    monkeypatch.setattr(subruns, "SUBUNS_TMP_FILE", tmp_path / "subruns.json.tmp")
    yield


def _register(sub_id: str = "1:0", **over: Any) -> None:
    kw: dict[str, Any] = {
        "payload_id": 1,
        "tool": "shell",
        "label": "cmd",
        "command": "ls",
        "mode": "sequential",
        "pid": 100,
        "pgid": 100,
    }
    kw.update(over)
    subruns.register(sub_id, **kw)


# ============ register / mark_status / unregister ============


class TestRegistry:
    def test_register_adds_running(self):
        _register()
        entry = subruns.get_one("1:0")
        assert entry is not None
        assert entry["status"] == "running"
        assert entry["pid"] == 100

    def test_register_dedup_overwrites(self):
        _register()
        _register(pid=200)
        entries = subruns.list_all()
        assert len(entries) == 1
        assert entries[0]["pid"] == 200

    def test_mark_status_done_sets_finished_at(self):
        _register()
        subruns.mark_status("1:0", "done", exit_code=0)
        entry = subruns.get_one("1:0")
        assert entry is not None
        assert entry["status"] == "done"
        assert entry["exit_code"] == 0
        assert "finished_at" in entry

    def test_mark_status_running_keeps_no_finished_at(self):
        _register()
        subruns.mark_status("1:0", "running")
        entry = subruns.get_one("1:0")
        assert entry is not None
        assert "finished_at" not in entry

    def test_mark_status_missing_is_noop(self):
        _register()
        subruns.mark_status("nope", "done")
        assert subruns.get_one("nope") is None

    def test_unregister(self):
        _register()
        subruns.unregister("1:0")
        assert subruns.get_one("1:0") is None

    def test_unregister_missing_is_noop(self):
        _register()
        subruns.unregister("nope")
        assert len(subruns.list_all()) == 1

    def test_list_all_sorted_by_payload_then_index(self):
        _register("2:0", payload_id=2)
        _register("1:1", payload_id=1)
        _register("1:0", payload_id=1)
        ids = [r["sub_id"] for r in subruns.list_all()]
        assert ids == ["1:0", "1:1", "2:0"]

    def test_list_all_fallback_sort_on_bad_sub_id(self):
        # sub_id not in the expected format -> fallback key (1, started_at, 0).
        _register("weird-id", payload_id=None)
        _register("1:0")
        ids = [r["sub_id"] for r in subruns.list_all()]
        # A well-formed entry (key 0) comes before the fallback one (key 1).
        assert ids.index("1:0") < ids.index("weird-id")


# ============ kill_one ============


class TestKillOne:
    def test_not_found(self):
        out = subruns.kill_one("nope")
        assert out["ok"] is False
        assert "not found" in out["reason"]

    def test_already_done(self):
        _register()
        subruns.mark_status("1:0", "done", exit_code=0)
        out = subruns.kill_one("1:0")
        assert out["ok"] is True
        assert out["exit_code"] == 0

    def test_already_error(self):
        _register()
        subruns.mark_status("1:0", "error", exit_code=1)
        out = subruns.kill_one("1:0")
        assert out["ok"] is True

    def test_group_dead_immediately(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        monkeypatch.setattr(subruns, "is_group_alive", lambda pgid: False)
        out = subruns.kill_one("1:0")
        assert out["ok"] is True
        assert out["exit_code"] == 0
        entry = subruns.get_one("1:0")
        assert entry is not None
        assert entry["status"] == "done"

    def test_sigterm_graceful(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        calls: list[tuple[int, int]] = []
        alive_seq = iter([True, False])  # first alive, then dead
        monkeypatch.setattr(subruns, "is_group_alive", lambda pgid: next(alive_seq, False))
        monkeypatch.setattr(
            subruns, "kill_group", lambda pgid, sig: calls.append((pgid, sig)) or True
        )
        monkeypatch.setattr(subruns.time, "sleep", lambda _s: None)
        out = subruns.kill_one("1:0")
        assert out["ok"] is True
        assert out["exit_code"] == 143
        assert calls == [(100, subruns.SIGTERM)]

    def test_sigkill_after_grace(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        calls: list[tuple[int, int]] = []
        # Simulate: pre-check + grace loop all see alive, DEAD after SIGKILL.
        # kill_group(SIGKILL) flips state -> is_group_alive returns False.
        state = {"sigkilled": False}

        def fake_alive(pgid: int) -> bool:
            return not state["sigkilled"]

        def fake_kill(pgid: int, sig: int) -> bool:
            calls.append((pgid, sig))
            if sig == subruns.SIGKILL:
                state["sigkilled"] = True
            return True

        # time.time(): monotonically increasing, jumps 100s per call -> the
        # grace loop always exits on its first check.
        clock = {"v": 0.0}

        def fake_time() -> float:
            clock["v"] += 100.0
            return clock["v"]

        monkeypatch.setattr(subruns, "is_group_alive", fake_alive)
        monkeypatch.setattr(subruns, "kill_group", fake_kill)
        monkeypatch.setattr(subruns.time, "sleep", lambda _s: None)
        monkeypatch.setattr(subruns.time, "time", fake_time)
        out = subruns.kill_one("1:0")
        assert out["ok"] is True
        assert out["exit_code"] == 137
        assert (100, subruns.SIGKILL) in calls

    def test_stuck_when_still_alive(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        monkeypatch.setattr(subruns, "is_group_alive", lambda pgid: True)
        monkeypatch.setattr(subruns, "kill_group", lambda pgid, sig: True)
        monkeypatch.setattr(subruns.time, "sleep", lambda _s: None)
        # The deadline loop must finish immediately -> use an increasing time.time.
        t = {"v": 0.0}

        def fake_time() -> float:
            t["v"] += 1.0
            return t["v"]

        monkeypatch.setattr(subruns.time, "time", fake_time)
        out = subruns.kill_one("1:0")
        assert out["ok"] is False
        assert "stuck" in out["reason"]


# ============ kill_all / cleanup / prune ============


class TestBulkOps:
    def test_kill_all_empty(self):
        out = subruns.kill_all()
        assert out["ok"] is True
        assert out["killed"] == []

    def test_kill_all_skips_done(self, monkeypatch: pytest.MonkeyPatch):
        _register("1:0")
        subruns.mark_status("1:0", "done")
        _register("1:1", pgid=101)
        monkeypatch.setattr(subruns, "is_group_alive", lambda pgid: False)
        out = subruns.kill_all()
        assert out["ok"] is True
        assert "1:1" in out["killed"]
        assert "1:0" not in out["killed"]

    def test_cleanup_all_skips_done(self):
        _register()
        subruns.mark_status("1:0", "done")
        subruns.cleanup_all(timeout=0.01)
        assert not subruns.SUBUNS_FILE.exists()

    def test_cleanup_all_timeout_breaks(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        # time.time is already >= deadline from the start
        monkeypatch.setattr(subruns.time, "time", lambda: 1e9)
        subruns.cleanup_all(timeout=0.0)
        # The file is still deleted in the finally block.
        assert not subruns.SUBUNS_FILE.exists()

    def test_prune_stale_skips_done(self):
        _register()
        subruns.mark_status("1:0", "done")
        out = subruns.prune_stale()
        assert out["pruned"] == 1
        assert out["killed"] == []

    def test_prune_stale_kills_live(self, monkeypatch: pytest.MonkeyPatch):
        _register()
        monkeypatch.setattr(subruns, "is_group_alive", lambda pgid: True)
        monkeypatch.setattr(subruns, "kill_one", lambda sid: {"ok": True})
        out = subruns.prune_stale()
        assert "1:0" in out["killed"]

    def test_prune_stale_missing_sub_id(self):
        # Overwrite the file directly with an entry missing sub_id.
        subruns.SUBUNS_FILE.write_text(
            json.dumps({"version": 1, "subruns": [{"status": "running"}]}),
            encoding="utf-8",
        )
        out = subruns.prune_stale()
        assert out["pruned"] == 1
        assert out["killed"] == []
