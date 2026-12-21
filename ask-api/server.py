"""Ask API relay server.

Two listeners, one process, one event loop:

  - HTTP  : ThreadingHTTPServer on ASK_API_HTTP_PORT (default 8790)
            POST /ask   (Bearer)  -> forward to extension, wait, return answer
            GET  /health          -> {ok, ext_connected}
            GET  /state  (Bearer) -> {ext_connected, pending}
  - WS    : websockets server on ASK_API_WS_PORT (default 8791)
            /ext?token=<ext-token>  <- the extension connects here

Why two ports: websockets>=17 rejects plain HTTP requests that carry a body
("unsupported request body") inside process_request, so POST /ask can't go
through the same server. A plain http.server handles POST cleanly, matching
the pattern already used by runctx/bridge.py.

Standalone module — no imports from runctx/ or mobile/.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import secrets
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

import websockets
from websockets.asyncio.server import serve as ws_serve

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import config

_LOOPBACK_IPS = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


class State:
    """Shared relay state between the HTTP thread and the asyncio loop."""

    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self.ext_ws: Any = None
        self.ext_connected = False
        # config.EXT_TOKEN is always a real token now: env -> .state/ext-token
        # file -> generated (and persisted). Never random-per-restart.
        self.ext_token = config.EXT_TOKEN
        self.api_token = config.TOKEN
        self.pending: dict[str, asyncio.Future] = {}
        self.req_counter = 0
        # One prompt at a time: every request shares ONE chat composer in ONE tab.
        self.ask_lock = asyncio.Lock()
        self._lock = threading.Lock()

    def next_req_id(self) -> str:
        with self._lock:
            self.req_counter += 1
            return f"ask-{self.req_counter}"


STATE = State()


# ============================================================================
# HTTP server (ThreadingHTTPServer) — POST /ask and health
# ============================================================================


def _split_answer(text: str) -> tuple[str, Any, str]:
    """Split a web-chat answer into (message, payload, payload_raw).

    Convention: the model answers with one short description sentence followed
    by a fenced ```json block (same shape as the automation payloads). We pull
    the FIRST fenced JSON block out and parse it so callers don't have to
    scrape markdown themselves.

    Returns:
      message      prose before the fence (trimmed, may be "")
      payload      parsed JSON value, or None if no/invalid JSON block
      payload_raw  raw JSON text of the block, or "" if none
    """
    m = re.search(r"```(?:json)?\s*\n(.*?)```", text, re.DOTALL | re.IGNORECASE)
    if not m:
        return text.strip(), None, ""

    raw = m.group(1).strip()
    message = (text[: m.start()] + text[m.end() :]).strip()
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return message, None, raw
    return message, payload, raw


def _cors_headers() -> list[tuple[str, str]]:
    return [
        ("Access-Control-Allow-Origin", "*"),
        ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
        ("Access-Control-Allow-Headers", "Authorization, Content-Type"),
    ]


class AskHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_cors(self) -> None:
        for k, v in _cors_headers():
            self.send_header(k, v)

    def _send_json(self, data: dict, status: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._send_cors()
        self.end_headers()
        self.wfile.write(body)

    def _send_empty(self, status: int) -> None:
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self._send_cors()
        self.end_headers()

    def log_message(self, _fmt: str, *_args: Any) -> None:
        return

    def _check_bearer(self) -> bool:
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return False
        token = auth[len("Bearer ") :].strip()
        return secrets.compare_digest(token, STATE.api_token)

    def do_OPTIONS(self) -> None:
        self._send_empty(204)

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/health":
            self._send_json({"ok": True, "ext_connected": STATE.ext_connected})
            return
        if path == "/state":
            if not self._check_bearer():
                self._send_json({"success": False, "error": "unauthorized"}, 401)
                return
            self._send_json(
                {
                    "success": True,
                    "data": {
                        "ext_connected": STATE.ext_connected,
                        "pending": len(STATE.pending),
                    },
                }
            )
            return
        self._send_json({"success": False, "error": "not found"}, 404)

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path != "/ask":
            self._send_json({"success": False, "error": "not found"}, 404)
            return
        self._handle_ask()

    def _read_json_body(self) -> tuple[dict | None, str | None]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            return None, "invalid Content-Length"
        if length <= 0:
            return None, "empty request body"
        if length > 5_000_000:
            return None, "request body too large"
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            return None, f"invalid JSON: {exc}"
        if not isinstance(body, dict):
            return None, "body must be an object"
        return body, None

    def _handle_ask(self) -> None:
        if not self._check_bearer():
            self._send_json({"success": False, "error": "unauthorized"}, 401)
            return

        body, err = self._read_json_body()
        if err is not None:
            self._send_json({"success": False, "error": err}, 400)
            return

        prompt = body.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            self._send_json({"success": False, "error": "'prompt' must be a non-empty string"}, 400)
            return
        if len(prompt) > config.PROMPT_MAX_CHARS:
            self._send_json(
                {"success": False, "error": f"prompt too long (max {config.PROMPT_MAX_CHARS})"}, 400
            )
            return

        context = body.get("context", "") or ""
        if not isinstance(context, str):
            self._send_json({"success": False, "error": "'context' must be a string"}, 400)
            return
        if len(context) > config.CONTEXT_MAX_CHARS:
            self._send_json(
                {"success": False, "error": f"context too long (max {config.CONTEXT_MAX_CHARS})"},
                400,
            )
            return

        timeout_s = body.get("timeout_s", config.REQUEST_TIMEOUT_S)
        if not isinstance(timeout_s, (int, float)) or timeout_s <= 0 or timeout_s > 600:
            self._send_json({"success": False, "error": "'timeout_s' must be 1..600"}, 400)
            return

        if not STATE.ext_connected or STATE.ext_ws is None:
            self._send_json({"success": False, "error": "extension not connected"}, 503)
            return

        req_id = STATE.next_req_id()
        fut = asyncio.run_coroutine_threadsafe(
            _dispatch_to_ext(req_id, prompt, context, timeout_s), STATE.loop
        )
        try:
            result = fut.result(timeout=timeout_s + 5)
        except Exception as exc:
            self._send_json({"success": False, "error": f"relay error: {exc}"}, 502)
            return

        if not result.get("ok"):
            self._send_json(
                {"success": False, "error": result.get("error", "extension error")}, 502
            )
            return

        raw_text = result.get("text", "") or ""
        message, payload, payload_raw = _split_answer(raw_text)

        self._send_json(
            {
                "success": True,
                "data": {
                    # `message` = the short prose sentence before the JSON block
                    # `payload` = the parsed JSON block (None if the model did
                    #             not return one / it was invalid)
                    # `text`    = the full raw answer (kept for back-compat)
                    "message": message,
                    "payload": payload,
                    "payload_raw": payload_raw,
                    "text": raw_text,
                    "reqId": req_id,
                    "elapsed_ms": result.get("elapsed_ms"),
                    "build": result.get("build"),
                },
                "error": None,
            }
        )


async def _dispatch_to_ext(
    req_id: str, prompt: str, context: str, timeout_s: float
) -> dict[str, Any]:
    """Queue behind earlier /ask calls, then relay one; the timeout covers both."""

    async def _run() -> dict[str, Any]:
        async with STATE.ask_lock:
            return await _dispatch_locked(req_id, prompt, context)

    try:
        return await asyncio.wait_for(_run(), timeout=timeout_s)
    except asyncio.TimeoutError:
        # Cancelled while waiting in the queue (pending never set) OR while
        # awaiting the extension reply (pending set). Either way, drop the
        # stale future so /state stays accurate and a late reply is ignored.
        STATE.pending.pop(req_id, None)
        return {"ok": False, "error": "timeout waiting for answer"}


async def _dispatch_locked(req_id: str, prompt: str, context: str) -> dict[str, Any]:
    """Send ask_request over the WS and wait for ask_response (caller times out)."""
    ws = STATE.ext_ws
    if ws is None:
        return {"ok": False, "error": "extension not connected"}

    loop = asyncio.get_running_loop()
    fut: asyncio.Future = loop.create_future()
    STATE.pending[req_id] = fut

    full_prompt = prompt if not context else f"{prompt}\n\n---\nContext:\n{context}"

    try:
        await ws.send(json.dumps({"type": "ask_request", "reqId": req_id, "prompt": full_prompt}))
    except Exception as exc:
        STATE.pending.pop(req_id, None)
        return {"ok": False, "error": f"send failed: {exc}"}

    return await fut


# ============================================================================
# WebSocket /ext (extension channel)
# ============================================================================


async def _ext_keepalive(ws: Any) -> None:
    """Ping the extension periodically so its ping watchdog never fires on an
    idle-but-healthy link (the extension only answers pings, it never sends them)."""
    try:
        while True:
            await asyncio.sleep(config.EXT_PING_INTERVAL_S)
            await ws.send(json.dumps({"type": "ext_ping"}))
    except Exception:
        return


async def ws_ext_handler(ws: Any) -> None:
    req = getattr(ws, "request", None)
    path = req.path if req is not None else "/ext"
    parsed = urlparse(path)
    query = parse_qs(parsed.query)
    token = (query.get("token") or [""])[0]

    peer = ws.remote_address
    ip = peer[0] if peer else "?"
    if ip not in _LOOPBACK_IPS:
        await ws.close(code=config.WS_CLOSE_BAD_ORIGIN, reason="ext must be loopback")
        return

    if not secrets.compare_digest(token, STATE.ext_token):
        await ws.close(code=config.WS_CLOSE_BAD_TOKEN, reason="bad ext token")
        return

    old = STATE.ext_ws
    STATE.ext_ws = ws
    STATE.ext_connected = True
    if old is not None and old is not ws:
        try:
            await old.close(code=1000, reason="replaced")
        except Exception:
            pass

    try:
        await ws.send(json.dumps({"type": "ext_hello"}))
    except Exception:
        pass

    keepalive = asyncio.create_task(_ext_keepalive(ws))
    try:
        async for raw in ws:
            if isinstance(raw, (bytes, bytearray)):
                try:
                    raw = raw.decode("utf-8")
                except UnicodeDecodeError:
                    continue
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            mtype = msg.get("type")
            if mtype == "ask_response":
                req_id = msg.get("reqId")
                fut = STATE.pending.pop(req_id, None) if isinstance(req_id, str) else None
                if fut is not None and not fut.done():
                    fut.set_result(
                        {
                            "ok": bool(msg.get("ok")),
                            "text": msg.get("text", ""),
                            "error": msg.get("error"),
                            "elapsed_ms": msg.get("elapsed_ms"),
                            "build": msg.get("build"),
                        }
                    )
            elif mtype == "ext_ping":
                try:
                    await ws.send(json.dumps({"type": "ext_pong"}))
                except Exception:
                    break
    except websockets.ConnectionClosed:
        pass
    finally:
        keepalive.cancel()
        if STATE.ext_ws is ws:
            STATE.ext_ws = None
            STATE.ext_connected = False
            for _req_id, fut in list(STATE.pending.items()):
                if not fut.done():
                    fut.set_result({"ok": False, "error": "extension disconnected"})
            STATE.pending.clear()


async def _ws_main(host: str, port: int) -> None:
    async def _router(ws: Any) -> None:
        req = getattr(ws, "request", None)
        path = req.path if req is not None else "/"
        if urlparse(path).path == "/ext":
            await ws_ext_handler(ws)
        else:
            await ws.close(code=1008, reason="unknown path")

    async with ws_serve(
        _router, host, port, max_size=config.WS_MAX_SIZE, ping_interval=None, ping_timeout=None
    ):
        await asyncio.Future()


def _start_http(host: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), AskHandler)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server


def main() -> None:
    parser = argparse.ArgumentParser(description="Sonsery Flow — Ask API relay")
    parser.add_argument("--host", default=config.HOST)
    parser.add_argument("--http-port", type=int, default=config.HTTP_PORT)
    parser.add_argument("--ws-port", type=int, default=config.WS_PORT)
    args = parser.parse_args()

    # The API token is always resolved by config (single source:
    # .state/api-token, generated on first run), so the server never starts
    # unauthenticated.

    # EXT_TOKEN_FILE is written by config._resolve_ext_token() on first run
    # (and only then); do not rewrite it here — that would churn the token
    # when ASK_API_EXT_TOKEN is set explicitly.
    try:
        config.STATE_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        print(f"⚠️  could not create state dir: {exc}", file=sys.stderr)

    http_server = _start_http(args.host, args.http_port)

    async def _run_ws() -> None:
        STATE.loop = asyncio.get_running_loop()
        await _ws_main(args.host, args.ws_port)

    base = config.PUBLIC_URL or f"http://{args.host}:{args.http_port}"
    print("─" * 60)
    print(f"Ask API HTTP listening on {args.host}:{args.http_port}")
    print(f"Ask API WS   listening on {args.host}:{args.ws_port}")
    print(f"  POST {base}/ask  (Authorization: Bearer <token>)")
    print(f"  WS   ws://{args.host}:{args.ws_port}/ext?token=<ext-token>")
    print(f"  api-token file: {config.API_TOKEN_FILE}  (source: {config.TOKEN_SOURCE})")
    print(f"  ext-token file: {config.EXT_TOKEN_FILE}")
    print("─" * 60)

    try:
        asyncio.run(_run_ws())
    except KeyboardInterrupt:
        pass
    finally:
        http_server.shutdown()


if __name__ == "__main__":
    main()
