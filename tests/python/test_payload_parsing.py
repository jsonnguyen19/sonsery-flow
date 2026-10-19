"""Unit tests for runctx/payload.py.

Covers: invalid_result, per-tool validators (shell/read/replace/write),
parse_runctx_payload (fence, RUNCTX_RESULT, YAML/JSON, id, tool, validators,
max_lines), load_payload (strip fence + yaml/json fallback).

This is the strict parser at the boundary — a single wrong case = user copies
a broken payload.
"""

from __future__ import annotations

import json

import pytest

from runctx import payload as pl

# ============ invalid_result ============


class TestInvalidResult:
    def test_minimal(self):
        s = pl.invalid_result("boom")
        d = json.loads(s)
        assert d == {"success": False, "data": [], "error": "boom"}

    def test_with_id(self):
        d = json.loads(pl.invalid_result("boom", payload_id=42))
        assert d["id"] == 42

    def test_with_hint(self):
        d = json.loads(pl.invalid_result("boom", hint="use X"))
        assert d["hint"] == "use X"


# ============ shell validator ============


class TestValidateShell:
    def test_ok(self):
        assert pl._validate_shell({"commands": ["ls"]}) is None

    def test_missing_commands(self):
        assert "non-empty commands" in pl._validate_shell({})

    def test_empty_commands(self):
        assert "non-empty commands" in pl._validate_shell({"commands": []})

    def test_bad_mode(self):
        err = pl._validate_shell({"commands": ["ls"], "mode": "weird"})
        assert "mode" in err

    def test_parallel_mode_ok(self):
        assert pl._validate_shell({"commands": ["ls"], "mode": "parallel"}) is None

    def test_non_str_command(self):
        assert "non-empty string" in pl._validate_shell({"commands": [42]})

    def test_blank_command(self):
        assert "non-empty string" in pl._validate_shell({"commands": ["  "]})

    def test_newline_command(self):
        assert "single-line" in pl._validate_shell({"commands": ["ls\nrm -rf /"]})

    def test_carriage_return_command(self):
        assert "single-line" in pl._validate_shell({"commands": ["ls\rrm"]})


# ============ read validator ============


class TestValidateRead:
    def test_ok(self):
        assert pl._validate_read({"files": [{"path": "a.py"}]}) is None

    def test_ok_with_range(self):
        assert pl._validate_read({"files": [{"path": "a.py", "start": 1, "end": 5}]}) is None

    def test_missing_files(self):
        assert "non-empty files" in pl._validate_read({})

    def test_item_not_dict(self):
        assert "must be an object" in pl._validate_read({"files": ["x"]})

    def test_missing_path(self):
        assert "'path'" in pl._validate_read({"files": [{}]})

    def test_blank_path(self):
        assert "non-empty" in pl._validate_read({"files": [{"path": "  "}]})

    def test_start_not_int(self):
        assert "'start' must be an integer" in pl._validate_read(
            {"files": [{"path": "a", "start": "1"}]}
        )

    def test_end_not_int(self):
        assert "'end' must be an integer" in pl._validate_read(
            {"files": [{"path": "a", "end": "1"}]}
        )

    def test_start_greater_than_end(self):
        assert "<= 'end'" in pl._validate_read({"files": [{"path": "a", "start": 10, "end": 5}]})


# ============ replace validator ============


class TestValidateReplace:
    def test_ok(self):
        assert (
            pl._validate_replace({"files": [{"path": "a", "search": "x", "replace": "y"}]}) is None
        )

    def test_missing_files(self):
        assert "non-empty files" in pl._validate_replace({})

    def test_item_not_dict(self):
        assert "must be an object" in pl._validate_replace({"files": [1]})

    def test_extra_key(self):
        err = pl._validate_replace(
            {"files": [{"path": "a", "search": "x", "replace": "y", "extra": 1}]}
        )
        assert "only path, search, replace" in err

    def test_blank_path(self):
        assert "non-empty" in pl._validate_replace(
            {"files": [{"path": " ", "search": "x", "replace": "y"}]}
        )

    def test_search_not_str(self):
        assert "'search' must be a string" in pl._validate_replace(
            {"files": [{"path": "a", "search": 1, "replace": "y"}]}
        )

    def test_replace_not_str(self):
        assert "'replace' must be a string" in pl._validate_replace(
            {"files": [{"path": "a", "search": "x", "replace": 1}]}
        )


