"""Unit tests for runctx/bridge.py — parts not covered by test_bridge.py.

Strategy:
- Test pure helpers directly (_read_root_file, _get_watch_state, _cors_headers,
  _try_bind, _write_port_file, start_bridge_server).
- Test the handler over real HTTP on a random-port ThreadingHTTPServer
  (localhost) — fast, stable, no socket mocking needed.

Endpoints covered: GET /log, /subruns, /analytics, /state,
POST /chat, /origin, /analytics/export, /analytics/reset, /subruns/kill, /rpc,
/shutdown, OPTIONS, send_json CORS, log_message no-op.
"""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, cast

import pytest

from runctx import bridge as b
from runctx import constants as C

# ============ HTTP fixtures ============


@pytest.fixture
def bridge_server(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> str:
    """Start bridge on random port; isolate STATE_DIR + config paths."""
    state = tmp_path / ".state"
    state.mkdir()
    monkeypatch.setattr(C, "STATE_DIR", state, raising=False)
    monkeypatch.setattr(b, "PWD_FILE", state / "pwd", raising=False)
    monkeypatch.setattr(b, "ACTIVE_ROOT_FILE", state / "active-root", raising=False)
    server = ThreadingHTTPServer(("127.0.0.1", 0), b.BridgeHandler)
    th = threading.Thread(target=server.serve_forever, daemon=True)
    th.start()
    host, port = cast("tuple[str, int]", server.server_address)
    yield f"http://{host}:{port}"
    server.shutdown()
    server.server_close()


def _get(url: str) -> tuple[int, str, dict[str, str]]:
    with urllib.request.urlopen(url, timeout=3) as r:
        return r.status, r.read().decode("utf-8"), dict(r.headers)


def _post(
    url: str, body: dict | None = None, *, origin: str | None = None
) -> tuple[int, str, dict[str, str]]:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, method="POST", data=data)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if origin is not None:
        req.add_header("Origin", origin)
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status, r.read().decode("utf-8"), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8"), dict(e.headers)


# ============ helper functions ============


class TestReadRootFile:
    def test_missing(self, tmp_path: Path):
        assert b._read_root_file(tmp_path / "missing") is None

    def test_empty(self, tmp_path: Path):
        f = tmp_path / "f"
        f.write_text("   \n", encoding="utf-8")
        assert b._read_root_file(f) is None

    def test_value(self, tmp_path: Path):
        f = tmp_path / "f"
        f.write_text("/proj\n", encoding="utf-8")
        assert b._read_root_file(f) == "/proj"


