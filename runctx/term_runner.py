"""Interactive terminal exec for the Bridge RPC `term` tool.

Separate from shell_runner.run_shell (clipboard watcher flow) because:
- The RPC path is user-driven (popup side panel), not payload-driven.
- Requires a stricter execution contract: cwd jail, hard timeout, kill
  process-group, structured {code, stdout, stderr, duration_ms, sub_id,
  killed, timed_out} response.
- Does not touch the clipboard / history / watcher.

Registered in the subrun registry so /subruns/kill + the Sub-runs panel keep
working identically. Uses the same platform spawn_kwargs / shell builder.

Security note: this module assumes the caller (rpc.py) has ALREADY verified
the extension Origin. It does not re-check auth.
"""

from __future__ import annotations

import os
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

from . import subruns
from .platform import get_pgid, spawn_kwargs
from .platform.process import SIGKILL, SIGTERM
from .platform.shell import build_shell_candidates
from .platform.system import is_windows
from .root import ROOT_PROJECT, get_root

# Hard limits.
DEFAULT_TIMEOUT_MS = 30_000
MAX_TIMEOUT_MS = 120_000
MAX_CMD_LEN = 4000
# Output cap: truncate stdout/stderr to keep the RPC response bounded.
MAX_OUTPUT_BYTES = 1_000_000  # ~1MB


