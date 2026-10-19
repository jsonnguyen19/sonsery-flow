"""Extra coverage for under-tested areas (safe, does not touch product code).

Focuses on error / boundary branches that are rarely hit:
- runctx.tools._common._run (timeout / command-not-found)
- runctx.root (blocklist, resolve_tool_path package/project, normalize_root_kind)
- runctx.tools.roots.handle_git_root (reset '.', blocklist, not-a-dir)
- runctx.utils.output.lowercase_first (ANSI / digit / special-char branches)
- runctx.handlers.handle_shell mode='parallel'
- runctx.analytics.export_csv (escaping comma / quote / newline)
- runctx.term_runner.kill_term (delegate)
- runctx.payload.invalid_result (id + hint)

No network, no long-lived process spawn, does not touch the user's real state.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

from runctx import analytics
from runctx import constants as C
from runctx import handlers as handlers_mod
from runctx import payload as payload_mod
from runctx import root as root_mod
from runctx.tools import _common as common_mod
from runctx.tools import roots as roots_tool
from runctx.utils import output as out_mod

# ============================================================
# runctx.tools._common._run
# ============================================================


class TestCommonRun:
    def test_timeout_returns_error(self, monkeypatch: pytest.MonkeyPatch):
        def fake_run(*a, **k):
            raise subprocess.TimeoutExpired(cmd="x", timeout=1)

        monkeypatch.setattr(common_mod.subprocess, "run", fake_run)
        out = common_mod._run(["sleep", "5"])
        assert out["code"] == -1
        assert "timeout" in out["error"].lower()

    def test_command_not_found(self, monkeypatch: pytest.MonkeyPatch):
        def fake_run(*a, **k):
            raise FileNotFoundError("nope")

        monkeypatch.setattr(common_mod.subprocess, "run", fake_run)
        out = common_mod._run(["definitely-not-a-cmd"])
        assert out["code"] == -1
        assert "not found" in out["error"].lower()

    def test_stderr_merged_when_no_stdout(self, monkeypatch: pytest.MonkeyPatch):
        class FakeProc:
            returncode = 1
            stdout = ""
            stderr = "boom"

        monkeypatch.setattr(common_mod.subprocess, "run", lambda *a, **k: FakeProc())
        out = common_mod._run(["x"])
        assert out["output"] == "boom"

    def test_stdout_and_stderr_concatenated(self, monkeypatch: pytest.MonkeyPatch):
        class FakeProc:
            returncode = 0
            stdout = "out"
            stderr = "err"

        monkeypatch.setattr(common_mod.subprocess, "run", lambda *a, **k: FakeProc())
        out = common_mod._run(["x"])
        assert out["output"] == "outerr"


# ============================================================
# runctx.root: normalize_root_kind / resolve_tool_path / blocklist
# ============================================================


class TestRootHelpers:
    def test_normalize_package(self):
        assert root_mod.normalize_root_kind("package") == C.ROOT_PACKAGE

    @pytest.mark.parametrize("value", [None, "", "project", "base", 123])
    def test_normalize_fallback_project(self, value: Any):
        assert root_mod.normalize_root_kind(value) == C.ROOT_PROJECT

    def test_resolve_tool_path_relative_project(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
    ):
        monkeypatch.setattr(root_mod, "get_root", lambda kind: tmp_path)
        got = root_mod.resolve_tool_path("a/b.txt", "project")
        assert got == tmp_path / "a/b.txt"

    def test_resolve_tool_path_absolute_kept(self, tmp_path: Path):
        target = tmp_path / "hosts"
        got = root_mod.resolve_tool_path(str(target))
        assert got == target

    def test_resolve_tool_path_blocklist_rejects(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
    ):
        monkeypatch.setattr(root_mod, "get_root", lambda kind: tmp_path)
        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        with pytest.raises(ValueError) as exc:
            root_mod.resolve_tool_path("secret/x.txt")
        assert "blocked" in str(exc.value).lower()

    def test_get_root_unknown_kind_raises(self):
        with pytest.raises(ValueError):
            root_mod.get_root("nope")


# ============================================================
# runctx.tools.roots.handle_git_root
# ============================================================


class TestHandleGitRoot:
    @pytest.fixture
    def base(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
        base_dir = tmp_path / "base"
        base_dir.mkdir()
        monkeypatch.setattr(roots_tool, "_get_root", lambda kind: base_dir)
        return base_dir

    def test_reset_dot(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        called: list[Any] = []
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda target: called.append(target))
        out = roots_tool.handle_git_root({"path": "."})
        assert out[0]["success"] is True
        assert called == [None]

    def test_not_a_directory(self, base: Path):
        out = roots_tool.handle_git_root({"path": "missing"})
        assert out[0]["success"] is False
        assert "not a directory" in out[0]["error"]

    def test_sets_active_root(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        (base / "repo").mkdir()
        stored: list[Any] = []
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda p: stored.append(p))
        out = roots_tool.handle_git_root({"path": "repo"})
        assert out[0]["success"] is True
        assert stored and stored[0] == (base / "repo").resolve()

    def test_blocklist_rejects(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        (base / "secret").mkdir()
        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        out = roots_tool.handle_git_root({"path": "secret"})
        assert out[0]["success"] is False
        assert "blocked" in out[0]["error"]


# ============================================================
# runctx.utils.output.lowercase_first (extra branches)
# ============================================================


class TestLowercaseFirstExtra:
    def test_digit_prefix_then_prose(self):
        assert out_mod.lowercase_first("1 File") == "1 file"

    def test_non_ascii_identifier_untouched(self):
        assert out_mod.lowercase_first("ABC xyz") == "ABC xyz"

    def test_ansi_uppercase_single_letter_untouched(self):
        assert out_mod.lowercase_first("\x1b[1mA\x1b[0m") == "\x1b[1mA\x1b[0m"


# ============================================================
# runctx.handlers.handle_shell mode='parallel'
# ============================================================


class TestHandleShellParallel:
    def test_parallel_runs_all(self, monkeypatch: pytest.MonkeyPatch):
        def fake_run_one(cmd, index, payload_id, mode):
            return {"command": cmd, "exit_code": 0, "output": cmd}

        monkeypatch.setattr(handlers_mod, "_run_one_shell", fake_run_one)
        results = handlers_mod.handle_shell(["a", "b", "c"], mode="parallel")
        assert [r["command"] for r in results] == ["a", "b", "c"]
        assert all(r["exit_code"] == 0 for r in results)


# ============================================================
# runctx.analytics.export_csv escape
# ============================================================


class TestExportCsvEscape:
    @pytest.fixture(autouse=True)
    def _isolated(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        state = tmp_path / ".state"
        state.mkdir()
        monkeypatch.setattr(analytics, "ANALYTICS_FILE", state / "a.json")
        monkeypatch.setattr(analytics, "_cache", None)
        yield
        analytics._cache = None

    def test_escapes_comma_quote_newline(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=False,
            duration_ms=10,
            tokens_in=1,
            tokens_out=1,
            ai_role="chatgpt",
            error_type="unknown",
        )
        # Overwrite the record with a value that contains chars needing escaping.
        analytics._cache = [
            {
                "ts": 1,
                "payload_id": None,
                "tool": 'a,b"c\nd',
                "success": True,
                "duration_ms": 0,
                "tokens_in": 0,
                "tokens_out": 0,
                "ai_role": "unknown",
                "error_type": None,
            }
        ]
        csv_text = analytics.export_csv()
        assert '"a,b""c' in csv_text
        assert csv_text.startswith("ts,payload_id,tool,success,")


# ============================================================
# runctx.payload.invalid_result
# ============================================================


class TestInvalidResult:
    def test_no_id_no_hint(self):
        raw = payload_mod.invalid_result("bad")
        data = json.loads(raw)
        assert data == {"success": False, "data": [], "error": "bad"}

    def test_with_id_and_hint(self):
        raw = payload_mod.invalid_result("bad", hint="fix it", payload_id=42)
        data = json.loads(raw)
        assert data["id"] == 42
        assert data["hint"] == "fix it"
