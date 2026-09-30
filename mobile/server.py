"""Sonsery Flow — Mobile Remote server.

Entrypoint: HTTP static + WebSocket relay (phone /ws, extension /ext).
See README §3, §4, §5, §6, §10 for the full spec.

Run:
    python3 mobile/server.py

Prints to console: phone URL (with token) + ASCII QR + ext-token.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import mimetypes
import os
import socket
import sys
import time
import uuid
from http import HTTPStatus
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

# Allow running as a script: python3 mobile/server.py
if __package__ in (None, ""):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from mobile import config  # type: ignore
    from mobile.relay import PhoneConn, Relay  # type: ignore
    from mobile.session import SessionManager  # type: ignore
else:
    from . import config
    from .relay import PhoneConn, Relay
    from .session import SessionManager

import websockets
from websockets.asyncio.server import serve as ws_serve

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("mobile.server")


# ======================================================================
# Helpers
# ======================================================================
def lan_ip() -> str:
    """Try to get the machine's LAN IP (does not need real internet)."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.2)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return "127.0.0.1"


def qr_ascii(url: str) -> str:
    """Compact ASCII QR (half-block) if the `qrcode` lib is available, else empty string.

    Uses half-block characters (▀ ▄ █ space) to merge 2 QR rows into 1 text line,
    making the QR half as tall as the naive 2-char-per-cell version.

    Optional — console convenience only.
    """
    try:
        import qrcode  # type: ignore
    except Exception:
        return ""
    qr = qrcode.QRCode(border=1)
    qr.add_data(url)
    qr.make(fit=True)
    matrix = qr.get_matrix()

    # Merge 2 rows into 1 line: each (top, bottom) pair -> one char.
    # top/bottom are dark? -> matching block.
    #   █ : both dark
    #   ▀ : top only dark
    #   ▄ : bottom only dark
    #   ' ': both light
    chars = {(True, True): "█", (True, False): "▀", (False, True): "▄", (False, False): " "}
    rows = len(matrix)
    buf: list[str] = []
    for y in range(0, rows, 2):
        top = matrix[y]
        bottom = matrix[y + 1] if y + 1 < rows else [False] * len(top)
        buf.append("".join(chars[(bool(t), bool(b))] for t, b in zip(top, bottom)))
    return "\n".join(buf)


def print_banner(phone_token: str, ext_token: str, ip: str, port: int) -> None:
    # If PUBLIC_URL (tunnel) is set, prefer that URL for the banner + QR.
    if config.PUBLIC_URL:
        url = f"{config.PUBLIC_URL}/?token={phone_token}"
    else:
        url = f"http://{ip}:{port}/?token={phone_token}"
    lines = [
        "",
        "=" * 60,
        "  Sonsery Flow — Mobile Remote",
        "=" * 60,
        f"  Mobile:  {url}",
        f"  Ext-token: {ext_token}",
        "            (copy into chrome.storage.local key 'mobile_ext_token')",
        "  Waiting for extension...",
        "=" * 60,
    ]
    print("\n".join(lines))
    qr = qr_ascii(url)
    if qr:
        print(qr)
    else:
        print("  (For QR: python3 -m pip install qrcode)")
    print()


def guess_content_type(path: str) -> str:
    ctype, _ = mimetypes.guess_type(path)
    return ctype or "application/octet-stream"


# ======================================================================
# HTTP response builder (static + health) — used inside process_request
# of the WebSocket server to serve HTTP on the SAME port.
# ======================================================================
def _read_static(rel_path: str) -> bytes | None:
    """Read a file under STATIC_DIR; block path traversal."""
    base = os.path.realpath(config.STATIC_DIR)
    # Normalize + block ../
    candidate = os.path.realpath(os.path.join(base, rel_path.lstrip("/")))
    if not candidate.startswith(base + os.sep) and candidate != base:
        return None
    if os.path.isdir(candidate):
        candidate = os.path.join(candidate, "index.html")
    if not os.path.isfile(candidate):
        return None
    with open(candidate, "rb") as f:
        return f.read()


def _check_origin(origin: str | None, host_header: str, phone_token: str) -> bool:
    """Check Origin for the phone channel per README §6.2.

    Accepts:
    - Origin matching the current host (http://<lan-ip>:8899)
    - Origin http://127.0.0.1:8899 or http://localhost:8899 (desktop testing)
    - Origin matching config.PUBLIC_URL (when behind tunnel/reverse proxy)
    - Origin present in config.ALLOWED_ORIGINS (env MOBILE_ALLOWED_ORIGINS)

    Missing Origin -> reject + log warning (browser WS always sends Origin;
    frequent warnings mean the client is wrong — README §6.2).
    """
    if not origin:
        log.warning("WS request without Origin header — rejecting (host=%r)", host_header)
        return False
    try:
        parsed = urlparse(origin)
    except Exception:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    netloc = parsed.netloc
    if netloc in (host_header, f"127.0.0.1:{config.PORT}", f"localhost:{config.PORT}"):
        return True
    # Compare the full origin (scheme://netloc) against PUBLIC_URL and ALLOWED_ORIGINS.
    origin_norm = f"{parsed.scheme}://{parsed.netloc}".lower()
    if config.PUBLIC_URL and origin_norm == config.PUBLIC_URL.lower():
        return True
    return origin_norm in config.ALLOWED_ORIGINS


