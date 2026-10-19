"""Extra coverage, round 2 — remaining error / boundary branches.

Entirely monkeypatch + tmp_path: no network, no long-lived process, and no
real user state. Goal: raise coverage of modules still below 90%
(subruns, term_runner, watcher helpers, fs_read, rpc).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from runctx import rpc as rpc_mod
from runctx import subruns
from runctx import term_runner as tr
from runctx import watcher as watcher_mod
from runctx.tools import fs_read

# ============================================================
# runctx.subruns: read_registry corrupt / lock timeout
# ============================================================


class TestSubrunsRegistryEdges:
    @pytest.fixture(autouse=True)
    def _isolated(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(subruns, "SUBUNS_FILE", tmp_path / "r.json")
        monkeypatch.setattr(subruns, "SUBUNS_LOCK_FILE", tmp_path / "r.lock")
        monkeypatch.setattr(subruns, "SUBUNS_TMP_FILE", tmp_path / "r.json.tmp")
        yield

    def test_read_corrupt_json_returns_empty(self):
        subruns.SUBUNS_FILE.write_text("not-json", encoding="utf-8")
        data = subruns.read_registry()
        assert data["subruns"] == []
        assert data["version"] == subruns.REGISTRY_VERSION

    def test_read_missing_subruns_key_returns_empty(self):
        subruns.SUBUNS_FILE.write_text(json.dumps({"version": 1}), encoding="utf-8")
        assert subruns.read_registry()["subruns"] == []

    def test_read_non_list_subruns_returns_empty(self):
        subruns.SUBUNS_FILE.write_text(
            json.dumps({"version": 1, "subruns": "oops"}), encoding="utf-8"
        )
        assert subruns.read_registry()["subruns"] == []

    def test_file_lock_timeout_proceeds_best_effort(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ):
        # acquire always raises OSError -> _FileLock exits after the deadline, does NOT raise.
        monkeypatch.setattr(
            subruns, "acquire_lock", lambda fh, windows: (_ for _ in ()).throw(OSError("busy"))
        )
        clock = {"v": 0.0}

        def fake_time() -> float:
            clock["v"] += 10.0
            return clock["v"]

        monkeypatch.setattr(subruns.time, "time", fake_time)
        lock_path = tmp_path / "x.lock"
        with subruns._FileLock(lock_path, timeout=0.0) as lk:
            assert lk is not None


# ============================================================
# runctx.term_runner: _kill_group (POSIX branch) + spawn fallback
# ============================================================


class TestTermRunnerEdges:
    def test_kill_group_posix_sigterm_then_sigkill(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[tuple[int, int]] = []
        monkeypatch.setattr(tr, "is_windows", lambda: False)
        monkeypatch.setattr(tr, "get_pgid", lambda pid: pid)
        monkeypatch.setattr(
            tr.os, "killpg", lambda pgid, sig: calls.append((pgid, sig)), raising=False
        )
        monkeypatch.setattr(tr.time, "sleep", lambda _s: None)
        tr._kill_group(4242)
        assert (4242, tr.SIGTERM) in calls
        assert (4242, tr.SIGKILL) in calls

    def test_kill_group_get_pgid_raises_falls_back_pid(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[tuple[int, int]] = []
        monkeypatch.setattr(tr, "is_windows", lambda: False)

        def boom(pid: int) -> int:
            raise RuntimeError("no pgid")

        monkeypatch.setattr(tr, "get_pgid", boom)
        monkeypatch.setattr(
            tr.os, "killpg", lambda pgid, sig: calls.append((pgid, sig)), raising=False
        )
        monkeypatch.setattr(tr.time, "sleep", lambda _s: None)
        tr._kill_group(999)
        assert (999, tr.SIGTERM) in calls

    def test_kill_group_windows_taskkill(self, monkeypatch: pytest.MonkeyPatch):
        invoked: list[list[str]] = []

        class FakeCompleted:
            returncode = 0

        def fake_run(args, **kwargs):
            invoked.append(args)
            return FakeCompleted()

        monkeypatch.setattr(tr, "is_windows", lambda: True)
        monkeypatch.setattr(tr.subprocess, "run", fake_run)
        tr._kill_group(777)
        assert invoked and invoked[0][0] == "taskkill"
        assert "777" in invoked[0]


# ============================================================
# runctx.watcher helpers (_build_output_obj / _publish_result)
# ============================================================


class TestWatcherHelpers:
    def test_build_output_success_json_array(self):
        raw = watcher_mod._build_output_obj(True, json.dumps([{"a": 1}]), {"id": 5})
        data = json.loads(raw)
        assert data["success"] is True
        assert data["data"] == [{"a": 1}]
        assert data["id"] == 5
        assert data["error"] is None

    def test_build_output_success_plain_lines(self):
        raw = watcher_mod._build_output_obj(True, "line1\nline2", None)
        data = json.loads(raw)
        assert data["data"] == ["line1", "line2"]
        assert "id" not in data

    def test_build_output_failure(self):
        raw = watcher_mod._build_output_obj(False, "boom", {"id": 9})
        data = json.loads(raw)
        assert data["success"] is False
        assert data["error"] == "boom"
        assert data["id"] == 9

    def test_build_output_empty(self):
        raw = watcher_mod._build_output_obj(True, "   ", None)
        data = json.loads(raw)
        assert data["data"] == []

    def test_publish_result(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}
        monkeypatch.setattr(
            watcher_mod, "set_latest_result", lambda s: captured.update({"latest": s})
        )
        monkeypatch.setattr(watcher_mod, "set_clipboard", lambda s: captured.update({"clip": s}))
        monkeypatch.setattr(watcher_mod, "write_hash", lambda path, h: captured.update({"hash": h}))
        out_hash = watcher_mod._publish_result("hello")
        assert captured["latest"] == "hello"
        assert captured["clip"] == "hello"
        assert captured["hash"] == out_hash


# ============================================================
# runctx.tools.fs_read: search name/content, list missing, read_file errors
# ============================================================


class TestFsReadEdges:
    @pytest.fixture(autouse=True)
    def _root(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(fs_read, "_get_root", lambda kind: tmp_path)
        monkeypatch.setattr(
            fs_read,
            "_resolve_tool_path",
            lambda rel, kind: tmp_path / rel if rel != "." else tmp_path,
        )
        yield

    def test_search_missing_query(self):
        out = fs_read.handle_search({})
        assert out[0]["success"] is False
        assert "query" in out[0]["error"]

    def test_search_unknown_mode(self, tmp_path: Path):
        (tmp_path / "x.txt").write_text("a", encoding="utf-8")
        out = fs_read.handle_search({"query": "x", "mode": "weird"})
        assert out[0]["success"] is False
        assert "unknown search mode" in out[0]["error"]

    def test_search_content_rg_error(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        (tmp_path / "x.txt").write_text("a", encoding="utf-8")
        monkeypatch.setattr(
            fs_read, "_run", lambda args, cwd=None: {"code": 2, "output": "", "error": "boom"}
        )
        out = fs_read.handle_search({"query": "a", "mode": "content"})
        assert out[0]["success"] is False
        assert out[0]["error"] == "boom"

    def test_search_content_no_match_exit_1_ok(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
    ):
        (tmp_path / "x.txt").write_text("a", encoding="utf-8")
        monkeypatch.setattr(fs_read, "_run", lambda args, cwd=None: {"code": 1, "output": ""})
        out = fs_read.handle_search({"query": "zzz", "mode": "content"})
        assert out[0]["success"] is True
        assert out[0]["matches"] == []

    def test_search_name(self, tmp_path: Path):
        (tmp_path / "abc.txt").write_text("x", encoding="utf-8")
        out = fs_read.handle_search({"query": "abc", "mode": "name"})
        assert out[0]["success"] is True
        assert any("abc.txt" in m for m in out[0]["matches"])

    def test_read_file_missing(self):
        out = fs_read.handle_read_file({"path": "nope.txt"})
        assert out[0]["success"] is False
        assert "not found" in out[0]["error"].lower()

    def test_read_file_is_dir(self, tmp_path: Path):
        (tmp_path / "sub").mkdir()
        out = fs_read.handle_read_file({"path": "sub"})
        assert out[0]["success"] is False
        assert "directory" in out[0]["error"].lower()

    def test_list_missing_dir(self):
        out = fs_read.handle_list({"path": "missing"})
        assert out[0]["success"] is False

    def test_stat_missing(self):
        out = fs_read.handle_stat({"path": "nope"})
        assert out[0]["success"] is False


# ============================================================
# runctx.rpc: _resolve_within_root
# ============================================================


class TestRpcResolve:
    def test_blocklist_rejects(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        from runctx import constants as C

        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        with pytest.raises(rpc_mod.RpcError) as exc_info:
            rpc_mod._resolve_within_root("secret/x", tmp_path)
        assert exc_info.value.status == 400
        assert "blocked" in str(exc_info.value).lower()

    def test_relative_inside_root(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        from runctx import constants as C

        monkeypatch.setattr(C, "PATH_BLOCKLIST", [])
        got = rpc_mod._resolve_within_root("a/b.txt", tmp_path)
        assert got == (tmp_path / "a/b.txt").resolve()

    def test_absolute_kept(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        from runctx import constants as C

        monkeypatch.setattr(C, "PATH_BLOCKLIST", [])
        target = tmp_path / "abs.txt"
        got = rpc_mod._resolve_within_root(str(target), tmp_path)
        assert got == target.resolve()
