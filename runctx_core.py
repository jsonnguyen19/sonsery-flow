#!/usr/bin/env python3
"""
SONSERY RUNCTX CORE ENGINE
Pure Python implementation replacing zsh runctx logic
Handles: shell, read, replace, write tools with safety checks
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# ============ CONSTANTS ============
MAX_COMMAND_OUTPUT_CHARS = 30000
MAX_FILE_CHARS = 50000
EXCLUDED_GLOBS = [
    "--glob",
    "!node_modules",
    "--glob",
    "!.git",
    "--glob",
    "!.next",
    "--glob",
    "!dist",
    "--glob",
    "!build",
    "--glob",
    "!coverage",
]


# ============ UTILITY FUNCTIONS ============


def normalize_output(text: str, limit: int = MAX_COMMAND_OUTPUT_CHARS) -> str:
    """Truncate output if too long, keeping last N chars."""
    if len(text) <= limit:
        return text
    return "\n".join(
        [
            f"... output truncated to last {limit} chars ...",
            text[-limit:],
        ]
    )


def strip_code_fence(raw: str) -> str:
    """Extract content from markdown code fence."""
    text = raw.strip()

    # Check for RUNCTX_RESULT marker
    if text.startswith("RUNCTX_RESULT"):
        print("ERROR: Clipboard contains RUNCTX_RESULT, not a runctx payload.")
        sys.exit(1)

    # Extract from code fence
    match = re.search(
        r"```(?:json|yaml|yml|zsh|bash|sh)?\s*\n([\s\S]*?)\n```",
        text,
        flags=re.IGNORECASE,
    )
    if match:
        return match.group(1).strip()
    return text


def load_payload(raw: str) -> Dict[str, Any]:
    """Parse YAML/JSON payload from clipboard."""
    text = strip_code_fence(raw)
    try:
        import yaml

        return yaml.safe_load(text) or {}
    except Exception as yaml_exc:
        try:
            return json.loads(text)
        except Exception:
            print(f"ERROR: Invalid runctx payload: {yaml_exc}")
            sys.exit(1)


def safe_path(value: str) -> Path:
    """Validate path to prevent directory traversal."""
    path = Path(value)
    if path.is_absolute():
        print(f"ERROR: absolute paths are not allowed: {value}")
        sys.exit(1)
    if ".." in path.parts:
        print(f"ERROR: parent traversal is not allowed: {value}")
        sys.exit(1)
    return path


def read_text(path: Path) -> str:
    """Read file with error handling."""
    return path.read_text(encoding="utf-8", errors="replace")


def write_text(path: Path, content: str) -> None:
    """Write file with directory creation."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def read_file_range(path: Path, start: Optional[int], end: Optional[int]) -> str:
    """Read specific line range from file."""
    lines = read_text(path).splitlines()
    start_line = max(1, int(start or 1))
    end_line = min(len(lines), int(end or len(lines)))
    if start_line > end_line:
        return ""
    selected = lines[start_line - 1 : end_line]
    return "\n".join(f"{idx}: {line}" for idx, line in enumerate(selected, start=start_line))


# ============ CORE EXECUTION FUNCTIONS ============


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


# ============ TOOL HANDLERS ============


def handle_shell(commands: List[str]) -> List[Dict[str, Any]]:
    """Execute shell commands."""
    results = []
    for cmd in commands:
        print(f"===== SHELL: {cmd} =====")
        code, output = run_shell(cmd)
        results.append({"command": cmd, "exit_code": code, "output": output})
    return results


