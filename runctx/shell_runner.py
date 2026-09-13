"""Shell execution helpers (cross-platform)."""

import os
import subprocess
from typing import List, Tuple

from .utils.output import normalize_output


def run_shell(cmd: str) -> Tuple[int, str]:
    """Execute a shell command and return (exit_code, output). Cross-platform."""
    import platform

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
        shell_cmd = ["powershell.exe", "-NoProfile", "-Command", cmd]
    elif system == "Darwin":
        # macOS - use zsh (default on modern macOS)
        shell_cmd = ["zsh", "-ic", cmd]
    else:
        # Linux - force load NVM then run command
        # Always use zsh with login shell to load NVM
        try:
            # Wrap command to source NVM first
            nvm_cmd = f"source ~/.nvm/nvm.sh && {cmd}"
            process = subprocess.Popen(
                ["zsh", "-l", "-c", nvm_cmd],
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
        except FileNotFoundError:
            # Fallback to bash if zsh not found
            pass

        # Fallback to bash/sh
        for shell in ["bash", "sh"]:
            try:
                # Try to source NVM in bash too
                nvm_cmd = f"source ~/.nvm/nvm.sh 2>/dev/null && {cmd}"
                process = subprocess.Popen(
                    [shell, "-c", nvm_cmd],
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
            except FileNotFoundError:
                continue
        # If all shells fail
        return 127, "No shell found to execute command"

    process = subprocess.Popen(
        shell_cmd,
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


def run_args(args: List[str]) -> Tuple[int, str]:
    """Execute a command with args and return (exit_code, output)."""
    process = subprocess.Popen(
        args,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
    )

    chunks = []
    assert process.stdout is not None
    for line in process.stdout:
        print(line, end="")
        chunks.append(line)

    code = process.wait()
    return code, normalize_output("".join(chunks))
