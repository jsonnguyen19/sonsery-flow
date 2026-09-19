"""Cấu hình hằng số cho Sonsery Flow Mobile server.

SYNC với README §3, §4, §6.
"""

from __future__ import annotations

import os

# ---- Network ----
HOST = os.environ.get("MOBILE_HOST", "0.0.0.0")
PORT = int(os.environ.get("MOBILE_PORT", "8899"))

# URL công khai (Cloudflare Tunnel, reverse proxy...). Nếu set, banner + QR
# sẽ dùng URL này thay vì http://<lan-ip>:<port>. Ví dụ:
#   MOBILE_PUBLIC_URL="https://abc-def.trycloudflare.com"
PUBLIC_URL = os.environ.get("MOBILE_PUBLIC_URL", "").rstrip("/")

# Origin được phép thêm (ngoài host hiện tại). Comma-separated.
# Dùng khi chạy sau tunnel/reverse proxy — browser gửi Origin là domain tunnel.
#   MOBILE_ALLOWED_ORIGINS="https://abc-def.trycloudflare.com"
ALLOWED_ORIGINS = {
    o.strip().rstrip("/").lower()
    for o in os.environ.get("MOBILE_ALLOWED_ORIGINS", "").split(",")
    if o.strip()
}

# ---- WS / HTTP limits ----
WS_MAX_SIZE = 1024 * 1024  # 1MB — README §4.2
PROMPT_MAX_CHARS = 10_000  # README §6.3

# ---- Snapshot ----
SNAPSHOT_MAX_MESSAGES = 50  # README §4.2

# ---- Heartbeat (ext channel) ----
EXT_PING_INTERVAL_S = 20  # README §4.2
EXT_PING_MISS_LIMIT = 2  # 40s total

# ---- Auth / rate limit (skeleton — README §6.2, §12 Phase 1) ----
AUTH_FAIL_WINDOW_S = 60
AUTH_FAIL_MAX = 5
AUTH_BLOCK_S = 60

# ---- WS close codes ----
WS_CLOSE_BAD_TOKEN = 4401
WS_CLOSE_BAD_ORIGIN = 4403
WS_CLOSE_TOO_LARGE = 4409  # websockets thực tế đóng bằng 1009; giữ 4409 để tương thích spec
WS_CLOSE_RATE_LIMITED = 4429

# ---- Static dir ----
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
