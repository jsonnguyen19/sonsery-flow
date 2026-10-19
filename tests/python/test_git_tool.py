"""Unit tests cho runctx/tools/git.py.

Coverage: _is_safe_git_ref / _is_safe_stash_ref validators +
handle_git / handle_git_write dispatch shape (khong chay git that).

Bug classes can chan:
  - Argument injection qua ref (-leading, .., whitespace, shell metachar).
  - Unknown action -> tra loi loi ro rang, khong crash.
  - Missing/invalid ref cho stash-show/show -> error dict, khong goi _run.
  - Mutation (stage/unstage/discard/...-all) goi dung lenh git va map ket qua.
"""

from __future__ import annotations

import pytest

from runctx.tools import git as git_tool

# ============ ref validators ============


class TestSafeGitRef:
    @pytest.mark.parametrize(
        "ref",
        [
            "HEAD",
            "main",
            "feature/x",
            "v1.2.3",
            "abc123def",
            "origin/main",
            "release-2024.01",
        ],
    )
    def test_valid(self, ref: str):
        assert git_tool._is_safe_git_ref(ref) is True

    @pytest.mark.parametrize(
        "ref",
        [
            "",
            "-evil",
            "..",
            "a..b",
            "a b",
            "a;b",
            "a|b",
            "$(id)",
            "`id`",
            "a&b",
            "a>b",
            "a<b",
            "a\nb",
            "stash@{0}",
        ],
    )
    def test_invalid(self, ref: str):
        assert git_tool._is_safe_git_ref(ref) is False

    def test_non_str(self):
        assert git_tool._is_safe_git_ref(None) is False  # type: ignore[arg-type]
        assert git_tool._is_safe_git_ref(123) is False  # type: ignore[arg-type]

    def test_too_long(self):
        assert git_tool._is_safe_git_ref("a" * 201) is False


class TestSafeStashRef:
    @pytest.mark.parametrize("ref", ["stash@{0}", "stash@{1}", "stash@{999}"])
    def test_valid(self, ref: str):
        assert git_tool._is_safe_stash_ref(ref) is True

    @pytest.mark.parametrize(
        "ref",
        ["", "stash@{}", "stash@{1000}", "stash@{-1}", "stash@{a}", "stash@{ 1 }", "HEAD"],
    )
    def test_invalid(self, ref: str):
        assert git_tool._is_safe_stash_ref(ref) is False

    def test_non_str(self):
        assert git_tool._is_safe_stash_ref(None) is False  # type: ignore[arg-type]


# ============ handle_git dispatch (voi _run stub) ============


class _RunSpy:
    """Gia lap _run: ghi lai args + tra ve code mong muon."""

    def __init__(self, code: int = 0):
        self.calls: list[list[str]] = []
        self.code = code

    def __call__(self, args: list[str]) -> dict:
        self.calls.append(list(args))
        return {"code": self.code, "output": "ok", "error": None}


@pytest.fixture
def run_spy(monkeypatch: pytest.MonkeyPatch) -> _RunSpy:
    spy = _RunSpy()
    monkeypatch.setattr(git_tool, "_run", spy)
    return spy


