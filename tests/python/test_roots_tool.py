"""Unit tests cho runctx/tools/roots.py.

Coverage: _is_git_repo (normal/worktree/unborn/missing target), handle_pwd,
handle_roots (base root missing, symlink-out skip, dot-dir skip, git vs dir),
handle_git_root (reset '.', blocklist, not-a-dir, absolute, relative).

Không chạy git thật (stub _run), nhưng dùng tmp_path làm base root thật.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from runctx import constants as C
from runctx import root as root_mod
from runctx.tools import roots as roots_tool

# ============ fixtures ============


@pytest.fixture
def base(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    base_dir = tmp_path / "base"
    base_dir.mkdir()
    monkeypatch.setattr(roots_tool, "_get_root", lambda kind: base_dir)
    return base_dir


# ============ _is_git_repo ============


class TestIsGitRepo:
    def test_missing_dot_git(self, tmp_path: Path):
        assert roots_tool._is_git_repo(tmp_path) == (False, None)

    def test_normal_repo(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        (tmp_path / ".git").mkdir()
        monkeypatch.setattr(
            roots_tool,
            "_run",
            lambda args, cwd=None: {"code": 0, "output": "main\n"},
        )
        assert roots_tool._is_git_repo(tmp_path) == (True, "main")

    def test_unborn_head(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        (tmp_path / ".git").mkdir()
        monkeypatch.setattr(
            roots_tool,
            "_run",
            lambda args, cwd=None: {"code": 128, "output": ""},
        )
        assert roots_tool._is_git_repo(tmp_path) == (True, None)

    def test_worktree_file_valid(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        git_target = tmp_path / "real_git"
        git_target.mkdir()
        (tmp_path / ".git").write_text(f"gitdir: {git_target}\n", encoding="utf-8")
        monkeypatch.setattr(
            roots_tool,
            "_run",
            lambda args, cwd=None: {"code": 0, "output": "wt\n"},
        )
        assert roots_tool._is_git_repo(tmp_path) == (True, "wt")

    def test_worktree_file_missing_target(self, tmp_path: Path):
        (tmp_path / ".git").write_text("gitdir: /does/not/exist\n", encoding="utf-8")
        assert roots_tool._is_git_repo(tmp_path) == (False, None)

    def test_worktree_file_bad_prefix(self, tmp_path: Path):
        (tmp_path / ".git").write_text("not a gitdir\n", encoding="utf-8")
        assert roots_tool._is_git_repo(tmp_path) == (False, None)

    def test_worktree_file_empty_target(self, tmp_path: Path):
        (tmp_path / ".git").write_text("gitdir:   \n", encoding="utf-8")
        assert roots_tool._is_git_repo(tmp_path) == (False, None)


# ============ handle_pwd ============


class TestHandlePwd:
    def test_returns_project_root(self, base: Path):
        out = roots_tool.handle_pwd({})
        assert out[0]["success"] is True
        assert out[0]["path"] == str(base)


# ============ handle_roots ============


class TestHandleRoots:
    def test_missing_base(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        missing = tmp_path / "nope"
        monkeypatch.setattr(roots_tool, "_get_root", lambda kind: missing)
        out = roots_tool.handle_roots({})
        assert out[0]["success"] is False

    def test_base_is_file(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / "file"
        f.write_text("x", encoding="utf-8")
        monkeypatch.setattr(roots_tool, "_get_root", lambda kind: f)
        out = roots_tool.handle_roots({})
        assert out[0]["success"] is False

    def test_base_as_workspace(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(roots_tool, "_is_git_repo", lambda p: (False, None))
        out = roots_tool.handle_roots({})
        payload = out[0]
        assert payload["success"] is True
        assert payload["current"] == "."
        assert payload["roots"][0]["kind"] == "workspace"

    def test_lists_child_dirs_and_git(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        (base / "repo1").mkdir()
        (base / "plain").mkdir()
        (base / "file.txt").write_text("x", encoding="utf-8")

        def fake_is_git(p: Path):
            return (p.name == "repo1" or p == base, "main" if p.name == "repo1" else None)

        monkeypatch.setattr(roots_tool, "_is_git_repo", fake_is_git)
        out = roots_tool.handle_roots({})
        names = [r["name"] for r in out[0]["roots"]]
        assert "." in names
        assert "repo1" in names
        assert "plain" in names
        assert "file.txt" not in names
        repo1 = next(r for r in out[0]["roots"] if r["name"] == "repo1")
        assert repo1["is_git"] is True
        assert repo1["branch"] == "main"

    def test_skips_dot_dirs_unless_git(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        (base / ".hidden").mkdir()
        (base / ".gitdir").mkdir()

        def fake_is_git(p: Path):
            # .gitdir là git repo (bất thường nhưng hợp lệ), .hidden thì không.
            return (p.name == ".gitdir", None)

        monkeypatch.setattr(roots_tool, "_is_git_repo", fake_is_git)
        out = roots_tool.handle_roots({})
        names = [r["name"] for r in out[0]["roots"]]
        assert ".hidden" not in names
        assert ".gitdir" in names

    def test_iterdir_raises(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(roots_tool, "_is_git_repo", lambda p: (False, None))
        monkeypatch.setattr(Path, "iterdir", lambda self: (_ for _ in ()).throw(OSError("denied")))
        out = roots_tool.handle_roots({})
        assert out[0]["success"] is False
        assert "denied" in out[0]["error"]

    def test_current_subdir_relative(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        child = base / "sub"
        child.mkdir()
        monkeypatch.setattr(roots_tool, "_is_git_repo", lambda p: (False, None))

        def fake_get_root(kind: Any):
            return child if kind == root_mod.ROOT_PROJECT else base

        monkeypatch.setattr(roots_tool, "_get_root", fake_get_root)
        out = roots_tool.handle_roots({})
        assert out[0]["current"] == "sub"


# ============ handle_git_root ============


class TestHandleGitRoot:
    def test_reset_dot(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        called: list[Any] = []
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda v: called.append(v))
        out = roots_tool.handle_git_root({"path": "."})
        assert out[0]["success"] is True
        assert called == [None]

    def test_reset_empty(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        called: list[Any] = []
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda v: called.append(v))
        out = roots_tool.handle_git_root({"path": ""})
        assert out[0]["success"] is True
        assert called == [None]

    def test_not_a_directory(self, base: Path):
        out = roots_tool.handle_git_root({"path": "missing-dir"})
        assert out[0]["success"] is False
        assert "not a directory" in out[0]["error"]

    def test_relative_ok(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        child = base / "sub"
        child.mkdir()
        called: list[Any] = []
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda v: called.append(v))
        monkeypatch.setattr(roots_tool, "_is_git_repo", lambda p: (True, "main"))
        out = roots_tool.handle_git_root({"path": "sub"})
        assert out[0]["success"] is True
        assert out[0]["is_git"] is True
        assert out[0]["branch"] == "main"
        assert called and called[0] == child.resolve()

    def test_absolute_ok(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        other = base.parent / "outside"
        other.mkdir()
        monkeypatch.setattr(roots_tool, "_set_active_root", lambda v: None)
        monkeypatch.setattr(roots_tool, "_is_git_repo", lambda p: (False, None))
        out = roots_tool.handle_git_root({"path": str(other)})
        assert out[0]["success"] is True

    def test_blocklist_rejects(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        child = base / "secret"
        child.mkdir()
        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        out = roots_tool.handle_git_root({"path": "secret"})
        assert out[0]["success"] is False
        assert "blocked" in out[0]["error"]

    def test_set_active_root_raises(self, base: Path, monkeypatch: pytest.MonkeyPatch):
        child = base / "sub"
        child.mkdir()

        def boom(_v):
            raise OSError("cannot write")

        monkeypatch.setattr(roots_tool, "_set_active_root", boom)
        out = roots_tool.handle_git_root({"path": "sub"})
        assert out[0]["success"] is False
        assert "cannot write" in out[0]["error"]
