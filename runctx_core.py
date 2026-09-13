#!/usr/bin/env python3
"""
SONSERY RUNCTX CORE ENGINE - FACADE

Toan bo logic da duoc tach sang package `runctx`. File nay chi con
re-export public API cu (giu nguyen cho tests + extension + setup.py)
va chay entry point khi goi truc tiep nhu CLI.

- `python3 runctx_core.py <input> <output>` van hoat dong nhu cu.
- `import runctx_core as core` van co day du cac ten ham cu.
"""

from runctx.constants import (
    EXCLUDED_GLOBS,
    MAX_COMMAND_OUTPUT_CHARS,
    MAX_FILE_CHARS,
)
from runctx.core_main import main
from runctx.dispatcher import process_batch, process_payload
from runctx.handlers import (
    handle_read,
    handle_replace,
    handle_shell,
    handle_write,
)
from runctx.payload import load_payload
from runctx.shell_runner import run_args, run_shell
from runctx.utils.fence import strip_code_fence
from runctx.utils.fs import (
    read_file_range,
    read_text,
    safe_path,
    write_text,
)
from runctx.utils.output import normalize_output

__all__ = [
    "EXCLUDED_GLOBS",
    "MAX_COMMAND_OUTPUT_CHARS",
    "MAX_FILE_CHARS",
    "handle_read",
    "handle_replace",
    "handle_shell",
    "handle_write",
    "load_payload",
    "main",
    "normalize_output",
    "process_batch",
    "process_payload",
    "read_file_range",
    "read_text",
    "run_args",
    "run_shell",
    "safe_path",
    "strip_code_fence",
    "write_text",
]


if __name__ == "__main__":
    main()