# ============ write validator ============


class TestValidateWrite:
    def test_ok(self):
        assert pl._validate_write({"files": [{"path": "a", "content": "x"}]}) is None

    def test_missing_files(self):
        assert "non-empty files" in pl._validate_write({})

    def test_item_not_dict(self):
        assert "must be an object" in pl._validate_write({"files": [1]})

    def test_extra_key(self):
        err = pl._validate_write({"files": [{"path": "a", "content": "x", "extra": 1}]})
        assert "only path and content" in err

    def test_blank_path(self):
        assert "non-empty" in pl._validate_write({"files": [{"path": "", "content": "x"}]})

    def test_content_not_str(self):
        assert "'content' must be a string" in pl._validate_write(
            {"files": [{"path": "a", "content": 1}]}
        )


# ============ parse_runctx_payload ============


class TestParseRunctxPayload:
    def test_empty(self):
        _, err = pl.parse_runctx_payload("")
        assert "empty" in err

    def test_no_fence(self):
        _, err = pl.parse_runctx_payload("   ")
        assert err

    def test_runctx_result_rejected(self):
        text = "```json\nRUNCTX_RESULT: ok\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "RUNCTX_RESULT" in err

    def test_invalid_yaml(self):
        text = "```json\n{not yaml\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "parse failed" in err

    def test_root_not_object(self):
        text = "```json\n- 1\n- 2\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "root must be an object" in err

    def test_missing_id(self):
        text = "```json\ntool: shell\ncommands: [ls]\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "'id'" in err

    def test_non_int_id(self):
        text = "```json\nid: abc\ntool: shell\ncommands: [ls]\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "integer" in err

    def test_unknown_tool(self):
        text = "```json\nid: 1\ntool: bogus\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "Unsupported" in err

    def test_valid_shell(self):
        text = "```json\nid: 1\ntool: shell\ncommands: [ls]\n```"
        data, err = pl.parse_runctx_payload(text)
        assert err == ""
        assert data["id"] == 1
        assert data["commands"] == ["ls"]

    def test_invalid_shell_propagates(self):
        text = "```json\nid: 1\ntool: shell\ncommands: []\n```"
        _, err = pl.parse_runctx_payload(text)
        assert "commands" in err

    def test_max_lines_violation(self):
        # 'maxLines' must be a positive integer — validate_max_lines rejects it.
        text = '```json\nid: 1\ntool: shell\ncommands: [ls]\nmaxLines: "abc"\n```'
        _, err = pl.parse_runctx_payload(text)
        assert err

    def test_json_payload(self):
        # Valid JSON is also valid YAML -> parsed via safe_load.
        text = '```json\n{"id": 1, "tool": "write", "files": [{"path": "a", "content": "x"}]}\n```'
        data, err = pl.parse_runctx_payload(text)
        assert err == ""
        assert data["tool"] == "write"


# ============ load_payload ============


class TestLoadPayload:
    def test_plain_yaml(self):
        assert pl.load_payload("id: 1\ntool: shell\n") == {"id": 1, "tool": "shell"}

    def test_fenced(self):
        text = "```json\nid: 2\ntool: read\nfiles: [{path: a}]\n```"
        d = pl.load_payload(text)
        assert d["id"] == 2

    def test_empty_returns_empty_dict(self):
        assert pl.load_payload("") == {}

    def test_invalid_exits(self, capsys: pytest.CaptureFixture[str]):
        with pytest.raises(SystemExit):
            pl.load_payload("@@@not yaml@@@")
        err = capsys.readouterr().out
        assert "ERROR" in err