def parse_qs_token(path_query: str) -> dict[str, str]:
    qs = parse_qs(path_query, keep_blank_values=True)
    return {k: v[0] for k, v in qs.items() if v}


def _http_response(status: HTTPStatus, body: bytes, ctype: str, cache: str = "no-store") -> Any:
    """Build a websockets Response for a plain HTTP request."""
    from websockets.datastructures import Headers
    from websockets.http11 import Response

    headers = Headers()
    headers["Content-Type"] = ctype
    headers["Content-Length"] = str(len(body))
    headers["Cache-Control"] = cache
    headers["Connection"] = "close"
    return Response(int(status), status.phrase, headers, body)


def _html_error_page(title: str, message: str, status: HTTPStatus) -> Any:
    """Simple HTML page for index.html errors (better UX than text/plain).

    Self-contained — no external assets, no token; safe when the user is
    rate-limited or has a bad token.
    """
    safe_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    safe_msg = message.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{safe_title}</title>
<style>
  html,body{{height:100%;margin:0}}
  body{{background:#0a0a0b;color:#f4f4f5;font-family:ui-sans-serif,-apple-system,'Segoe UI',Roboto,sans-serif;
    display:flex;align-items:center;justify-content:center;padding:24px;text-align:center}}
  .box{{max-width:420px}}
  h1{{font-size:20px;margin:0 0 12px;font-weight:600}}
  p{{color:#a1a1aa;font-size:15px;line-height:1.5;margin:0}}
  .code{{font-family:ui-monospace,Menlo,monospace;color:#71717a;font-size:13px;margin-top:20px}}
</style></head>
<body><div class="box"><h1>{safe_title}</h1><p>{safe_msg}</p>
<div class="code">HTTP {int(status)}</div></div></body></html>""".encode()
    return _http_response(status, html, "text/html; charset=utf-8")


def _file_version(rel: str) -> str:
    """Short hash of a static file for cache-busting (?v=...)."""
    import hashlib

    data = _read_static(rel)
    if data is None:
        return "0"
    return hashlib.md5(data).hexdigest()[:8]


def _inject_asset_versions(html: bytes) -> bytes:
    """Inject ?v=<hash> into <link href> and <script src> tags in index.html.

    Purpose: whenever a CSS/JS file changes, the browser fetches the new version
    instead of using an old cache (no manual hard-refresh needed).
    """
    text = html.decode("utf-8", errors="replace")
    for asset in ("style.css", "app.js", "utils.js", "tokens.css"):
        v = _file_version(asset)
        # Replace only the first occurrence (skip if the asset already has ?v=).
        text = text.replace(f'"{asset}"', f'"{asset}?v={v}"', 1)
    return text.encode("utf-8")


def handle_http_request(connection: Any, request: Any) -> Any:
    """Handle non-WS-upgrade HTTP requests (used inside process_request).

    Returns a Response when handled; None to let websockets continue the WS handshake.
    """
    upgrade = (request.headers.get("Upgrade") or "").lower()
    if upgrade == "websocket":
        return None

    peer = getattr(connection, "remote_address", None)
    ip = peer[0] if peer else "?"
    method = request.method
    parsed = urlparse(request.path)
    path_only = unquote(parsed.path)
    query = parse_qs_token(parsed.query)

    if method != "GET":
        return _http_response(HTTPStatus.METHOD_NOT_ALLOWED, b"Method Not Allowed", "text/plain")

    if path_only in ("/health", "/healthz"):
        return _http_response(HTTPStatus.OK, b'{"ok":true}', "application/json")

    rel = path_only.lstrip("/")
    is_index = rel == "" or rel == "index.html"
    if is_index:
        rel = "index.html"
        # Only the main page needs a token. Static assets (css/js) are loaded by the
        # browser itself without ?token=..., and navigation/same-origin GETs do not send
        # the Origin header either -> cannot require token/Origin for assets. Origin check
        # applies to the WS channel only (README §6.2).
        if SESSIONS.auth_fail.is_blocked(ip):
            return _html_error_page(
                "Temporarily blocked",
                f"Too many invalid token attempts. Please wait {config.AUTH_BLOCK_S}s and try again.",
                HTTPStatus.TOO_MANY_REQUESTS,
            )
        token = query.get("token")
        if not SESSIONS.check_phone_token(token, ip):
            return _html_error_page(
                "Invalid token",
                "Token is invalid or missing. Check the URL (it must include ?token=...).",
                HTTPStatus.UNAUTHORIZED,
            )
    body = _read_static(rel)
    if body is None:
        return _http_response(HTTPStatus.NOT_FOUND, b"Not Found", "text/plain")

    if is_index:
        # Cache-busting: inject ?v=<hash> into link/script so the browser fetches the
        # new version whenever a file changes. HTML is not cached.
        body = _inject_asset_versions(body)
        return _http_response(HTTPStatus.OK, body, "text/html; charset=utf-8", cache="no-store")

    # Static asset: if the request has ?v=... -> immutable (long cache); otherwise
    # no-store to avoid stale cache when developing directly.
    asset_cache = "public, max-age=31536000, immutable" if "v" in query else "no-store"
    return _http_response(HTTPStatus.OK, body, guess_content_type(rel), cache=asset_cache)


# ======================================================================
# WebSocket handlers
# ======================================================================
RELAY = Relay()
SESSIONS = SessionManager()
# Hold the ws of the current ext connection to close the old one on ext reconnect.
_EXT_CONN: dict[str, Any] = {"ws": None}
# /ext only accepts connections from the local machine (the extension runs on the same laptop) — README §6.2.
_LOOPBACK_IPS = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


async def ws_phone_handler(ws: Any) -> None:
    """/ws channel for phones."""
    peer = ws.remote_address
    ip = peer[0] if peer else "?"
    # `ws.request` only exists in websockets >= 12 (ServerConnection).
    req = getattr(ws, "request", None)
    path = req.path if req is not None else "/ws"
    headers = req.headers if req is not None else {}

    parsed = urlparse(path)
    query = parse_qs_token(parsed.query)
    token = query.get("token")

    if SESSIONS.auth_fail.is_blocked(ip):
        await ws.close(code=config.WS_CLOSE_RATE_LIMITED, reason="rate limited")
        return
    if not SESSIONS.check_phone_token(token, ip):
        await ws.close(code=config.WS_CLOSE_BAD_TOKEN, reason="bad token")
        return

    origin = headers.get("Origin") if hasattr(headers, "get") else None
    host_header = (headers.get("Host") if hasattr(headers, "get") else "") or ""
    if not _check_origin(origin, host_header, SESSIONS.phone_token):
        await ws.close(code=config.WS_CLOSE_BAD_ORIGIN, reason="bad origin")
        return

    conn_id = uuid.uuid4().hex[:8]

    async def _send(msg: dict[str, Any]) -> None:
        await ws.send(json.dumps(msg))

    conn = PhoneConn(id=conn_id, send=_send)
    RELAY.add_phone(conn)

    try:
        # Replay existing state + snapshot for the new phone.
        await RELAY.replay_to(conn)
        # Ask the extension to refresh the latest snapshot (best-effort).
        await RELAY.send_ext({"type": "ext_request_snapshot"})

        async for raw in ws:
            # Message size is enforced by websockets.serve(max_size=...).
            if isinstance(raw, (bytes, bytearray)):
                try:
                    raw = raw.decode("utf-8")
                except UnicodeDecodeError:
                    await RELAY.send_phone(
                        conn,
                        {"type": "error", "data": {"code": "bad_message", "message": "non-utf8"}},
                    )
                    continue
            await RELAY.handle_phone_message(conn, raw)
    except websockets.ConnectionClosed:
        pass
    except Exception as e:
        log.exception("phone handler error: %s", e)
    finally:
        RELAY.remove_phone(conn_id)


async def _ext_heartbeat(ws: Any, stop: asyncio.Event, hb_state: dict[str, float]) -> None:
    """Ping the extension every EXT_PING_INTERVAL_S; if no message from the extension
    arrives within EXT_PING_INTERVAL_S * EXT_PING_MISS_LIMIT seconds -> close WS.

    `hb_state["last_activity"]` is the monotonic timestamp of the last message
    received from the extension (any message, not just pongs). ws_ext_handler updates
    this value on every frame read from the extension.
    """
    while not stop.is_set():
        # Wait for the interval or for stop -> exit.
        try:
            await asyncio.wait_for(stop.wait(), timeout=config.EXT_PING_INTERVAL_S)
            return
        except asyncio.TimeoutError:
            pass

        # Send ping.
        try:
            await ws.send(json.dumps({"type": "ext_ping"}))
        except Exception:
            return

        # Check the last activity timestamp.
        idle = time.monotonic() - hb_state.get("last_activity", 0.0)
        if idle > config.EXT_PING_INTERVAL_S * config.EXT_PING_MISS_LIMIT:
            log.warning("ext heartbeat: no activity for %.1fs, closing", idle)
            try:
                await ws.close(code=1001, reason="heartbeat timeout")
            except Exception:
                pass
            return


async def ws_ext_handler(ws: Any) -> None:
    """/ext channel for the extension."""
    req = getattr(ws, "request", None)
    path = req.path if req is not None else "/ext"
    parsed = urlparse(path)
    query = parse_qs_token(parsed.query)
    token = query.get("token")

    # /ext is only for the extension on this laptop. The server binds 0.0.0.0 so
    # without this check another machine on the LAN could probe the ext-token.
    peer = ws.remote_address
    ext_ip = peer[0] if peer else "?"
    if ext_ip not in _LOOPBACK_IPS:
        log.warning("ext channel rejected from non-loopback ip=%s", ext_ip)
        await ws.close(code=config.WS_CLOSE_BAD_ORIGIN, reason="ext must be loopback")
        return

    # Do NOT check Origin for /ext (README §6.2) — it uses its own ext-token.
    if not SESSIONS.check_ext_token(token):
        await ws.close(code=config.WS_CLOSE_BAD_TOKEN, reason="bad ext token")
        return

    # If an extension is already connected -> replace it (SW restart / extension reload).
    # Avoid flicker: do NOT broadcast an intermediate bridge_status(false).
    # set_ext FIRST, then close the old ws: the old handler's finally will call
    # clear_ext(old_send) which is a no-op because ext_send is already the new connection.
    old_ws = _EXT_CONN.get("ws")

    async def _send(msg: dict[str, Any]) -> None:
        await ws.send(json.dumps(msg))

    RELAY.set_ext(_send)
    _EXT_CONN["ws"] = ws
    if old_ws is not None and old_ws is not ws:
        log.info("ext reconnect — closing previous connection")
        try:
            await old_ws.close(code=1000, reason="replaced")
        except Exception:
            pass

    # Greet the extension + notify phones (only once, state is already connected=True).
    try:
        await ws.send(json.dumps({"type": "ext_hello"}))
    except Exception:
        pass
    await RELAY.broadcast_phone({"type": "bridge_status", "data": RELAY.state.to_bridge_status()})

    # Start the heartbeat. hb_state is shared between the ping task and the read loop.
    stop = asyncio.Event()
    hb_state: dict[str, float] = {"last_activity": time.monotonic()}
    hb_task = asyncio.create_task(_ext_heartbeat(ws, stop, hb_state))

    try:
        async for raw in ws:
            if isinstance(raw, (bytes, bytearray)):
                try:
                    raw = raw.decode("utf-8")
                except UnicodeDecodeError:
                    continue
            # ANY message from the extension updates the activity timestamp (README §4.2).
            hb_state["last_activity"] = time.monotonic()
            await RELAY.handle_ext_message(raw)
    except websockets.ConnectionClosed:
        pass
    except Exception as e:
        log.exception("ext handler error: %s", e)
    finally:
        stop.set()
        hb_task.cancel()
        try:
            await hb_task
        except (asyncio.CancelledError, Exception):
            pass
        # Only clear if this is still the current ext connection.
        RELAY.clear_ext(_send)
        if _EXT_CONN.get("ws") is ws:
            _EXT_CONN["ws"] = None
        await RELAY.broadcast_phone(
            {"type": "bridge_status", "data": RELAY.state.to_bridge_status()}
        )


# ======================================================================
# Entry point
# ======================================================================
async def run(host: str, port: int) -> None:
    # Single port: websockets serves both HTTP (static) and WS (/ws, /ext).
    # process_request blocks non-upgrade -> returns a Response; otherwise lets the WS handshake proceed.
    async def _router(ws: Any) -> None:
        req = getattr(ws, "request", None)
        path = req.path if req is not None else "/"
        path_only = urlparse(path).path
        if path_only == "/ws":
            await ws_phone_handler(ws)
        elif path_only == "/ext":
            await ws_ext_handler(ws)
        else:
            await ws.close(code=1008, reason="unknown path")

    ws_server = await ws_serve(
        _router,
        host,
        port,
        max_size=config.WS_MAX_SIZE,
        ping_interval=None,  # we manage the heartbeat ourselves (ext_ping)
        ping_timeout=None,
        process_request=handle_http_request,
    )

    ip = host if host != "0.0.0.0" else lan_ip()
    print_banner(SESSIONS.phone_token, SESSIONS.ext_token, ip, port)

    try:
        await asyncio.Future()  # run forever
    finally:
        ws_server.close()
        await ws_server.wait_closed()


def main() -> None:
    parser = argparse.ArgumentParser(description="Sonsery Flow — Mobile Remote server")
    parser.add_argument("--host", default=config.HOST)
    parser.add_argument("--port", type=int, default=config.PORT)
    args = parser.parse_args()
    try:
        asyncio.run(run(args.host, args.port))
    except KeyboardInterrupt:
        print("\nBye.")


if __name__ == "__main__":
    main()
