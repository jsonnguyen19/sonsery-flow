"""Test root resolution + path validation.

Bao gom:
- root.get_base_root / get_project_root (pwd + active-root).
- root.resolve_tool_path: project root va package root.
- utils.fs.safe_path: chan absolute / '..' / excluded dirs.
- rpc._resolve_within_root: chan absolute / '..' / escape.
- root_kind="package": luon tro ve PACKAGE_ROOT (prompts/), bat ke CWD.

Isolation: fixture `isolated_state` (conftest.py) tro PWD_FILE +
ACTIVE_ROOT_FILE vao tmp_path de khong dung ~/.config/sonsery.
"""

from __future__ import annotations

from pathlib import Path

import pytest

import watchctx
from runctx import readonly as readonly_module
from runctx import root as root_module
from runctx import rpc as rpc_module
from runctx.utils import fs as fs_module

# ============ Fixtures ============


@pytest.fixture
def workspace(tmp_path, isolated_state):
    """Workspace = pwd file; co 1 file + 1 subdir."""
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
    return root_module.get_package_root()


# ============ root.get_base_root / get_project_root ============


def test_get_base_root_uses_pwd(workspace, isolated_state):
    assert root_module.get_base_root() == workspace


def test_get_project_root_respects_active_root(workspace, isolated_state):
    active = workspace / "sub"
    isolated_state["active"].write_text(str(active), encoding="utf-8")
    assert root_module.get_project_root() == active


def test_get_project_root_falls_back_when_active_invalid(workspace, isolated_state, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    isolated_state["active"].write_text(str(outside), encoding="utf-8")
    assert root_module.get_project_root() == workspace


# ============ root.resolve_tool_path ============


def test_resolve_tool_path_joins_project_root(workspace):
    assert root_module.resolve_tool_path("sub") == workspace / "sub"


def test_resolve_tool_path_does_not_expanduser(workspace):
    # '~' bi coi la literal dirname, ghep vao project root.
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
# Contract: root="package" LUON tro ve PACKAGE_ROOT (tai nguyen cua tool nhu
# prompts/), BAT KE CWD cua process dang o dau.


def test_resolve_tool_path_package_uses_package_root(workspace):
    resolved = root_module.resolve_tool_path("prompts", "package")
    assert resolved == _package_root() / "prompts"


def test_resolve_tool_path_package_ignores_cwd(tmp_project, isolated_state):
    """CWD khac PACKAGE_ROOT -> van tra PACKAGE_ROOT/prompts."""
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
    """watchctx chay o repo khac van thay prompts/ cua tool."""
    assert not (tmp_project / "prompts").exists()
    result = readonly_module.handle_list({"path": "prompts", "root": "package", "recursive": True})
    assert result[0]["success"] is True, result[0]
    entries = result[0]["entries"]
    assert any(e.endswith("dev.txt") for e in entries), entries


def test_handle_read_prompt_from_other_cwd(tmp_project, isolated_state):
    """Doc 1 prompt file tu repo khac."""
    assert not (tmp_project / "prompts").exists()
    result = readonly_module.handle_read_file({"path": "prompts/dev.txt", "root": "package"})
    assert result[0]["success"] is True, result[0]
    assert len(result[0]["content"]) > 0


def test_rpc_tree_prompts_from_other_cwd(tmp_project, isolated_state):
    """Full RPC path: tree(path="prompts", root="package") phai tra entries."""
    status, body = _rpc("tree", {"path": "prompts", "root": "package"})
    assert status == 200, body
    assert body["success"] is True, body
    entries = body["data"][0]["entries"]
    assert any(e.endswith("dev.txt") for e in entries), entries
