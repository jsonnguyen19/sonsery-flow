"""Tool handlers: shell, read, replace, write."""

from typing import Any, Dict, List

from .constants import MAX_FILE_CHARS
from .shell_runner import run_shell
from .utils.fs import read_file_range, read_text, safe_path, write_text
from .utils.output import normalize_output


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
