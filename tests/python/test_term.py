# Tests for the interactive terminal RPC tools (term / term_kill).
# Pro-only: this file and the term code are stripped from the Community build.

from __future__ import annotations

import sys
import threading
import time

import pytest

from runctx import subruns, term_runner
from runctx.rpc import handle_rpc_request

EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"


@pytest.fixture(autouse=True)
def _isolate_subruns(isolated_state, monkeypatch):
    """Isolate the subrun registry files per test.

    Pro-only: subruns.py imports SUBUNS_* from constants at module load, so
    root_module patching alone does not redirect the registry. Community
    conftest.py must stay identical between editions, so this isolation lives
    here (this whole file is stripped from the Community build).
    """
    from runctx import subruns as subruns_module

    tmp = isolated_state["dir"]
    monkeypatch.setattr(subruns_module, "SUBUNS_FILE", tmp / "watchctx.subruns.json")
    monkeypatch.setattr(subruns_module, "SUBUNS_LOCK_FILE", tmp / "watchctx.subruns.lock")
    monkeypatch.setattr(subruns_module, "SUBUNS_TMP_FILE", tmp / "watchctx.subruns.json.tmp")
    return isolated_state


def _rpc(tool, params, origin=EXT_ORIGIN):
    return handle_rpc_request({"id": 1, "tool": tool, "params": params}, origin=origin)


# ---------- run_term ----------


def test_run_term_stdout_and_exit_zero():
    r = term_runner.run_term("echo hi")
    assert r["code"] == 0
    assert r["stdout"].strip() == "hi"
    assert r["stderr"] == ""
    assert r["timed_out"] is False
    assert r["sub_id"]


def test_run_term_stderr_and_nonzero_exit():
    # Windows runs PowerShell (see runctx/platform/shell.py), POSIX runs sh-like shells.
    if sys.platform == "win32":
        cmd = "[Console]::Error.WriteLine('err'); exit 3"
    else:
        cmd = "echo err 1>&2; exit 3"
    r = term_runner.run_term(cmd)
    assert r["code"] == 3
    assert "err" in r["stderr"]


def test_run_term_uses_client_sub_id():
    r = term_runner.run_term("true", sub_id="client-sub-1")
    assert r["sub_id"] == "client-sub-1"


def test_run_term_timeout():
    r = term_runner.run_term("sleep 10", timeout_ms=300)
    assert r["timed_out"] is True
    assert r["code"] != 0


def test_run_term_inherits_parent_env(monkeypatch):
    monkeypatch.setenv("RUNCTX_TEST_VAR", "xyz")
    cmd = "echo $env:RUNCTX_TEST_VAR" if sys.platform == "win32" else "echo $RUNCTX_TEST_VAR"
    r = term_runner.run_term(cmd)
    assert r["stdout"].strip() == "xyz"


@pytest.mark.parametrize("cmd", ["", "   ", "x" * (term_runner.MAX_CMD_LEN + 1)])
def test_run_term_rejects_bad_cmd(cmd):
    with pytest.raises(term_runner.TermError):
        term_runner.run_term(cmd)


def test_run_term_rejects_cwd_outside_workspace():
    with pytest.raises(term_runner.TermError):
        term_runner.run_term("pwd", cwd="/")


def test_run_term_rejects_bad_timeout():
    with pytest.raises(term_runner.TermError):
        term_runner.run_term("true", timeout_ms=-1)


# ---------- kill ----------


def test_kill_term_not_found():
    assert term_runner.kill_term("does-not-exist") == {"ok": False, "reason": "not_found"}


def test_kill_term_stops_running_command():
    out = {}
    t = threading.Thread(
        target=lambda: out.update(term_runner.run_term("sleep 30", sub_id="kill-me"))
    )
    t.start()
    deadline = time.monotonic() + 5
    while subruns.get_one("kill-me") is None and time.monotonic() < deadline:
        time.sleep(0.05)
    assert subruns.get_one("kill-me") is not None
    assert term_runner.kill_term("kill-me")["ok"] is True
    t.join(timeout=10)
    assert not t.is_alive(), (out, subruns.get_one("kill-me"))
    assert out["code"] != 0
    assert out["duration_ms"] < 20000


# ---------- RPC gate ----------


def test_rpc_term_ok_from_extension_origin():
    status, body = _rpc("term", {"cmd": "echo hi"})
    assert status == 200
    assert body["success"] is True
    assert body["data"][0]["stdout"].strip() == "hi"


def test_rpc_term_accepts_firefox_extension_origin():
    status, body = _rpc("term", {"cmd": "true"}, origin="moz-extension://abc")
    assert status == 200
    assert body["success"] is True


@pytest.mark.parametrize(
    "origin",
    [None, "", "https://claude.ai", "https://chatgpt.com", "null", "http://localhost:3000"],
)
@pytest.mark.parametrize("tool", ["term", "term_kill"])
def test_rpc_term_rejects_non_extension_origin(tool, origin):
    status, body = _rpc(tool, {"cmd": "echo hi", "sub_id": "x"}, origin=origin)
    assert status == 403
    assert "extension origin" in body["error"]


def test_rpc_term_empty_cmd_fails_cleanly():
    status, body = _rpc("term", {"cmd": "  "})
    assert status == 200
    assert body["success"] is False


def test_rpc_term_cwd_outside_workspace_fails():
    status, body = _rpc("term", {"cmd": "pwd", "cwd": "/"})
    assert status == 200
    assert body["success"] is False


def test_rpc_term_kill_not_found():
    status, body = _rpc("term_kill", {"sub_id": "nope"})
    assert status == 200
    assert body["success"] is False


def test_rpc_other_tools_not_gated_by_origin():
    status, _ = _rpc("get_history", {}, origin="https://claude.ai")
    assert status != 403
