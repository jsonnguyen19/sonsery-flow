"""Shell execution helpers (cross-platform)."""

import os
import platform
import subprocess
from typing import List, Tuple

from .utils.output import normalize_output


def _run_popen(args: List[str], env=None) -> Tuple[int, str]:
    """Spawn subprocess, stream stdout to console, return (exit_code, output).

    Shared helper cho moi backend shell (zsh/bash/sh/Windows).
    """
    process = subprocess.Popen(
        args,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        bufsize=1,
        env=env,
    )

    chunks = []
    assert process.stdout is not None
    for line in process.stdout:
        print(line, end="")
        chunks.append(line)
    code = process.wait()
    return code, normalize_output("".join(chunks))


def run_shell(cmd: str) -> Tuple[int, str]:
    """Execute a shell command and return (exit_code, output). Cross-platform."""
    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    env["FORCE_COLOR"] = "1"
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"

    system = platform.system()

    # Choose shell based on OS
    if system == "Windows":
        # Use PowerShell or cmd
        return _run_popen(["powershell.exe", "-NoProfile", "-Command", cmd], env=env)

    if system == "Darwin":
        # macOS - use zsh (default on modern macOS)
        return _run_popen(["zsh", "-ic", cmd], env=env)

    # Linux - force load NVM then run command
    # Always use zsh with login shell to load NVM
    try:
        # Wrap command to source NVM first
        nvm_cmd = f"source ~/.nvm/nvm.sh && {cmd}"
        return _run_popen(["zsh", "-l", "-c", nvm_cmd], env=env)
    except FileNotFoundError:
        # Fallback to bash if zsh not found
        pass

    # Fallback to bash/sh
    for shell in ["bash", "sh"]:
        try:
            # Try to source NVM in bash too
            nvm_cmd = f"source ~/.nvm/nvm.sh 2>/dev/null && {cmd}"
            return _run_popen([shell, "-c", nvm_cmd], env=env)
        except FileNotFoundError:
            continue

    # If all shells fail
    return 127, "No shell found to execute command"


def run_args(args: List[str]) -> Tuple[int, str]:
    """Execute a command with args and return (exit_code, output)."""
    return _run_popen(args)
