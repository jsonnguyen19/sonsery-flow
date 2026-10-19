"""Unit tests cho runctx/analytics.py — payload analytics ring buffer.

Coverage target: classify_error, append, set_origin/get_origin, list_records,
_build_clusters, _cluster_metrics, export_csv/export_json, reset, corrupt-file
self-heal.

Chi dung pure logic + tmp_path, khong dung watcher hay HTTP.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from runctx import analytics

# ============ FIXTURES ============


@pytest.fixture(autouse=True)
def _isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Moi test co file analytics rieng + cache sach."""
    state = tmp_path / ".state"
    state.mkdir()
    monkeypatch.setattr(analytics, "STATE_DIR", state, raising=False)
    monkeypatch.setattr(analytics, "ANALYTICS_FILE", state / "analytics.json", raising=False)
    analytics._cache = None
    analytics._last_origin = {"role": None, "ts": 0}
    yield
    analytics._cache = None
    analytics._last_origin = {"role": None, "ts": 0}


def _rec(
    ts: int, success: bool = True, duration: int = 100, role: str = "chatgpt"
) -> dict[str, Any]:
    return {
        "ts": ts,
        "payload_id": None,
        "tool": "shell",
        "success": success,
        "duration_ms": duration,
        "tokens_in": 1,
        "tokens_out": 1,
        "ai_role": role,
        "error_type": None if success else "unknown",
    }


# ============ classify_error ============


class TestClassifyError:
    def test_success_returns_none(self):
        assert analytics.classify_error("any text", True) is None

    def test_empty_failure_returns_unknown(self):
        assert analytics.classify_error("", False) == "unknown"

    def test_replace_no_match_singular(self):
        out = analytics.classify_error("Search matched 0 times", False)
        assert out == "replace_no_match"

    def test_replace_multiple_match(self):
        out = analytics.classify_error("Search matched 3 times", False)
        assert out == "replace_multiple_match"

    def test_not_found_in_file(self):
        out = analytics.classify_error("not found in file: a.py", False)
        assert out == "replace_no_match"

    def test_file_not_found(self):
        assert analytics.classify_error("file not found: x", False) == "file_not_found"
        assert analytics.classify_error("ENOENT: nope", False) == "file_not_found"

    def test_timeout(self):
        assert analytics.classify_error("command timed out", False) == "timeout"

    def test_permission(self):
        assert analytics.classify_error("permission denied", False) == "permission"
        assert analytics.classify_error("EACCES", False) == "permission"

    def test_only_first_line_considered(self):
        # Keyword xuat hien o dong 2 -> khong match.
        text = "ok\nsearch matched 0 times"
        assert analytics.classify_error(text, False) == "unknown"

    def test_unrecognized_returns_unknown(self):
        assert analytics.classify_error("something weird", False) == "unknown"


# ============ append / list_records ============


