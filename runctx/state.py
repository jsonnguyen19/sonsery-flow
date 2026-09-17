"""In-memory latest result + terminal log ring buffer (thread-safe).

Giu module-level mutable globals de dong bo voi hanh vi cu cua watchctx.
"""

from __future__ import annotations

import re
import threading

from .utils.hash import sha

latest_result = ""
latest_result_hash = ""
latest_result_lock = threading.Lock()


# ============ TERMINAL LOG RING BUFFER ============

_log_buffer: list[str] = []
_log_lock = threading.Lock()
_log_seq: int = 0

_LOG_CAP_LINES = 2000
_LOG_CAP_CHARS = 500_000
_MAX_LINE_CHARS = 500  # do dai TOI DA cua dong SAU khi cat (bao gom ca dau '…')

_ANSI_RE = re.compile(
    r"\x1b\[[0-9;?]*[A-Za-z]"  # CSI (SGR, cursor, ?25l/h...)
    r"|\x1b\][^\x07]*\x07"  # OSC (set title, ...)
    r"|\x1b[()][A-Z0-9]"  # charset select
)


def strip_ansi(s: str) -> str:
    return _ANSI_RE.sub("", s)


def _trim_locked() -> None:
    """Cat bot dong cu nhat khi vuot cap so dong hoac tong ky tu."""
    while len(_log_buffer) > _LOG_CAP_LINES:
        _log_buffer.pop(0)
        # khong tang first_seq o day - suy ra tu _log_seq - len(_log_buffer) + 1
    total = sum(len(line) + 1 for line in _log_buffer)
    while total > _LOG_CAP_CHARS and _log_buffer:
        removed = _log_buffer.pop(0)
        total -= len(removed) + 1


def append_log(line: str) -> None:
    """Append 1 dong da strip ANSI vao ring buffer.

    - Cat dong dai hon _MAX_LINE_CHARS + them dau '…'.
    - Skip dong rong sau khi strip.
    - Cap ca so dong va tong ky tu.
    """
    global _log_seq
    clean = strip_ansi(str(line)).rstrip("\n").rstrip("\r")
    if not clean.strip():
        return
    if len(clean) > _MAX_LINE_CHARS:
        # Giu tong do dai <= _MAX_LINE_CHARS (ke ca dau '…' o cuoi).
        clean = clean[: _MAX_LINE_CHARS - 1] + "…"
    with _log_lock:
        _log_seq += 1
        _log_buffer.append(clean)
        _trim_locked()


def get_log_since(since: int, limit: int = 200) -> dict:
    """Tra log tu seq > since.

    Return { lines, next, first_seq, dropped }.
    """
    # Clamp server-side: limit <= 100 de response toi da ~50KB, chac chan duoi
    # MAX_RPC_RESPONSE_CHARS = 100_000 (xem docs/ui-terminal-logs.md §1.2.5).
    limit = max(1, min(int(limit), 100))
    since = int(since) if since else 0
    with _log_lock:
        if _log_buffer:
            first_seq = _log_seq - len(_log_buffer) + 1
        else:
            first_seq = _log_seq + 1
        dropped = since < (first_seq - 1) and since < _log_seq
        # Xac dinh vi tri bat dau trong buffer (0-based)
        start_idx = max(0, since - first_seq + 1)
        lines = list(_log_buffer[start_idx : start_idx + limit])
        # next = seq cua dong cuoi cung tra ve (hoac since neu khong co dong nao)
        if lines:
            next_seq = first_seq + start_idx + len(lines) - 1
        else:
            next_seq = _log_seq if since >= _log_seq else since
        return {
            "ok": True,
            "lines": lines,
            "next": next_seq,
            "first_seq": first_seq,
            "dropped": bool(dropped),
        }


def set_latest_result(text: str) -> None:
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = text
        latest_result_hash = sha(text)


def get_latest_result_payload() -> dict:
    with latest_result_lock:
        return {
            "ok": True,
            "hash": latest_result_hash,
            "result": latest_result,
        }


def consume_latest_result() -> None:
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = ""
        latest_result_hash = ""
