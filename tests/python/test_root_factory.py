"""Test root factory: get_root(kind), normalize_root_kind, resolve_tool_path.

Isolation: fixture `isolated_state` (conftest.py) tro PWD_FILE +
ACTIVE_ROOT_FILE vao tmp_path de khong dung ~/.config/sonsery.
"""

from __future__ import annotations

import pytest

from runctx import root as root_module
from runctx import rpc as rpc_module


@pytest.fixture
def workspace(tmp_path, isolated_state):
    base = tmp_path / "workspace"
    base.mkdir()
    (base / "sub").mkdir()
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    return base


def test_root_kinds_registered():
    assert set(root_module.ROOT_KINDS) == {"project", "package", "base"}


def test_normalize_root_kind_only_package_selectable():
    assert root_module.normalize_root_kind("package") == "package"
    assert root_module.normalize_root_kind("project") == "project"
    assert root_module.normalize_root_kind(None) == "project"
    assert root_module.normalize_root_kind("weird") == "project"
    # 'base' la root noi bo, client khong duoc chon.
    assert root_module.normalize_root_kind("base") == "project"


def test_get_root_dispatch_by_kind(workspace, isolated_state):
    active = workspace / "sub"
    isolated_state["active"].write_text(str(active), encoding="utf-8")

    assert root_module.get_root("base") == workspace
    assert root_module.get_root("project") == active
    assert root_module.get_root("package") == root_module.PACKAGE_ROOT


def test_get_root_default_is_project(workspace):
    assert root_module.get_root() == workspace


def test_get_root_unknown_kind_raises(workspace):
    with pytest.raises(ValueError):
        root_module.get_root("nope")


def test_resolve_tool_path_unknown_kind_falls_back_to_project(workspace):
    assert root_module.resolve_tool_path("sub", "nope") == workspace / "sub"


def test_resolve_tool_path_delegates_to_normalize(workspace):
    # 'base' la internal-only → fallback ve project (khong escape sang base root).
    assert root_module.resolve_tool_path("sub", "base") == workspace / "sub"


def test_resolve_tool_path_uses_factory(workspace):
    assert (
        root_module.resolve_tool_path("prompts", "package") == root_module.PACKAGE_ROOT / "prompts"
    )
    assert root_module.resolve_tool_path("sub", "project") == workspace / "sub"


# ============ Client-khong-chon-duoc 'base' (rpc boundary) ============


def test_rpc_validate_rejects_client_root_base(workspace, isolated_state):
    """Client gui root='base' qua rpc KHONG duoc resolve theo base root.

    normalize_root_kind map 'base' → 'project'. Vi vay _validate_params_paths
    phai validate path theo project root (active-root), khong phai base root.
    Setup: active-root = workspace/sub, base = workspace.
    Gui path='./' (hop le voi ca 2) — chi kiem tra khong crash va di qua nhanh
    non-package (tuc project), khong dung ROOT_BASE.
    """
    active = workspace / "sub"
    isolated_state["active"].write_text(str(active), encoding="utf-8")

    # Neu code sai (map 'base' → base root), path 'sub' se bi coi la escape
    # vi base root = workspace va 'sub' nam trong do — khong error. Test nay
    # khang dinh behavior qua get_root dispatch ro rang hon:
    kind = root_module.normalize_root_kind("base")
    assert kind == root_module.ROOT_PROJECT
    # Va rpc._validate_params_paths khong duoc raise voi path '.' + root='base'
    rpc_module._validate_params_paths("list", {"path": ".", "root": "base"})


def test_rpc_validate_package_still_boundary_package_root(workspace):
    """root='package' → validate theo PACKAGE_ROOT, khong theo project root."""
    # 'prompts' ton tai trong PACKAGE_ROOT nhung khong trong workspace.
    # Neu code sai (validate theo project root), se raise escape error.
    rpc_module._validate_params_paths("list", {"path": "prompts", "root": "package"})
