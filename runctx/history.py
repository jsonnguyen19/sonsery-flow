"""Payload history ring buffer: luu toi da N payload da chay + ket qua.

Pattern: in-memory list + file JSON persist, atomic write (tmp + os.replace),
thread-safe qua threading.Lock. Rotate FIFO khi vuot cap.

File: .state/payload_history.json (mang JSON, newest first).
Cap: configurable qua Settings (default 100, min 20, max 1000).
Cap duoc luu trong .state/watchctx.history-cap (int as text).

Row schema (luu file):
{
  "id": int (payload id),
  "ts": int (unix ms khi ghi),
  "tool": str,
  "payload": str (FULL payload, cap HISTORY_FULL_CHARS),
  "result": str (FULL output, cap HISTORY_FULL_CHARS),
  "status": "success"|"error",
  "duration_ms": int,
}

- list_rows() tra ve preview 300 chars (truong 'summary' + 'result_preview')
  de tranh response RPC > 100KB khi co nhieu row.
- get_row() tra ve full (payload + result) cho detail view.
"""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Any

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME

STATE_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME / ".state"
HISTORY_FILE = STATE_DIR / "payload_history.json"
HISTORY_CAP_FILE = STATE_DIR / "watchctx.history-cap"

DEFAULT_CAP = 100
MIN_CAP = 20
MAX_CAP = 1000

# Preview cat ngan trong list view (tranh response RPC > 100KB).
HISTORY_PREVIEW_CHARS = 300

# Cap toi da cho payload/result luu trong file (tranh file phinh vo han
# khi user chay payload lon). 20KB/field x 100 rows ~ 4MB worst case.
HISTORY_FULL_CHARS = 20_000

_lock = threading.Lock()
_cache: list[dict[str, Any]] | None = None


# ============ CAP CONFIG ============


def _read_cap() -> int:
    """Doc cap tu file. Fallback DEFAULT_CAP khi thieu/invalid."""
    try:
        raw = HISTORY_CAP_FILE.read_text(encoding="utf-8").strip()
        val = int(raw)
    except (OSError, ValueError):
        return DEFAULT_CAP
    return max(MIN_CAP, min(MAX_CAP, val))


def set_cap(value: int) -> int:
    """Set cap moi (clamp MIN..MAX). Persist file. Tra gia tri da clamp.

    Neu cap giam xuong duoi so row hien tai, trim ngay.
    """
    clamped = max(MIN_CAP, min(MAX_CAP, int(value)))
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    HISTORY_CAP_FILE.write_text(str(clamped), encoding="utf-8")
    with _lock:
        global _cache
        if _cache is not None and len(_cache) > clamped:
            _cache = _cache[:clamped]
            _write_locked(_cache)
    return clamped


def get_cap() -> int:
    return _read_cap()


# ============ IO ============


def _atomic_write(data: list[dict[str, Any]]) -> None:
    """Ghi file an toan: tmp + fsync + os.replace."""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = HISTORY_FILE.with_suffix(".json.tmp")
    payload = json.dumps(data, ensure_ascii=False, indent=None, separators=(",", ":"))
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, HISTORY_FILE)


def _write_locked(data: list[dict[str, Any]]) -> None:
    """Caller da giu _lock. Ghi file + cap nhat cache."""
    global _cache
    try:
        _atomic_write(data)
    except OSError:
        # Best-effort: history khong duoc phep lam watcher crash.
        pass
    _cache = data


def _load_locked() -> list[dict[str, Any]]:
    """Doc file lan dau (lazy). Caller da giu _lock."""
    global _cache
    if _cache is not None:
        return _cache
    try:
        raw = HISTORY_FILE.read_text(encoding="utf-8")
        parsed = json.loads(raw) if raw.strip() else []
        if not isinstance(parsed, list):
            parsed = []
    except (OSError, json.JSONDecodeError):
        parsed = []
    _cache = parsed
    return _cache


# ============ PUBLIC API ============


def append(
    *,
    payload_id: Any | None,
    tool: str,
    payload_preview: str,
    result_preview: str,
    status: str,
    duration_ms: int,
) -> None:
    """Them 1 row vao dau history (newest first). Rotate khi vuot cap.

    Luu FULL payload/result (cap HISTORY_FULL_CHARS moi field) vao file.
    Preview cho list view duoc cat rieng khi tra qua list_rows().

    Best-effort: moi loi IO deu bi nuot, khong raise ra ngoai.
    """
    ts = int(time.time() * 1000)
    row: dict[str, Any] = {
        "id": payload_id if isinstance(payload_id, int) else ts,
        "ts": ts,
        "tool": str(tool or "unknown")[:64],
        "payload": (payload_preview or "")[:HISTORY_FULL_CHARS],
        "result": (result_preview or "")[:HISTORY_FULL_CHARS],
        "status": "success" if status == "success" else "error",
        "duration_ms": max(0, int(duration_ms)),
    }

    cap = _read_cap()
    with _lock:
        rows = _load_locked()
        # Prepend newest (id co the trung neu caller gui 2 payload cung id — chap nhan duoc,
        # UI se hien ca 2 dong).
        new_rows = [row, *rows]
        if len(new_rows) > cap:
            new_rows = new_rows[:cap]
        _write_locked(new_rows)


def _to_preview_row(row: dict[str, Any]) -> dict[str, Any]:
    """Chuyen row full -> preview row (cho list view). Cat ngan 2 field lon."""
    return {
        "id": row.get("id"),
        "ts": row.get("ts"),
        "tool": row.get("tool"),
        "summary": (row.get("payload") or "")[:HISTORY_PREVIEW_CHARS],
        "status": row.get("status"),
        "result": (row.get("result") or "")[:HISTORY_PREVIEW_CHARS],
        "duration_ms": row.get("duration_ms", 0),
    }


def list_rows(limit: int = 50, offset: int = 0) -> dict[str, Any]:
    """Tra ve list row preview (summary + result cat ngan 300 chars).

    Khong tra full payload/result de tranh RPC response > 100KB.
    limit clamp 1..200. offset >= 0.
    """
    limit = max(1, min(int(limit), 200))
    offset = max(0, int(offset))
    with _lock:
        rows = list(_load_locked())
    total = len(rows)
    sliced = [_to_preview_row(r) for r in rows[offset : offset + limit]]
    return {
        "ok": True,
        "total": total,
        "offset": offset,
        "limit": limit,
        "cap": _read_cap(),
        "rows": sliced,
    }


def get_row(payload_id: int, ts: int | None = None) -> dict[str, Any] | None:
    """Tim 1 row theo (id, ts neu co). Tra FULL row (khong cat).

    Neu ts duoc cung cap, khop ca 2 truong (tranh nham khi trung id).
    """
    with _lock:
        rows = list(_load_locked())
    for row in rows:
        if row.get("id") != payload_id:
            continue
        if ts is not None and row.get("ts") != ts:
            continue
        # Tra ve row full (payload + result day du). Khong cat.
        return dict(row)
    return None


def clear() -> int:
    """Xoa toan bo history. Tra so row da xoa."""
    with _lock:
        rows = _load_locked()
        n = len(rows)
        _write_locked([])
    return n
