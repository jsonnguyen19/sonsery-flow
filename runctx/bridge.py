"""HTTP bridge server (GET /result, POST /result/consume, POST /rpc)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .constants import (
    BRIDGE_HOST,
    BRIDGE_PORT,
    MAX_RPC_REQUEST_BYTES,
    MAX_RPC_RESPONSE_CHARS,
)
from .rpc import handle_rpc_request
from .state import consume_latest_result, get_latest_result_payload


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
        if self.path.startswith("/result"):
            self.send_json(get_latest_result_payload())
            return

        self._send_empty(404)

    def do_POST(self) -> None:
        if self.path.startswith("/result/consume"):
            consume_latest_result()
            self._send_empty(204)
            return

        if self.path.startswith("/rpc"):
            self._handle_rpc()
            return

        self._send_empty(404)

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
        """POST /rpc: validate -> dispatch -> tra ket qua ngay."""
        try:
            body = self._read_body()
        except ValueError as exc:
            self.send_json({"error": str(exc)}, status=400)
            return

        try:
            request = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            self.send_json({"error": f"invalid JSON: {exc}"}, status=400)
            return

        status, response = handle_rpc_request(request)
        self.send_json(response, status=status)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    @staticmethod
    def _truncate_response(data: dict) -> dict:
        """Tra ve ban response dam bao serialized <= MAX_RPC_RESPONSE_CHARS.

        Contract:
        - Giu nguyen id/success (nho) de khong pha correlation.
        - data list  -> cat bot items tu cuoi.
        - data str   -> cat bot ky tu tu cuoi.
        - data khac  -> thay bang thong bao ngan gon (khong slice tuy tien).
        - Luon set truncated=True.
        - Dam bao FINAL body (sau json.dumps) <= MAX_RPC_RESPONSE_CHARS.
        """
        trimmed = dict(data)
        trimmed["truncated"] = True

        original = data.get("data")

        if isinstance(original, list):
            trimmed["data"] = BridgeHandler._fit_list(original, trimmed)
        elif isinstance(original, str):
            trimmed["data"] = BridgeHandler._fit_str(original, trimmed)
        else:
            trimmed["data"] = "[truncated: non-sliceable data]"

        # Neu van qua lon (id/error dai bat thuong), cat bot error.
        if len(json.dumps(trimmed, ensure_ascii=False)) > MAX_RPC_RESPONSE_CHARS:
            fallback = {k: v for k, v in trimmed.items() if k in ("id", "success", "truncated")}
            fallback["data"] = []
            trimmed = fallback

        return trimmed

    @staticmethod
    def _fit_list(items: list, base: dict) -> list:
        """Cat bot items tu cuoi cho den khi response vua limit."""
        lo, hi = 0, len(items)
        # Binary search so items giu lai lon nhat ma van vua.
        best = 0
        while lo <= hi:
            mid = (lo + hi) // 2
            base["data"] = items[:mid]
            if len(json.dumps(base, ensure_ascii=False)) <= MAX_RPC_RESPONSE_CHARS:
                best = mid
                lo = mid + 1
            else:
                hi = mid - 1
        base["data"] = items[:best]
        return base["data"]

    @staticmethod
    def _fit_str(text: str, base: dict) -> str:
        """Cat bot ky tu tu cuoi cho den khi response vua limit."""
        lo, hi = 0, len(text)
        best = 0
        while lo <= hi:
            mid = (lo + hi) // 2
            base["data"] = text[:mid]
            if len(json.dumps(base, ensure_ascii=False)) <= MAX_RPC_RESPONSE_CHARS:
                best = mid
                lo = mid + 1
            else:
                hi = mid - 1
        base["data"] = text[:best]
        return base["data"]

    def send_json(self, data: dict, status: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False)

        # Gioi han cung cho response. Dam bao FINAL body <= MAX_RPC_RESPONSE_CHARS.
        if len(body) > MAX_RPC_RESPONSE_CHARS and isinstance(data, dict):
            body = json.dumps(BridgeHandler._truncate_response(data), ensure_ascii=False)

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


def start_bridge_server():
    try:
        server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), BridgeHandler)
    except OSError as exc:
        print(f"WARN: bridge server unavailable on http://{BRIDGE_HOST}:{BRIDGE_PORT}: {exc}")
        return None

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server
