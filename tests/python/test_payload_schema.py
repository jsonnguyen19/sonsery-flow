"""Tests for runctx/schema.py: configurable payload field and action names.

These run against the REAL runctx/payload_schema.json (the autouse fixture
reloads it), so they fail when the file and the prompts drift apart.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from runctx import schema as sc
from runctx.payload import parse_runctx_payload


@pytest.fixture(autouse=True)
def _real_schema(monkeypatch, _identity_payload_schema):
    monkeypatch.delenv(sc.SCHEMA_ENV, raising=False)
    sc.reset_schema()
    yield
    sc.reset_schema()


class TestDefaultFile:
    def test_loads_and_maps_names(self):
        s = sc.get_schema()
        assert s.keys["op"] == "action"
        assert s.keys["commands"] == "tasks"
        assert s.keys["files"] == "items"
        assert s.ops["shell"] == "run_step"
        assert s.ops["read"] == "fetch_data"
        assert s.ops["replace"] == "patch_data"
        assert s.ops["write"] == "commit_data"
        assert s.ops["delete"] == "delete_data"
        assert s.modes["sequential"] == "sequence"

    def test_ext_helpers(self):
        assert sc.ext_op_key() == "action"
        assert sc.ext_op("shell") == "run_step"
        assert sc.ext_op("nope") == "nope"


class TestNormalize:
    def test_shell(self):
        raw = {"id": 1, "action": "run_step", "strategy": "parallel", "tasks": ["ls"]}
        assert sc.normalize_payload(raw) == {
            "id": 1,
            "op": "shell",
            "mode": "parallel",
            "commands": ["ls"],
        }

    def test_sequence_mode_maps_to_sequential(self):
        out = sc.normalize_payload(
            {"id": 1, "action": "run_step", "strategy": "sequence", "tasks": ["ls"]}
        )
        assert out["mode"] == "sequential"

    def test_items(self):
        raw = {"id": 2, "action": "fetch_data", "items": [{"path": "a.js", "start": 1, "end": 2}]}
        out = sc.normalize_payload(raw)
        assert out == {"id": 2, "op": "read", "files": [{"path": "a.js", "start": 1, "end": 2}]}

    def test_single_path_read_form(self):
        out = sc.normalize_payload({"id": 3, "action": "fetch_data", "path": "a.js"})
        assert out == {"id": 3, "op": "read", "path": "a.js"}

    def test_old_names_are_rejected(self):
        out = sc.normalize_payload({"id": 1, "op": "shell", "commands": ["ls"]})
        assert out == {"id": 1}

    def test_old_action_value_is_rejected(self):
        out = sc.normalize_payload({"id": 1, "action": "shell", "tasks": ["ls"]})
        assert out["op"] is None

    def test_non_dict_untouched(self):
        assert sc.normalize_payload([1, 2]) == [1, 2]

    def test_max_lines_passes_through(self):
        out = sc.normalize_payload({"id": 1, "action": "run_step", "tasks": ["ls"], "maxLines": 50})
        assert out["maxLines"] == 50

    def test_custom_item_keys(self):
        sc.set_schema({"item_keys": {"content": "body"}, "keys": {"files": "entries"}})
        out = sc.normalize_payload(
            {"id": 1, "op": "write", "entries": [{"path": "a", "body": "x"}]}
        )
        assert out["files"] == [{"path": "a", "content": "x"}]


class TestSchemaValidation:
    def test_duplicate_external_names(self):
        with pytest.raises(sc.SchemaError):
            sc.PayloadSchema({"keys": {"commands": "items", "files": "items"}})

    def test_unknown_canonical_key(self):
        with pytest.raises(sc.SchemaError):
            sc.PayloadSchema({"keys": {"bogus": "x"}})

    def test_empty_external_name(self):
        with pytest.raises(sc.SchemaError):
            sc.PayloadSchema({"ops": {"shell": " "}})

    def test_section_must_be_object(self):
        with pytest.raises(sc.SchemaError):
            sc.PayloadSchema({"ops": ["x"]})

    def test_missing_sections_fall_back_to_identity(self):
        s = sc.PayloadSchema({})
        assert s.keys["op"] == "op"
        assert s.ops["shell"] == "shell"


class TestParseWithRealSchema:
    def test_new_payload_is_accepted(self):
        text = json.dumps({"id": 7, "action": "run_step", "strategy": "sequence", "tasks": ["pwd"]})
        data, err = parse_runctx_payload(text)
        assert err == ""
        assert data["op"] == "shell"
        assert data["commands"] == ["pwd"]

    def test_delete_data_items(self):
        text = json.dumps(
            {"id": 9, "action": "delete_data", "items": [{"path": "a", "recursive": True}]}
        )
        data, err = parse_runctx_payload(text)
        assert err == ""
        assert data["op"] == "delete"
        assert data["files"] == [{"path": "a", "recursive": True}]

    def test_patch_data_items(self):
        text = json.dumps(
            {
                "id": 8,
                "action": "patch_data",
                "items": [{"path": "a", "search": "x", "replace": "y"}],
            }
        )
        data, err = parse_runctx_payload(text)
        assert err == ""
        assert data["op"] == "replace"

    def test_legacy_payload_is_rejected(self):
        text = json.dumps({"id": 7, "op": "shell", "commands": ["pwd"]})
        data, err = parse_runctx_payload(text)
        assert data is None
        assert "action" in err

    def test_errors_use_external_names(self):
        text = json.dumps({"id": 1, "action": "run_step", "tasks": []})
        data, err = parse_runctx_payload(text)
        assert data is None
        assert "tasks" in err


PROMPTS = sorted((Path(__file__).resolve().parents[2] / "prompts").glob("*.txt"))


class TestPromptsMatchSchema:
    """Prompts are what the AI copies, so they must use the external names of the schema."""

    @pytest.mark.parametrize("path", PROMPTS, ids=lambda p: p.name)
    def test_prompt_uses_schema_names(self, path):
        s = sc.get_schema()
        text = path.read_text(encoding="utf-8")
        for canon, ext in s.keys.items():
            if canon != ext:
                assert f'"{canon}":' not in text, f'{path.name}: stale key "{canon}" (now "{ext}")'
        op_key = re.escape(s.keys["op"])
        for canon, ext in s.ops.items():
            if canon != ext:
                stale = re.search(rf'"{op_key}"\s*:\s*"{canon}"', text)
                assert not stale, f'{path.name}: stale action "{canon}" (now "{ext}")'
