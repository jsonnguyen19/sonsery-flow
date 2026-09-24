"""Payload Analytics — ring buffer metadata cho Tab Stats mở rộng.

Pattern mirror history.py: in-memory list + file JSON persist, atomic write
(tmp + os.replace), thread-safe qua threading.Lock. Rotate FIFO khi vượt cap.

File: .state/analytics.json (object {version, records}).
Cap: 5000 record cứng (không cấu hình — Phase 2 mới thêm setting).

Record schema:
{
  "ts": int (unix ms),
  "payload_id": int|None,
  "tool": str,
  "success": bool,
  "duration_ms": int,
  "tokens_in": int,
  "tokens_out": int,
  "ai_role": str (chatgpt|claude|...|unknown),
  "error_type": str|None
}

KHÔNG lưu content command / output / file path — chỉ metadata.
File corrupt -> tự reset về empty, không crash watcher.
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
ANALYTICS_FILE = STATE_DIR / "analytics.json"

VERSION = 1
CAP = 5000  # ring buffer cap cứng

# TTL cho last_origin (giây). Origin cũ hơn -> unknown.
ORIGIN_TTL_SECONDS = 5

# Uoc luong token: ~4 ky tu / token (dong bo voi estimateTokens extension).
CHARS_PER_TOKEN = 4

KNOWN_AI_ROLES = {
    "chatgpt",
    "claude",
    "deepseek",
    "qwen",
    "gemini",
    "kimi",
    "zai",
    "duck",
    "arena",
    "aistudio",
    "huggingface",
    "ptero",
}

KNOWN_ERROR_TYPES = {
    "replace_no_match",
    "replace_multiple_match",
    "file_not_found",
    "timeout",
    "permission",
}

_lock = threading.Lock()
_cache: list[dict[str, Any]] | None = None

# last_origin: {role, ts} — set bởi POST /origin, đọc bởi watcher khi publish.
_origin_lock = threading.Lock()
_last_origin: dict[str, Any] = {"role": None, "ts": 0}


# ============ IO ============


def _atomic_write(records: list[dict[str, Any]]) -> None:
    """Ghi file an toàn: tmp + fsync + os.replace."""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = ANALYTICS_FILE.with_suffix(".json.tmp")
    payload = json.dumps(
        {"version": VERSION, "records": records},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, ANALYTICS_FILE)


def _write_locked(records: list[dict[str, Any]]) -> None:
    global _cache
    try:
        _atomic_write(records)
    except OSError:
        # Best-effort: analytics không được phép làm watcher crash.
        pass
    _cache = records


def _load_locked() -> list[dict[str, Any]]:
    """Đọc file lần đầu (lazy). Caller đã giữ _lock.

    File corrupt -> reset về [] (không crash).
    """
    global _cache
    if _cache is not None:
        return _cache
    try:
        raw = ANALYTICS_FILE.read_text(encoding="utf-8")
        parsed = json.loads(raw) if raw.strip() else {}
        if isinstance(parsed, dict):
            records = parsed.get("records")
        elif isinstance(parsed, list):
            # Legacy: file chỉ là array.
            records = parsed
        else:
            records = None
        if not isinstance(records, list):
            records = []
    except (OSError, json.JSONDecodeError):
        # File corrupt -> reset ve empty VA ghi de ngay (dung tinh than
        # "tu reset" cua doc §11), khong de file rac nam lai. Best-effort.
        records = []
        try:
            _atomic_write([])
        except OSError:
            pass
    _cache = records
    return _cache


# ============ ERROR CLASSIFY ============


def classify_error(result_text: str, success: bool) -> str | None:
    """Suy ra error_type từ result text. Best-effort, không đoán bừa.

    Nhận chuỗi text (đã serialize) vì watcher chỉ có output string + cờ success.
    """
    if success:
        return None
    if not result_text:
        return "unknown"
    # Chi xet dong dau (scope hep, tranh false-positive khi output chua
    # keyword trong noi dung file duoc doc — vd read README co chu "no match").
    first_line = result_text.strip().split("\n", 1)[0].lower()
    if "search matched 0 times" in first_line or "not found in file" in first_line:
        return "replace_no_match"
    if "search matched" in first_line and "times" in first_line:
        return "replace_multiple_match"
    if "file not found" in first_line or "no such file" in first_line or "enoent" in first_line:
        return "file_not_found"
    if "timed out" in first_line or "timeout" in first_line:
        return "timeout"
    if "permission denied" in first_line or "eacces" in first_line or "eperm" in first_line:
        return "permission"
    return "unknown"


# ============ PUBLIC API ============


def append(
    *,
    payload_id: Any,
    tool: str,
    success: bool,
    duration_ms: int,
    tokens_in: int,
    tokens_out: int,
    ai_role: str | None,
    error_type: str | None,
) -> None:
    """Thêm 1 record. Rotate FIFO khi vượt CAP.

    Best-effort: mọi lỗi IO đều bị nuốt, không raise ra ngoài.
    """
    role = str(ai_role or "").strip().lower()
    if role not in KNOWN_AI_ROLES:
        role = "unknown"
    # error_type: None giu nguyen (success), ngoai KNOWN thi ep ve "unknown"
    # (khong nhan string la tu caller — tranh ghi rac vao file).
    if error_type is None:
        err: str | None = None
    elif error_type in KNOWN_ERROR_TYPES:
        err = error_type
    else:
        err = "unknown"
    record: dict[str, Any] = {
        "ts": int(time.time() * 1000),
        "payload_id": payload_id if isinstance(payload_id, int) else None,
        "tool": str(tool or "unknown")[:32],
        "success": bool(success),
        "duration_ms": max(0, int(duration_ms)),
        "tokens_in": max(0, int(tokens_in or 0)),
        "tokens_out": max(0, int(tokens_out or 0)),
        "ai_role": role,
        "error_type": err,
    }

    with _lock:
        records = _load_locked()
        new_records = [*records, record]
        if len(new_records) > CAP:
            new_records = new_records[-CAP:]
        _write_locked(new_records)


def set_origin(role: str | None) -> dict[str, Any]:
    """Lưu origin gần nhất (role + ts). Trả về state đã set.

    role=None hoặc không nhận diện -> "unknown".
    """
    normalized = str(role or "").strip().lower()
    if normalized not in KNOWN_AI_ROLES:
        normalized = "unknown"
    state = {"role": normalized, "ts": int(time.time() * 1000)}
    with _origin_lock:
        global _last_origin
        _last_origin = state
    return state


def get_origin(max_age_ms: int = ORIGIN_TTL_SECONDS * 1000) -> str:
    """Trả role nếu origin còn trong TTL, ngược lại "unknown"."""
    with _origin_lock:
        role = _last_origin.get("role")
        ts = int(_last_origin.get("ts") or 0)
    if not role or role == "unknown":
        return "unknown"
    if ts <= 0:
        return "unknown"
    age_ms = int(time.time() * 1000) - ts
    if age_ms > max_age_ms:
        return "unknown"
    return role


def list_records(limit: int = 5000) -> list[dict[str, Any]]:
    """Trả copy list records (mới nhất ở cuối — append order)."""
    limit = max(1, min(int(limit), CAP))
    with _lock:
        records = list(_load_locked())
    return records[-limit:]


def aggregate() -> dict[str, Any]:
    """Tổng hợp cho UI: by_tool, by_ai, failures, timeline 24h."""
    with _lock:
        records = list(_load_locked())

    total = len(records)
    success_count = sum(1 for r in records if r.get("success"))
    success_rate = round(success_count / total * 100) if total else 0

    # --- by tool ---
    tools: dict[str, dict[str, Any]] = {}
    for r in records:
        t = str(r.get("tool") or "unknown")
        bucket = tools.setdefault(t, {"count": 0, "success": 0, "duration_ms": 0})
        bucket["count"] += 1
        if r.get("success"):
            bucket["success"] += 1
        bucket["duration_ms"] += int(r.get("duration_ms") or 0)
    by_tool = [
        {
            "tool": t,
            "count": v["count"],
            "success": v["success"],
            "avg_ms": round(v["duration_ms"] / v["count"]) if v["count"] else 0,
        }
        for t, v in tools.items()
    ]
    by_tool.sort(key=lambda x: x["count"], reverse=True)

    # --- by ai ---
    ais: dict[str, dict[str, Any]] = {}
    for r in records:
        a = str(r.get("ai_role") or "unknown")
        bucket = ais.setdefault(a, {"count": 0, "success": 0, "duration_ms": 0})
        bucket["count"] += 1
        if r.get("success"):
            bucket["success"] += 1
        bucket["duration_ms"] += int(r.get("duration_ms") or 0)
    by_ai = [
        {
            "role": a,
            "count": v["count"],
            "success": v["success"],
            "success_rate": round(v["success"] / v["count"] * 100) if v["count"] else 0,
            "avg_ms": round(v["duration_ms"] / v["count"]) if v["count"] else 0,
        }
        for a, v in ais.items()
    ]
    by_ai.sort(key=lambda x: x["count"], reverse=True)

    # --- failures ---
    failures: dict[str, int] = {}
    for r in records:
        if r.get("success"):
            continue
        et = str(r.get("error_type") or "unknown")
        failures[et] = failures.get(et, 0) + 1
    failure_breakdown = [
        {"error_type": k, "count": v}
        for k, v in sorted(failures.items(), key=lambda kv: kv[1], reverse=True)
    ]

    # --- timeline 24h (mỗi cột = 1 giờ, có failed đỏ) ---
    now_ms = int(time.time() * 1000)
    hour_ms = 3600 * 1000
    buckets: list[dict[str, int]] = [{"count": 0, "failed": 0} for _ in range(24)]
    for r in records:
        ts = int(r.get("ts") or 0)
        delta = now_ms - ts
        if delta < 0 or delta >= 24 * hour_ms:
            continue
        idx = 23 - (delta // hour_ms)  # 0 = 24h trước, 23 = giờ hiện tại
        if 0 <= idx < 24:
            buckets[idx]["count"] += 1
            if not r.get("success"):
                buckets[idx]["failed"] += 1

    return {
        "ok": True,
        "total": total,
        "success_count": success_count,
        "success_rate": success_rate,
        "by_tool": by_tool,
        "by_ai": by_ai,
        "failure_breakdown": failure_breakdown,
        "timeline": buckets,
    }


def export_csv() -> str:
    """Export CSV. Header cố định, escape dấu phẩy/quote/newline trong field."""
    header = "ts,payload_id,tool,success,duration_ms,tokens_in,tokens_out,ai_role,error_type"

    def _esc(v: Any) -> str:
        if v is None:
            return ""
        s = str(v)
        if any(c in s for c in (",", '"', "\n", "\r")):
            s = '"' + s.replace('"', '""') + '"'
        return s

    with _lock:
        records = list(_load_locked())
    lines = [header]
    for r in records:
        lines.append(
            ",".join(
                _esc(r.get(k))
                for k in (
                    "ts",
                    "payload_id",
                    "tool",
                    "success",
                    "duration_ms",
                    "tokens_in",
                    "tokens_out",
                    "ai_role",
                    "error_type",
                )
            )
        )
    return "\n".join(lines) + "\n"


def export_json() -> str:
    """Export pretty JSON nguyên file analytics."""
    with _lock:
        records = list(_load_locked())
    return json.dumps({"version": VERSION, "records": records}, ensure_ascii=False, indent=2)


def reset() -> int:
    """Xoá toàn bộ analytics. Trả số record đã xoá."""
    with _lock:
        records = _load_locked()
        n = len(records)
        _write_locked([])
    return n
