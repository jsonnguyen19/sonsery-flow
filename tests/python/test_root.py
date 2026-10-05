"""Tests for the Root Bar feature: root resolution, roots scan, git_root setter.

Covers:
- runctx/root.py: get_root(kind), normalize_root_kind, set_active_root.
- tools.handle_roots: scans sub-repos.
- tools.handle_git_root: validates + writes active-root.
- rpc._resolve_within_root: validates path against a base_root override.

Isolation: monkeypatches state file paths so ~/.config/sonsery is untouched.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

from runctx import root as root_module
from runctx import rpc as rpc_module
from runctx import tools

# ============ Fixtures ============


def _git_init(path: Path, branch: str = "main") -> None:
    """Init a git repo at path with one empty commit."""
    path.mkdir(parents=True, exist_ok=True)
    env = {
        "GIT_AUTHOR_NAME": "test",
        "GIT_AUTHOR_EMAIL": "test@test",
        "GIT_COMMITTER_NAME": "test",
        "GIT_COMMITTER_EMAIL": "test@test",
    }
    subprocess.run(["git", "init", "-q", "-b", branch], cwd=path, check=True)
    subprocess.run(
        ["git", "commit", "--allow-empty", "-q", "-m", "init"],
        cwd=path,
        check=True,
        env={**os.environ, **env},
    )


# `isolated_state` lives in conftest.py (isolates PWD/active-root state
# files from the user's real state).


@pytest.fixture
def workspace(tmp_path, isolated_state):
    """Workspace containing 2 git sub-repos + 1 plain dir + 1 excluded dir."""
    base = tmp_path / "workspace"
    base.mkdir()
    repo_a = base / "repo-a"
    repo_b = base / "repo-b"
    _git_init(repo_a, branch="main")
    _git_init(repo_b, branch="develop")
    (base / "plain-dir").mkdir()
    (base / "node_modules").mkdir()
    (base / "node_modules" / "junk").mkdir()
    # Write pwd file = workspace
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    return base


# ============ root.py ============


def test_get_root_base_reads_pwd_file(workspace, isolated_state):
    assert root_module.get_root(root_module.ROOT_BASE) == workspace


def test_get_root_base_falls_back_to_package_root(isolated_state, monkeypatch):
    # pwd file does not exist
    monkeypatch.setattr(root_module, "PWD_FILE", isolated_state["dir"] / "nonexistent")
    assert root_module.get_root(root_module.ROOT_BASE) == root_module.PACKAGE_ROOT


def test_get_root_base_ignores_invalid_content(isolated_state):
    isolated_state["pwd"].write_text("not-absolute-path", encoding="utf-8")
    assert root_module.get_root(root_module.ROOT_BASE) == root_module.PACKAGE_ROOT


def test_get_root_project_no_active(workspace):
    assert root_module.get_root(root_module.ROOT_PROJECT) == workspace


def test_get_root_project_uses_active_inside_base(workspace, isolated_state):
    active = workspace / "repo-a"
    isolated_state["active"].write_text(str(active), encoding="utf-8")
    assert root_module.get_root(root_module.ROOT_PROJECT) == active


def test_get_root_project_honors_active_outside_base(workspace, isolated_state, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    isolated_state["active"].write_text(str(outside), encoding="utf-8")
    # Permissive: an active root outside the base is still honored.
    assert root_module.get_root(root_module.ROOT_PROJECT) == outside


def test_get_root_project_ignores_missing_active(workspace, isolated_state):
    isolated_state["active"].write_text("/does/not/exist/anywhere", encoding="utf-8")
    assert root_module.get_root(root_module.ROOT_PROJECT) == workspace


def test_set_active_root_writes_file(workspace, isolated_state):
    target = workspace / "repo-a"
    root_module.set_active_root(target)
    assert isolated_state["active"].read_text(encoding="utf-8") == str(target)


def test_set_active_root_none_removes_file(workspace, isolated_state):
    isolated_state["active"].write_text("/whatever", encoding="utf-8")
    root_module.set_active_root(None)
    assert not isolated_state["active"].exists()


def test_clear_active_root_missing_ok(isolated_state):
    # no file → must not raise
    root_module.clear_active_root()
    assert not isolated_state["active"].exists()


# ============ handle_roots ============


def test_handle_roots_lists_sub_repos(workspace):
    result = tools.handle_roots({})
    assert len(result) == 1
    item = result[0]
    assert item["success"] is True
    assert item["current"] == "."
    paths = {r["path"]: r for r in item["roots"]}
    # base root
    assert "." in paths
    assert paths["."]["kind"] == "workspace"  # workspace is not a repo
    # sub-repo
    assert paths["repo-a"]["is_git"] is True
    assert paths["repo-a"]["branch"] == "main"
    assert paths["repo-b"]["is_git"] is True
    assert paths["repo-b"]["branch"] == "develop"
    # plain dir
    assert paths["plain-dir"]["is_git"] is False
    assert paths["plain-dir"]["kind"] == "dir"
    # Permissive by default: excluded dirs are listed like any other dir.
    assert "node_modules" in paths


def test_handle_roots_current_reflects_active(workspace, isolated_state):
    isolated_state["active"].write_text(str(workspace / "repo-a"), encoding="utf-8")
    result = tools.handle_roots({})
    assert result[0]["current"] == "repo-a"


def test_handle_roots_base_is_git(tmp_path, isolated_state):
    base = tmp_path / "ws"
    _git_init(base, branch="main")
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    result = tools.handle_roots({})
    assert result[0]["roots"][0]["kind"] == "repo"
    assert result[0]["roots"][0]["is_git"] is True


def test_handle_roots_base_missing(isolated_state, monkeypatch):
    monkeypatch.setattr(root_module, "PWD_FILE", isolated_state["dir"] / "none")
    # base falls back to PACKAGE_ROOT (which exists) → still succeeds
    result = tools.handle_roots({})
    assert result[0]["success"] is True


def test_handle_roots_skips_symlink_escape(workspace, tmp_path):
    # Create a symlink pointing outside the workspace
    outside = tmp_path / "outside-repo"
    _git_init(outside)
    link = workspace / "evil-link"
    link.symlink_to(outside)
    result = tools.handle_roots({})
    paths = {r["path"] for r in result[0]["roots"]}
    assert "evil-link" not in paths


# ============ _is_git_repo (.git file / worktree) ============


def test_is_git_repo_gitdir_file_valid(tmp_path):
    """Worktree/submodule: .git is a file pointing to a real gitdir."""
    real_repo = tmp_path / "real"
    _git_init(real_repo)
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    (worktree / ".git").write_text(f"gitdir: {real_repo / '.git'}", encoding="utf-8")
    is_git, _ = tools._is_git_repo(worktree)
    assert is_git is True


def test_is_git_repo_gitdir_file_missing_target(tmp_path):
    """Worktree .git file points to a nonexistent gitdir → not a repo."""
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    (worktree / ".git").write_text("gitdir: /nonexistent/nowhere", encoding="utf-8")
    is_git, _ = tools._is_git_repo(worktree)
    assert is_git is False


def test_is_git_repo_gitdir_file_empty(tmp_path):
    """Empty .git file → not a repo."""
    d = tmp_path / "d"
    d.mkdir()
    (d / ".git").write_text("", encoding="utf-8")
    is_git, _ = tools._is_git_repo(d)
    assert is_git is False


def test_is_git_repo_gitdir_file_wrong_prefix(tmp_path):
    """.git file does not start with 'gitdir:' → not a repo."""
    d = tmp_path / "d"
    d.mkdir()
    (d / ".git").write_text("random content", encoding="utf-8")
    is_git, _ = tools._is_git_repo(d)
    assert is_git is False


# ============ handle_git_root ============


def test_handle_git_root_valid_sub(workspace, isolated_state):
    result = tools.handle_git_root({"path": "repo-a"})
    assert result[0]["success"] is True
    assert result[0]["is_git"] is True
    assert result[0]["branch"] == "main"
    assert isolated_state["active"].read_text(encoding="utf-8") == str(
        (workspace / "repo-a").resolve()
    )


def test_handle_git_root_dot_resets(workspace, isolated_state):
    isolated_state["active"].write_text(str(workspace / "repo-a"), encoding="utf-8")
    result = tools.handle_git_root({"path": "."})
    assert result[0]["success"] is True
    assert not isolated_state["active"].exists()


def test_handle_git_root_allows_parent(workspace, isolated_state, tmp_path):
    # '..' is no longer blocked; the resolved dir becomes the active root.
    parent = workspace.parent
    result = tools.handle_git_root({"path": ".."})
    assert result[0]["success"] is True, result[0]
    assert isolated_state["active"].read_text(encoding="utf-8") == str(parent.resolve())


def test_handle_git_root_accepts_absolute_inside_base(workspace, isolated_state):
    target = workspace / "repo-a"
    result = tools.handle_git_root({"path": str(target)})
    assert result[0]["success"] is True, result[0]


def test_handle_git_root_accepts_absolute_outside_base(workspace, isolated_state, tmp_path):
    # Permissive: an absolute dir outside the base is accepted when it exists.
    outside = tmp_path / "outside-dir"
    outside.mkdir()
    result = tools.handle_git_root({"path": str(outside)})
    assert result[0]["success"] is True, result[0]


def test_handle_git_root_allows_excluded(workspace, isolated_state):
    # Permissive: excluded dirs (node_modules) are no longer blocked.
    result = tools.handle_git_root({"path": "node_modules"})
    assert result[0]["success"] is True, result[0]


def test_handle_git_root_rejects_file(workspace):
    (workspace / "file.txt").write_text("x", encoding="utf-8")
    result = tools.handle_git_root({"path": "file.txt"})
    assert result[0]["success"] is False
    assert "not a directory" in result[0]["error"]


def test_handle_git_root_rejects_nonexistent(workspace):
    result = tools.handle_git_root({"path": "nope"})
    assert result[0]["success"] is False
    assert "not a directory" in result[0]["error"]


def test_handle_git_root_allows_symlink(workspace, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    link = workspace / "evil"
    link.symlink_to(outside)
    # Permissive: symlinks resolve to their target and are accepted.
    result = tools.handle_git_root({"path": "evil"})
    assert result[0]["success"] is True, result[0]


# ============ rpc._resolve_within_root ============


def test_resolve_within_root_default_uses_project_root(workspace):
    resolved = rpc_module._resolve_within_root("repo-a")
    assert resolved == (workspace / "repo-a").resolve()


def test_resolve_within_root_custom_base(workspace, tmp_path):
    # With a different base_root, the path resolves against that base
    other = tmp_path / "other"
    other.mkdir()
    resolved = rpc_module._resolve_within_root("sub", base_root=other)
    # 'sub' does not exist → resolve still returns an absolute path, is_relative_to passes
    assert resolved == (other / "sub").resolve()


def test_resolve_within_root_allows_escape_via_base(workspace, tmp_path):
    other = tmp_path / "other"
    other.mkdir()
    # Permissive: '..' resolves normally against the base.
    resolved = rpc_module._resolve_within_root("../x", base_root=other)
    assert resolved == (other.parent / "x").resolve()


def test_resolve_within_root_symlink_resolves(workspace, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    link = workspace / "evil"
    link.symlink_to(outside)
    # Permissive: symlink resolves to its target.
    assert rpc_module._resolve_within_root("evil") == outside.resolve()
