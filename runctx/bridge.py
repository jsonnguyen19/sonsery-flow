"""HTTP bridge server (GET /result, GET /log, POST /result/consume, POST /rpc, POST /shutdown)."""

import json
import os
import signal
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from .constants import (
    ACTIVE_ROOT_FILE,
    BRIDGE_HOST,
    BRIDGE_PORT,
    BRIDGE_PORT_FILE,
    BRIDGE_PORT_SCAN_RANGE,
    MAX_RPC_REQUEST_BYTES,
    PWD_FILE,
)
from .rpc import handle_rpc_request
from .state import consume_latest_result, get_latest_result_payload, get_log_since

# Port thuc te ma bridge dang listen. Duoc set trong start_bridge_server().
# Watcher + cac module khac doc bien nay de in/ghi dung port.
active_bridge_port: int = 0


def _read_root_file(path) -> "str | None":
    """Doc file state root (pwd / active-root). Tra None neu chua co / invalid."""
    try:
        raw = path.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    return raw or None


def _get_watch_state() -> dict:
    """Snapshot trang thai watchctx cho popup header.

    Bridge chi chay khi watchctx alive -> `running` luon True o day. Popup
    phan biet watchctx song/chet bang cach fetch fail (khong co response).
    """
    return {
        "success": True,
        "data": {
            "running": True,
            "pwd": _read_root_file(PWD_FILE),
            "active_root": _read_root_file(ACTIVE_ROOT_FILE),
            "bridge_port": active_bridge_port,
        },
        "error": None,
    }


def _cors_headers() -> list:
    """Headers CORS chuan cho moi response."""
    return [
        ("Access-Control-Allow-Origin", "*"),
        ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
        ("Access-Control-Allow-Headers", "*"),
    ]


class BridgeHandler(BaseHTTPRequestHandler):
    def _send_cors_headers(self) -> None:
        for key, value in _cors_headers():
            self.send_header(key, value)

    def _send_empty(self, status: int) -> None:
        self.send_response(status)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/log":
            params = parse_qs(parsed.query)
            try:
                since = int(params.get("since", ["0"])[0])
            except (TypeError, ValueError):
                since = 0
            try:
                limit = int(params.get("limit", ["200"])[0])
            except (TypeError, ValueError):
                limit = 200
            # get_log_since se clamp lai <= 100; clamp o day chi de ro rang contract.
            self.send_json(get_log_since(since, limit))
            return

        if path == "/subruns":
            from . import subruns as _subruns

            # Convention giong /rpc: {success, data, error}.
            self.send_json({"success": True, "data": _subruns.list_all(), "error": None})
            return

        if path == "/analytics":
            from . import analytics as _analytics

            self.send_json({"success": True, "data": _analytics.aggregate(), "error": None})
            return

        if path == "/state":
            self.send_json(_get_watch_state())
            return

        if path.startswith("/result"):
            self.send_json(get_latest_result_payload())
            return

        self._send_empty(404)

    def do_POST(self) -> None:
        if self.path.startswith("/result/consume"):
            consume_latest_result()
            self._send_empty(204)
            return

        if self.path.startswith("/subruns/kill"):
            self._handle_subruns_kill()
            return

        if self.path.startswith("/rpc"):
            self._handle_rpc()
            return

        if self.path.startswith("/origin"):
            self._handle_origin()
            return

        if self.path.startswith("/analytics/export"):
            self._handle_analytics_export()
            return

        if self.path.startswith("/analytics/reset"):
            self._handle_analytics_reset()
            return

        if self.path.startswith("/shutdown"):
            self._handle_shutdown()
            return

        self._send_empty(404)

    def _read_json_body(self) -> tuple:
        """Doc + parse JSON body. Tra (payload, None) hoac (None, error_msg).

        Caller chiu trach nhiem gui error response khi payload is None.
        """
        try:
            body = self._read_body()
        except ValueError as exc:
            return None, str(exc)
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            return None, f"invalid JSON: {exc}"
        if not isinstance(payload, dict):
            return None, "body must be an object"
        return payload, None

    def _handle_origin(self) -> None:
        """POST /origin: luu last_origin {role}. Body: {role: "chatgpt"}."""
        payload, err = self._read_json_body()
        if err is not None:
            self.send_json({"success": False, "data": None, "error": err}, status=400)
            return
        from . import analytics as _analytics

        state = _analytics.set_origin(payload.get("role"))
        self.send_json({"success": True, "data": state, "error": None}, status=200)

    def _handle_analytics_export(self) -> None:
        """POST /analytics/export: body {format: "csv"|"json"} -> {text}."""
        payload, err = self._read_json_body()
        if err is not None:
            self.send_json({"success": False, "data": None, "error": err}, status=400)
            return
        fmt = "json"
        if payload.get("format") in ("csv", "json"):
            fmt = payload["format"]
        from . import analytics as _analytics

        text = _analytics.export_csv() if fmt == "csv" else _analytics.export_json()
        self.send_json({"success": True, "data": {"format": fmt, "text": text}, "error": None})

    def _handle_analytics_reset(self) -> None:
        """POST /analytics/reset: xoá toàn bộ analytics."""
        from . import analytics as _analytics

        n = _analytics.reset()
        self.send_json({"success": True, "data": {"removed": n}, "error": None}, status=200)

    def _handle_subruns_kill(self) -> None:
        """POST /subruns/kill: kill 1 sub-run (sub_id) hoac tat ca (all=true).

        Body: {"sub_id": "..."} hoac {"all": true}.
        Response 200: {success: true, data: {killed, failed}}
        Response 400: {success: false, data: null, error: ...}
        Response 404: {success: false, data: null, error: ...}
        Response 500: {success: false, data: null, error: ...} (kill stuck)
        """
        payload, err = self._read_json_body()
        if err is not None:
            self.send_json({"success": False, "data": None, "error": err}, status=400)
            return

        from . import subruns as _subruns

        if payload.get("all") is True:
            result = _subruns.kill_all()
            self.send_json({"success": True, "data": result, "error": None}, status=200)
            return

        sub_id = payload.get("sub_id")
        if not isinstance(sub_id, str) or not sub_id:
            self.send_json(
                {
                    "success": False,
                    "data": None,
                    "error": "body must include 'sub_id' (string) or 'all': true",
                },
                status=400,
            )
            return

        if _subruns.get_one(sub_id) is None:
            self.send_json(
                {"success": False, "data": None, "error": f"sub_id not found: {sub_id}"},
                status=404,
            )
            return

        result = _subruns.kill_one(sub_id)
        ok = bool(result.get("ok"))
        self.send_json(
            {
                "success": ok,
                "data": result,
                "error": None if ok else result.get("reason", "kill failed"),
            },
            status=200 if ok else 500,
        )

    def _handle_shutdown(self) -> None:
        """POST /shutdown: tra 204 truoc, roi gui SIGTERM cho chinh process.

        Delay ngan de response kip flush ra client truoc khi process chet.
        """
        self._send_empty(204)

        def _kill() -> None:
            time.sleep(0.1)
            try:
                os.kill(os.getpid(), signal.SIGTERM)
            except Exception:
                # Fallback: thoat cung
                os._exit(0)

        threading.Thread(target=_kill, daemon=True).start()

    def _read_body(self) -> bytes:
        """Doc request body voi gioi han kich thuoc.

        Raise ValueError neu thieu/qua lon Content-Length.
        """
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            raise ValueError("invalid Content-Length") from None

        if length <= 0:
            raise ValueError("empty request body")
        if length > MAX_RPC_REQUEST_BYTES:
            raise ValueError(f"request body too large (max {MAX_RPC_REQUEST_BYTES} bytes)")

        return self.rfile.read(length)

    def _handle_rpc(self) -> None:
        """POST /rpc: validate -> dispatch -> tra ket qua ngay.

        Khac cac handler khac, /rpc tra {error} (khong co success/data) khi
        request sai — giu nguyen contract cu.
        """
        request, err = self._read_json_body()
        if err is not None:
            self.send_json({"error": err}, status=400)
            return

        status, response = handle_rpc_request(request)
        self.send_json(response, status=status)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def send_json(self, data: dict, status: int = 200) -> None:
        # Khong con tang truncate o day. Truoc day co logic cat response cho
        # vua MAX_RPC_RESPONSE_CHARS, nhung no gay bug: item tree chua 1000
        # entries dai khong the cat nho hon nguong -> bridge tra data: []
        # (frontend thay "khong co gi"). Backend da tu cap so luong
        # (MAX_TREE_ENTRIES, MAX_SEARCH_MATCHES) nen response luon huu han.
        body = json.dumps(data, ensure_ascii=False)
        payload = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self._send_cors_headers()
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, _format: str, *_args: object) -> None:
        return


