"""Test Root Bar feature: root resolution, roots scan, git_root setter.

Bao gom:
- runctx/root.py: get_base_root, get_project_root, set_active_root.
- readonly.handle_roots: scan sub-repo.
- readonly.handle_git_root: validate + ghi active-root.
- rpc._resolve_within_root: validate path theo base_root override.

Isolation: monkeypatch các state file path để không đụng ~/.config/sonsery.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

from runctx import readonly as readonly_module
from runctx import root as root_module
from runctx import rpc as rpc_module

# ============ Fixtures ============


def _git_init(path: Path, branch: str = "main") -> None:
    """Init git repo tai path voi 1 commit rong."""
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


@pytest.fixture
def isolated_state(tmp_path, monkeypatch):
    """Tach biet state files: PWD_FILE, ACTIVE_ROOT_FILE tro vao tmp_path."""
    pwd_file = tmp_path / "watchctx.pwd"
    active_file = tmp_path / "watchctx.active-root"
    monkeypatch.setattr(root_module, "PWD_FILE", pwd_file)
    monkeypatch.setattr(root_module, "ACTIVE_ROOT_FILE", active_file)
    monkeypatch.setattr(root_module, "STATE_DIR", tmp_path)
    return {"pwd": pwd_file, "active": active_file, "dir": tmp_path}


@pytest.fixture
def workspace(tmp_path, isolated_state):
    """Workspace chua 2 git repo con + 1 dir thuong + 1 excluded dir."""
    base = tmp_path / "workspace"
    base.mkdir()
    repo_a = base / "repo-a"
    repo_b = base / "repo-b"
    _git_init(repo_a, branch="main")
    _git_init(repo_b, branch="develop")
    (base / "plain-dir").mkdir()
    (base / "node_modules").mkdir()
    (base / "node_modules" / "junk").mkdir()
    # Ghi pwd file = workspace
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    return base


# ============ root.py ============


def test_get_base_root_reads_pwd_file(workspace, isolated_state):
    assert root_module.get_base_root() == workspace


def test_get_base_root_falls_back_to_package_root(isolated_state, monkeypatch):
    # pwd file khong ton tai
    monkeypatch.setattr(root_module, "PWD_FILE", isolated_state["dir"] / "nonexistent")
    assert root_module.get_base_root() == root_module.PACKAGE_ROOT


def test_get_base_root_ignores_invalid_content(isolated_state):
    isolated_state["pwd"].write_text("not-absolute-path", encoding="utf-8")
    assert root_module.get_base_root() == root_module.PACKAGE_ROOT


def test_get_project_root_no_active(workspace):
    assert root_module.get_project_root() == workspace


def test_get_project_root_uses_active_inside_base(workspace, isolated_state):
    active = workspace / "repo-a"
    isolated_state["active"].write_text(str(active), encoding="utf-8")
    assert root_module.get_project_root() == active


def test_get_project_root_ignores_active_outside_base(workspace, isolated_state, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    isolated_state["active"].write_text(str(outside), encoding="utf-8")
    # active nam ngoai base → fallback base
    assert root_module.get_project_root() == workspace


def test_get_project_root_ignores_missing_active(workspace, isolated_state):
    isolated_state["active"].write_text("/does/not/exist/anywhere", encoding="utf-8")
    assert root_module.get_project_root() == workspace


def test_set_active_root_writes_file(workspace, isolated_state):
    target = workspace / "repo-a"
    root_module.set_active_root(target)
    assert isolated_state["active"].read_text(encoding="utf-8") == str(target)


def test_set_active_root_none_removes_file(workspace, isolated_state):
    isolated_state["active"].write_text("/whatever", encoding="utf-8")
    root_module.set_active_root(None)
    assert not isolated_state["active"].exists()


def test_clear_active_root_missing_ok(isolated_state):
    # khong co file → khong raise
    root_module.clear_active_root()
    assert not isolated_state["active"].exists()


# ============ handle_roots ============


def test_handle_roots_lists_sub_repos(workspace):
    result = readonly_module.handle_roots({})
    assert len(result) == 1
    item = result[0]
    assert item["success"] is True
    assert item["current"] == "."
    paths = {r["path"]: r for r in item["roots"]}
    # base root
    assert "." in paths
    assert paths["."]["kind"] == "workspace"  # workspace khong phai repo
    # repo con
    assert paths["repo-a"]["is_git"] is True
    assert paths["repo-a"]["branch"] == "main"
    assert paths["repo-b"]["is_git"] is True
    assert paths["repo-b"]["branch"] == "develop"
    # plain dir
    assert paths["plain-dir"]["is_git"] is False
    assert paths["plain-dir"]["kind"] == "dir"
    # excluded dir phai bi skip
    assert "node_modules" not in paths


def test_handle_roots_current_reflects_active(workspace, isolated_state):
    isolated_state["active"].write_text(str(workspace / "repo-a"), encoding="utf-8")
    result = readonly_module.handle_roots({})
    assert result[0]["current"] == "repo-a"


def test_handle_roots_base_is_git(tmp_path, isolated_state):
    base = tmp_path / "ws"
    _git_init(base, branch="main")
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    result = readonly_module.handle_roots({})
    assert result[0]["roots"][0]["kind"] == "repo"
    assert result[0]["roots"][0]["is_git"] is True


def test_handle_roots_base_missing(isolated_state, monkeypatch):
    monkeypatch.setattr(root_module, "PWD_FILE", isolated_state["dir"] / "none")
    # base fallback ve PACKAGE_ROOT (ton tai) → van thanh cong
    result = readonly_module.handle_roots({})
    assert result[0]["success"] is True


def test_handle_roots_skips_symlink_escape(workspace, tmp_path):
    # Tao symlink tro ra ngoai workspace
    outside = tmp_path / "outside-repo"
    _git_init(outside)
    link = workspace / "evil-link"
    link.symlink_to(outside)
    result = readonly_module.handle_roots({})
    paths = {r["path"] for r in result[0]["roots"]}
    assert "evil-link" not in paths


# ============ _is_git_repo (.git file / worktree) ============


def test_is_git_repo_gitdir_file_valid(tmp_path):
    """Worktree/submodule: .git la file tro toi gitdir that."""
    real_repo = tmp_path / "real"
    _git_init(real_repo)
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    (worktree / ".git").write_text(f"gitdir: {real_repo / '.git'}", encoding="utf-8")
    is_git, _ = readonly_module._is_git_repo(worktree)
    assert is_git is True


def test_is_git_repo_gitdir_file_missing_target(tmp_path):
    """Worktree .git file tro toi gitdir khong ton tai → khong phai repo."""
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    (worktree / ".git").write_text("gitdir: /nonexistent/nowhere", encoding="utf-8")
    is_git, _ = readonly_module._is_git_repo(worktree)
    assert is_git is False


def test_is_git_repo_gitdir_file_empty(tmp_path):
    """.git file rong → khong phai repo."""
    d = tmp_path / "d"
    d.mkdir()
    (d / ".git").write_text("", encoding="utf-8")
    is_git, _ = readonly_module._is_git_repo(d)
    assert is_git is False


def test_is_git_repo_gitdir_file_wrong_prefix(tmp_path):
    """.git file khong bat dau bang 'gitdir:' → khong phai repo."""
    d = tmp_path / "d"
    d.mkdir()
    (d / ".git").write_text("random content", encoding="utf-8")
    is_git, _ = readonly_module._is_git_repo(d)
    assert is_git is False


# ============ handle_git_root ============


def test_handle_git_root_valid_sub(workspace, isolated_state):
    result = readonly_module.handle_git_root({"path": "repo-a"})
    assert result[0]["success"] is True
    assert result[0]["is_git"] is True
    assert result[0]["branch"] == "main"
    assert isolated_state["active"].read_text(encoding="utf-8") == str(
        (workspace / "repo-a").resolve()
    )


def test_handle_git_root_dot_resets(workspace, isolated_state):
    isolated_state["active"].write_text(str(workspace / "repo-a"), encoding="utf-8")
    result = readonly_module.handle_git_root({"path": "."})
    assert result[0]["success"] is True
    assert not isolated_state["active"].exists()


def test_handle_git_root_rejects_parent(workspace):
    result = readonly_module.handle_git_root({"path": ".."})
    assert result[0]["success"] is False
    assert "parent traversal" in result[0]["error"]


def test_handle_git_root_rejects_absolute(workspace):
    result = readonly_module.handle_git_root({"path": "/tmp"})
    assert result[0]["success"] is False
    assert "absolute" in result[0]["error"]


def test_handle_git_root_rejects_excluded(workspace):
    result = readonly_module.handle_git_root({"path": "node_modules"})
    assert result[0]["success"] is False
    assert "excluded" in result[0]["error"]


def test_handle_git_root_rejects_file(workspace):
    (workspace / "file.txt").write_text("x", encoding="utf-8")
    result = readonly_module.handle_git_root({"path": "file.txt"})
    assert result[0]["success"] is False
    assert "not a directory" in result[0]["error"]


def test_handle_git_root_rejects_nonexistent(workspace):
    result = readonly_module.handle_git_root({"path": "nope"})
    assert result[0]["success"] is False
    assert "not a directory" in result[0]["error"]


def test_handle_git_root_rejects_symlink_escape(workspace, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    link = workspace / "evil"
    link.symlink_to(outside)
    result = readonly_module.handle_git_root({"path": "evil"})
    assert result[0]["success"] is False
    assert "escapes" in result[0]["error"]


# ============ rpc._resolve_within_root ============


def test_resolve_within_root_default_uses_project_root(workspace):
    resolved = rpc_module._resolve_within_root("repo-a")
    assert resolved == (workspace / "repo-a").resolve()


def test_resolve_within_root_custom_base(workspace, tmp_path):
    # Voi base_root khac, path resolve theo base do
    other = tmp_path / "other"
    other.mkdir()
    resolved = rpc_module._resolve_within_root("sub", base_root=other)
    # 'sub' khong ton tai → resolve van tra absolute path, check is_relative_to pass
    assert resolved == (other / "sub").resolve()


def test_resolve_within_root_rejects_escape_via_base(workspace, tmp_path):
    other = tmp_path / "other"
    other.mkdir()
    # '..' van bi reject truoc khi resolve
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("../x", base_root=other)
    assert "parent traversal" in exc.value.message


def test_resolve_within_root_symlink_escape_rejected(workspace, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    link = workspace / "evil"
    link.symlink_to(outside)
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("evil")
    assert "escapes" in exc.value.message
