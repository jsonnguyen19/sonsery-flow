"""Configuration for the Ask API relay server.

Standalone module — does NOT import runctx or mobile. Network/limits are
env-driven (plus an optional ask-api/.env file) so it can be run next to
watchctx without touching its state.

API token: there is exactly ONE source — ask-api/.state/api-token. It is
auto-generated on first run and persisted (0600). ASK_API_TOKEN in the
environment or .env is intentionally IGNORED for the API token, so there is
no ambiguity about which token the server is actually checking.
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

_MODULE_DIR = Path(__file__).resolve().parent

# ---- State dir (defined early so the token loader can use it) ---------------
STATE_DIR = Path(os.environ.get("ASK_API_STATE_DIR", _MODULE_DIR / ".state"))
API_TOKEN_FILE = STATE_DIR / "api-token"
EXT_TOKEN_FILE = STATE_DIR / "ext-token"


def _load_dotenv(path: Path) -> dict[str, str]:
    """Minimal .env parser: KEY=VALUE per line, '#' comments, optional quotes.

    Does not override existing os.environ values.
    """
    out: dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return out
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            out[key] = value
    return out


def _get(key: str, default: str = "") -> str:
    """os.environ first, then ask-api/.env, then default."""
    if key in os.environ:
        return os.environ[key]
    env_file = _MODULE_DIR / ".env"
    if env_file.is_file():
        dotenv = _load_dotenv(env_file)
        if key in dotenv:
            return dotenv[key]
    return default


def _resolve_api_token() -> tuple[str, str]:
    """Single source: .state/api-token.

    Returns (token, source): "file" when an existing token was read, or
    "generated" when a new one was created (and persisted when possible).
    """
    try:
        if API_TOKEN_FILE.is_file():
            token = API_TOKEN_FILE.read_text(encoding="utf-8").strip()
            if token:
                return token, "file"
    except OSError:
        pass
    token = secrets.token_urlsafe(32)
    try:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        API_TOKEN_FILE.write_text(token, encoding="utf-8")
        try:
            API_TOKEN_FILE.chmod(0o600)
        except OSError:
            pass
    except OSError:
        pass
    return token, "generated"


# ---- Network ----------------------------------------------------------------
# Loopback by default. Public exposure is done with a tunnel (cloudflared),
# never by binding 0.0.0.0 directly.
HOST = _get("ASK_API_HOST", "127.0.0.1")
HTTP_PORT = int(_get("ASK_API_HTTP_PORT", "8790"))
WS_PORT = int(_get("ASK_API_WS_PORT", "8791"))

# Public URL (tunnel). Only used for the startup banner.
PUBLIC_URL = _get("ASK_API_PUBLIC_URL", "").rstrip("/")

# ---- Auth -------------------------------------------------------------------
# Bearer token required on every /ask request. Single source of truth:
# ask-api/.state/api-token (auto-generated on first run). Env/.env are ignored.
TOKEN, TOKEN_SOURCE = _resolve_api_token()


# Extension token: the WS /ext channel authenticates with this (query string).
# Source order: ASK_API_EXT_TOKEN env/.env > existing .state/ext-token file >
# random (generated + persisted on first run). Reading the file back is what
# keeps the token stable across restarts, so the extension never has to be
# re-pasted after a server restart.
def _resolve_ext_token() -> str:
    env = _get("ASK_API_EXT_TOKEN", "").strip()
    if env:
        return env
    try:
        if EXT_TOKEN_FILE.is_file():
            token = EXT_TOKEN_FILE.read_text(encoding="utf-8").strip()
            if token:
                return token
    except OSError:
        pass
    token = secrets.token_urlsafe(24)
    try:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        EXT_TOKEN_FILE.write_text(token, encoding="utf-8")
        try:
            EXT_TOKEN_FILE.chmod(0o600)
        except OSError:
            pass
    except OSError:
        pass
    return token


EXT_TOKEN = _resolve_ext_token()

# ---- Limits -----------------------------------------------------------------
WS_MAX_SIZE = 1024 * 1024  # 1 MB per WS frame
PROMPT_MAX_CHARS = 10_000  # prompt + context cap
REQUEST_TIMEOUT_S = 120  # how long /ask waits for the extension reply
CONTEXT_MAX_CHARS = 50_000
EXT_PING_INTERVAL_S = 20  # relay -> ext keepalive; keep < ext PING_WATCHDOG_MS (45s)

# ---- WS close codes (mirror mobile/config.py conventions) -------------------
WS_CLOSE_BAD_TOKEN = 4401
WS_CLOSE_BAD_ORIGIN = 4403  # ext connection did not come from loopback
