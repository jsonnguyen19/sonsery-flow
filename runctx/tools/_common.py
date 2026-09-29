"""Helper dung chung cho cac tool module trong runctx.tools.

- _run: chay subprocess co timeout, khong print console, tra dict.
- _root_kind: doc param 'root' (package|project) tu request.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from ..constants import RPC_SUBPROCESS_TIMEOUT
from ..root import get_project_root as _get_project_root


def _root_kind(params: dict[str, Any]) -> str:
    """Doc param 'root' tu request. Tra 'package' hoac 'project' (mac dinh).

    Dung cho cac tool doc co the phuc vu tai nguyen cua tool (prompts/) —
    phai resolve theo PACKAGE_ROOT thay vi project root (pwd/active-root).
    Gia tri la khac → coi nhu 'project' (backward-compat).
    """
    value = params.get("root")
    return "package" if value == "package" else "project"


def _run(args: list[str], cwd: Path | None = None) -> dict[str, Any]:
    """Chay subprocess co timeout. Tra {code, output, error?}."""
    try:
        proc = subprocess.run(
            args,
            cwd=str(cwd or _get_project_root()),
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
