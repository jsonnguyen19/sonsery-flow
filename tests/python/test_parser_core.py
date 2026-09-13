"""Test load_payload + process_payload trong runctx_core.py."""
import json

import pytest

import runctx_core as core


class TestLoadPayload:
    def test_json_payload(self):
        raw = '{"tool": "shell", "commands": ["ls"]}'
        assert core.load_payload(raw)["tool"] == "shell"

    def test_yaml_payload(self):
        raw = "tool: shell\ncommands:\n  - ls\n"
        assert core.load_payload(raw)["tool"] == "shell"

    def test_code_fence_wrapped(self):
        raw = '```json\n{"tool": "read"}\n```'
        assert core.load_payload(raw)["tool"] == "read"

    def test_invalid_payload_exits(self):
        with pytest.raises(SystemExit):
            core.load_payload("this is : not : valid : json")


class TestProcessPayload:
    def test_shell_dispatch(self, tmp_project):
        ok, data, err = core.process_payload({
            "tool": "shell", "commands": ["echo hi"]
        })
        assert ok is True
        assert err is None
        assert data[0]["exit_code"] == 0

    def test_shell_empty_commands_fails(self):
        ok, data, err = core.process_payload({"tool": "shell", "commands": []})
        assert ok is False
        assert "commands" in err.lower()

    def test_read_dispatch(self, sample_file):
        ok, data, err = core.process_payload({
            "tool": "read", "files": [{"path": sample_file.name}]
        })
        assert ok is True
        assert err is None

    def test_read_missing_returns_false(self):
        ok, data, err = core.process_payload({
            "tool": "read", "files": [{"path": "nope.txt"}]
        })
        assert ok is False
        assert err is not None

    def test_replace_dispatch(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("abc\n", encoding="utf-8")
        ok, data, err = core.process_payload({
            "tool": "replace",
            "files": [{"path": "f.txt", "search": "abc", "replace": "xyz"}],
        })
        assert ok is True
        assert p.read_text(encoding="utf-8") == "xyz\n"

    def test_write_dispatch(self, tmp_project):
        ok, data, err = core.process_payload({
            "tool": "write", "files": [{"path": "w.txt", "content": "x"}]
        })
        assert ok is True
        assert (tmp_project / "w.txt").exists()

    def test_unknown_tool_fails(self):
        ok, data, err = core.process_payload({"tool": "nonexistent"})
        assert ok is False

    def test_unknown_format_fails(self):
        ok, data, err = core.process_payload({"foo": "bar"})
        assert ok is False
        assert "Unknown" in err

    def test_old_edit_format_converts(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("hello\n", encoding="utf-8")
        ok, data, err = core.process_payload({
            "type": "edit",
            "edits": [{"path": "f.txt", "search": "hello", "replace": "bye"}],
        })
        assert ok is True
        assert p.read_text(encoding="utf-8") == "bye\n"

    def test_old_write_format_converts(self, tmp_project):
        ok, data, err = core.process_payload({
            "type": "write",
            "files": [{"file": "legacy.txt", "content": "legacy"}],
        })
        assert ok is True
        assert (tmp_project / "legacy.txt").exists()
