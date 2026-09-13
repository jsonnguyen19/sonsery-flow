"""HTTP bridge server (GET /result, POST /result/consume)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .constants import BRIDGE_HOST, BRIDGE_PORT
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

        self._send_empty(404)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def send_json(self, data: dict) -> None:
        payload = json.dumps(data).encode("utf-8")
        self.send_response(200)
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
    print(f"Bridge: http://{BRIDGE_HOST}:{BRIDGE_PORT}/result")
    print(f"Bridge consume: POST http://{BRIDGE_HOST}:{BRIDGE_PORT}/result/consume")
    return server