class TestWatchState:
    def test_shape(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        pwd = tmp_path / "pwd"
        pwd.write_text("/p", encoding="utf-8")
        ar = tmp_path / "ar"
        ar.write_text("/a", encoding="utf-8")
        monkeypatch.setattr(b, "PWD_FILE", pwd, raising=False)
        monkeypatch.setattr(b, "ACTIVE_ROOT_FILE", ar, raising=False)
        monkeypatch.setattr(b, "active_bridge_port", 1234, raising=False)
        state = b._get_watch_state()
        assert state["success"] is True
        assert state["data"]["running"] is True
        assert state["data"]["pwd"] == "/p"
        assert state["data"]["active_root"] == "/a"
        assert state["data"]["bridge_port"] == 1234


class TestCors:
    def test_headers(self):
        h = dict(b._cors_headers())
        assert h["Access-Control-Allow-Origin"] == "*"
        assert "GET" in h["Access-Control-Allow-Methods"]
        assert h["Access-Control-Allow-Headers"] == "*"


class TestTryBindAndPortFile:
    def test_try_bind_ok(self):
        server = b._try_bind(0)
        assert server is not None
        server.server_close()

    def test_try_bind_fail(self, monkeypatch: pytest.MonkeyPatch):
        def boom(*a, **k):
            raise OSError("addr in use")

        monkeypatch.setattr(b, "ThreadingHTTPServer", boom)
        assert b._try_bind(0) is None

    def test_write_port_file(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / ".state" / "port"
        monkeypatch.setattr(b, "BRIDGE_PORT_FILE", f, raising=False)
        b._write_port_file(8080)
        assert f.read_text(encoding="utf-8") == "8080"

    def test_write_port_file_oserror(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        # BRIDGE_PORT_FILE points at a directory (not a file) -> write raises
        # OSError -> swallowed, not re-raised.
        d = tmp_path / "d"
        d.mkdir()
        monkeypatch.setattr(b, "BRIDGE_PORT_FILE", d, raising=False)
        b._write_port_file(8080)  # must not raise


class TestStartBridgeServer:
    def test_fallback_scan(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        # _try_bind fails on port 0 but works on port 1 -> start_bridge_server
        # must fall back and return the server.
        calls: list[int] = []

        class FakeServer:
            def __init__(self, port: int) -> None:
                self.server_address = ("127.0.0.1", port)

            def serve_forever(self) -> None:
                return

        def fake_try(port: int):
            calls.append(port)
            if port == 0:
                return None
            return FakeServer(port)

        monkeypatch.setattr(b, "_try_bind", fake_try, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT", 0, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT_SCAN_RANGE", 3, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT_FILE", tmp_path / "port", raising=False)
        server = b.start_bridge_server()
        assert server is not None
        assert b.active_bridge_port == server.server_address[1]
        assert calls[0] == 0

    def test_all_fail(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        monkeypatch.setattr(b, "_try_bind", lambda p: None, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT", 0, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT_SCAN_RANGE", 2, raising=False)
        monkeypatch.setattr(b, "BRIDGE_PORT_FILE", tmp_path / "port", raising=False)
        assert b.start_bridge_server() is None


# ============ HTTP endpoints ============


class TestGetEndpoints:
    def test_log(self, bridge_server: str):
        status, body, _ = _get(f"{bridge_server}/log")
        assert status == 200
        json.loads(body)  # valid JSON

    def test_log_bad_query(self, bridge_server: str):
        status, body, _ = _get(f"{bridge_server}/log?since=abc&limit=xyz")
        assert status == 200
        json.loads(body)

    def test_subruns(self, bridge_server: str):
        status, body, _ = _get(f"{bridge_server}/subruns")
        assert status == 200
        data = json.loads(body)
        assert data["success"] is True
        assert isinstance(data["data"], list)

    def test_analytics(self, bridge_server: str):
        status, body, _ = _get(f"{bridge_server}/analytics")
        assert status == 200
        data = json.loads(body)
        assert data["success"] is True

    def test_state(self, bridge_server: str):
        status, body, _ = _get(f"{bridge_server}/state")
        assert status == 200
        data = json.loads(body)
        assert data["data"]["running"] is True

    def test_options_cors(self, bridge_server: str):
        req = urllib.request.Request(f"{bridge_server}/rpc", method="OPTIONS")
        with urllib.request.urlopen(req, timeout=3) as r:
            assert r.status == 204
            assert r.headers.get("Access-Control-Max-Age") == "86400"


class TestPostChat:
    def test_set_chat_id(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/chat", {"chat_id": "abc"})
        assert status == 200
        assert json.loads(body)["data"]["chat_id"] == "abc"

    def test_clear_chat_id(self, bridge_server: str):
        _post(f"{bridge_server}/chat", {"chat_id": "abc"})
        status, body, _ = _post(f"{bridge_server}/chat", {"chat_id": None})
        assert status == 200
        assert json.loads(body)["data"]["chat_id"] is None

    def test_invalid_body(self, bridge_server: str):
        req = urllib.request.Request(f"{bridge_server}/chat", method="POST", data=b"not json")
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    def test_non_object_body(self, bridge_server: str):
        req = urllib.request.Request(f"{bridge_server}/chat", method="POST", data=b"[1,2]")
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    def test_missing_content_length(self, bridge_server: str):
        # POST with no body -> _read_body raises "empty request body".
        req = urllib.request.Request(f"{bridge_server}/chat", method="POST")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400


class TestPostOrigin:
    def test_set_role(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/origin", {"role": "chatgpt"})
        assert status == 200
        assert json.loads(body)["data"]["role"] == "chatgpt"

    def test_invalid_body(self, bridge_server: str):
        req = urllib.request.Request(f"{bridge_server}/origin", method="POST", data=b"{not json")
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    def test_chat_id_included(self, bridge_server: str):
        status, _, _ = _post(f"{bridge_server}/origin", {"role": "claude", "chat_id": "xyz"})
        assert status == 200


class TestPostAnalytics:
    def test_export_json_default(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/analytics/export", {})
        assert status == 200
        data = json.loads(body)
        assert data["data"]["format"] == "json"

    def test_export_csv(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/analytics/export", {"format": "csv"})
        assert status == 200
        assert json.loads(body)["data"]["format"] == "csv"

    def test_export_invalid_format_falls_to_json(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/analytics/export", {"format": "xml"})
        assert status == 200
        assert json.loads(body)["data"]["format"] == "json"

    def test_export_invalid_body(self, bridge_server: str):
        req = urllib.request.Request(
            f"{bridge_server}/analytics/export", method="POST", data=b"oops"
        )
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    def test_reset(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/analytics/reset")
        assert status == 200
        assert json.loads(body)["success"] is True


class TestPostSubrunsKill:
    def test_kill_all(self, bridge_server: str, monkeypatch: pytest.MonkeyPatch):
        # Must not call the real kill_all (it would kill real processes in the registry).
        from runctx import subruns as _subruns

        monkeypatch.setattr(_subruns, "kill_all", lambda: {"ok": True, "killed": [], "failed": []})
        status, body, _ = _post(f"{bridge_server}/subruns/kill", {"all": True})
        assert status == 200
        assert json.loads(body)["success"] is True

    def test_missing_sub_id(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/subruns/kill", {})
        assert status == 400
        assert "sub_id" in json.loads(body)["error"]

    def test_not_found(self, bridge_server: str, monkeypatch: pytest.MonkeyPatch):
        from runctx import subruns as _subruns

        monkeypatch.setattr(_subruns, "get_one", lambda sid: None)
        status, body, _ = _post(f"{bridge_server}/subruns/kill", {"sub_id": "does-not-exist"})
        assert status == 404
        assert "not found" in json.loads(body)["error"]

    def test_invalid_body(self, bridge_server: str):
        req = urllib.request.Request(
            f"{bridge_server}/subruns/kill", method="POST", data=b"garbage"
        )
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    def test_kill_one_not_ok(self, bridge_server: str, monkeypatch: pytest.MonkeyPatch):
        from runctx import subruns as _subruns

        monkeypatch.setattr(_subruns, "get_one", lambda sid: {"sub_id": sid})
        monkeypatch.setattr(
            _subruns,
            "kill_one",
            lambda sid: {"ok": False, "reason": "stuck"},
        )
        status, body, _ = _post(f"{bridge_server}/subruns/kill", {"sub_id": "x:1"})
        assert status == 500
        assert json.loads(body)["error"] == "stuck"

    def test_kill_one_ok(self, bridge_server: str, monkeypatch: pytest.MonkeyPatch):
        from runctx import subruns as _subruns

        monkeypatch.setattr(_subruns, "get_one", lambda sid: {"sub_id": sid})
        monkeypatch.setattr(_subruns, "kill_one", lambda sid: {"ok": True})
        status, body, _ = _post(f"{bridge_server}/subruns/kill", {"sub_id": "x:1"})
        assert status == 200
        assert json.loads(body)["success"] is True


class TestPostRpc:
    def test_valid_request(
        self, bridge_server: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ):
        from runctx import rpc as rp

        monkeypatch.setattr(rp, "_get_root", lambda kind: tmp_path, raising=False)
        status, body, _ = _post(
            f"{bridge_server}/rpc", {"id": 1, "tool": "read", "params": {"path": "a"}}
        )
        # read tool se fail vi file khong ton tai nhung HTTP van 200.
        assert status == 200
        data = json.loads(body)
        assert data["id"] == 1

    def test_invalid_body(self, bridge_server: str):
        req = urllib.request.Request(f"{bridge_server}/rpc", method="POST", data=b"garbage")
        req.add_header("Content-Type", "application/json")
        try:
            urllib.request.urlopen(req, timeout=3)
            raise AssertionError("expected 400")
        except urllib.error.HTTPError as e:
            assert e.code == 400
            payload = json.loads(e.read().decode("utf-8"))
            assert "error" in payload

    def test_invalid_request_shape(self, bridge_server: str):
        status, body, _ = _post(f"{bridge_server}/rpc", {"tool": "read"})
        assert status == 400
        assert "error" in json.loads(body)

    def test_origin_forwarded(self, bridge_server: str):
        # 'term' requires the extension origin; sending a foreign origin -> 403.
        status, body, _ = _post(
            f"{bridge_server}/rpc",
            {"id": 1, "tool": "term", "params": {"cmd": "ls"}},
            origin="https://evil.com",
        )
        assert status == 403


class TestPostShutdown:
    def test_shutdown_returns_204(self, bridge_server: str, monkeypatch: pytest.MonkeyPatch):
        # os.kill MUST NOT run for real (it would kill the test runner).
        # Patch b.os.kill to a no-op; the thread still runs but sends no signal.
        # The original state must be restored -> use monkeypatch (auto-revert).
        killed: list[tuple] = []

        def fake_kill(*a, **k):
            killed.append(a)

        monkeypatch.setattr(b.os, "kill", fake_kill, raising=False)
        status, _, _ = _post(f"{bridge_server}/shutdown")
        assert status == 204
        # _kill sleeps 0.1s before calling os.kill -> give the thread time to run.
        import time as _t

        deadline = _t.time() + 1.0
        while not killed and _t.time() < deadline:
            _t.sleep(0.02)
        assert killed, "_kill thread did not call os.kill within 1s"

    def test_shutdown_kill_swallows_exception(self, monkeypatch: pytest.MonkeyPatch):
        # _kill runs in a real thread but os.kill raises -> fall back to os._exit.
        class FakeHandler:
            def __init__(self):
                self.sent = []

            def _send_empty(self, status: int):
                self.sent.append(status)

        calls: dict[str, Any] = {}

        def fake_sleep(_s):
            return None

        def fake_kill(*a, **k):
            raise OSError("denied")

        def fake_exit(code):
            calls["exit"] = code

        def run_now(*, target, daemon):
            class _T:
                def start(self_inner):
                    target()

            return _T()

        monkeypatch.setattr(b.time, "sleep", fake_sleep, raising=False)
        monkeypatch.setattr(b.os, "kill", fake_kill, raising=False)
        monkeypatch.setattr(b.os, "_exit", fake_exit, raising=False)
        monkeypatch.setattr(b.threading, "Thread", run_now)

        h = FakeHandler()
        b.BridgeHandler._handle_shutdown(h)  # type: ignore[arg-type]
        assert h.sent == [204]
        assert calls.get("exit") == 0


class TestMiscHandler:
    def test_log_message_noop(self):
        # No real self — call unbound with a minimal object.
        h = object.__new__(b.BridgeHandler)
        b.BridgeHandler.log_message(h, "ignored %s", 1)  # must not raise
