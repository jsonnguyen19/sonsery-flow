"""Tool handlers: shell, read, replace, write."""

from typing import Any, Dict, List

from .constants import MAX_FILE_CHARS
from .shell_runner import run_shell
from .utils.fs import read_file_range, read_text, safe_path, write_text
from .utils.output import normalize_output


def _print_section(label: str) -> None:
    """In dong phan cach section (vd: '===== READ: file.txt =====')."""
    print(f"===== {label} =====")


def _file_not_found(path) -> Dict[str, Any]:
    """Build fail result cho truong hop file khong ton tai."""
    return {"path": str(path), "success": False, "error": f"File not found: {path}"}


def _ok(path, **extra: Any) -> Dict[str, Any]:
    """Build success result voi path + extra fields."""
    return {"path": str(path), "success": True, **extra}


def _fail(path, error: str, **extra: Any) -> Dict[str, Any]:
    """Build fail result voi path + error + extra fields."""
    return {"path": str(path), "success": False, "error": error, **extra}


def handle_shell(commands: List[str]) -> List[Dict[str, Any]]:
    """Execute shell commands."""
    results = []
    for cmd in commands:
        _print_section(f"SHELL: {cmd}")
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

        _print_section(f"READ: {path} {start or 1}-{end or 'EOF'}")

        if not path.exists():
            print(f"SKIPPED: missing {path}")
            results.append(_file_not_found(path))
            continue

        if start is not None or end is not None:
            content = read_file_range(path, start, end)
        else:
            content = read_text(path)
            content = normalize_output(content, MAX_FILE_CHARS)

        print(content)
        results.append(_ok(path, content=content))

    return results


def handle_replace(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Replace content in files (search and replace)."""
    results = []
    for item in files:
        path = safe_path(str(item["path"]))
        search = item["search"]
        replace = item["replace"]

        _print_section(f"REPLACE: {path}")

        if not path.exists():
            print(f"ERROR: missing file: {path}")
            results.append(_file_not_found(path))
            continue

        content = read_text(path)
        count = content.count(search)

        if count != 1:
            print(f"ERROR: {path} search matched {count} times")
            print(f"SEARCH: {search!r}")
            results.append(
                _fail(
                    path,
                    f"Search matched {count} times (expected exactly 1)",
                    search=search,
                    matches=count,
                )
            )
            continue

        write_text(path, content.replace(search, replace))
        print(f"OK: updated {path}")
        results.append(_ok(path, message=f"Updated {path}"))

    return results


def handle_write(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write content to files."""
    results = []
    for item in files:
        path = safe_path(str(item["path"]))
        content = str(item.get("content", "")).rstrip() + "\n"

        _print_section(f"WRITE: {path}")
        write_text(path, content)
        print(f"OK: wrote {path}")
        results.append(_ok(path, message=f"Wrote {path}"))

    return results
