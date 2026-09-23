"""Test Bridge RPC (POST /rpc): validation, whitelist, path, HTTP contract."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, cast

import pytest

import watchctx
from runctx import bridge as bridge_module
from runctx import constants as constants_module


@pytest.fixture(autouse=True)
def _isolate_state(isolated_state):
    """Force every test in this module onto a private state dir.

    Without this, tests that exercise path validation (absolute/traversal/
    excluded/symlink) silently pass when the developer's Global Access is ON,
    because safe_path bypasses all checks in that mode.
    """
    return isolated_state


@pytest.fixture
def rpc_server():
    """Start bridge server tren port ngau nhien, cleanup sau test."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), watchctx.BridgeHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    address = cast("tuple[str, int]", server.server_address)
    host, port = address
    yield f"http://{host}:{port}"
    server.shutdown()
    server.server_close()


def _post_json(url: str, obj: Any) -> tuple[int, dict[str, Any]]:
    body = json.dumps(obj).encode("utf-8") if not isinstance(obj, bytes) else obj
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


# ============ UNIT: validation (khong can server) ============


def _rpc(req):
    return watchctx.handle_rpc_request(req)


@pytest.mark.parametrize(
    "label,req,expected_status",
    [
        ("id_not_int", {"id": "x", "tool": "git"}, 400),
        ("id_bool", {"id": True, "tool": "git"}, 400),
        ("missing_tool", {"id": 1}, 400),
        ("tool_not_str", {"id": 1, "tool": 5}, 400),
        ("params_not_dict", {"id": 1, "tool": "git", "params": []}, 400),
        ("params_null", {"id": 1, "tool": "git", "params": None}, 200),
        ("params_str", {"id": 1, "tool": "git", "params": "x"}, 400),
        ("id_false", {"id": False, "tool": "git"}, 400),
        ("params_override_id", {"id": 1, "tool": "git", "params": {"id": 2}}, 400),
        ("params_override_tool", {"id": 1, "tool": "git", "params": {"tool": "x"}}, 400),
        ("disallowed_shell", {"id": 1, "tool": "shell"}, 403),
        ("disallowed_replace", {"id": 1, "tool": "replace"}, 403),
        ("write_missing_files", {"id": 1, "tool": "write", "params": {}}, 400),
        ("write_bad_files", {"id": 1, "tool": "write", "params": {"files": "x"}}, 400),
        ("unknown_tool", {"id": 1, "tool": "nope"}, 403),
        ("path_absolute", {"id": 1, "tool": "stat", "params": {"path": "/etc/passwd"}}, 400),
        ("path_traversal", {"id": 1, "tool": "stat", "params": {"path": "../secret"}}, 400),
        ("path_excluded", {"id": 1, "tool": "stat", "params": {"path": "node_modules/x"}}, 400),
        ("valid_git", {"id": 1, "tool": "git", "params": {"action": "status"}}, 200),
        ("valid_empty_params", {"id": 1, "tool": "git", "params": {}}, 200),
    ],
)
def test_validation_status(label, req, expected_status):
    status, _body = _rpc(req)
    assert status == expected_status, f"{label}: got {status}, expected {expected_status}"


def test_valid_request_echoes_id():
    status, body = _rpc({"id": 42, "tool": "git", "params": {"action": "status"}})
    assert status == 200
    assert body["id"] == 42
    # tool chua co handler o Step 1 -> success=false nhung body shape dung
    assert "success" in body and "data" in body and "error" in body


def test_rpc_tools_excludes_dangerous_tools():
    # write duoc mo cho edit-in-tree; shell/replace van bi chan qua RPC.
    assert "shell" not in watchctx.RPC_TOOLS
    assert "replace" not in watchctx.RPC_TOOLS
    assert "write" in watchctx.RPC_TOOLS


def test_symlink_escape_rejected(tmp_path):
    """Symlink trong project root tro ra ngoai -> phai bi reject."""
    project_root = Path(bridge_module.__file__).resolve().parent.parent
    link = project_root / ".rpc_test_symlink"
    target = tmp_path / "outside.txt"
    target.write_text("secret", encoding="utf-8")
    try:
        link.symlink_to(target)
    except OSError:
        pytest.skip("symlink not supported")
    try:
        status, body = _rpc({"id": 1, "tool": "stat", "params": {"path": ".rpc_test_symlink"}})
        assert status == 400, body
    finally:
        link.unlink(missing_ok=True)


