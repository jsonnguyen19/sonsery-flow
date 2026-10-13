"""Payload Analytics — ring buffer metadata for the extended Stats tab.

Mirrors history.py: in-memory list + JSON file persist, atomic write
(tmp + os.replace), thread-safe via threading.Lock. Rotates FIFO when over cap.

File: .state/analytics.json (object {version, records}).
Cap: 5000 records hard-coded (not configurable — Phase 2 will add a setting).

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

Does NOT store command content / output / file path — metadata only.
Corrupt file -> self-reset to empty, does not crash the watcher.
"""

from __future__ import annotations

import json
import os
import threading
import time
from typing import Any

from .constants import (
    ANALYTICS_CAP as CAP,
)
from .constants import (
    ANALYTICS_FILE,
    KNOWN_AI_ROLES,
    KNOWN_ERROR_TYPES,
    ORIGIN_TTL_SECONDS,
    STATE_DIR,
)
from .constants import (
    ANALYTICS_VERSION as VERSION,
)

_lock = threading.Lock()
_cache: list[dict[str, Any]] | None = None

# last_origin: {role, ts} — set by POST /origin, read by the watcher when publishing.
_origin_lock = threading.Lock()
_last_origin: dict[str, Any] = {"role": None, "ts": 0}


# ============ IO ============


def _atomic_write(records: list[dict[str, Any]]) -> None:
    """Write the file safely: tmp + fsync + os.replace."""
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
        # Best-effort: analytics must never crash the watcher.
        pass
    _cache = records


def _load_locked() -> list[dict[str, Any]]:
    """Read the file the first time (lazy). Caller already holds _lock.

    Corrupt file -> reset to [] (no crash).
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
            # Legacy: the file is just an array.
            records = parsed
        else:
            records = None
        if not isinstance(records, list):
            records = []
    except (OSError, json.JSONDecodeError):
        # Corrupt file -> reset to empty AND overwrite right away, leaving no
        # junk file behind. Best-effort.
        records = []
        try:
            _atomic_write([])
        except OSError:
            pass
    _cache = records
    return _cache


# ============ ERROR CLASSIFY ============


def classify_error(result_text: str, success: bool) -> str | None:
    """Infer error_type from the result text. Best-effort, no wild guessing.

    Takes a text string (already serialized) because the watcher only has the
    output string + success flag.
    """
    if success:
        return None
    if not result_text:
        return "unknown"
    # Only check the first line (narrow scope, avoids false positives when the
    # output contains the keyword in a read file's content — e.g. reading a README
    # that contains the phrase "no match").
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
    """Add one record. FIFO rotate when over CAP.

    Best-effort: any IO error is swallowed, never raised outward.
    """
    role = str(ai_role or "").strip().lower()
    if role not in KNOWN_AI_ROLES:
        role = "unknown"
    # error_type: None kept as-is (success); unknown values coerced to
    # "unknown" (do not accept free strings from the caller — avoid junk).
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
    """Save the most recent origin (role + ts). Returns the state that was set.

    role=None or unrecognized -> "unknown".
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
    """Return the role if the origin is within TTL, otherwise "unknown"."""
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
    """Return a copy of the records list (newest at the end — append order)."""
    limit = max(1, min(int(limit), CAP))
    with _lock:
        records = list(_load_locked())
    return records[-limit:]


WINDOW_LADDER = (
    ("10s", 10),
    ("30s", 30),
    ("60s", 60),
    ("5m", 5 * 60),
    ("1h", 60 * 60),
    ("8h", 8 * 60 * 60),
    ("24h", 24 * 60 * 60),
)

# Cluster (session) split rules:
#   - gap <= CLUSTER_GAP_SECONDS between two consecutive payloads -> same cluster.
#   - gap >  CLUSTER_GAP_SECONDS -> cut, start a new cluster.
# Rationale: automation payloads run back-to-back, typically < 2 min apart.
# A longer pause means the human stepped away and came back later, which is a
# different working session and must NOT be averaged together with the previous
# one (otherwise a 5-minute break dilutes the rate of a fast burst).
CLUSTER_GAP_SECONDS = 120
# Only include clusters with at least this many payloads in the macro average,
# to skip one-off stray payloads that would distort the average.
CLUSTER_MIN_SIZE = 2


