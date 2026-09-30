"""Shared helpers for tool modules in runctx.tools.

- _run: run a subprocess with timeout, no console output, returns dict.
- _root_kind: read the 'root' param (package|project) from the request.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from ..constants import RPC_SUBPROCESS_TIMEOUT
from ..root import ROOT_PROJECT, normalize_root_kind
from ..root import get_root as _get_root


def _root_kind(params: dict[str, Any]) -> str:
    """Read the 'root' param. Returns 'package' or 'project' (default).

    Used by read tools that may serve tool resources (prompts/) — those must
    resolve against PACKAGE_ROOT instead of the project root (pwd/active-root).
    Any other value -> treated as 'project' (backward compatible).
    """
    return normalize_root_kind(params.get("root"))


def _run(args: list[str], cwd: Path | None = None) -> dict[str, Any]:
    """Run a subprocess with timeout. Returns {code, output, error?}."""
    try:
        proc = subprocess.run(
            args,
            cwd=str(cwd or _get_root(ROOT_PROJECT)),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=RPC_SUBPROCESS_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        return {"code": -1, "output": "", "error": f"timeout after {RPC_SUBPROCESS_TIMEOUT}s"}
    except FileNotFoundError as exc:
        return {"code": -1, "output": "", "error": f"command not found: {exc}"}

    output = proc.stdout
    if proc.stderr:
        output = output + proc.stderr if output else proc.stderr
    return {"code": proc.returncode, "output": output}
