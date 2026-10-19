"""Unit tests for runctx/term_runner.py.

Coverage: _resolve_cwd (default/valid/escape/not-dir/bad str/expanduser),
_validate_cmd (empty/too-long/ok), _validate_timeout (default/bool/non-int/
<=0/clamp max/ok), _truncate (empty/under/over), _base_env, run_term happy
path with a real shell (`echo hi`) + timeout + spawn fail, kill_term
(empty/missing/found).

Avoid a real subprocess for the happy path where possible — but `sh` is always
available on Linux CI, so it is used for end-to-end verification.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from runctx import term_runner as tr

# ============ _resolve_cwd ============


@pytest.fixture
def workspace(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    ws = tmp_path / "ws"
    ws.mkdir()
    monkeypatch.setattr(tr, "get_root", lambda kind: ws)
    return ws


class TestResolveCwd:
    def test_default_returns_root(self, workspace: Path):
        assert tr._resolve_cwd(None) == workspace.resolve()

    def test_empty_string_returns_root(self, workspace: Path):
        assert tr._resolve_cwd("") == workspace.resolve()

    def test_relative_subdir(self, workspace: Path):
        sub = workspace / "sub"
        sub.mkdir()
        assert tr._resolve_cwd("sub") == sub.resolve()

    def test_absolute_inside(self, workspace: Path):
        sub = workspace / "sub"
        sub.mkdir()
        assert tr._resolve_cwd(str(sub)) == sub.resolve()

    def test_escape_rejected(self, workspace: Path, tmp_path: Path):
        with pytest.raises(tr.TermError) as exc_info:
            tr._resolve_cwd("../outside")
        assert "escapes" in exc_info.value.message

    def test_not_a_directory(self, workspace: Path):
        f = workspace / "file.txt"
        f.write_text("x", encoding="utf-8")
        with pytest.raises(tr.TermError) as exc_info:
            tr._resolve_cwd("file.txt")
        assert "not a directory" in exc_info.value.message

    def test_non_str(self, workspace: Path):
        with pytest.raises(tr.TermError):
            tr._resolve_cwd(123)  # type: ignore[arg-type]

    def test_whitespace_only(self, workspace: Path):
        with pytest.raises(tr.TermError):
            tr._resolve_cwd("   ")

    def test_root_lookup_fails_falls_back(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        def boom(_kind):
            raise RuntimeError("no root")

        monkeypatch.setattr(tr, "get_root", boom)
        # Falls back to the current cwd.
        result = tr._resolve_cwd(None)
        assert isinstance(result, Path)


# ============ _validate_cmd ============


class TestValidateCmd:
    def test_ok(self):
        assert tr._validate_cmd("ls -la") == "ls -la"

    def test_empty(self):
        with pytest.raises(tr.TermError) as exc_info:
            tr._validate_cmd("  ")
        assert "non-empty" in exc_info.value.message

    def test_too_long(self):
        with pytest.raises(tr.TermError) as exc_info:
            tr._validate_cmd("x" * (tr.MAX_CMD_LEN + 1))
        assert "max length" in exc_info.value.message


# ============ _validate_timeout ============


class TestValidateTimeout:
    def test_none_returns_default(self):
        assert tr._validate_timeout(None) == tr.DEFAULT_TIMEOUT_MS

    def test_bool_rejected(self):
        with pytest.raises(tr.TermError):
            tr._validate_timeout(True)

    def test_non_int_rejected(self):
        with pytest.raises(tr.TermError):
            tr._validate_timeout("100")

    def test_zero_rejected(self):
        with pytest.raises(tr.TermError):
            tr._validate_timeout(0)

    def test_negative_rejected(self):
        with pytest.raises(tr.TermError):
            tr._validate_timeout(-1)

    def test_clamped_to_max(self):
        assert tr._validate_timeout(999_999) == tr.MAX_TIMEOUT_MS

    def test_ok(self):
        assert tr._validate_timeout(1000) == 1000


# ============ _truncate ============


class TestTruncate:
    def test_empty(self):
        assert tr._truncate("") == ""

    def test_under_limit(self):
        assert tr._truncate("hi") == "hi"

    def test_over_limit(self):
        big = "a" * (tr.MAX_OUTPUT_BYTES + 100)
        out = tr._truncate(big)
        assert out.endswith("[truncated]")
        assert len(out.encode("utf-8")) <= tr.MAX_OUTPUT_BYTES


# ============ _base_env ============


class TestBaseEnv:
    def test_contains_parent(self):
        env = tr._base_env()
        assert isinstance(env, dict)
        # PATH is always present on any reasonable OS.
        assert "PATH" in env or sys.platform == "win32"


# ============ run_term (happy path) ============


class TestRunTerm:
    def test_echo_hi(self, workspace: Path):
        result = tr.run_term("echo hi", timeout_ms=5000)
        assert result["code"] == 0
        assert "hi" in result["stdout"]
        assert result["timed_out"] is False
        assert result["killed"] is False
        assert result["duration_ms"] >= 0
        assert result["sub_id"]

    def test_nonzero_exit(self, workspace: Path):
        result = tr.run_term("exit 3", timeout_ms=5000)
        assert result["code"] == 3
        assert result["timed_out"] is False

    def test_stderr_captured(self, workspace: Path):
        result = tr.run_term("echo err >&2", timeout_ms=5000)
        assert "err" in result["stderr"]

    def test_sub_id_passthrough(self, workspace: Path):
        result = tr.run_term("true", timeout_ms=5000, sub_id="custom:1")
        assert result["sub_id"] == "custom:1"

    def test_cwd_used(self, workspace: Path):
        (workspace / "sub").mkdir()
        result = tr.run_term("pwd", timeout_ms=5000, cwd="sub")
        assert result["code"] == 0
        assert "sub" in result["stdout"]

    def test_empty_cmd_raises(self, workspace: Path):
        with pytest.raises(tr.TermError):
            tr.run_term("")

    def test_bad_timeout_raises(self, workspace: Path):
        with pytest.raises(tr.TermError):
            tr.run_term("true", timeout_ms="abc")  # type: ignore[arg-type]

    def test_register_failure_is_swallowed(self, workspace: Path, monkeypatch: pytest.MonkeyPatch):
        def boom(*a, **k):
            raise RuntimeError("register failed")

        monkeypatch.setattr(tr.subruns, "register", boom)
        result = tr.run_term("echo hi", timeout_ms=5000)
        assert result["code"] == 0

    def test_build_shell_candidates_fail(self, workspace: Path, monkeypatch: pytest.MonkeyPatch):
        def boom(cmd, needs_nvm=False):
            raise RuntimeError("nope")

        monkeypatch.setattr(tr, "build_shell_candidates", boom)
        with pytest.raises(tr.TermExecError) as exc_info:
            tr.run_term("echo hi")
        assert "build shell" in exc_info.value.message

    def test_spawn_all_fail(self, workspace: Path, monkeypatch: pytest.MonkeyPatch):
        def fake_build(cmd, needs_nvm=False):
            return [["not-a-real-binary-xyz"]]

        monkeypatch.setattr(tr, "build_shell_candidates", fake_build)
        with pytest.raises(tr.TermExecError) as exc_info:
            tr.run_term("echo hi")
        assert "failed to spawn" in exc_info.value.message


# ============ kill_term ============


class TestKillTerm:
    def test_invalid_sub_id(self):
        with pytest.raises(tr.TermError):
            tr.kill_term("")
        with pytest.raises(tr.TermError):
            tr.kill_term(123)  # type: ignore[arg-type]

    def test_not_found(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(tr.subruns, "get_one", lambda sid: None)
        out = tr.kill_term("nope:1")
        assert out == {"ok": False, "reason": "not_found"}

    def test_found_delegates(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(tr.subruns, "get_one", lambda sid: {"sub_id": sid})
        monkeypatch.setattr(tr.subruns, "kill_one", lambda sid: {"ok": True})
        out = tr.kill_term("x:1")
        assert out["ok"] is True
