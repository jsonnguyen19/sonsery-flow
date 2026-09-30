"""Tests for root resolution + path validation.

Covers:
- root.get_root(kind): base / project / package.
- root.resolve_tool_path: project root and package root.
- utils.fs.safe_path: blocks absolute / '..' / excluded dirs.
- rpc._resolve_within_root: blocks absolute / '..' / escape.
- root_kind="package": always resolves to PACKAGE_ROOT (prompts/), regardless of CWD.

Isolation: the `isolated_state` fixture (conftest.py) points PWD_FILE +
ACTIVE_ROOT_FILE into tmp_path so the real ~/.config/sonsery is never used.
"""

from __future__ import annotations

from pathlib import Path

import pytest

import watchctx
from runctx import root as root_module
from runctx import rpc as rpc_module
from runctx import tools
from runctx.utils import fs as fs_module

# ============ Fixtures ============


@pytest.fixture
def workspace(tmp_path, isolated_state):
    """Workspace = pwd file; has 1 file + 1 subdir."""
    base = tmp_path / "workspace"
    base.mkdir()
    (base / "hello.txt").write_text("hi", encoding="utf-8")
    (base / "sub").mkdir()
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    return base


def _rpc(tool, params=None, req_id=1):
    req = {"id": req_id, "tool": tool}
    if params is not None:
        req["params"] = params
    return watchctx.handle_rpc_request(req)


def _package_root() -> Path:
    return root_module.get_root(root_module.ROOT_PACKAGE)


# ============ root.get_root(kind) ============


def test_get_root_base_uses_pwd(workspace, isolated_state):
    assert root_module.get_root(root_module.ROOT_BASE) == workspace


def test_get_root_project_respects_active_root(workspace, isolated_state):
    active = workspace / "sub"
    isolated_state["active"].write_text(str(active), encoding="utf-8")
    assert root_module.get_root(root_module.ROOT_PROJECT) == active


def test_get_root_project_falls_back_when_active_invalid(workspace, isolated_state, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    isolated_state["active"].write_text(str(outside), encoding="utf-8")
    assert root_module.get_root(root_module.ROOT_PROJECT) == workspace


# ============ root.resolve_tool_path ============


def test_resolve_tool_path_joins_project_root(workspace):
    assert root_module.resolve_tool_path("sub") == workspace / "sub"


def test_resolve_tool_path_does_not_expanduser(workspace):
    # '~' is treated as a literal dirname, joined onto the project root.
    resolved = root_module.resolve_tool_path("~/foo")
    assert resolved == workspace / "~/foo"


# ============ utils.fs.safe_path ============


def test_safe_path_rejects_absolute(workspace):
    with pytest.raises(SystemExit):
        fs_module.safe_path("/etc/passwd")


def test_safe_path_rejects_parent(workspace):
    with pytest.raises(SystemExit):
        fs_module.safe_path("../x")


def test_safe_path_rejects_excluded(workspace):
    with pytest.raises(SystemExit):
        fs_module.safe_path("node_modules/pkg/index.js")


def test_safe_path_relative_ok(workspace):
    assert fs_module.safe_path("src/index.js") == Path("src/index.js")


# ============ rpc._resolve_within_root ============


def test_resolve_within_root_rejects_absolute(workspace):
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("/etc/passwd")
    assert "absolute" in exc.value.message


def test_resolve_within_root_rejects_parent(workspace):
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("../etc/passwd")
    assert "parent traversal" in exc.value.message


def test_resolve_within_root_checks_non_empty(workspace):
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("")
    assert "non-empty" in exc.value.message


# ============ root_kind="package" ============
# Contract: root="package" ALWAYS resolves to PACKAGE_ROOT (tool resources
# such as prompts/), REGARDLESS of where the process CWD is.


def test_resolve_tool_path_package_uses_package_root(workspace):
    resolved = root_module.resolve_tool_path("prompts", "package")
    assert resolved == _package_root() / "prompts"


def test_resolve_tool_path_package_ignores_cwd(tmp_project, isolated_state):
    """CWD differs from PACKAGE_ROOT -> still returns PACKAGE_ROOT/prompts."""
    resolved = root_module.resolve_tool_path("prompts", "package")
    assert resolved == _package_root() / "prompts"
    assert not str(resolved).startswith(str(tmp_project))


def test_resolve_within_root_package_base(workspace):
    pkg = _package_root()
    resolved = rpc_module._resolve_within_root("prompts", base_root=pkg)
    assert resolved == (pkg / "prompts").resolve()


def test_resolve_within_root_package_base_rejects_escape(workspace):
    pkg = _package_root()
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("../etc/passwd", base_root=pkg)
    assert "parent traversal" in exc.value.message


def test_resolve_within_root_package_base_rejects_absolute(workspace):
    pkg = _package_root()
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("/etc/passwd", base_root=pkg)
    assert "absolute" in exc.value.message


def test_handle_list_prompts_from_other_cwd(tmp_project, isolated_state):
    """watchctx running in a different repo still sees the tool's prompts/."""
    assert not (tmp_project / "prompts").exists()
    result = tools.handle_list({"path": "prompts", "root": "package", "recursive": True})
    assert result[0]["success"] is True, result[0]
    entries = result[0]["entries"]
    assert any(e.endswith("dev.txt") for e in entries), entries


def test_handle_read_prompt_from_other_cwd(tmp_project, isolated_state):
    """Read one prompt file from a different repo."""
    assert not (tmp_project / "prompts").exists()
    result = tools.handle_read_file({"path": "prompts/dev.txt", "root": "package"})
    assert result[0]["success"] is True, result[0]
    assert len(result[0]["content"]) > 0


def test_rpc_tree_prompts_from_other_cwd(tmp_project, isolated_state):
    """Full RPC path: tree(path="prompts", root="package") must return entries."""
    status, body = _rpc("tree", {"path": "prompts", "root": "package"})
    assert status == 200, body
    assert body["success"] is True, body
    entries = body["data"][0]["entries"]
    assert any(e.endswith("dev.txt") for e in entries), entries
