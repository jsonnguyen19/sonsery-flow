"""Unit tests for core helpers not covered by the flow tests.

Covers:
- runctx/watcher.py: _declares_runctx_tool, _extract_payload_id, _build_output_obj.
- runctx/runner.py: _unlink_quiet, _will_need_tty.
- runctx/shell_runner.py: run_shell shell fallback (no shell found),
  WARN on register/mark_status failures.

All process spawning is stubbed — no real shell is required except for the
Linux fallback test, which patches build_shell_candidates to return fake argv.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

from runctx import runner as runner_mod
from runctx import shell_runner as sr
from runctx import watcher as watcher_mod

# ============================================================
# watcher: _declares_runctx_tool
# ============================================================


class TestDeclaresRunctxTool:
    @pytest.mark.parametrize(
        "text",
        [
            "id: 1\nop: shell\ncommands: [ls]",
            '{"id": 1, "op": "shell", "commands": ["ls"]}',
            '{"id":1,"op":"read","files":[{"path":"a"}]}',
            "```json\nid: 1\nop: write\nfiles: []\n```",
        ],
    )
    def test_recognized_in_first_lines(self, text: str):
        assert watcher_mod._declares_runctx_tool(text) is True

    def test_tool_declaration_after_maxlines_recognized(self):
        # Regression: optional top-level keys (id + maxLines) before the action key
        # push the action to line 4+. It must still be recognized, otherwise the
        # watcher silently ignores the payload.
        text = '{\n  "id": 1,\n  "maxLines": 1000,\n  "op": "shell",\n  "commands": ["ls"]\n}'
        assert watcher_mod._declares_runctx_tool(text) is True

    def test_tool_declaration_buried_deep_not_recognized(self):
        # Tool line is beyond TOOL_DECL_PREVIEW_LINES (12).
        text = "\n".join(f"line{i}" for i in range(1, 14)) + "\nop: shell"
        assert watcher_mod._declares_runctx_tool(text) is False

    def test_unknown_tool_rejected(self):
        assert watcher_mod._declares_runctx_tool("op: bogus") is False

    def test_empty(self):
        assert watcher_mod._declares_runctx_tool("") is False


# ============================================================
# watcher: _extract_payload_id
# ============================================================


class TestExtractPayloadId:
    def test_json_payload(self):
        text = '{"id": 42, "op": "shell", "commands": ["ls"]}'
        assert watcher_mod._extract_payload_id(text) == 42

    def test_yaml_payload(self):
        assert watcher_mod._extract_payload_id("id: 7\nop: shell") == 7

    def test_fenced_payload(self):
        text = "```json\nid: 5\nop: shell\n```"
        assert watcher_mod._extract_payload_id(text) == 5

    def test_missing_id_returns_none(self):
        assert watcher_mod._extract_payload_id("op: shell") is None

    def test_malformed_returns_none(self):
        assert watcher_mod._extract_payload_id("::: not yaml :::") is None

    def test_non_dict_yaml_returns_none(self):
        assert watcher_mod._extract_payload_id("just a string") is None


# ============================================================
# runner: _unlink_quiet / _will_need_tty
# ============================================================


class TestUnlinkQuiet:
    def test_existing_file_removed(self, tmp_path: Path):
        p = tmp_path / "f.txt"
        p.write_text("x", encoding="utf-8")
        runner_mod._unlink_quiet(str(p))
        assert not p.exists()

    def test_missing_file_noop(self, tmp_path: Path):
        # Should not raise.
        runner_mod._unlink_quiet(str(tmp_path / "missing"))


class TestWillNeedTty:
    def test_non_shell_payload_false(self):
        payload = '{"op": "read", "files": [{"path": "a"}]}'
        assert runner_mod._will_need_tty(payload) is False

    def test_shell_without_auth_cmd_false(self):
        payload = '{"op": "shell", "commands": ["echo hi"]}'
        assert runner_mod._will_need_tty(payload) is False

    def test_shell_with_auth_and_no_passphrase_true(self, monkeypatch: pytest.MonkeyPatch):
        payload = '{"op": "shell", "commands": ["git push"]}'
        monkeypatch.setattr(runner_mod.askpass, "is_auth_command", lambda c: True)
        monkeypatch.setattr(runner_mod.askpass, "get_passphrase", lambda: None)
        assert runner_mod._will_need_tty(payload) is True

    def test_shell_with_auth_and_passphrase_false(self, monkeypatch: pytest.MonkeyPatch):
        payload = '{"op": "shell", "commands": ["git push"]}'
        monkeypatch.setattr(runner_mod.askpass, "is_auth_command", lambda c: True)
        monkeypatch.setattr(runner_mod.askpass, "get_passphrase", lambda: "secret")
        assert runner_mod._will_need_tty(payload) is False

    def test_invalid_payload_returns_false(self):
        assert runner_mod._will_need_tty("::: not yaml :::") is False

    def test_non_dict_returns_false(self):
        assert runner_mod._will_need_tty("just a string") is False

    def test_commands_not_list_returns_false(self):
        payload = '{"op": "shell", "commands": "echo hi"}'
        assert runner_mod._will_need_tty(payload) is False

    def test_fenced_payload(self, monkeypatch: pytest.MonkeyPatch):
        payload = '```json\n{"op": "shell", "commands": ["git push"]}\n```'
        monkeypatch.setattr(runner_mod.askpass, "is_auth_command", lambda c: True)
        monkeypatch.setattr(runner_mod.askpass, "get_passphrase", lambda: None)
        assert runner_mod._will_need_tty(payload) is True


# ============================================================
# shell_runner: fallback + register/mark WARN
# ============================================================


class TestShellRunnerFallback:
    def test_no_shell_found_returns_127(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            sr,
            "build_shell_candidates",
            lambda cmd, needs_nvm=False: [["does-not-exist-1"], ["does-not-exist-2"]],
        )
        code, out = sr.run_shell("echo hi")
        assert code == 127
        assert "No shell found" in out

    def test_register_failure_warns_and_still_runs(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        def boom(*a: Any, **k: Any):
            raise RuntimeError("register failed")

        monkeypatch.setattr(sr.subruns, "register", boom)
        code, out = sr.run_shell("echo hi", sub_id="x:1")
        assert code == 0
        assert "hi" in out
        assert "register failed" in capsys.readouterr().out

    def test_mark_status_failure_warns(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        def boom(*a: Any, **k: Any):
            raise RuntimeError("mark failed")

        monkeypatch.setattr(sr.subruns, "mark_status", boom)
        code, out = sr.run_shell("echo hi", sub_id="x:1")
        assert code == 0
        assert "mark failed" in capsys.readouterr().out

    @pytest.mark.skipif(sys.platform == "win32", reason="POSIX-only interactive_tty branch")
    def test_interactive_tty_skips_registration(self, monkeypatch: pytest.MonkeyPatch):
        register_calls: list[Any] = []
        monkeypatch.setattr(sr.subruns, "register", lambda *a, **k: register_calls.append((a, k)))
        monkeypatch.setattr(sr.askpass, "is_auth_command", lambda c: True)
        monkeypatch.setattr(sr.askpass, "get_passphrase", lambda: None)
        # Echo returns normally; registration must be skipped because
        # interactive_tty=True on non-Windows auth commands.
        code, _ = sr.run_shell("echo hi", sub_id="x:1")
        assert code == 0
        assert register_calls == []
