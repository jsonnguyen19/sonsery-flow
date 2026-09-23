"""Payload dispatcher: process_payload.

Giu nguyen hanh vi cu, bao gom `_internal` flag cho old format convert.

Dung dict-dispatch (khong phai if-else chain) cho de doc va de mo rong.
"""

from typing import Any, Callable, Dict, List, Optional, Tuple

from . import history as _history
from .handlers import handle_read, handle_replace, handle_shell, handle_write
from .readonly import (
    handle_get_global_access,
    handle_git,
    handle_git_root,
    handle_git_write,
    handle_list,
    handle_read_file,
    handle_roots,
    handle_search,
    handle_set_global_access,
    handle_stat,
)

__all__ = ["process_payload"]


# ============ TOOL DISPATCHERS ============
# Moi tool co 1 ham dispatch rieng, tra ve (success, data, error).

Result = Tuple[bool, List[Any], Optional[str]]


def _dispatch_shell(payload: Dict[str, Any]) -> Result:
    commands = payload.get("commands", [])
    if not commands:
        return False, [], "Shell tool requires 'commands' array"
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
        return False, [], "Read tool requires 'files' array or 'path' string"
    results = handle_read(files)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "Some files failed to read"


def _dispatch_replace(payload: Dict[str, Any]) -> Result:
    files = payload.get("files", [])
    if not files:
        return False, [], "Replace tool requires 'files' array"
    results = handle_replace(files)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "Some replacements failed"


def _dispatch_write(payload: Dict[str, Any]) -> Result:
    files = payload.get("files", [])
    if not files:
        return False, [], "Write tool requires 'files' array"
    results = handle_write(files)
    return True, results, None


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


def _dispatch_roots(payload: Dict[str, Any]) -> Result:
    results = handle_roots(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "roots failed"


def _dispatch_git_root(payload: Dict[str, Any]) -> Result:
    results = handle_git_root(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "git_root failed"


def _dispatch_get_global_access(payload: Dict[str, Any]) -> Result:
    results = handle_get_global_access(payload)
    return True, results, None


def _dispatch_set_global_access(payload: Dict[str, Any]) -> Result:
    results = handle_set_global_access(payload)
    all_success = all(r.get("success", False) for r in results)
    return all_success, results, None if all_success else "set_global_access failed"


# ============ HISTORY (RPC-only, khong di qua clipboard) ============


def _dispatch_get_history(payload: Dict[str, Any]) -> Result:
    limit = payload.get("limit", 50)
    offset = payload.get("offset", 0)
    try:
        limit = int(limit)
        offset = int(offset)
    except (TypeError, ValueError):
        return False, [], "get_history: 'limit'/'offset' phai la so nguyen"
    result = _history.list_rows(limit=limit, offset=offset)
    return True, [result], None


def _dispatch_get_history_detail(payload: Dict[str, Any]) -> Result:
    # Dung 'payload_id' thay vi 'id' vi RPC reservation: params.id bi cam
    # (tranh override correlation id o _flatten_request).
    raw_id = payload.get("payload_id")
    if not isinstance(raw_id, int):
        return False, [], "get_history_detail: 'payload_id' phai la so nguyen"
    ts = payload.get("ts")
    if ts is not None and not isinstance(ts, int):
        return False, [], "get_history_detail: 'ts' phai la so nguyen neu cung cap"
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
        return False, [], "set_history_cap: 'cap' phai la so nguyen"
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return False, [], "set_history_cap: 'cap' phai la so nguyen"
    clamped = _history.set_cap(value)
    return True, [{"ok": True, "cap": clamped}], None


_TOOL_HANDLERS: Dict[str, Callable[[Dict[str, Any]], Result]] = {
    "shell": _dispatch_shell,
    "read": _dispatch_read,
    "replace": _dispatch_replace,
    "write": _dispatch_write,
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
    "get_global_access": _dispatch_get_global_access,
    "set_global_access": _dispatch_set_global_access,
    # History (RPC-only, khong di qua clipboard)
    "get_history": _dispatch_get_history,
    "get_history_detail": _dispatch_get_history_detail,
    "clear_history": _dispatch_clear_history,
    "set_history_cap": _dispatch_set_history_cap,
}


# ============ MAIN DISPATCHER ============


def process_payload(payload: Dict[str, Any], *, _internal: bool = False) -> Result:
    """
    Process a runctx payload and return structured result.
    Returns: (success, data_items, error_message)

    _internal=True khi duoc goi tu convert format cu -> bo qua check id.
    """
    try:
        tool = payload.get("tool")

        # New format: tool-based
        if tool in _TOOL_HANDLERS:
            # Validate 'id' (skip khi convert noi bo)
            if not _internal:
                if "id" not in payload:
                    return False, [], "Payload must include an 'id' field"
                if not isinstance(payload["id"], int):
                    return False, [], "Payload 'id' must be an integer"
            return _TOOL_HANDLERS[tool](payload)

        return False, [], "Unknown payload format. Missing 'tool' field."

    except Exception as e:
        return False, [], str(e)