# ============ HTTP: contract qua server that ============


def test_http_rpc_valid(rpc_server):
    status, body = _post_json(
        f"{rpc_server}/rpc", {"id": 7, "tool": "git", "params": {"action": "status"}}
    )
    assert status == 200
    assert body["id"] == 7


def test_http_rpc_malformed_json(rpc_server):
    status, body = _post_json(f"{rpc_server}/rpc", b"{not json")
    assert status == 400
    assert "error" in body


def test_http_rpc_unknown_tool(rpc_server):
    status, body = _post_json(f"{rpc_server}/rpc", {"id": 1, "tool": "nope"})
    assert status == 403
    assert "error" in body


def test_http_rpc_oversized_body(rpc_server):
    big = json.dumps({"id": 1, "tool": "git", "params": {"x": "A" * 1_100_000}}).encode("utf-8")
    # Server reject som (khong doc het body) -> client co the gap broken pipe.
    # Ca hai ket qua deu nghia la request bi tu choi. Client that phai handle.
    try:
        status, body = _post_json(f"{rpc_server}/rpc", big)
    except urllib.error.URLError:
        return
    assert status == 400
    assert "error" in body


# ============ Regression: legacy endpoints khong bi dung ============


def test_legacy_result_still_works(rpc_server):
    with urllib.request.urlopen(f"{rpc_server}/result", timeout=5) as r:
        assert r.status == 200
        data = json.loads(r.read().decode("utf-8"))
        assert data["ok"] is True


def test_legacy_consume_still_works(rpc_server):
    req = urllib.request.Request(f"{rpc_server}/result/consume", method="POST")
    with urllib.request.urlopen(req, timeout=5) as r:
        assert r.status == 204


# ============ Response truncation ============


def test_truncate_response_list_fits_limit():
    limit = constants_module.MAX_RPC_RESPONSE_CHARS
    data = {
        "id": 1,
        "success": True,
        "data": ["x" * 1000 for _ in range(limit)],
        "error": None,
    }
    trimmed = watchctx.BridgeHandler._truncate_response(data)
    body = json.dumps(trimmed, ensure_ascii=False)
    assert len(body) <= limit
    assert trimmed["id"] == 1
    assert trimmed["success"] is True
    assert trimmed["truncated"] is True


def test_truncate_response_str_fits_limit():
    limit = constants_module.MAX_RPC_RESPONSE_CHARS
    data = {"id": 2, "success": True, "data": "y" * (limit * 2), "error": None}
    trimmed = watchctx.BridgeHandler._truncate_response(data)
    body = json.dumps(trimmed, ensure_ascii=False)
    assert len(body) <= limit
    assert trimmed["id"] == 2
    assert trimmed["success"] is True
    assert trimmed["truncated"] is True


def test_truncate_response_dict_replaced():
    limit = constants_module.MAX_RPC_RESPONSE_CHARS
    data = {
        "id": 3,
        "success": True,
        "data": {"k": "z" * (limit * 2)},
        "error": None,
    }
    trimmed = watchctx.BridgeHandler._truncate_response(data)
    body = json.dumps(trimmed, ensure_ascii=False)
    assert len(body) <= limit
    assert trimmed["id"] == 3
    assert trimmed["success"] is True
    assert trimmed["truncated"] is True


def test_http_rpc_response_truncated(rpc_server, monkeypatch):
    """HTTP: response vuot limit phai duoc truncate, giu id/success/truncated."""
    limit = constants_module.MAX_RPC_RESPONSE_CHARS
    big_data = ["A" * 1000 for _ in range(limit)]

    def fake_handle(_request):
        return 200, {
            "id": 99,
            "success": True,
            "data": big_data,
            "error": None,
        }

    monkeypatch.setattr(bridge_module, "handle_rpc_request", fake_handle)

    req = urllib.request.Request(
        f"{rpc_server}/rpc",
        data=b'{"id":99,"tool":"git"}',
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=5) as r:
        raw = r.read().decode("utf-8")
    assert len(raw) <= limit, f"response {len(raw)} > limit {limit}"
    body = json.loads(raw)
    assert body["id"] == 99
    assert body["success"] is True
    assert body["truncated"] is True
