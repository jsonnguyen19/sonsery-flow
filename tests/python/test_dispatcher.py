"""Unit tests for runctx/dispatcher.py.

Coverage: process_payload (id validation, unknown tool, exception swallow) +
validation branches of each `_dispatch_*` (missing params, type-check, fallback
message). Heavy handlers (shell/read/replace/write/git/...) are stubbed so the
test focuses on dispatch logic + error shaping.

No real IO, no git/network calls.
"""

from __future__ import annotations

from typing import Any

import pytest

from runctx import dispatcher as d
from runctx import history as history_mod

# ============ process_payload shell ============


class TestProcessPayloadCore:
    def test_unknown_format_returns_error(self):
        ok, data, err = d.process_payload({"tool": "bogus"})
        assert ok is False
        assert data == []
        assert "Unknown" in err or "unknown" in err

    def test_missing_id_rejected(self):
        ok, data, err = d.process_payload({"tool": "write", "files": []})
        assert ok is False
        assert "id" in err

    def test_non_int_id_rejected(self):
        ok, data, err = d.process_payload({"id": "abc", "tool": "write", "files": []})
        assert ok is False
        assert "integer" in err

    def test_internal_skips_id_validation(self, monkeypatch: pytest.MonkeyPatch):
        # 'write' handler that always succeeds; without _internal the missing
        # 'id' would be rejected, with _internal it goes straight through.
        handlers = dict(d._TOOL_HANDLERS)
        handlers["write"] = lambda payload: (True, [{"ok": True}], None)
        monkeypatch.setattr(d, "_TOOL_HANDLERS", handlers)
        ok, data, err = d.process_payload({"tool": "write", "files": []}, _internal=True)
        assert ok is True
        assert err is None
        assert data == [{"ok": True}]

    def test_exception_in_handler_is_swallowed(self, monkeypatch: pytest.MonkeyPatch):
        def boom(payload: dict[str, Any]):
            raise RuntimeError("kaboom")

        handlers = dict(d._TOOL_HANDLERS)
        handlers["write"] = boom
        monkeypatch.setattr(d, "_TOOL_HANDLERS", handlers)
        ok, data, err = d.process_payload({"id": 1, "tool": "write", "files": []})
        assert ok is False
        assert data == []
        assert "kaboom" in err


# ============ shell / read / replace / write ============


