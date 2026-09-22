"""Sonsery Flow — Mobile Remote server.

Entrypoint: HTTP static + WebSocket relay (phone /ws, extension /ext).
Đọc README §3, §4, §5, §6, §10 để biết spec đầy đủ.

Chạy:
    python3 mobile/server.py

In ra console: URL phone (kèm token) + QR ASCII + ext-token.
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

# Cho phép chạy như script: python3 mobile/server.py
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
    """Cố gắng lấy IP LAN của máy (không cần internet thật)."""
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
    """QR ASCII gọn (nửa block) nếu lib `qrcode` có sẵn, ngược lại trả chuỗi rỗng.

    Dùng ký tự nửa khối (▀ ▄ █ space) để gộp 2 hàng QR thành 1 dòng text,
    nhờ vậy QR nhỏ bằng một nửa so với cách in 2 ký tự mỗi cell.

    Không bắt buộc cài — chỉ là tiện ích console.
    """
    try:
        import qrcode  # type: ignore
    except Exception:
        return ""
    qr = qrcode.QRCode(border=1)
    qr.add_data(url)
    qr.make(fit=True)
    matrix = qr.get_matrix()

    # Gộp 2 hàng thành 1 dòng: mỗi cặp (top, bottom) -> 1 ký tự.
    # top/bottom là ô đen? -> block tương ứng.
    #   █ : cả 2 đen
    #   ▀ : chỉ top đen
    #   ▄ : chỉ bottom đen
    #   ' ': cả 2 trắng
    chars = {(True, True): "█", (True, False): "▀", (False, True): "▄", (False, False): " "}
    rows = len(matrix)
    buf: list[str] = []
    for y in range(0, rows, 2):
        top = matrix[y]
        bottom = matrix[y + 1] if y + 1 < rows else [False] * len(top)
        buf.append("".join(chars[(bool(t), bool(b))] for t, b in zip(top, bottom)))
    return "\n".join(buf)


def print_banner(phone_token: str, ext_token: str, ip: str, port: int) -> None:
    # Nếu có PUBLIC_URL (tunnel), ưu tiên URL đó cho banner + QR.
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
        "            (copy vào chrome.storage.local key 'mobile_ext_token')",
        "  Waiting for extension...",
        "=" * 60,
    ]
    print("\n".join(lines))
    qr = qr_ascii(url)
    if qr:
        print(qr)
    else:
        print("  (Muốn hiện QR: python3 -m pip install qrcode)")
    print()


def guess_content_type(path: str) -> str:
    ctype, _ = mimetypes.guess_type(path)
    return ctype or "application/octet-stream"


# ======================================================================
# HTTP response builder (static + health) — dùng trong process_request
# của WebSocket server để phục vụ HTTP trên CÙNG port.
# ======================================================================
def _read_static(rel_path: str) -> bytes | None:
    """Đọc file trong STATIC_DIR; chặn path traversal."""
    base = os.path.realpath(config.STATIC_DIR)
    # Normalize + chặn ../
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
    """Kiểm tra Origin cho kênh phone theo README §6.2.

    Chấp nhận:
    - Origin khớp host hiện tại (http://<lan-ip>:8899)
    - Origin là http://127.0.0.1:8899 hoặc http://localhost:8899 (test desktop)
    - Origin khớp config.PUBLIC_URL (khi chạy sau tunnel/reverse proxy)
    - Origin nằm trong config.ALLOWED_ORIGINS (env MOBILE_ALLOWED_ORIGINS)

    Thiếu Origin -> từ chối + log warning (browser WS luôn gửi Origin; nếu
    thấy log này thường xuyên, xem lại client — README §6.2).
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
    # So khớp cả origin đầy đủ (scheme://netloc) với PUBLIC_URL và ALLOWED_ORIGINS.
    origin_norm = f"{parsed.scheme}://{parsed.netloc}".lower()
    if config.PUBLIC_URL and origin_norm == config.PUBLIC_URL.lower():
        return True
    return origin_norm in config.ALLOWED_ORIGINS


def parse_qs_token(path_query: str) -> dict[str, str]:
    qs = parse_qs(path_query, keep_blank_values=True)
    return {k: v[0] for k, v in qs.items() if v}


def _http_response(status: HTTPStatus, body: bytes, ctype: str, cache: str = "no-store") -> Any:
    """Tạo Response của websockets cho request HTTP thường."""
    from websockets.datastructures import Headers
    from websockets.http11 import Response

    headers = Headers()
    headers["Content-Type"] = ctype
    headers["Content-Length"] = str(len(body))
    headers["Cache-Control"] = cache
    headers["Connection"] = "close"
    return Response(int(status), status.phrase, headers, body)


def _html_error_page(title: str, message: str, status: HTTPStatus) -> Any:
    """Trang HTML đơn giản cho lỗi ở index.html (UX tốt hơn text/plain).

    Tự chứa — không load asset ngoài, không token, an toàn khi user bị
    rate-limit hoặc sai token.
    """
    safe_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    safe_msg = message.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    html = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8">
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
    """Hash ngắn của file static để cache-busting (?v=...)."""
    import hashlib

    data = _read_static(rel)
    if data is None:
        return "0"
    return hashlib.md5(data).hexdigest()[:8]


def _inject_asset_versions(html: bytes) -> bytes:
    """Chèn ?v=<hash> vào <link href> và <script src> trong index.html.

    Mục đích: mỗi khi file CSS/JS đổi, browser tự fetch bản mới thay vì dùng
    cache cũ (đại ca không cần hard-refresh).
    """
    text = html.decode("utf-8", errors="replace")
    for asset in ("style.css", "app.js", "utils.js", "tokens.css"):
        v = _file_version(asset)
        # Chỉ thay lần xuất hiện đầu tiên (không đụng nếu file đã có ?v=).
        text = text.replace(f'"{asset}"', f'"{asset}?v={v}"', 1)
    return text.encode("utf-8")


def handle_http_request(connection: Any, request: Any) -> Any:
    """Xử lý HTTP request không phải WS upgrade (dùng trong process_request).

    Trả về Response nếu xử lý; None nếu để websockets tiếp tục handshake WS.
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
        # Chỉ trang chính cần token. Asset tĩnh (css/js) do trình duyệt tự tải
        # nên không mang ?token=..., và GET điều hướng/same-origin cũng không gửi
        # header Origin -> không thể bắt token/Origin cho asset. Origin check
        # chỉ áp dụng cho kênh WS (README §6.2).
        if SESSIONS.auth_fail.is_blocked(ip):
            return _html_error_page(
                "Tạm khoá",
                f"Bạn đã thử sai token quá nhiều lần. Vui lòng đợi {config.AUTH_BLOCK_S}s rồi thử lại.",
                HTTPStatus.TOO_MANY_REQUESTS,
            )
        token = query.get("token")
        if not SESSIONS.check_phone_token(token, ip):
            return _html_error_page(
                "Sai token",
                "Token không hợp lệ hoặc thiếu. Kiểm tra lại URL (phải có ?token=...).",
                HTTPStatus.UNAUTHORIZED,
            )
    body = _read_static(rel)
    if body is None:
        return _http_response(HTTPStatus.NOT_FOUND, b"Not Found", "text/plain")

    if is_index:
        # Cache-busting: chèn ?v=<hash> vào link/script để browser tự fetch
        # bản mới mỗi khi file đổi. HTML không cache.
        body = _inject_asset_versions(body)
        return _http_response(HTTPStatus.OK, body, "text/html; charset=utf-8", cache="no-store")

    # Asset tĩnh: nếu request có ?v=... -> immutable (cache dài); ngược lại
    # no-store để tránh cache cũ khi dev trực tiếp.
    asset_cache = "public, max-age=31536000, immutable" if "v" in query else "no-store"
    return _http_response(HTTPStatus.OK, body, guess_content_type(rel), cache=asset_cache)


# ======================================================================
# WebSocket handlers
# ======================================================================
RELAY = Relay()
SESSIONS = SessionManager()
# Giữ ws của kết nối ext hiện tại để đóng bản cũ khi ext reconnect.
_EXT_CONN: dict[str, Any] = {"ws": None}
# /ext chỉ nhận từ máy local (extension chạy cùng laptop) — README §6.2.
_LOOPBACK_IPS = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


async def ws_phone_handler(ws: Any) -> None:
    """Kênh /ws cho phone."""
    peer = ws.remote_address
    ip = peer[0] if peer else "?"
    # `ws.request` chỉ có trong websockets >= 12 (ServerConnection).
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
    host_header = headers.get("Host") if hasattr(headers, "get") else ""
    if not _check_origin(origin, host_header, SESSIONS.phone_token):
        await ws.close(code=config.WS_CLOSE_BAD_ORIGIN, reason="bad origin")
        return

    conn_id = uuid.uuid4().hex[:8]

    async def _send(msg: dict[str, Any]) -> None:
        await ws.send(json.dumps(msg))

    conn = PhoneConn(id=conn_id, send=_send)
    RELAY.add_phone(conn)

    try:
        # Replay trạng thái + snapshot hiện có cho phone mới.
        await RELAY.replay_to(conn)
        # Nhờ extension refresh snapshot mới nhất (best-effort).
        await RELAY.send_ext({"type": "ext_request_snapshot"})

        async for raw in ws:
            # Message size do websockets.serve(max_size=...) enforce.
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
    """Ping ext mỗi EXT_PING_INTERVAL_S; nếu không có message nào từ ext trong
    EXT_PING_INTERVAL_S * EXT_PING_MISS_LIMIT giây -> đóng WS.

    `hb_state["last_activity"]` là mốc monotonic thời điểm nhận message cuối
    từ ext (mọi message, không riêng pong). ws_ext_handler cập nhật giá trị
    này mỗi khi đọc được frame từ ext.
    """
    while not stop.is_set():
        # Chờ interval hoặc bị stop -> thoát.
        try:
            await asyncio.wait_for(stop.wait(), timeout=config.EXT_PING_INTERVAL_S)
            return
        except asyncio.TimeoutError:
            pass

        # Gửi ping.
        try:
            await ws.send(json.dumps({"type": "ext_ping"}))
        except Exception:
            return

        # Kiểm tra mốc hoạt động gần nhất.
        idle = time.monotonic() - hb_state.get("last_activity", 0.0)
        if idle > config.EXT_PING_INTERVAL_S * config.EXT_PING_MISS_LIMIT:
            log.warning("ext heartbeat: no activity for %.1fs, closing", idle)
            try:
                await ws.close(code=1001, reason="heartbeat timeout")
            except Exception:
                pass
            return


async def ws_ext_handler(ws: Any) -> None:
    """Kênh /ext cho extension."""
    req = getattr(ws, "request", None)
    path = req.path if req is not None else "/ext"
    parsed = urlparse(path)
    query = parse_qs_token(parsed.query)
    token = query.get("token")

    # /ext chỉ dành cho extension trên chính laptop này. Server bind 0.0.0.0 nên
    # nếu không chặn, máy khác trong LAN có thể dò ext-token.
    peer = ws.remote_address
    ext_ip = peer[0] if peer else "?"
    if ext_ip not in _LOOPBACK_IPS:
        log.warning("ext channel rejected from non-loopback ip=%s", ext_ip)
        await ws.close(code=config.WS_CLOSE_BAD_ORIGIN, reason="ext must be loopback")
        return

    # KHÔNG check Origin cho /ext (README §6.2) — dùng ext-token riêng.
    if not SESSIONS.check_ext_token(token):
        await ws.close(code=config.WS_CLOSE_BAD_TOKEN, reason="bad ext token")
        return

    # Nếu đã có ext đang kết nối -> thay thế (SW restart / extension reload).
    # Tránh flicker: KHÔNG broadcast bridge_status(false) trung gian.
    # set_ext TRƯỚC rồi mới đóng ws cũ: finally của handler cũ gọi
    # clear_ext(send_cũ) sẽ no-op vì ext_send đã là kết nối mới.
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

    # Chào ext + báo phone (chỉ 1 lần, trạng thái đã connected=True).
    try:
        await ws.send(json.dumps({"type": "ext_hello"}))
    except Exception:
        pass
    await RELAY.broadcast_phone({"type": "bridge_status", "data": RELAY.state.to_bridge_status()})

    # Bắt đầu heartbeat. hb_state chia sẻ giữa task ping và vòng lặp đọc.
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
            # BẤT KỲ message nào từ ext đều cập nhật mốc hoạt động (README §4.2).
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
        # Chỉ clear nếu đây vẫn là kết nối ext hiện tại.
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
    # 1 port duy nhất: websockets serve cả HTTP (static) lẫn WS (/ws, /ext).
    # process_request chặn non-upgrade -> trả Response; ngược lại để WS handshake.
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
        ping_interval=None,  # tự quản heartbeat (ext_ping)
        ping_timeout=None,
        process_request=handle_http_request,
    )

    ip = host if host != "0.0.0.0" else lan_ip()
    print_banner(SESSIONS.phone_token, SESSIONS.ext_token, ip, port)

    try:
        await asyncio.Future()  # chạy mãi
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
