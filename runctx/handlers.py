"""Tool handlers: shell, read, replace, write."""

from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from . import subruns
from .constants import MAX_FILE_CHARS
from .shell_runner import run_shell
from .utils.fs import (
    PathValidationError,
    read_file_range,
    read_text,
    safe_path,
    write_text,
)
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


def _extract_path(item: Any) -> Optional[str]:
    """Lay + validate path tu payload item. Tra None neu item khong hop le.

    Tra str da strip() (khong con leading/trailing whitespace).
    """
    if not isinstance(item, dict):
        return None
    raw = item.get("path")
    if not isinstance(raw, str):
        return None
    stripped = raw.strip()
    return stripped or None


def _safe_path_or_fail(item: Any, index: int) -> tuple[Optional[Any], Optional[Dict[str, Any]]]:
    """Tra (path, None) neu OK, hoac (None, fail_result) neu loi.

    Fail result co day du path + error message, KHONG raise.
    """
    if not isinstance(item, dict):
        return None, _fail(f"<item #{index}>", f"item #{index} must be an object")
    raw = item.get("path")
    if not isinstance(raw, str):
        return None, _fail(str(raw), f"item #{index} 'path' must be a string")
    if not raw.strip():
        return None, _fail(raw, f"item #{index} 'path' must be a non-empty string")
    try:
        return safe_path(raw), None
    except PathValidationError as exc:
        return None, _fail(raw.strip(), str(exc))


def _run_one_shell(cmd: str, index: int, payload_id: Optional[int], mode: str) -> Dict[str, Any]:
    """Chay 1 shell command, dang ky sub-run neu co payload_id."""
    _print_section(f"SHELL: {cmd}")
    sub_id = subruns.make_sub_id(payload_id, index) if payload_id is not None else None
    code, output = run_shell(cmd, sub_id=sub_id, payload_id=payload_id, mode=mode)
    return {"command": cmd, "exit_code": code, "output": output}


def handle_shell(
    commands: List[str],
    *,
    payload_id: Optional[int] = None,
    mode: str = "sequential",
) -> List[Dict[str, Any]]:
    """Execute shell commands.

    mode='sequential' (default): chay tuan tu nhu cu.
    mode='parallel': spawn tat ca cung luc, cho tat ca xong.

    payload_id: neu co, moi command duoc dang ky vao subrun registry voi
    sub_id = '<payload_id>:<index>' -> co the kill tu ben ngoai.
    """
    if mode == "parallel":
        with ThreadPoolExecutor(max_workers=len(commands)) as executor:
            futures = [
                executor.submit(_run_one_shell, cmd, i, payload_id, mode)
                for i, cmd in enumerate(commands)
            ]
            return [f.result() for f in futures]

    # Default: sequential
    results = []
    for i, cmd in enumerate(commands):
        results.append(_run_one_shell(cmd, i, payload_id, mode))
    return results


def handle_read(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Read files with optional range."""
    results = []
    for index, item in enumerate(files):
        path, fail = _safe_path_or_fail(item, index)
        if fail is not None:
            print(f"ERROR: {fail['error']}")
            results.append(fail)
            continue
        start = item.get("start") if isinstance(item, dict) else None
        end = item.get("end") if isinstance(item, dict) else None

        _print_section(f"READ: {path} {start or 1}-{end or 'EOF'}")

        if not path.exists():
            print(f"SKIPPED: missing {path}")
            results.append(_file_not_found(path))
            continue

        try:
            if start is not None or end is not None:
                content = read_file_range(path, start, end)
            else:
                content = read_text(path)
                content = normalize_output(content, MAX_FILE_CHARS)
        except Exception as exc:
            print(f"ERROR: read {path}: {exc}")
            results.append(_fail(path, str(exc)))
            continue

        print(content)
        results.append(_ok(path, content=content))

    return results


def handle_replace(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Replace content in files (search and replace)."""
    results = []
    for index, item in enumerate(files):
        if not isinstance(item, dict):
            print(f"ERROR: replace item #{index} must be an object")
            results.append(_fail(f"<item #{index}>", f"item #{index} must be an object"))
            continue

        # search/replace validate TRUOC de tranh path hop le nhung key sai.
        search = item.get("search")
        replace = item.get("replace")
        if not isinstance(search, str):
            print(f"ERROR: replace item #{index} 'search' must be a string")
            results.append(
                _fail(str(item.get("path", "")), f"item #{index} 'search' must be a string")
            )
            continue
        if search == "":
            print(f"ERROR: replace item #{index} 'search' must not be empty")
            results.append(
                _fail(
                    str(item.get("path", "")),
                    f"item #{index} 'search' must not be empty (would match everywhere)",
                )
            )
            continue
        if not isinstance(replace, str):
            print(f"ERROR: replace item #{index} 'replace' must be a string")
            results.append(
                _fail(str(item.get("path", "")), f"item #{index} 'replace' must be a string")
            )
            continue

        path, fail = _safe_path_or_fail(item, index)
        if fail is not None:
            print(f"ERROR: {fail['error']}")
            results.append(fail)
            continue

        _print_section(f"REPLACE: {path}")

        if not path.exists():
            print(f"ERROR: missing file: {path}")
            results.append(_file_not_found(path))
            continue
        if path.is_dir():
            print(f"ERROR: is a directory: {path}")
            results.append(_fail(path, f"path is a directory: {path}"))
            continue

        try:
            content = read_text(path)
        except Exception as exc:
            print(f"ERROR: read {path}: {exc}")
            results.append(_fail(path, str(exc)))
            continue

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

        try:
            write_text(path, content.replace(search, replace))
        except Exception as exc:
            print(f"ERROR: write {path}: {exc}")
            results.append(_fail(path, str(exc)))
            continue

        print(f"OK: updated {path}")
        results.append(_ok(path, message=f"Updated {path}"))

    return results


def handle_write(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write content to files.

    Rules:
    - content PHAI la string (khong accept None/dict/list).
    - Neu content chua ket thuc bang '\n' thi tu them 1 newline cuoi.
    - KHONG rstrip() -> giu nguyen trailing spaces / multiple newlines user gui.
    """
    results = []
    for index, item in enumerate(files):
        if not isinstance(item, dict):
            print(f"ERROR: write item #{index} must be an object")
            results.append(_fail(f"<item #{index}>", f"item #{index} must be an object"))
            continue

        raw_content = item.get("content")
        if not isinstance(raw_content, str):
            print(f"ERROR: write item #{index} 'content' must be a string")
            results.append(
                _fail(
                    str(item.get("path", "")),
                    f"item #{index} 'content' must be a string (got {type(raw_content).__name__})",
                )
            )
            continue

        path, fail = _safe_path_or_fail(item, index)
        if fail is not None:
            print(f"ERROR: {fail['error']}")
            results.append(fail)
            continue

        # Chi them '\n' neu content khong rong va chua ket thuc bang '\n'.
        if raw_content and not raw_content.endswith("\n"):
            content = raw_content + "\n"
        else:
            content = raw_content

        _print_section(f"WRITE: {path}")
        try:
            write_text(path, content)
        except Exception as exc:
            print(f"ERROR: write {path}: {exc}")
            results.append(_fail(path, str(exc)))
            continue
        print(f"OK: wrote {path}")
        results.append(_ok(path, message=f"Wrote {path}"))

    return results