class TestHandleGitDispatch:
    def test_unknown_action_returns_error(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "bogus"})
        assert len(out) == 1
        assert out[0]["success"] is False
        assert "unknown" in out[0]["error"].lower()
        assert run_spy.calls == []

    def test_stash_show_missing_ref(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "stash-show"})
        assert out[0]["success"] is False
        assert "ref" in out[0]["error"]
        assert run_spy.calls == []

    def test_stash_show_invalid_ref(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "stash-show", "ref": "stash@{9999}"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    def test_show_missing_ref(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "show"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    def test_show_leading_dash_rejected(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "show", "ref": "--help"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    def test_show_traversal_rejected(self, run_spy: _RunSpy):
        out = git_tool.handle_git({"action": "show", "ref": "a..b"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    @pytest.mark.parametrize(
        "action,expected",
        [
            ("status", ["git", "status", "--porcelain=v1", "--branch", "-uall"]),
            ("branch", ["git", "branch", "--list"]),
        ],
    )
    def test_simple_actions(self, run_spy: _RunSpy, action: str, expected: list[str]):
        git_tool.handle_git({"action": action})
        assert run_spy.calls[0] == expected

    def test_diff_default(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "diff"})
        assert run_spy.calls[0] == ["git", "diff"]

    def test_diff_staged(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "diff", "staged": True})
        assert run_spy.calls[0] == ["git", "diff", "--cached"]

    def test_diff_head(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "diff", "head": True})
        assert run_spy.calls[0] == ["git", "diff", "HEAD"]

    def test_diff_with_path(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "diff", "path": "a.py"})
        assert run_spy.calls[0][-2:] == ["--", "a.py"]

    def test_log_limit_clamped(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "log", "limit": 5000})
        assert run_spy.calls[0] == ["git", "log", "-100", "--oneline"]

    def test_log_limit_min_one(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "log", "limit": 0})
        assert run_spy.calls[0] == ["git", "log", "-1", "--oneline"]

    def test_stash_list_format(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "stash-list"})
        assert run_spy.calls[0][:3] == ["git", "stash", "list"]

    def test_stash_show_valid(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "stash-show", "ref": "stash@{0}"})
        assert run_spy.calls[0][-1] == "stash@{0}"

    def test_show_valid_ref(self, run_spy: _RunSpy):
        # 'HEAD~1' chua '~' -> khong nam trong _GIT_REF_RE -> bi tu choi.
        out = git_tool.handle_git({"action": "show", "ref": "HEAD~1"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    def test_show_valid_ref_plain(self, run_spy: _RunSpy):
        git_tool.handle_git({"action": "show", "ref": "main"})
        assert run_spy.calls[0][-1] == "main"


# ============ handle_git_write ============


class TestHandleGitWrite:
    def test_unknown_action(self, run_spy: _RunSpy):
        out = git_tool.handle_git_write({"action": "bogus"})
        assert out[0]["success"] is False
        assert run_spy.calls == []

    @pytest.mark.parametrize("action", ["stage", "unstage", "discard"])
    def test_path_required(self, run_spy: _RunSpy, action: str):
        out = git_tool.handle_git_write({"action": action})
        assert out[0]["success"] is False
        assert "path" in out[0]["error"]
        assert run_spy.calls == []

    def test_stage_calls_add(self, run_spy: _RunSpy):
        out = git_tool.handle_git_write({"action": "stage", "path": "a.py"})
        assert run_spy.calls[0] == ["git", "add", "--", "a.py"]
        assert out[0]["success"] is True
        assert out[0]["path"] == "a.py"

    def test_unstage_falls_back_to_reset(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[list[str]] = []

        def fake_run(args: list[str]) -> dict:
            calls.append(list(args))
            # git restore --staged fail -> fallback git reset HEAD
            code = 1 if args[1] == "restore" else 0
            return {"code": code, "output": "", "error": None}

        monkeypatch.setattr(git_tool, "_run", fake_run)
        out = git_tool.handle_git_write({"action": "unstage", "path": "a.py"})
        assert calls[0] == ["git", "restore", "--staged", "--", "a.py"]
        assert calls[1] == ["git", "reset", "HEAD", "--", "a.py"]
        assert out[0]["success"] is True

    def test_discard_falls_back_to_clean(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[list[str]] = []

        def fake_run(args: list[str]) -> dict:
            calls.append(list(args))
            code = 1 if args[1] == "restore" else 0
            return {"code": code, "output": "", "error": None}

        monkeypatch.setattr(git_tool, "_run", fake_run)
        out = git_tool.handle_git_write({"action": "discard", "path": "a.py"})
        assert calls[0] == ["git", "restore", "--", "a.py"]
        assert calls[1] == ["git", "clean", "-f", "--", "a.py"]
        assert out[0]["success"] is True

    def test_stage_all(self, run_spy: _RunSpy):
        out = git_tool.handle_git_write({"action": "stage-all"})
        assert run_spy.calls[0] == ["git", "add", "-A"]
        assert out[0]["success"] is True

    def test_unstage_all_fallback(self, monkeypatch: pytest.MonkeyPatch):
        calls: list[list[str]] = []

        def fake_run(args: list[str]) -> dict:
            calls.append(list(args))
            code = 1 if args[1] == "restore" else 0
            return {"code": code, "output": "", "error": None}

        monkeypatch.setattr(git_tool, "_run", fake_run)
        git_tool.handle_git_write({"action": "unstage-all"})
        assert calls[0] == ["git", "restore", "--staged", "."]
        assert calls[1] == ["git", "reset", "HEAD", "."]

    def test_discard_all_runs_restore_and_clean(self, run_spy: _RunSpy):
        out = git_tool.handle_git_write({"action": "discard-all"})
        assert run_spy.calls[0] == ["git", "restore", "."]
        assert run_spy.calls[1] == ["git", "clean", "-fd"]
        assert out[0]["success"] is True
