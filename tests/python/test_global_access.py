"""Test Global Access feature.

Bao gom:
- root.is_global_access_enabled: doc state file.
- root.set_global_access / clear_global_access.
- root.get_base_root / get_project_root: KHONG doi theo Global Access.
- root.resolve_tool_path: off -> project root, on -> absolute + expanduser.
- utils.fs.safe_path khi bat/tat Global Access.
- rpc._resolve_within_root khi bat Global Access.
- readonly.handle_get_global_access / handle_set_global_access.
- readonly.handle_read_file / list / search voi absolute path khi global on.
- RPC end-to-end: get/set_global_access qua watchctx.handle_rpc_request.

Isolation: monkeypatch GLOBAL_ACCESS_FILE + PWD_FILE + ACTIVE_ROOT_FILE
vao tmp_path de khong dung ~/.config/sonsery.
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
def isolated_state(tmp_path, monkeypatch):
    """Tro tat ca state file vao tmp_path, gom ca global-access."""
    pwd_file = tmp_path / "watchctx.pwd"
    active_file = tmp_path / "watchctx.active-root"
    global_file = tmp_path / "watchctx.global-access"
    monkeypatch.setattr(root_module, "PWD_FILE", pwd_file)
    monkeypatch.setattr(root_module, "ACTIVE_ROOT_FILE", active_file)
    monkeypatch.setattr(root_module, "GLOBAL_ACCESS_FILE", global_file)
    monkeypatch.setattr(root_module, "STATE_DIR", tmp_path)
    return {
        "pwd": pwd_file,
        "active": active_file,
        "global": global_file,
        "dir": tmp_path,
    }


@pytest.fixture
def workspace(tmp_path, isolated_state):
    """Workspace = pwd file; co 1 file + 1 subdir."""
    base = tmp_path / "workspace"
    base.mkdir()
    (base / "hello.txt").write_text("hi", encoding="utf-8")
    (base / "sub").mkdir()
    isolated_state["pwd"].write_text(str(base), encoding="utf-8")
    return base


# ============ root.is_global_access_enabled ============


def test_global_access_disabled_when_file_missing(isolated_state):
    assert root_module.is_global_access_enabled() is False


def test_global_access_enabled_when_file_is_one(isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert root_module.is_global_access_enabled() is True


def test_global_access_disabled_for_other_content(isolated_state):
    isolated_state["global"].write_text("0", encoding="utf-8")
    assert root_module.is_global_access_enabled() is False
    isolated_state["global"].write_text("yes", encoding="utf-8")
    assert root_module.is_global_access_enabled() is False


def test_set_global_access_writes_and_clears(isolated_state):
    root_module.set_global_access(True)
    assert isolated_state["global"].read_text(encoding="utf-8") == "1"
    root_module.set_global_access(False)
    assert not isolated_state["global"].exists()


def test_clear_global_access_missing_ok(isolated_state):
    root_module.clear_global_access()
    assert not isolated_state["global"].exists()


# ============ root.get_base_root / get_project_root ============


def test_get_base_root_is_unaffected_by_global_access(workspace, isolated_state):
    # Global Access KHONG doi project context — base root van la pwd.
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert root_module.get_base_root() == workspace


def test_get_base_root_uses_pwd_when_global_off(workspace, isolated_state):
    assert root_module.get_base_root() == workspace


def test_get_project_root_still_respects_active_when_global_on(workspace, isolated_state):
    active = workspace / "sub"
    isolated_state["active"].write_text(str(active), encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    # Global Access KHONG doi project context — active-root van duoc respect.
    assert root_module.get_project_root() == active


def test_get_project_root_falls_back_when_active_invalid_even_global_on(
    workspace, isolated_state, tmp_path
):
    outside = tmp_path / "outside"
    outside.mkdir()
    isolated_state["active"].write_text(str(outside), encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert root_module.get_project_root() == workspace


# ============ root.resolve_tool_path ============


def test_resolve_tool_path_off_joins_project_root(workspace):
    assert root_module.resolve_tool_path("sub") == workspace / "sub"


def test_resolve_tool_path_on_returns_absolute(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert root_module.resolve_tool_path("/etc/passwd") == Path("/etc/passwd")


def test_resolve_tool_path_on_expanduser(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    resolved = root_module.resolve_tool_path("~/foo")
    assert resolved == (Path.home() / "foo").resolve()


def test_resolve_tool_path_on_parent_traversal(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    # '..' tu /etc resolve ve '/'. Cung cap path tuyet doi lam input.
    resolved = root_module.resolve_tool_path("/etc/..")
    assert resolved == Path("/").resolve()


def test_resolve_tool_path_on_excluded_dir(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    resolved = root_module.resolve_tool_path("node_modules/pkg/index.js")
    # Global on: khong chan excluded dirs, chi resolve theo cwd.
    assert resolved.is_absolute()
    assert resolved.name == "index.js"


def test_resolve_tool_path_off_does_not_expanduser(workspace, isolated_state):
    # Global OFF: '~' bi coi la literal dirname, ghep vao project root.
    resolved = root_module.resolve_tool_path("~/foo")
    assert resolved == workspace / "~/foo"


# ============ utils.fs.safe_path ============


def test_safe_path_rejects_absolute_by_default(workspace):
    with pytest.raises(fs_module.PathValidationError):
        fs_module.safe_path("/etc/passwd")


def test_safe_path_rejects_parent_by_default(workspace):
    with pytest.raises(fs_module.PathValidationError):
        fs_module.safe_path("../x")


def test_safe_path_rejects_excluded_by_default(workspace):
    with pytest.raises(fs_module.PathValidationError):
        fs_module.safe_path("node_modules/pkg/index.js")


def test_safe_path_allows_absolute_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert fs_module.safe_path("/etc/passwd") == Path("/etc/passwd")


def test_safe_path_allows_parent_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert fs_module.safe_path("../../etc/passwd") == Path("../../etc/passwd")


def test_safe_path_allows_excluded_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert fs_module.safe_path("node_modules/pkg/index.js") == Path("node_modules/pkg/index.js")


def test_safe_path_relative_still_ok_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    assert fs_module.safe_path("src/index.js") == Path("src/index.js")


# ============ rpc._resolve_within_root ============


def test_resolve_within_root_rejects_absolute_by_default(workspace):
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("/etc/passwd")
    assert "absolute" in exc.value.message


def test_resolve_within_root_allows_absolute_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    resolved = rpc_module._resolve_within_root("/etc/passwd")
    assert resolved == Path("/etc/passwd").resolve()


def test_resolve_within_root_allows_parent_when_global_on(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    # '..' tu /etc se ra / ; resolve ve absolute.
    resolved = rpc_module._resolve_within_root("/etc/..")
    assert resolved == Path("/").resolve()


def test_resolve_within_root_still_checks_non_empty(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    with pytest.raises(rpc_module.RpcError) as exc:
        rpc_module._resolve_within_root("")
    assert "non-empty" in exc.value.message


# ============ readonly handlers ============


def test_handle_get_global_access_false(workspace):
    result = readonly_module.handle_get_global_access({})
    assert result == [{"enabled": False}]


def test_handle_get_global_access_true(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_get_global_access({})
    assert result == [{"enabled": True}]


def test_handle_set_global_access_enable(workspace, isolated_state):
    result = readonly_module.handle_set_global_access({"enabled": True})
    assert result[0]["success"] is True
    assert isolated_state["global"].exists()


def test_handle_set_global_access_disable(workspace, isolated_state):
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_set_global_access({"enabled": False})
    assert result[0]["success"] is True
    assert not isolated_state["global"].exists()


def test_handle_set_global_access_rejects_non_bool(workspace):
    result = readonly_module.handle_set_global_access({"enabled": "yes"})
    assert result[0]["success"] is False
    assert "boolean" in result[0]["error"]


def test_handle_read_file_uses_absolute_when_global_on(tmp_path, workspace, isolated_state):
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_read_file({"path": str(outside)})
    assert result[0]["success"] is True
    assert "secret" in result[0]["content"]


def test_handle_stat_outside_pwd_when_global_on(tmp_path, workspace, isolated_state):
    outside = tmp_path / "outside.txt"
    outside.write_text("x", encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_stat({"path": str(outside)})
    assert result[0]["success"] is True
    assert result[0]["type"] == "file"


def test_handle_list_outside_pwd_when_global_on(tmp_path, workspace, isolated_state):
    outside = tmp_path / "outsidedir"
    outside.mkdir()
    (outside / "inner.txt").write_text("x", encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_list({"path": str(outside)})
    assert result[0]["success"] is True
    assert any(e.endswith("inner.txt") for e in result[0]["entries"])


def test_handle_search_by_name_outside_pwd_when_global_on(tmp_path, workspace, isolated_state):
    outside = tmp_path / "outsidedir"
    outside.mkdir()
    (outside / "target.txt").write_text("x", encoding="utf-8")
    isolated_state["global"].write_text("1", encoding="utf-8")
    result = readonly_module.handle_search(
        {"query": "target", "mode": "name", "path": str(outside)}
    )
    assert result[0]["success"] is True
    assert any("target.txt" in m for m in result[0]["matches"])


def test_resolve_tool_path_relative_uses_cwd_when_global_on(workspace, isolated_state):
    """Global on: relative path resolve theo cwd cua process, khong ghep
    project root. Trong thuc te watchctx chay o pwd du an nen ket qua
    tuong duong, nhung ve mat ky thuat day la resolve absolute.
    """
    isolated_state["global"].write_text("1", encoding="utf-8")
    resolved = root_module.resolve_tool_path("local.txt")
    assert resolved.is_absolute()
    assert resolved == Path("local.txt").resolve()


# ============ RPC end-to-end (qua watchctx facade) ============


def _rpc(tool, params=None, req_id=1):
    req = {"id": req_id, "tool": tool}
    if params is not None:
        req["params"] = params
    return watchctx.handle_rpc_request(req)


@pytest.fixture
def isolate_watchctx_root(tmp_path, monkeypatch):
    """Watchctx facade doc chung module runctx.root, monkeypatch la du."""
    global_file = tmp_path / "watchctx.global-access"
    monkeypatch.setattr(root_module, "GLOBAL_ACCESS_FILE", global_file)
    monkeypatch.setattr(root_module, "STATE_DIR", tmp_path)
    return global_file


def test_rpc_get_global_access_returns_disabled(isolate_watchctx_root):
    status, body = _rpc("get_global_access", {})
    assert status == 200
    assert body["success"] is True
    assert body["data"][0]["enabled"] is False


def test_rpc_set_global_access_toggle_roundtrip(isolate_watchctx_root):
    status, body = _rpc("set_global_access", {"enabled": True})
    assert status == 200
    assert body["success"] is True
    assert isolate_watchctx_root.read_text(encoding="utf-8") == "1"

    status2, body2 = _rpc("get_global_access", {})
    assert status2 == 200
    assert body2["data"][0]["enabled"] is True

    status3, body3 = _rpc("set_global_access", {"enabled": False})
    assert status3 == 200
    assert body3["success"] is True
    assert not isolate_watchctx_root.exists()


def test_rpc_set_global_access_rejects_non_bool(isolate_watchctx_root):
    status, body = _rpc("set_global_access", {"enabled": 1})
    assert status == 200
    assert body["success"] is False
    assert "boolean" in body["data"][0]["error"]
