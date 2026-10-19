"""Unit tests for runctx/history.py — parts not covered by test_history_chat.py.

Coverage: cap config (_read_cap/set_cap/get_cap), current chat id + TTL,
atomic write + corrupt-load, append (rotate, cap, truncate), list_rows
(limit clamp, offset, chat_id filter, preview truncate), get_row (id+ts match),
clear.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from runctx import constants as C
from runctx import history as h


@pytest.fixture(autouse=True)
def _isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    state = tmp_path / ".state"
    state.mkdir()
    monkeypatch.setattr(h, "STATE_DIR", state, raising=False)
    monkeypatch.setattr(h, "HISTORY_FILE", state / "payload_history.json", raising=False)
    monkeypatch.setattr(h, "HISTORY_CAP_FILE", state / "history-cap", raising=False)
    h._cache = None
    h._current_chat = {"chat_id": None, "ts": 0}
    yield
    h._cache = None
    h._current_chat = {"chat_id": None, "ts": 0}


def _append(tool="shell", **over) -> None:
    kw = {
        "payload_id": 1,
        "tool": tool,
        "payload_preview": "payload",
        "result_preview": "result",
        "status": "success",
        "duration_ms": 10,
        "chat_id": None,
    }
    kw.update(over)
    h.append(**kw)


# ============ cap ============


class TestCap:
    def test_default_cap_when_missing(self):
        assert h.get_cap() == C.DEFAULT_CAP

    def test_corrupt_cap_file_falls_back(self):
        h.HISTORY_CAP_FILE.write_text("not-a-number", encoding="utf-8")
        assert h.get_cap() == C.DEFAULT_CAP

    def test_set_cap_clamps_min(self):
        clamped = h.set_cap(0)
        assert clamped == C.MIN_CAP

    def test_set_cap_clamps_max(self):
        clamped = h.set_cap(999_999)
        assert clamped == C.MAX_CAP

    def test_set_cap_persists(self):
        h.set_cap(100)
        assert h.HISTORY_CAP_FILE.read_text(encoding="utf-8").strip() == "100"
        assert h.get_cap() == 100

    def test_set_cap_trims_existing_rows(self):
        # Append more than MIN_CAP so there is something to trim.
        n = C.MIN_CAP + 5
        for i in range(n):
            _append(payload_id=i)
        assert len(h.list_rows()["rows"]) == n
        # Lower the cap to MIN_CAP -> trimmed right away (cache already loaded).
        h.set_cap(C.MIN_CAP)
        assert len(h.list_rows()["rows"]) == C.MIN_CAP


# ============ current chat id ============


class TestCurrentChat:
    def test_set_and_get(self):
        assert h.set_current_chat_id("abc") == "abc"
        assert h.get_current_chat_id() == "abc"

    def test_clear_with_none(self):
        h.set_current_chat_id("abc")
        assert h.set_current_chat_id(None) is None
        assert h.get_current_chat_id() is None

    def test_clear_with_empty(self):
        h.set_current_chat_id("abc")
        assert h.set_current_chat_id("   ") is None

    def test_trim_to_256(self):
        v = h.set_current_chat_id("x" * 300)
        assert v is not None
        assert len(v) == 256

    def test_ttl_expired(self):
        h.set_current_chat_id("abc")
        assert h.get_current_chat_id(max_age_ms=-1) is None

    def test_never_set(self):
        assert h.get_current_chat_id() is None


# ============ append / persistence ============


class TestAppend:
    def test_append_prepends(self):
        _append(payload_id=1)
        _append(payload_id=2)
        rows = h.list_rows()["rows"]
        assert rows[0]["id"] == 2  # newest first
        assert rows[1]["id"] == 1

    def test_append_caps_payload_and_result(self):
        big = "a" * (C.HISTORY_FULL_CHARS + 100)
        _append(payload_preview=big, result_preview=big)
        # get_row returns the full row (already capped when stored to disk).
        full = h.get_row(1)
        assert full is not None
        assert len(full["payload"]) == C.HISTORY_FULL_CHARS
        assert len(full["result"]) == C.HISTORY_FULL_CHARS

    def test_status_normalized(self):
        _append(status="weird")
        assert h.list_rows()["rows"][0]["status"] == "error"

    def test_duration_negative_zeroed(self):
        _append(duration_ms=-100)
        full = h.get_row(1)
        assert full is not None
        assert full["duration_ms"] == 0

    def test_non_int_payload_id_falls_back_to_ts(self):
        _append(payload_id="abc")
        full = h.list_rows()["rows"][0]
        assert isinstance(full["id"], int)
        assert full["id"] > 0

    def test_persists_and_reloads(self):
        _append(payload_id=7)
        h._cache = None  # drop cache
        rows = h.list_rows()["rows"]
        assert rows[0]["id"] == 7

    def test_corrupt_file_resets(self):
        h.HISTORY_FILE.write_text("{not json", encoding="utf-8")
        assert h.list_rows()["rows"] == []

    def test_non_list_file_resets(self):
        h.HISTORY_FILE.write_text(json.dumps({"foo": 1}), encoding="utf-8")
        assert h.list_rows()["rows"] == []


# ============ list_rows ============


class TestListRows:
    def test_default_shape(self):
        _append()
        out = h.list_rows()
        assert out["ok"] is True
        assert out["total"] == 1
        assert out["offset"] == 0
        assert out["limit"] == 50
        assert out["chat_id"] is None
        assert len(out["rows"]) == 1

    def test_preview_truncated(self):
        big = "a" * (C.HISTORY_PREVIEW_CHARS + 50)
        _append(payload_preview=big, result_preview=big)
        row = h.list_rows()["rows"][0]
        assert len(row["summary"]) == C.HISTORY_PREVIEW_CHARS
        assert len(row["result"]) == C.HISTORY_PREVIEW_CHARS

    def test_limit_clamped_low(self):
        out = h.list_rows(limit=0)
        assert out["limit"] == 1

    def test_limit_clamped_high(self):
        out = h.list_rows(limit=9999)
        assert out["limit"] == 200

    def test_offset(self):
        for i in range(5):
            _append(payload_id=i)
        out = h.list_rows(limit=2, offset=2)
        assert len(out["rows"]) == 2
        assert out["offset"] == 2

    def test_offset_negative_clamped(self):
        out = h.list_rows(offset=-5)
        assert out["offset"] == 0

    def test_chat_id_filter(self):
        _append(payload_id=1, chat_id="A")
        _append(payload_id=2, chat_id="B")
        _append(payload_id=3, chat_id=None)
        out = h.list_rows(chat_id="A")
        assert out["total"] == 1
        assert out["rows"][0]["id"] == 1
        assert out["chat_id"] == "A"

    def test_chat_id_empty_string_treated_as_none(self):
        _append(chat_id="A")
        out = h.list_rows(chat_id="   ")
        assert out["chat_id"] is None
        assert out["total"] == 1


# ============ get_row / clear ============


class TestGetRowClear:
    def test_get_row_found(self):
        _append(payload_id=42)
        row = h.get_row(42)
        assert row is not None
        assert row["id"] == 42

    def test_get_row_not_found(self):
        assert h.get_row(999) is None

    def test_get_row_ts_match(self):
        _append(payload_id=42)
        full = h.get_row(42)
        assert full is not None
        assert h.get_row(42, ts=full["ts"]) is not None

    def test_get_row_ts_mismatch(self):
        _append(payload_id=42)
        assert h.get_row(42, ts=1) is None

    def test_get_row_returns_copy(self):
        _append(payload_id=42)
        a = h.get_row(42)
        assert a is not None
        a["tool"] = "mutated"
        b = h.get_row(42)
        assert b is not None
        assert b["tool"] == "shell"

    def test_clear_returns_count(self):
        for i in range(3):
            _append(payload_id=i)
        assert h.clear() == 3
        assert h.list_rows()["rows"] == []

    def test_clear_empty_returns_zero(self):
        assert h.clear() == 0