def handle_read(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Read files with optional range."""
    results = []
    for item in files:
        path = safe_path(str(item["path"]))
        start = item.get("start")
        end = item.get("end")

        print(f"===== READ: {path} {start or 1}-{end or 'EOF'} =====")

        if not path.exists():
            print(f"SKIPPED: missing {path}")
            results.append(
                {"path": str(path), "success": False, "error": f"File not found: {path}"}
            )
            continue

        if start is not None or end is not None:
            content = read_file_range(path, start, end)
        else:
            content = read_text(path)
            content = normalize_output(content, MAX_FILE_CHARS)

        print(content)
        results.append({"path": str(path), "success": True, "content": content})

    return results


def handle_replace(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Replace content in files (search and replace)."""
    results = []
    for item in files:
        path = safe_path(str(item["path"]))
        search = item["search"]
        replace = item["replace"]

        print(f"===== REPLACE: {path} =====")

        if not path.exists():
            print(f"ERROR: missing file: {path}")
            results.append(
                {"path": str(path), "success": False, "error": f"File not found: {path}"}
            )
            continue

        content = read_text(path)
        count = content.count(search)

        if count != 1:
            print(f"ERROR: {path} search matched {count} times")
            print(f"SEARCH: {search!r}")
            results.append(
                {
                    "path": str(path),
                    "success": False,
                    "error": f"Search matched {count} times (expected exactly 1)",
                    "search": search,
                    "matches": count,
                }
            )
            continue

        write_text(path, content.replace(search, replace))
        print(f"OK: updated {path}")
        results.append({"path": str(path), "success": True, "message": f"Updated {path}"})

    return results


def handle_write(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write content to files."""
    results = []
    for item in files:
        path = safe_path(str(item["path"]))
        content = str(item.get("content", "")).rstrip() + "\n"

        print(f"===== WRITE: {path} =====")
        write_text(path, content)
        print(f"OK: wrote {path}")
        results.append({"path": str(path), "success": True, "message": f"Wrote {path}"})

    return results


# ============ MAIN DISPATCHER ============


def process_payload(
    payload: Dict[str, Any], *, _internal: bool = False
) -> Tuple[bool, List[Any], Optional[str]]:
    """
    Process a runctx payload and return structured result.
    Returns: (success, data_items, error_message)

    _internal=True khi duoc goi tu convert format cu -> bo qua check id.
    """
    try:
        tool = payload.get("tool")

        # Validate 'id' for tool-based format (new format requires id)
        if not _internal and tool in ["shell", "read", "replace", "write"]:
            if "id" not in payload:
                return False, [], "Payload must include an 'id' field"
            if not isinstance(payload["id"], int):
                return False, [], "Payload 'id' must be an integer"

        # Tool-based format (new)
        if tool in ["shell", "read", "replace", "write"]:
            if tool == "shell":
                commands = payload.get("commands", [])
                if not commands:
                    return False, [], "Shell tool requires 'commands' array"
                results = handle_shell(commands)
                return True, results, None

            elif tool == "read":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Read tool requires 'files' array"
                results = handle_read(files)
                # Check if any failed
                all_success = all(r.get("success", False) for r in results)
                return all_success, results, None if all_success else "Some files failed to read"

            elif tool == "replace":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Replace tool requires 'files' array"
                results = handle_replace(files)
                all_success = all(r.get("success", False) for r in results)
                return all_success, results, None if all_success else "Some replacements failed"

            elif tool == "write":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Write tool requires 'files' array"
                results = handle_write(files)
                return True, results, None

        # Old format support (type: batch/edit/write)
        elif "type" in payload:
            ctx_type = payload.get("type")

            if ctx_type == "batch":
                # Keep for backward compatibility - convert to new format internally
                items = payload.get("items", [])
                # Convert batch items to appropriate tool calls
                # This is simplified - full batch conversion would be complex
                return process_batch(items)

            elif ctx_type == "edit":
                edits = payload.get("edits", [])
                # Convert to replace format
                replace_items = []
                for edit in edits:
                    path_key = "path" if "path" in edit else "file"
                    replace_items.append(
                        {
                            "path": str(edit[path_key]),
                            "search": edit["search"],
                            "replace": edit["replace"],
                        }
                    )
                # Propagate id if present, bypass id check cho convert noi bo
                converted: Dict[str, Any] = {"tool": "replace", "files": replace_items}
                if "id" in payload:
                    converted["id"] = payload["id"]
                return process_payload(converted, _internal=True)

            elif ctx_type == "write":
                files = payload.get("files", [])
                write_items = []
                for item in files:
                    path_key = "path" if "path" in item else "file"
                    write_items.append(
                        {"path": str(item[path_key]), "content": str(item.get("content", ""))}
                    )
                converted_write: Dict[str, Any] = {"tool": "write", "files": write_items}
                if "id" in payload:
                    converted_write["id"] = payload["id"]
                return process_payload(converted_write, _internal=True)

        return False, [], "Unknown payload format. Missing 'tool' or 'type' field."

    except Exception as e:
        return False, [], str(e)


def process_batch(items: List[Dict]) -> Tuple[bool, List[Any], Optional[str]]:
    """Process old-format batch items."""
    results = []
    all_success = True

    for item in items:
        if not isinstance(item, dict):
            results.append({"error": f"Invalid item: {item!r}"})
            all_success = False
            continue

        # Handle various batch item types
        if "run" in item:
            cmd = str(item["run"]).strip()
            print(f"===== RUN: {cmd} =====")
            print(f"COMMAND: {cmd}")
            code, output = run_shell(cmd)
            print(f"EXIT_CODE: {code}")
            print("===== OUTPUT =====")
            print(output)
            results.append({"type": "run", "command": cmd, "exit_code": code, "output": output})
            if code != 0:
                all_success = False

        elif "file_range" in item:
            spec = item["file_range"]
            if isinstance(spec, str):
                path = safe_path(spec)
                start = item.get("start")
                end = item.get("end")
            else:
                path = safe_path(str(spec.get("file", "")))
                start = spec.get("start")
                end = spec.get("end")

            print(f"===== FILE RANGE: {path} {start or 1}-{end or 'EOF'} =====")
            if not path.exists():
                print(f"SKIPPED: missing {path}")
                results.append(
                    {
                        "type": "file_range",
                        "path": str(path),
                        "success": False,
                        "error": f"File not found: {path}",
                    }
                )
                all_success = False
            else:
                content = read_file_range(path, start, end)
                print(content)
                results.append(
                    {"type": "file_range", "path": str(path), "success": True, "content": content}
                )

        elif "shell" in item:
            commands = item["shell"]
            if isinstance(commands, str):
                commands = [commands]
            for cmd in commands:
                print(f"===== SHELL: {cmd} =====")
                print(f"COMMAND: {cmd}")
                code, output = run_shell(cmd)
                print(f"EXIT_CODE: {code}")
                print("===== OUTPUT =====")
                print(output)
                results.append(
                    {"type": "shell", "command": cmd, "exit_code": code, "output": output}
                )
                if code != 0:
                    all_success = False

        elif "read" in item:
            read_spec = item["read"]
            if isinstance(read_spec, str):
                path = safe_path(read_spec)
                start = item.get("start")
                end = item.get("end")
            else:
                path = safe_path(str(read_spec.get("path", "")))
                start = read_spec.get("start")
                end = read_spec.get("end")

            print(f"===== READ: {path} {start or 1}-{end or 'EOF'} =====")
            if not path.exists():
                print(f"SKIPPED: missing {path}")
                results.append(
                    {
                        "type": "read",
                        "path": str(path),
                        "success": False,
                        "error": f"File not found: {path}",
                    }
                )
                all_success = False
            else:
                content = read_text(path)
                content = normalize_output(content, MAX_FILE_CHARS)
                print(content)
                results.append(
                    {"type": "read", "path": str(path), "success": True, "content": content}
                )

        elif "replace" in item:
            replace_spec = item["replace"]
            path = safe_path(str(replace_spec.get("path", "")))
            search = replace_spec.get("search", "")
            replace = replace_spec.get("replace", "")

            print(f"===== REPLACE: {path} =====")
            if not path.exists():
                print(f"SKIPPED: missing {path}")
                results.append(
                    {
                        "type": "replace",
                        "path": str(path),
                        "success": False,
                        "error": f"File not found: {path}",
                    }
                )
                all_success = False
            else:
                content = read_text(path)
                count = content.count(search)
                if count != 1:
                    print(f"ERROR: search matched {count} times")
                    print(f"SEARCH: {search!r}")
                    results.append(
                        {
                            "type": "replace",
                            "path": str(path),
                            "success": False,
                            "error": f"Search matched {count} times (expected exactly 1)",
                            "search": search,
                            "matches": count,
                        }
                    )
                    all_success = False
                else:
                    write_text(path, content.replace(search, replace))
                    print(f"OK: updated {path}")
                    results.append(
                        {
                            "type": "replace",
                            "path": str(path),
                            "success": True,
                            "message": f"Updated {path}",
                        }
                    )

        elif "write" in item:
            write_spec = item["write"]
            path = safe_path(str(write_spec.get("path", "")))
            content = str(write_spec.get("content", "")).rstrip() + "\n"

            print(f"===== WRITE: {path} =====")
            write_text(path, content)
            print(f"OK: wrote {path}")
            results.append(
                {"type": "write", "path": str(path), "success": True, "message": f"Wrote {path}"}
            )

        else:
            results.append({"error": f"Unknown item type: {item!r}"})
            all_success = False

    return all_success, results, None if all_success else "Some batch items failed"


# ============ MAIN ENTRY POINT ============


def main():
    """Main entry point for runctx core."""
    if len(sys.argv) < 3:
        print("Usage: python runctx_core.py <input_file> <output_file>")
        sys.exit(1)

    input_path = Path(sys.argv[1])
    tmp_path = Path(sys.argv[2])

    # Read payload from input file
    try:
        raw = input_path.read_text(encoding="utf-8", errors="replace").strip()
    except Exception as e:
        print(f"ERROR: Failed to read input: {e}")
        sys.exit(1)

    # Parse payload
    data = load_payload(raw)

    # Process payload
    success, data_items, error_msg = process_payload(data)

    # Write output
    output = {"success": success, "data": data_items, "error": error_msg}

    with tmp_path.open("w", encoding="utf-8", newline="\n") as out:
        json.dump(output, out, ensure_ascii=False, indent=2)

    print("BATCH_DONE")


if __name__ == "__main__":
    main()
