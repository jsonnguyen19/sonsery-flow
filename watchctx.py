#!/usr/bin/env python3
"""
WATCHCTX - FACADE

Toan bo logic da duoc tach sang package `runctx`. File nay chi con
re-export public API cu (giu nguyen cho tests + extension) va chay
entry point khi goi truc tiep.

- `python3 watchctx.py` van hoat dong nhu cu.
- `import watchctx` van co day du cac ten ham cu (ke ca globals
  `latest_result`, `latest_result_hash`, `clipboard_event_queue`).
"""

from pathlib import Path

from runctx.bridge import BridgeHandler, start_bridge_server
from runctx.clipboard import (
    _get_clipboard_linux,
    _get_clipboard_macos,
    _get_clipboard_windows,
    _set_clipboard_linux,
    _set_clipboard_macos,
    _set_clipboard_windows,
    get_clipboard,
    set_clipboard,
    start_clipboard_listener,
)
from runctx.clipboard.windows import clipboard_event_queue
from runctx.constants import (
    BRIDGE_HOST,
    BRIDGE_PORT,
    CONFIG_APP_NAME,
    CONFIG_DIR_NAME,
    RPC_TOOLS,
    RUNCTX_TOOLS,
)
from runctx.payload import invalid_result, parse_runctx_payload
from runctx.rpc import handle_rpc_request, validate_request_only
from runctx.runner import run_runctx
from runctx.state import (
    consume_latest_result,
    get_latest_result_payload,
    latest_result,
    latest_result_hash,
    latest_result_lock,
    set_latest_result,
)
from runctx.utils.fence import extract_code_fence
from runctx.utils.hash import read_hash, sha, write_hash
from runctx.utils.process import is_process_running, shutdown_old_watchctx
from runctx.watcher import main

__all__ = [
    # constants
    "BRIDGE_HOST",
    "BRIDGE_PORT",
    "CONFIG_APP_NAME",
    "CONFIG_DIR_NAME",
    "RPC_TOOLS",
    "RUNCTX_TOOLS",
    # bridge
    "BridgeHandler",
    "handle_rpc_request",
    "start_bridge_server",
    "validate_request_only",
    # clipboard
    "_get_clipboard_linux",
    "_get_clipboard_macos",
    "_get_clipboard_windows",
    "_set_clipboard_linux",
    "_set_clipboard_macos",
    "_set_clipboard_windows",
    "clipboard_event_queue",
    "get_clipboard",
    "set_clipboard",
    "start_clipboard_listener",
    # payload / fence
    "extract_code_fence",
    "invalid_result",
    "parse_runctx_payload",
    # runner
    "run_runctx",
    # state
    "consume_latest_result",
    "get_latest_result_payload",
    "latest_result",
    "latest_result_hash",
    "latest_result_lock",
    "set_latest_result",
    # utils
    "is_process_running",
    "read_hash",
    "sha",
    "shutdown_old_watchctx",
    "write_hash",
    # watcher
    "main",
    # module-level paths
    "CONFIG_DIR",
    "STATE_DIR",
    "LAST_INPUT_HASH_FILE",
    "LAST_OUTPUT_HASH_FILE",
    "PID_FILE",
    "PWD_FILE",
]


# ==== Backward-compat module-level paths (tests co the tham chieu) ====
CONFIG_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME
STATE_DIR = CONFIG_DIR / ".state"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"
PID_FILE = STATE_DIR / "watchctx.pid"
PWD_FILE = STATE_DIR / "watchctx.pwd"


if __name__ == "__main__":
    raise SystemExit(main())
