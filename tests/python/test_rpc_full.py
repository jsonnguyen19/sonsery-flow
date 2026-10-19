"""Unit tests for runctx/rpc.py.

Supplements test_rpc.py (which only covers the handle_rpc_request happy path).
Extra coverage: _resolve_within_root, _validate_params_paths,
_is_extension_origin, _check_term_auth, _flatten_request error branches,
handle_rpc_request error branches, validate_request_only.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from runctx import constants as C
from runctx import rpc


@pytest.fixture
def project_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "proj"
    root.mkdir()
    monkeypatch.setattr(rpc, "_get_root", lambda kind: root)
    return root


# ============ _resolve_within_root ============


class TestResolveWithinRoot:
    def test_empty_raises(self, project_root: Path):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._resolve_within_root("")
        assert exc_info.value.status == 400

    def test_non_str_raises(self, project_root: Path):
        with pytest.raises(rpc.RpcError):
            rpc._resolve_within_root(123)  # type: ignore[arg-type]

    def test_relative(self, project_root: Path):
        p = rpc._resolve_within_root("sub/a.py")
        assert p == (project_root / "sub/a.py").resolve()

    def test_absolute(self, project_root: Path, tmp_path: Path):
        target = tmp_path / "abs"
        target.mkdir()
        assert rpc._resolve_within_root(str(target)) == target.resolve()

    def test_blocked(self, project_root: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._resolve_within_root("secret/a.py")
        assert exc_info.value.status == 400
        assert "blocked" in exc_info.value.message

    def test_root_resolve_raises(self, monkeypatch: pytest.MonkeyPatch):
        def boom(self):
            raise OSError("no")

        monkeypatch.setattr(Path, "resolve", boom)
        with pytest.raises(rpc.RpcError):
            rpc._resolve_within_root("a")


# ============ _validate_params_paths ============


class TestValidateParamsPaths:
    def test_git_root(self, project_root: Path):
        # Must not raise for a valid path.
        rpc._validate_params_paths("git_root", {"path": "sub"})

    def test_read_with_package_root(self, project_root: Path):
        rpc._validate_params_paths("read", {"path": "x", "root": "package"})

    def test_write_files_array(self, project_root: Path):
        rpc._validate_params_paths("write", {"files": [{"path": "a"}]})

    def test_write_files_not_list(self, project_root: Path):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._validate_params_paths("write", {"files": "nope"})
        assert "files" in exc_info.value.message

    def test_write_item_not_dict(self, project_root: Path):
        with pytest.raises(rpc.RpcError):
            rpc._validate_params_paths("write", {"files": [1]})

    def test_write_missing_path(self, project_root: Path):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._validate_params_paths("write", {"files": [{}]})
        assert "path" in exc_info.value.message

    def test_replace_blocked(self, project_root: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        with pytest.raises(rpc.RpcError):
            rpc._validate_params_paths("replace", {"files": [{"path": "secret/a"}]})


# ============ term auth ============


class TestTermAuth:
    def test_extension_origin_detected(self):
        assert rpc._is_extension_origin("chrome-extension://abc") is True
        assert rpc._is_extension_origin("moz-extension://xyz") is True

    def test_non_extension_origin(self):
        assert rpc._is_extension_origin(None) is False
        assert rpc._is_extension_origin("https://example.com") is False
        assert rpc._is_extension_origin("chrome-extension-fake") is False

    def test_check_term_auth_ok(self):
        rpc._check_term_auth("term", "chrome-extension://abc")

    def test_check_term_auth_blocked(self):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._check_term_auth("term", "https://evil.com")
        assert exc_info.value.status == 403

    def test_check_term_auth_ignored_for_other_tools(self):
        # Must not raise for a non-term tool.
        rpc._check_term_auth("read", None)


# ============ _flatten_request error branches ============


class TestFlattenRequest:
    def test_non_dict(self):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._flatten_request("nope")
        assert exc_info.value.status == 400

    def test_missing_id(self):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._flatten_request({"tool": "read"})
        assert "id" in exc_info.value.message

    def test_bool_id_rejected(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": True, "tool": "read"})

    def test_empty_tool_rejected(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": 1, "tool": ""})

    def test_non_str_tool(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": 1, "tool": 42})

    def test_params_not_dict(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": 1, "tool": "read", "params": 1})

    def test_params_none_ok(self, project_root: Path):
        payload = rpc._flatten_request({"id": 1, "tool": "read", "params": None})
        assert payload["id"] == 1
        assert payload["tool"] == "read"

    def test_params_id_override(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": 1, "tool": "read", "params": {"id": 2}})

    def test_params_tool_override(self):
        with pytest.raises(rpc.RpcError):
            rpc._flatten_request({"id": 1, "tool": "read", "params": {"tool": "write"}})

    def test_tool_not_allowed(self):
        with pytest.raises(rpc.RpcError) as exc_info:
            rpc._flatten_request({"id": 1, "tool": "not_a_real_tool"})
        assert exc_info.value.status == 403

    def test_valid_payload(self, project_root: Path):
        payload = rpc._flatten_request(
            {"id": 5, "tool": "read", "params": {"path": "a.py", "start": 1}}
        )
        assert payload["id"] == 5
        assert payload["tool"] == "read"
        assert payload["path"] == "a.py"
        assert payload["start"] == 1

    def test_validate_params_raises_wrapped(self, project_root: Path):
        # Raise a non-RpcError exception from _validate_params_paths
        # -> must be wrapped into RpcError(400).
        import runctx.rpc as rp

        original = rp._validate_params_paths

        def boom(tool, params):
            raise ValueError("weird")

        rp._validate_params_paths = boom  # type: ignore[assignment]
        try:
            with pytest.raises(rpc.RpcError) as exc_info:
                rpc._flatten_request({"id": 1, "tool": "read"})
            assert "invalid params" in exc_info.value.message
        finally:
            rp._validate_params_paths = original  # type: ignore[assignment]


# ============ handle_rpc_request ============


class TestHandleRpcRequest:
    def test_invalid_request(self):
        status, body = rpc.handle_rpc_request("nope")
        assert status == 400
        assert "error" in body

    def test_term_blocked(self, project_root: Path):
        status, body = rpc.handle_rpc_request(
            {"id": 1, "tool": "term", "params": {"cmd": "ls"}}, origin="https://evil"
        )
        assert status == 403

    def test_process_payload_raises(self, project_root: Path, monkeypatch: pytest.MonkeyPatch):
        def boom(payload: Any):
            raise RuntimeError("kaboom")

        monkeypatch.setattr(rpc, "process_payload", boom)
        status, body = rpc.handle_rpc_request({"id": 1, "tool": "read"})
        assert status == 200
        assert body["success"] is False
        assert "kaboom" in body["error"]

    def test_ok(self, project_root: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(rpc, "process_payload", lambda p: (True, [{"ok": True}], None))
        status, body = rpc.handle_rpc_request({"id": 1, "tool": "read"})
        assert status == 200
        assert body["success"] is True
        assert body["id"] == 1

    def test_generic_exception_in_flatten(self, monkeypatch: pytest.MonkeyPatch):
        def boom(_r):
            raise ValueError("bad")

        monkeypatch.setattr(rpc, "_flatten_request", boom)
        status, body = rpc.handle_rpc_request({})
        assert status == 400
        assert "invalid request" in body["error"]


# ============ validate_request_only ============


class TestValidateRequestOnly:
    def test_valid(self, project_root: Path):
        assert rpc.validate_request_only({"id": 1, "tool": "read"}) is None

    def test_invalid(self):
        err = rpc.validate_request_only({"tool": "read"})
        assert err and "id" in err

    def test_generic_exception(self, monkeypatch: pytest.MonkeyPatch):
        def boom(_r):
            raise ValueError("x")

        monkeypatch.setattr(rpc, "_flatten_request", boom)
        assert rpc.validate_request_only({}) == "x"