class TermError(Exception):
    """Raised for invalid term requests (400-level)."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class TermExecError(TermError):
    """Raised when the process could not even be spawned (still 400-level)."""


# ============ VALIDATION ============


def _resolve_cwd(raw_cwd: str | None) -> Path:
    """Resolve cwd inside the workspace root. Reject traversal.

    Note: get_root(ROOT_PROJECT) reads the active-root state file and returns
    the user's workspace root (same as the clipboard flow). When that file is
    missing we fall back to the package parent to stay permissive like other
    read tools do (see rpc._resolve_within_root).
    """
    try:
        root = get_root(ROOT_PROJECT).resolve()
    except Exception:
        root = Path.cwd().resolve()

    if not raw_cwd:
        return root

    if not isinstance(raw_cwd, str) or not raw_cwd.strip():
        raise TermError("'cwd' must be a non-empty string when provided")

    expanded = os.path.expanduser(raw_cwd.strip())
    candidate = Path(expanded)
    try:
        resolved = (candidate if candidate.is_absolute() else root / candidate).resolve()
    except OSError as exc:
        raise TermError(f"cannot resolve cwd: {exc}") from exc

    # Workspace jail: resolved must be inside root (or equal to root).
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise TermError("cwd escapes workspace root") from exc

    if not resolved.is_dir():
        raise TermError(f"cwd is not a directory: {resolved}")

    return resolved


def _validate_cmd(cmd: str) -> str:
    if not cmd.strip():
        raise TermError("'cmd' must be non-empty")
    if len(cmd) > MAX_CMD_LEN:
        raise TermError(f"'cmd' exceeds max length ({MAX_CMD_LEN} chars)")
    return cmd


def _validate_timeout(raw: object) -> int:
    if raw is None:
        return DEFAULT_TIMEOUT_MS
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise TermError("'timeout_ms' must be an integer")
    if raw <= 0:
        raise TermError("'timeout_ms' must be > 0")
    return min(int(raw), MAX_TIMEOUT_MS)


# ============ PROCESS MANAGEMENT ============


def _kill_group(pid: int) -> None:
    """SIGTERM the process group, wait up to 2s, then SIGKILL."""
    if is_windows():
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(pid)],
                capture_output=True,
                timeout=5,
            )
        except Exception:
            pass
        return
    try:
        pgid = get_pgid(pid)
    except Exception:
        pgid = pid
    try:
        os.killpg(pgid, SIGTERM)
    except Exception:
        return
    time.sleep(2.0)
    try:
        os.killpg(pgid, SIGKILL)
    except Exception:
        pass


def _read_all(f) -> str:
    """Read a temp capture file from the start, then close it."""
    try:
        f.flush()
        f.seek(0)
        return f.read(MAX_OUTPUT_BYTES + 1)
    finally:
        f.close()


def _truncate(text: str) -> str:
    """Byte-aware truncate, keeping a trailing marker."""
    if not text:
        return ""
    raw = text.encode("utf-8", errors="replace")
    if len(raw) <= MAX_OUTPUT_BYTES:
        return text
    marker = b"\n...[truncated]"
    return raw[: MAX_OUTPUT_BYTES - len(marker)].decode("utf-8", errors="replace") + marker.decode(
        "utf-8"
    )


# ============ MAIN ENTRY ============


def _base_env() -> dict:
    """Child env: the full parent env, like a normal terminal."""
    return os.environ.copy()


def run_term(
    cmd: str,
    *,
    cwd: str | None = None,
    timeout_ms: object = None,
    sub_id: object = None,
) -> dict:
    """Execute `cmd` with a hard timeout. Returns the structured response.

    Raises TermError (400-level) for invalid input; never raises for runtime
    process errors (returns a normal structured response with non-zero code).
    """
    cmd = _validate_cmd(cmd)
    workdir = _resolve_cwd(cwd)
    timeout_s = _validate_timeout(timeout_ms) / 1000.0
    env = _base_env()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    env["FORCE_COLOR"] = "1"
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"

    try:
        candidates = build_shell_candidates(cmd, needs_nvm=False)
    except Exception as exc:
        # build_shell_candidates may raise before any spawn attempt; surface it
        # as a structured 400-level error instead of a 500.
        raise TermExecError(f"failed to build shell command: {exc}") from exc
    # Client may supply sub_id so Kill works while the command is still running.
    sub_id = sub_id.strip() if isinstance(sub_id, str) and sub_id.strip() else str(uuid.uuid4())
    started_at = int(time.time() * 1000)

    process: subprocess.Popen | None = None
    last_err: Exception | None = None
    # Capture to temp files, not pipes: if the shell is killed but an orphaned
    # grandchild keeps a pipe open, communicate() would block until it exits.
    out_f = tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace")
    err_f = tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace")

    for argv in candidates:
        try:
            process = subprocess.Popen(
                argv,
                cwd=str(workdir),
                env=env,
                text=True,
                encoding="utf-8",
                errors="replace",
                stdout=out_f,
                stderr=err_f,
                stdin=subprocess.DEVNULL,
                bufsize=1,
                **spawn_kwargs(),
            )
            break
        except FileNotFoundError as exc:
            last_err = exc
            continue
        except OSError as exc:
            last_err = exc
            continue

    if process is None:
        raise TermExecError(f"failed to spawn shell: {last_err}")

    # Register in the subrun registry so /subruns/kill + the panel keep working.
    try:
        subruns.register(
            sub_id,
            payload_id=None,
            tool="term",
            label=cmd,
            command=cmd,
            mode="sequential",
            pid=process.pid,
            pgid=get_pgid(process.pid),
        )
    except Exception:
        # Registration must not kill the command.
        pass

    killed = False
    timed_out = False
    code = -1

    try:
        try:
            process.wait(timeout=timeout_s)
        except subprocess.TimeoutExpired:
            timed_out = True
            _kill_group(process.pid)
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                killed = True
        code = process.returncode if process.returncode is not None else -1
        stdout, stderr = _read_all(out_f), _read_all(err_f)
    finally:
        # Kill semantics note: kill_term() -> subruns.kill_one() SIGTERMs the
        # pgid and marks the entry done/killed. run_term is still blocked in
        # process.wait() at that point; when the child exits we reach this
        # finally and mark again with the real exit code. That second write
        # wins (done/error) but the UI already saw the kill result. This is
        # acceptable: the process IS dead, and the final exit code is the
        # authoritative outcome. Skip the write if kill_one already finalized
        # the entry as killed/done to avoid clobbering its reason.
        try:
            existing = subruns.get_one(sub_id)
            already_final = existing is not None and existing.get("status") in (
                "done",
                "error",
                "killed",
            )
            if not already_final:
                status = "done" if code == 0 else "error"
                subruns.mark_status(sub_id, status, exit_code=code)
        except Exception:
            pass

    duration_ms = int(time.time() * 1000) - started_at

    return {
        "code": int(code if code is not None else -1),
        "stdout": _truncate(stdout or ""),
        "stderr": _truncate(stderr or ""),
        "duration_ms": duration_ms,
        "sub_id": sub_id,
        "killed": killed,
        "timed_out": timed_out,
    }


def kill_term(sub_id: str) -> dict:
    """Kill a running term by sub_id. Delegates to the subrun registry."""
    if not isinstance(sub_id, str) or not sub_id:
        raise TermError("'sub_id' must be a non-empty string")
    if subruns.get_one(sub_id) is None:
        return {"ok": False, "reason": "not_found"}
    result = subruns.kill_one(sub_id)
    return {"ok": bool(result.get("ok")), "reason": result.get("reason")}
