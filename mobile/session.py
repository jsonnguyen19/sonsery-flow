"""Phone session + token auth management.

Two token types are kept separate (README §6.2):
- phone-token: used for HTTP (phone opens the web) and WS /ws.
- ext-token:   used for WS /ext (the Chrome extension service worker).

Both tokens are randomly generated 32 hex chars (128 bit) at server start, NOT persisted.
"""

from __future__ import annotations

import logging
import secrets
import time
from dataclasses import dataclass, field

from . import config

log = logging.getLogger("mobile.session")


def generate_token() -> str:
    """Generate a 32 hex (128 bit) token."""
    return secrets.token_hex(16)


@dataclass
class AuthFailTracker:
    """Per-IP auth-failure rate-limit skeleton (README §6.2).

    Phase 1 only tracks failures within the window; Phase 7 will use this to block.
    """

    _fails: dict[str, list[float]] = field(default_factory=dict)
    _blocked_until: dict[str, float] = field(default_factory=dict)

    def is_blocked(self, ip: str) -> bool:
        until = self._blocked_until.get(ip, 0.0)
        if until and time.monotonic() < until:
            return True
        if until:
            self._blocked_until.pop(ip, None)
        return False

    def record_fail(self, ip: str) -> None:
        now = time.monotonic()
        bucket = self._fails.setdefault(ip, [])
        bucket.append(now)
        cutoff = now - config.AUTH_FAIL_WINDOW_S
        self._fails[ip] = [t for t in bucket if t >= cutoff]
        if len(self._fails[ip]) >= config.AUTH_FAIL_MAX:
            self._blocked_until[ip] = now + config.AUTH_BLOCK_S
            self._fails[ip] = []
            log.warning(
                "auth: blocking ip=%s for %ds (too many bad tokens)", ip, config.AUTH_BLOCK_S
            )

    def record_success(self, ip: str) -> None:
        self._fails.pop(ip, None)


class SessionManager:
    """Holds tokens + the trackers needed for auth."""

    def __init__(self) -> None:
        self.phone_token: str = generate_token()
        self.ext_token: str = generate_token()
        self.auth_fail = AuthFailTracker()

    # ---- phone ----
    def check_phone_token(self, token: str | None, ip: str = "?") -> bool:
        if not token:
            return False
        if self.auth_fail.is_blocked(ip):
            return False
        ok = secrets.compare_digest(token, self.phone_token)
        if ok:
            self.auth_fail.record_success(ip)
        else:
            self.auth_fail.record_fail(ip)
        return ok

    # ---- extension ----
    def check_ext_token(self, token: str | None) -> bool:
        if not token:
            return False
        return secrets.compare_digest(token, self.ext_token)