def _try_bind(port: int):
    """Thu bind 1 port. Tra ve server hoac None neu fail."""
    try:
        return ThreadingHTTPServer((BRIDGE_HOST, port), BridgeHandler)
    except OSError:
        return None


def _write_port_file(port: int) -> None:
    """Ghi port dang listen vao state file de extension/CLI doc duoc."""
    try:
        BRIDGE_PORT_FILE.parent.mkdir(parents=True, exist_ok=True)
        BRIDGE_PORT_FILE.write_text(str(port), encoding="utf-8")
    except OSError:
        pass


def start_bridge_server():
    """Bind bridge server.

    Thu port co dinh (BRIDGE_PORT) truoc. Neu bi chiem/block (Windows
    WinError 10013 vi Hyper-V/WSL reserved port range, hoac process khac
    dang dung), fallback scan cac port lan can trong BRIDGE_PORT_SCAN_RANGE.

    Port thuc te duoc ghi ra BRIDGE_PORT_FILE de extension/CLI doc duoc.

    Tra ve server da start, hoac None neu tat ca port deu fail.
    """
    global active_bridge_port

    tried: list[int] = []

    # Uu tien port co dinh
    server = _try_bind(BRIDGE_PORT)
    if server is None:
        tried.append(BRIDGE_PORT)
        # Fallback scan lan can
        for offset in range(1, BRIDGE_PORT_SCAN_RANGE + 1):
            port = BRIDGE_PORT + offset
            server = _try_bind(port)
            if server is not None:
                break
            tried.append(port)

    if server is None:
        print(
            f"WARN: bridge server unavailable on http://{BRIDGE_HOST}:{BRIDGE_PORT} "
            f"(tried ports: {tried})"
        )
        return None

    active_bridge_port = server.server_address[1]
    _write_port_file(active_bridge_port)

    if active_bridge_port != BRIDGE_PORT:
        print(
            f"WARN: port {BRIDGE_PORT} unavailable (tried: {tried}); "
            f"bridge listening on http://{BRIDGE_HOST}:{active_bridge_port}"
        )

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server