class TestAppend:
    def test_append_persists_and_coerces(self):
        analytics.append(
            payload_id=42,
            tool="shell",
            success=True,
            duration_ms=-5,
            tokens_in=-1,
            tokens_out=0,
            ai_role="ChatGPT",
            error_type=None,
        )
        records = analytics.list_records()
        assert len(records) == 1
        r = records[0]
        assert r["payload_id"] == 42
        assert r["duration_ms"] == 0
        assert r["tokens_in"] == 0
        assert r["tokens_out"] == 0
        assert r["ai_role"] == "chatgpt"
        assert r["error_type"] is None

    def test_unknown_role_coerced(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=True,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role="not-a-real-role",
            error_type=None,
        )
        assert analytics.list_records()[0]["ai_role"] == "unknown"

    def test_unknown_error_type_coerced(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=False,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role="chatgpt",
            error_type="bogus_error",
        )
        assert analytics.list_records()[0]["error_type"] == "unknown"

    def test_non_int_payload_id_becomes_none(self):
        analytics.append(
            payload_id="abc",
            tool="shell",
            success=True,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role=None,
            error_type=None,
        )
        assert analytics.list_records()[0]["payload_id"] is None

    def test_tool_truncated_to_32(self):
        analytics.append(
            payload_id=1,
            tool="x" * 100,
            success=True,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role=None,
            error_type=None,
        )
        assert len(analytics.list_records()[0]["tool"]) == 32

    def test_fifo_rotation(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(analytics, "CAP", 3)
        for i in range(5):
            analytics.append(
                payload_id=i,
                tool="shell",
                success=True,
                duration_ms=1,
                tokens_in=0,
                tokens_out=0,
                ai_role=None,
                error_type=None,
            )
        ids = [r["payload_id"] for r in analytics.list_records()]
        assert ids == [2, 3, 4]

    def test_list_records_limit(self):
        for i in range(5):
            analytics.append(
                payload_id=i,
                tool="shell",
                success=True,
                duration_ms=1,
                tokens_in=0,
                tokens_out=0,
                ai_role=None,
                error_type=None,
            )
        got = analytics.list_records(limit=2)
        assert [r["payload_id"] for r in got] == [3, 4]

    def test_list_records_limit_clamped(self):
        got = analytics.list_records(limit=0)
        assert got == [] or len(got) <= 1


# ============ persist / corrupt heal ============


class TestPersistence:
    def test_write_then_reload(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=True,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role=None,
            error_type=None,
        )
        # Drop cache -> force re-read from disk.
        analytics._cache = None
        records = analytics.list_records()
        assert len(records) == 1
        assert records[0]["payload_id"] == 1

    def test_corrupt_file_resets(self):
        analytics.ANALYTICS_FILE.write_text("{not json", encoding="utf-8")
        assert analytics.list_records() == []

    def test_legacy_list_format_loaded(self):
        analytics.ANALYTICS_FILE.write_text(json.dumps([_rec(1000)]), encoding="utf-8")
        records = analytics.list_records()
        assert len(records) == 1
        assert records[0]["ts"] == 1000

    def test_object_without_records_returns_empty(self):
        analytics.ANALYTICS_FILE.write_text(json.dumps({"version": 1}), encoding="utf-8")
        assert analytics.list_records() == []


# ============ origin ============


class TestOrigin:
    def test_set_and_get(self):
        state = analytics.set_origin("claude")
        assert state["role"] == "claude"
        assert analytics.get_origin() == "claude"

    def test_unknown_role(self):
        analytics.set_origin("bogus")
        assert analytics.get_origin() == "unknown"

    def test_none_role(self):
        analytics.set_origin(None)
        assert analytics.get_origin() == "unknown"

    def test_ttl_expired(self):
        analytics.set_origin("gemini")
        # max_age_ms = -1 -> luon coi la qua han.
        assert analytics.get_origin(max_age_ms=-1) == "unknown"

    def test_never_set(self):
        assert analytics.get_origin() == "unknown"


# ============ clusters ============


class TestClusters:
    def test_empty(self):
        assert analytics._build_clusters([]) == []

    def test_single_record(self):
        c = analytics._build_clusters([_rec(1000)])
        assert len(c) == 1
        assert len(c[0]) == 1

    def test_gap_splits(self):
        gap_ms = analytics.CLUSTER_GAP_SECONDS * 1000
        records = [_rec(0), _rec(gap_ms), _rec(gap_ms * 2 + 1)]
        clusters = analytics._build_clusters(records)
        assert [len(c) for c in clusters] == [2, 1]

    def test_unsorted_input_sorted(self):
        clusters = analytics._build_clusters([_rec(2000), _rec(1000)])
        assert len(clusters) == 1
        assert clusters[0][0]["ts"] == 1000

    def test_cluster_metrics(self):
        cluster = [
            _rec(0, duration=100),
            _rec(1000, duration=500),
            _rec(2000, success=False, duration=300),
        ]
        m = analytics._cluster_metrics(cluster)
        assert m["count"] == 3
        assert m["failed"] == 1
        assert m["duration_s"] == pytest.approx((2000 + 300) / 1000.0, rel=1e-3)
        assert m["seconds_per_payload"] > 0
        assert m["rate_per_sec"] > 0

    def test_cluster_metrics_single(self):
        m = analytics._cluster_metrics([_rec(0)])
        assert m["count"] == 1


# ============ export ============


class TestExport:
    def test_export_csv_empty(self):
        out = analytics.export_csv()
        assert isinstance(out, str)

    def test_export_json_empty(self):
        out = analytics.export_json()
        parsed = json.loads(out)
        assert "records" in parsed or isinstance(parsed, list)

    def test_export_csv_with_records(self):
        analytics.append(
            payload_id=7,
            tool="shell",
            success=True,
            duration_ms=10,
            tokens_in=2,
            tokens_out=3,
            ai_role="chatgpt",
            error_type=None,
        )
        out = analytics.export_csv()
        assert "shell" in out
        assert "7" in out

    def test_export_json_with_records(self):
        analytics.append(
            payload_id=7,
            tool="shell",
            success=True,
            duration_ms=10,
            tokens_in=2,
            tokens_out=3,
            ai_role="chatgpt",
            error_type=None,
        )
        parsed = json.loads(analytics.export_json())
        records = parsed["records"] if isinstance(parsed, dict) else parsed
        assert any(r.get("payload_id") == 7 for r in records)


# ============ reset ============


class TestReset:
    def test_reset_clears(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=True,
            duration_ms=1,
            tokens_in=0,
            tokens_out=0,
            ai_role=None,
            error_type=None,
        )
        removed = analytics.reset()
        assert removed == 1
        assert analytics.list_records() == []


# ============ aggregate smoke ============


class TestAggregateSmoke:
    def test_aggregate_empty(self):
        agg = analytics.aggregate()
        assert isinstance(agg, dict)

    def test_aggregate_with_records(self):
        analytics.append(
            payload_id=1,
            tool="shell",
            success=True,
            duration_ms=50,
            tokens_in=1,
            tokens_out=1,
            ai_role="chatgpt",
            error_type=None,
        )
        agg = analytics.aggregate()
        assert isinstance(agg, dict)