def _build_clusters(records: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Split records (sorted by ts ascending) into clusters by inter-payload gap.

    Two consecutive records whose ts differ by <= CLUSTER_GAP_SECONDS belong to
    the same cluster. A larger gap starts a new cluster.
    """
    if not records:
        return []
    ordered = sorted(records, key=lambda r: int(r.get("ts") or 0))
    gap_ms = CLUSTER_GAP_SECONDS * 1000
    clusters: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = [ordered[0]]
    prev_ts = int(ordered[0].get("ts") or 0)
    for r in ordered[1:]:
        ts = int(r.get("ts") or 0)
        if ts - prev_ts <= gap_ms:
            current.append(r)
        else:
            clusters.append(current)
            current = [r]
        prev_ts = ts
    clusters.append(current)
    return clusters


def _cluster_metrics(cluster: list[dict[str, Any]]) -> dict[str, Any]:
    """Metrics for one cluster.

    duration_ms = (ts_last - ts_first) + duration_ms(last payload)
        -> reflects how long the session actually ran, including the final
           payload's own execution time.
    seconds_per_payload = duration_s / count    (pace: avg seconds per payload)
    rate_per_sec        = count / duration_s    (throughput)
    """
    count = len(cluster)
    failed = sum(1 for r in cluster if not r.get("success"))
    ts_first = int(cluster[0].get("ts") or 0)
    ts_last = int(cluster[-1].get("ts") or 0)
    last_duration = int(cluster[-1].get("duration_ms") or 0)
    duration_ms = (ts_last - ts_first) + max(0, last_duration)
    duration_s = duration_ms / 1000.0
    seconds_per_payload = (duration_s / count) if count else 0.0
    rate_per_sec = (count / duration_s) if duration_s > 0 else 0.0
    return {
        "count": count,
        "failed": failed,
        "ts_start": ts_first,
        "ts_end": ts_last,
        "duration_s": round(duration_s, 3),
        "seconds_per_payload": round(seconds_per_payload, 3),
        "rate_per_sec": round(rate_per_sec, 4),
    }


def _window_stats(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Cluster-based window stats + payload-per-session stats.

    Windows (10s/30s/60s/5m/1h/8h/24h) are now computed RELATIVE TO THE
    ACTIVE CLUSTER, not the raw "now - N seconds" sliding window:

      - Find the last cluster whose ts_end is within CLUSTER_GAP_SECONDS of
        now. That is the active cluster.
      - If no active cluster (user stopped working a while ago), every window
        is zeroed out instead of counting a stale burst as if it were live.
      - Inside the active cluster, each window counts payloads with
        ts >= ts_end_of_cluster - N seconds. So 10s/30s/60s describe the tail
        of the CURRENT burst; 5m/1h/8h/24h describe the whole active session.

    This keeps the UI contract (same keys: seconds/count/failed/rate_per_sec)
    while fixing the semantics: a long break no longer pollutes the numbers.

    Also returns:
      - clusters: detailed per-cluster list + macro-averaged aggregates
        (avg of per-cluster averages — the "correct" average the user asked
        for, instead of total/total which is dominated by large clusters).
      - sessions: unchanged shape (count/avg_payloads/max_payloads), now
        driven by clusters instead of chat_id/payload_id groups.
    """
    now_ms = int(time.time() * 1000)
    gap_ms = CLUSTER_GAP_SECONDS * 1000

    all_clusters = _build_clusters(records)

    # Active cluster = last one, if its end is still within one gap of now.
    active: list[dict[str, Any]] = []
    if all_clusters:
        last = all_clusters[-1]
        ts_end = int(last[-1].get("ts") or 0) + int(last[-1].get("duration_ms") or 0)
        if now_ms - ts_end <= gap_ms:
            active = last

    active_end_ms = 0
    if active:
        active_end_ms = int(active[-1].get("ts") or 0) + int(active[-1].get("duration_ms") or 0)

    windows: dict[str, dict[str, Any]] = {}
    for label, secs in WINDOW_LADDER:
        if not active:
            windows[label] = {
                "seconds": secs,
                "count": 0,
                "failed": 0,
                "rate_per_sec": 0,
            }
            continue
        cutoff = active_end_ms - secs * 1000
        count = 0
        failed = 0
        for r in active:
            ts = int(r.get("ts") or 0)
            if ts < cutoff:
                continue
            count += 1
            if not r.get("success"):
                failed += 1
        windows[label] = {
            "seconds": secs,
            "count": count,
            "failed": failed,
            "rate_per_sec": round(count / secs, 4) if secs else 0,
        }

    # Per-cluster metrics + macro average over clusters with count >= MIN_SIZE.
    cluster_metrics = [_cluster_metrics(c) for c in all_clusters]
    eligible = [m for m in cluster_metrics if m["count"] >= CLUSTER_MIN_SIZE]
    if eligible:
        avg_seconds_per_payload = round(
            sum(m["seconds_per_payload"] for m in eligible) / len(eligible), 3
        )
        avg_rate_per_sec = round(sum(m["rate_per_sec"] for m in eligible) / len(eligible), 4)
        avg_size = round(sum(m["count"] for m in eligible) / len(eligible), 1)
        max_size = max(m["count"] for m in eligible)
        avg_duration_s = round(sum(m["duration_s"] for m in eligible) / len(eligible), 3)
    else:
        avg_seconds_per_payload = None
        avg_rate_per_sec = None
        avg_size = None
        max_size = 0
        avg_duration_s = None

    # sessions: same public shape as before, now derived from clusters.
    session_count = len(cluster_metrics)
    if cluster_metrics:
        avg_per_session = round(sum(m["count"] for m in cluster_metrics) / session_count, 1)
        max_per_session = max(m["count"] for m in cluster_metrics)
    else:
        avg_per_session = None
        max_per_session = 0

    return {
        "windows": windows,
        "sessions": {
            "count": session_count,
            "avg_payloads": avg_per_session,
            "max_payloads": max_per_session,
        },
        "clusters": {
            "gap_seconds": CLUSTER_GAP_SECONDS,
            "min_size": CLUSTER_MIN_SIZE,
            "active": bool(active),
            "active_size": len(active),
            "count": session_count,
            "items": cluster_metrics[-20:],
            "avg_seconds_per_payload": avg_seconds_per_payload,
            "avg_rate_per_sec": avg_rate_per_sec,
            "avg_size": avg_size,
            "max_size": max_size,
            "avg_duration_s": avg_duration_s,
        },
    }


def aggregate() -> dict[str, Any]:
    """Aggregate for the UI: by_tool, by_ai, failures, 24h timeline, windows."""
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

    # --- 24h timeline (each column = 1 hour, failed in red) ---
    now_ms = int(time.time() * 1000)
    hour_ms = 3600 * 1000
    buckets: list[dict[str, int]] = [{"count": 0, "failed": 0} for _ in range(24)]
    for r in records:
        ts = int(r.get("ts") or 0)
        delta = now_ms - ts
        if delta < 0 or delta >= 24 * hour_ms:
            continue
        idx = 23 - (delta // hour_ms)  # 0 = 24h ago, 23 = current hour
        if 0 <= idx < 24:
            buckets[idx]["count"] += 1
            if not r.get("success"):
                buckets[idx]["failed"] += 1

    window_stats = _window_stats(records)

    return {
        "ok": True,
        "total": total,
        "success_count": success_count,
        "success_rate": success_rate,
        "by_tool": by_tool,
        "by_ai": by_ai,
        "failure_breakdown": failure_breakdown,
        "timeline": buckets,
        "windows": window_stats["windows"],
        "sessions": window_stats["sessions"],
        "clusters": window_stats["clusters"],
    }


def export_csv() -> str:
    """Export CSV. Fixed header, escapes comma/quote/newline inside fields."""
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
    """Export pretty JSON of the whole analytics file."""
    with _lock:
        records = list(_load_locked())
    return json.dumps({"version": VERSION, "records": records}, ensure_ascii=False, indent=2)


def reset() -> int:
    """Clear all analytics. Returns the number of records removed."""
    with _lock:
        records = _load_locked()
        n = len(records)
        _write_locked([])
    return n
