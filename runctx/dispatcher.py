"""Payload dispatcher: process_payload.

Keeps the previous behavior intact, including the `_internal` flag for old format convert.

Uses dict-dispatch (not an if-else chain) for readability and extensibility.
"""

from typing import Any, Callable, Dict, List, Optional, Tuple

from . import history as _history
from .constants import PAYLOAD_KEY
from .handlers import handle_delete, handle_read, handle_replace, handle_shell, handle_write
from .schema import ext_key, ext_op_key
from .tools import (
    handle_git,
    handle_git_root,
    handle_git_write,
    handle_list,
    handle_pwd,
    handle_read_file,
    handle_roots,
    handle_search,
    handle_stat,
)

__all__ = ["process_payload"]


# ============ TOOL DISPATCHERS ============
# Each tool has its own dispatch function, returning (success, data, error).

Result = Tuple[bool, List[Any], Optional[str]]


def _dispatch_shell(payload: Dict[str, Any]) -> Result:
    commands = payload.get("commands", [])
    if not commands:
        return False, [], f"Shell tool requires '{ext_key('commands')}' array"
    mode = payload.get("mode", "sequential")
    payload_id = payload.get("id")
    results = handle_shell(commands, payload_id=payload_id, mode=mode)
    return True, results, None


def _dispatch_read(payload: Dict[str, Any]) -> Result:
    if "path" in payload and "files" not in payload:
        results = handle_read_file(payload)
        all_success = all(r.get("success", False) for r in results)
        return all_success, results, None if all_success else "read failed"
    files = payload.get("files", [])
    if not files:
        return False, [], f"Read tool requires '{ext_key('files')}' array or 'path' string"
    results = handle_read(files)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "Some files failed to read"


def _dispatch_replace(payload: Dict[str, Any]) -> Result:
    files = payload.get("files", [])
    if not files:
        return False, [], f"Replace tool requires '{ext_key('files')}' array"
    results = handle_replace(files)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "Some replacements failed"


def _dispatch_write(payload: Dict[str, Any]) -> Result:
    files = payload.get("files", [])
    if not files:
        return False, [], f"Write tool requires '{ext_key('files')}' array"
    results = handle_write(files)
    return True, results, None


def _dispatch_delete(payload: Dict[str, Any]) -> Result:
    files = payload.get("files", [])
    if not files:
        return False, [], f"Delete tool requires '{ext_key('files')}' array"
    results = handle_delete(files)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "Some deletes failed"