class TestShellReadReplaceWrite:
    def test_shell_missing_commands(self):
        ok, data, err = d._dispatch_shell({"id": 1})
        assert ok is False
        assert "commands" in err

    def test_shell_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_shell", lambda cmds, payload_id, mode: [{"ok": True}])
        ok, data, err = d._dispatch_shell({"id": 1, "commands": ["ls"]})
        assert ok is True
        assert err is None

    def test_read_single_path_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_read_file", lambda p: [{"success": True}])
        ok, data, err = d._dispatch_read({"path": "a.py"})
        assert ok is True
        assert err is None

    def test_read_single_path_fail(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_read_file", lambda p: [{"success": False}])
        ok, _, err = d._dispatch_read({"path": "a.py"})
        assert ok is False
        assert "read failed" in err

    def test_read_files_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_read", lambda files: [{"success": True}])
        ok, _, err = d._dispatch_read({"files": [{"path": "a"}]})
        assert ok is True
        assert err is None

    def test_read_files_partial_fail(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_read", lambda files: [{"success": True}, {"success": False}])
        ok, _, err = d._dispatch_read({"files": [{"path": "a"}, {"path": "b"}]})
        assert ok is False
        assert "Some files" in err

    def test_read_missing_all(self):
        ok, _, err = d._dispatch_read({})
        assert ok is False
        assert "files" in err

    def test_replace_missing_files(self):
        ok, _, err = d._dispatch_replace({})
        assert ok is False
        assert "files" in err

    def test_replace_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_replace", lambda files: [{"success": True}])
        ok, _, err = d._dispatch_replace({"files": [{}]})
        assert ok is True
        assert err is None

    def test_replace_fail(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_replace", lambda files: [{"success": False}])
        ok, _, err = d._dispatch_replace({"files": [{}]})
        assert ok is False
        assert "replacements" in err

    def test_write_missing_files(self):
        ok, _, err = d._dispatch_write({})
        assert ok is False
        assert "files" in err

    def test_write_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(d, "handle_write", lambda files: [{"success": True}])
        ok, _, err = d._dispatch_write({"files": [{}]})
        assert ok is True
        assert err is None


# ============ git/stat/list/tree/search/grep/roots ============


class TestReadOnlyDispatchers:
    @pytest.mark.parametrize(
        "fn_name,handler_name,payload,ok_msg,fail_msg",
        [
            ("_dispatch_git", "handle_git", {"action": "status"}, None, "git command"),
            (
                "_dispatch_git_write",
                "handle_git_write",
                {"action": "stage", "path": "a"},
                None,
                "git write",
            ),
            ("_dispatch_stat", "handle_stat", {"path": "a"}, None, "stat"),
            ("_dispatch_list", "handle_list", {}, None, "list"),
            ("_dispatch_tree", "handle_list", {}, None, "tree"),
            ("_dispatch_search", "handle_search", {"query": "x"}, None, "search"),
            ("_dispatch_grep", "handle_search", {"query": "x"}, None, "grep"),
            ("_dispatch_pwd", "handle_pwd", {}, None, "pwd"),
            ("_dispatch_roots", "handle_roots", {}, None, "roots"),
            ("_dispatch_git_root", "handle_git_root", {}, None, "git_root"),
        ],
    )
    def test_ok_and_fail(
        self,
        monkeypatch: pytest.MonkeyPatch,
        fn_name: str,
        handler_name: str,
        payload: dict[str, Any],
        ok_msg: Any,
        fail_msg: str,
    ):
        monkeypatch.setattr(d, handler_name, lambda p: [{"success": True}])
        ok, _, err = getattr(d, fn_name)(dict(payload))
        assert ok is True
        assert err is None

        monkeypatch.setattr(d, handler_name, lambda p: [{"success": False}])
        ok, _, err = getattr(d, fn_name)(dict(payload))
        assert ok is False
        assert fail_msg in err

    def test_list_sets_recursive_false(self, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}

        def fake(params):
            captured.update(params)
            return [{"success": True}]

        monkeypatch.setattr(d, "handle_list", fake)
        d._dispatch_list({})
        assert captured["recursive"] is False

    def test_tree_sets_recursive_true(self, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}

        def fake(params):
            captured.update(params)
            return [{"success": True}]

        monkeypatch.setattr(d, "handle_list", fake)
        d._dispatch_tree({})
        assert captured["recursive"] is True

    def test_search_sets_mode_content_default(self, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}

        def fake(params):
            captured.update(params)
            return [{"success": True}]

        monkeypatch.setattr(d, "handle_search", fake)
        d._dispatch_search({})
        assert captured["mode"] == "content"

    def test_grep_forces_mode_content(self, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}

        def fake(params):
            captured.update(params)
            return [{"success": True}]

        monkeypatch.setattr(d, "handle_search", fake)
        d._dispatch_grep({"mode": "filename"})
        assert captured["mode"] == "content"


# ============ term / term_kill ============


class TestTermDispatchers:
    def test_term_missing_cmd(self):
        ok, _, err = d._dispatch_term({})
        assert ok is False
        assert "cmd" in err

    def test_term_non_string_cmd(self):
        ok, _, err = d._dispatch_term({"cmd": 123})
        assert ok is False
        assert "cmd" in err

    def test_term_whitespace_cmd(self):
        ok, _, err = d._dispatch_term({"cmd": "   "})
        assert ok is False

    def test_term_success_appends_history(self, monkeypatch: pytest.MonkeyPatch):
        from runctx import term_runner as tr

        class TermError(Exception):
            def __init__(self, message: str):
                self.message = message

        monkeypatch.setattr(tr, "TermError", TermError, raising=False)
        monkeypatch.setattr(
            tr,
            "run_term",
            lambda cmd, cwd=None, timeout_ms=None, sub_id=None: {
                "code": 0,
                "stdout": "hi",
                "stderr": "",
                "duration_ms": 5,
            },
            raising=False,
        )
        appended: list[dict[str, Any]] = []
        monkeypatch.setattr(history_mod, "append", lambda **kw: appended.append(kw))

        ok, data, err = d._dispatch_term({"cmd": "echo hi"})
        assert ok is True
        assert err is None
        assert len(appended) == 1
        assert appended[0]["status"] == "success"

    def test_term_kill_missing_sub_id(self):
        ok, _, err = d._dispatch_term_kill({})
        assert ok is False
        assert "sub_id" in err

    def test_term_kill_ok(self, monkeypatch: pytest.MonkeyPatch):
        from runctx import term_runner as tr

        class TermError(Exception):
            def __init__(self, message: str):
                self.message = message

        monkeypatch.setattr(tr, "TermError", TermError, raising=False)
        monkeypatch.setattr(tr, "kill_term", lambda sid: {"ok": True}, raising=False)
        ok, _, err = d._dispatch_term_kill({"sub_id": "x:0"})
        assert ok is True
        assert err is None

    def test_term_kill_not_ok(self, monkeypatch: pytest.MonkeyPatch):
        from runctx import term_runner as tr

        class TermError(Exception):
            def __init__(self, message: str):
                self.message = message

        monkeypatch.setattr(tr, "TermError", TermError, raising=False)
        monkeypatch.setattr(
            tr, "kill_term", lambda sid: {"ok": False, "reason": "gone"}, raising=False
        )
        ok, _, err = d._dispatch_term_kill({"sub_id": "x:0"})
        assert ok is False
        assert "gone" in err


# ============ history dispatchers ============


class TestHistoryDispatchers:
    def test_get_history_defaults(self, monkeypatch: pytest.MonkeyPatch):
        captured: dict[str, Any] = {}

        def fake(limit, offset, chat_id):
            captured.update(limit=limit, offset=offset, chat_id=chat_id)
            return {"rows": []}

        monkeypatch.setattr(history_mod, "list_rows", fake)
        ok, data, err = d._dispatch_get_history({})
        assert ok is True
        assert captured == {"limit": 50, "offset": 0, "chat_id": None}
        assert data == [{"rows": []}]

    def test_get_history_bad_limit(self):
        ok, _, err = d._dispatch_get_history({"limit": "x"})
        assert ok is False
        assert "integer" in err

    def test_get_history_bad_chat_id(self):
        ok, _, err = d._dispatch_get_history({"chat_id": 123})
        assert ok is False
        assert "chat_id" in err

    def test_get_history_detail_missing_payload_id(self):
        ok, _, err = d._dispatch_get_history_detail({})
        assert ok is False
        assert "payload_id" in err

    def test_get_history_detail_bad_ts(self):
        ok, _, err = d._dispatch_get_history_detail({"payload_id": 1, "ts": "x"})
        assert ok is False
        assert "ts" in err

    def test_get_history_detail_not_found(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(history_mod, "get_row", lambda pid, ts=None: None)
        ok, data, err = d._dispatch_get_history_detail({"payload_id": 1})
        assert ok is False
        assert err == "history row not found"
        assert data[0]["ok"] is False

    def test_get_history_detail_found(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(history_mod, "get_row", lambda pid, ts=None: {"id": pid})
        ok, data, err = d._dispatch_get_history_detail({"payload_id": 1})
        assert ok is True
        assert data[0]["ok"] is True

    def test_clear_history(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(history_mod, "clear", lambda: 7)
        ok, data, err = d._dispatch_clear_history({})
        assert ok is True
        assert data == [{"ok": True, "removed": 7}]

    def test_set_history_cap_rejects_bool(self):
        ok, _, err = d._dispatch_set_history_cap({"cap": True})
        assert ok is False

    def test_set_history_cap_rejects_non_int(self):
        ok, _, err = d._dispatch_set_history_cap({"cap": "abc"})
        assert ok is False

    def test_set_history_cap_ok(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(history_mod, "set_cap", lambda n: 999)
        ok, data, err = d._dispatch_set_history_cap({"cap": 500})
        assert ok is True
        assert data == [{"ok": True, "cap": 999}]