def _dispatch_git(payload: Dict[str, Any]) -> Result:
    results = handle_git(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "git command failed"


def _dispatch_git_write(payload: Dict[str, Any]) -> Result:
    results = handle_git_write(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "git write failed"


def _dispatch_stat(payload: Dict[str, Any]) -> Result:
    results = handle_stat(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "stat failed"


def _dispatch_list(payload: Dict[str, Any]) -> Result:
    params = dict(payload)
    params.setdefault("recursive", False)
    results = handle_list(params)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "list failed"


def _dispatch_tree(payload: Dict[str, Any]) -> Result:
    params = dict(payload)
    params["recursive"] = True
    results = handle_list(params)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "tree failed"


def _dispatch_search(payload: Dict[str, Any]) -> Result:
    params = dict(payload)
    params.setdefault("mode", "content")
    results = handle_search(params)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "search failed"


def _dispatch_grep(payload: Dict[str, Any]) -> Result:
    params = dict(payload)
    params["mode"] = "content"
    results = handle_search(params)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "grep failed"


def _dispatch_pwd(payload: Dict[str, Any]) -> Result:
    results = handle_pwd(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "pwd failed"


def _dispatch_roots(payload: Dict[str, Any]) -> Result:
    results = handle_roots(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "roots failed"


def _dispatch_git_root(payload: Dict[str, Any]) -> Result:
    results = handle_git_root(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "git_root failed"


# ============ HISTORY (RPC-only, does not go through the clipboard) ============


# @runctx-pro-block:term begin
def _dispatch_term(payload: Dict[str, Any]) -> Result:
    """Interactive terminal tool (RPC-only, auth-gated upstream).

    Params: {cmd, cwd?, timeout_ms?, sub_id?}. Response is a single
    item with {code, stdout, stderr, duration_ms, sub_id, killed, timed_out}.

    History side-effect: each run appends one row tagged '[term]' so the
    History tab shows the command + result like any other payload run. The
    chat_id is left None (term runs are not tied to an AI conversation).
    """
    from .term_runner import TermError, run_term

    cmd = payload.get("cmd")
    if not isinstance(cmd, str) or not cmd.strip():
        return False, [], "term: 'cmd' must be a non-empty string"
    try:
        result = run_term(
            cmd,
            cwd=payload.get("cwd"),
            timeout_ms=payload.get("timeout_ms"),
            sub_id=payload.get("sub_id"),
        )
    except TermError as exc:
        return False, [], f"term: {exc.message}"
    # History side-effect (best-effort: append() swallows IO errors).
    try:
        out = (result.get("stdout") or "").strip()
        err = (result.get("stderr") or "").strip()
        preview = (out + ("\n" + err if err else "")).strip()
        _history.append(
            payload_id=None,
            tool="term",
            payload_preview=f"[term] {cmd}",
            result_preview=preview or f"exit {result.get('code')}",
            status="success" if result.get("code") == 0 else "error",
            duration_ms=int(result.get("duration_ms") or 0),
        )
    except Exception:
        pass
    return True, [result], None


def _dispatch_term_kill(payload: Dict[str, Any]) -> Result:
    sub_id = payload.get("sub_id")
    if not isinstance(sub_id, str) or not sub_id:
        return False, [], "term_kill: 'sub_id' must be a non-empty string"
    from .term_runner import TermError, kill_term

    try:
        result = kill_term(sub_id)
    except TermError as exc:
        return False, [], f"term_kill: {exc.message}"
    ok = bool(result.get("ok"))
    return ok, [result], None if ok else result.get("reason", "kill failed")


# @runctx-pro-block:term end


def _dispatch_get_history(payload: Dict[str, Any]) -> Result:
    limit = payload.get("limit", 50)
    offset = payload.get("offset", 0)
    chat_id = payload.get("chat_id")
    try:
        limit = int(limit)
        offset = int(offset)
    except (TypeError, ValueError):
        return False, [], "get_history: 'limit'/'offset' must be integers"
    if chat_id is not None and not isinstance(chat_id, str):
        return False, [], "get_history: 'chat_id' must be a string when provided"
    result = _history.list_rows(limit=limit, offset=offset, chat_id=chat_id)
    return True, [result], None


def _dispatch_get_history_detail(payload: Dict[str, Any]) -> Result:
    # Uses 'payload_id' instead of 'id' because of the RPC reservation: params.id
    # is forbidden (avoid overriding the correlation id in _flatten_request).
    raw_id = payload.get("payload_id")
    if not isinstance(raw_id, int):
        return False, [], "get_history_detail: 'payload_id' must be an integer"
    ts = payload.get("ts")
    if ts is not None and not isinstance(ts, int):
        return False, [], "get_history_detail: 'ts' must be an integer when provided"
    row = _history.get_row(raw_id, ts=ts)
    if row is None:
        return False, [{"ok": False, "error": "history row not found"}], "history row not found"
    return True, [{"ok": True, "row": row}], None


def _dispatch_clear_history(payload: Dict[str, Any]) -> Result:
    removed = _history.clear()
    return True, [{"ok": True, "removed": removed}], None


def _dispatch_set_history_cap(payload: Dict[str, Any]) -> Result:
    raw = payload.get("cap")
    if raw is None or isinstance(raw, bool):
        return False, [], "set_history_cap: 'cap' must be an integer"
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return False, [], "set_history_cap: 'cap' must be an integer"
    clamped = _history.set_cap(value)
    return True, [{"ok": True, "cap": clamped}], None


_TOOL_HANDLERS: Dict[str, Callable[[Dict[str, Any]], Result]] = {
    "shell": _dispatch_shell,
    "read": _dispatch_read,
    "replace": _dispatch_replace,
    "write": _dispatch_write,
    "delete": _dispatch_delete,
    # Read-only tools (RPC)
    "git": _dispatch_git,
    "git_write": _dispatch_git_write,
    "stat": _dispatch_stat,
    "list": _dispatch_list,
    "tree": _dispatch_tree,
    "search": _dispatch_search,
    "grep": _dispatch_grep,
    "roots": _dispatch_roots,
    "git_root": _dispatch_git_root,
    "pwd": _dispatch_pwd,
    # @runctx-pro-block:term begin
    "term": _dispatch_term,
    "term_kill": _dispatch_term_kill,
    # @runctx-pro-block:term end
    # History (RPC-only, does not go through the clipboard)
    "get_history": _dispatch_get_history,
    "get_history_detail": _dispatch_get_history_detail,
    "clear_history": _dispatch_clear_history,
    "set_history_cap": _dispatch_set_history_cap,
}


# ============ MAIN DISPATCHER ============


def process_payload(payload: Dict[str, Any], *, _internal: bool = False) -> Result:
    """
    Process a runctx payload and return a structured result.
    Returns: (success, data_items, error_message)

    _internal=True when called from the old format convert -> skips the id check.
    """
    try:
        tool = payload.get(PAYLOAD_KEY)

        # New format: tool-based
        if tool in _TOOL_HANDLERS:
            # Validate 'id' (skip during internal convert)
            if not _internal:
                if "id" not in payload:
                    return False, [], "Payload must include an 'id' field"
                if not isinstance(payload["id"], int):
                    return False, [], "Payload 'id' must be an integer"
            return _TOOL_HANDLERS[tool](payload)

        return False, [], f"Unknown payload format. Missing '{ext_op_key()}' field."

    except Exception as e:
        return False, [], str(e)
