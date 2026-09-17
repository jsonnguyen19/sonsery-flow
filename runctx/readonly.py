"""Read-only tool handlers cho Bridge RPC: git, list/tree, search/grep, stat.

Khac handlers.py (clipboard flow):
- Khong print ra console.
- Khong sys.exit — tra dict {path, success, error?}.
- Nhan path da duoc validate boi rpc.py (relative, trong project root).

Moi subprocess co timeout (RPC_SUBPROCESS_TIMEOUT).
Moi traversal/search co limit.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME, RPC_SUBPROCESS_TIMEOUT

# Fallback khi watchctx chua ghi PWD file.
_PACKAGE_ROOT = Path(__file__).resolve().parent.parent
_PWD_FILE = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME / ".state" / "watchctx.pwd"


def _get_project_root() -> Path:
    """Project root cho RPC = PWD cua watchctx dang chay (giong clipboard flow)."""
    try:
        raw = _PWD_FILE.read_text(encoding="utf-8").strip()
        if raw:
            p = Path(raw)
            if p.is_absolute() and p.is_dir():
                return p
    except OSError:
        pass
    return _PACKAGE_ROOT


# Gioi han traversal/match cho tree/search
MAX_TREE_ENTRIES = 1000
MAX_TREE_DEPTH = 8
MAX_SEARCH_MATCHES = 200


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


# ============ GIT ============


def handle_git(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Git read-only: status, diff, log, branch.

    params: {action: "status"|"diff"|"log"|"branch", limit?: int}
    """
    action = str(params.get("action", "status"))
    limit = int(params.get("limit", 20))

    if action == "status":
        args = ["git", "status", "--porcelain=v1", "--branch"]
    elif action == "diff":
        target_path = params.get("path")
        staged = bool(params.get("staged", False))
        head = bool(params.get("head", False))
        if head:
            # HEAD <-> working tree (ca staged + unstaged)
            args = ["git", "diff", "HEAD"]
        elif staged:
            # HEAD <-> index (thay doi da add)
            args = ["git", "diff", "--cached"]
        else:
            # index <-> working tree (thay doi chua add)
            args = ["git", "diff"]
        if target_path:
            args.extend(["--", str(target_path)])
    elif action == "log":
        args = ["git", "log", f"-{max(1, min(limit, 100))}", "--oneline"]
    elif action == "branch":
        args = ["git", "branch", "--list"]
    else:
        return [{"action": action, "success": False, "error": f"unknown git action: {action}"}]

    result = _run(args)
    if result.get("error"):
        return [{"action": action, "success": False, "error": result["error"]}]

    return [
        {
            "action": action,
            "success": result["code"] == 0,
            "exit_code": result["code"],
            "output": result["output"],
        }
    ]


# ============ GIT WRITE (stage / unstage / discard) ============


def _git_write_result(action: str, result: dict[str, Any], target: str) -> dict[str, Any]:
    return {
        "action": action,
        "path": target,
        "success": result.get("code") == 0,
        "exit_code": result.get("code"),
        "output": result.get("output", ""),
        "error": result.get("error"),
    }


def handle_git_write(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Git mutation (co kiem soat): stage, unstage, discard (+ *-all).

    params: {action, path?}
    - stage / unstage / discard: can 'path'.
    - stage-all / unstage-all / discard-all: KHONG can 'path', tac dong toan repo.
      stage-all:   git add -A
      unstage-all: git restore --staged . (fallback git reset HEAD .)
      discard-all: git restore . (tracked); git clean -fd (untracked)
    """
    action = str(params.get("action", ""))
    target_path = params.get("path")

    if action in ("stage", "unstage", "discard"):
        if not target_path or not isinstance(target_path, str):
            return [{"action": action, "success": False, "error": "'path' is required"}]

        if action == "stage":
            result = _run(["git", "add", "--", target_path])
        elif action == "unstage":
            result = _run(["git", "restore", "--staged", "--", target_path])
            if result.get("code") != 0:
                result = _run(["git", "reset", "HEAD", "--", target_path])
        else:  # discard
            result = _run(["git", "restore", "--", target_path])
            if result.get("code") != 0:
                result = _run(["git", "clean", "-f", "--", target_path])
        return [_git_write_result(action, result, target_path)]

    if action == "stage-all":
        result = _run(["git", "add", "-A"])
        return [_git_write_result(action, result, ".")]

    if action == "unstage-all":
        result = _run(["git", "restore", "--staged", "."])
        if result.get("code") != 0:
            result = _run(["git", "reset", "HEAD", "."])
        return [_git_write_result(action, result, ".")]

    if action == "discard-all":
        # Tracked: restore to HEAD. Untracked: clean.
        result = _run(["git", "restore", "."])
        clean = _run(["git", "clean", "-fd"])
        success = result.get("code") == 0 and clean.get("code") == 0
        return [
            {
                "action": action,
                "path": ".",
                "success": success,
                "exit_code": result.get("code"),
                "output": (result.get("output", "") + clean.get("output", "")).strip(),
                "error": result.get("error") or clean.get("error"),
            }
        ]

    return [{"action": action, "success": False, "error": f"unknown git_write action: {action}"}]


# ============ STAT ============


def handle_stat(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Thong tin nhanh 1 file/folder.

    params: {path: str}
    """
    rel = str(params.get("path", "."))
    path = _get_project_root() / rel

    if not path.exists():
        return [{"path": rel, "success": False, "error": f"not found: {rel}"}]

    try:
        st = path.stat()
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    return [
        {
            "path": rel,
            "success": True,
            "type": "dir" if path.is_dir() else "file",
            "size": st.st_size,
            "mtime": int(st.st_mtime),
        }
    ]


# ============ LIST / TREE ============


def _walk_tree(root: Path, max_entries: int, max_depth: int) -> tuple[list[str], bool]:
    """BFS/DFS gioi han depth + entries. Tra (danh sach path relative to root, truncated?)."""
    from .utils.fs import EXCLUDED_DIRS

    entries: list[str] = []
    truncated = False
    stack: list[tuple[Path, int]] = [(root, 0)]

    while stack:
        current, depth = stack.pop()
        if depth > max_depth:
            truncated = True
            continue
        try:
            children = sorted(current.iterdir(), key=lambda p: p.name)
        except OSError:
            continue
        for child in children:
            if child.name in EXCLUDED_DIRS:
                continue
            rel = str(child.relative_to(root))
            if len(entries) >= max_entries:
                truncated = True
                return entries, truncated
            entries.append(rel + ("/" if child.is_dir() else ""))
            if child.is_dir():
                stack.append((child, depth + 1))

    return entries, truncated


def handle_list(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Liet ke file/folder.

    params: {path?: str, recursive?: bool}
    - path: relative, mac dinh "."
    - recursive: true -> tree (co depth/entry limit), false -> 1 cap
    """
    rel = str(params.get("path", "."))
    recursive = bool(params.get("recursive", False))
    project_root = _get_project_root()
    root = project_root / rel

    if not root.exists() or not root.is_dir():
        return [{"path": rel, "success": False, "error": f"not a directory: {rel}"}]

    if recursive:
        entries, truncated = _walk_tree(root, MAX_TREE_ENTRIES, MAX_TREE_DEPTH)
        return [
            {
                "path": rel,
                "success": True,
                "entries": entries,
                "truncated": truncated,
            }
        ]

    from .utils.fs import EXCLUDED_DIRS

    try:
        children = sorted(root.iterdir(), key=lambda p: p.name)
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    entries = []
    for child in children:
        if child.name in EXCLUDED_DIRS:
            continue
        rel_child = str(child.relative_to(project_root))
        entries.append(rel_child + ("/" if child.is_dir() else ""))

    return [{"path": rel, "success": True, "entries": entries}]


# ============ SEARCH / GREP ============


def handle_search(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Tim file theo ten (glob) hoac noi dung (grep).

    params: {query: str, path?: str, mode?: "name"|"content"}
    - mode="name"    -> tim file theo ten (glob, khong phan biet hoa/thuong)
    - mode="content" -> grep noi dung bang rg (fallback grep)
    """
    query = params.get("query")
    if not isinstance(query, str) or not query:
        return [{"query": query, "success": False, "error": "'query' must be a non-empty string"}]

    rel = str(params.get("path", "."))
    mode = str(params.get("mode", "content"))
    root = _get_project_root() / rel

    if not root.exists():
        return [{"query": query, "success": False, "error": f"path not found: {rel}"}]

    if mode == "name":
        return _search_by_name(query, rel)
    if mode == "content":
        return _search_by_content(query, rel)
    return [{"query": query, "success": False, "error": f"unknown search mode: {mode}"}]


def _search_by_name(query: str, rel: str) -> list[dict[str, Any]]:
    """Glob theo ten, gioi han so match."""
    from .utils.fs import EXCLUDED_DIRS

    project_root = _get_project_root()
    root = project_root / rel
    matches: list[str] = []
    truncated = False

    for path in root.rglob(f"*{query}*"):
        parts = path.relative_to(project_root).parts
        if any(p in EXCLUDED_DIRS for p in parts):
            continue
        if len(matches) >= MAX_SEARCH_MATCHES:
            truncated = True
            break
        matches.append(str(path.relative_to(project_root)))

    return [
        {
            "query": query,
            "mode": "name",
            "success": True,
            "matches": matches,
            "truncated": truncated,
        }
    ]


def _search_by_content(query: str, rel: str) -> list[dict[str, Any]]:
    """Grep noi dung bang rg, fallback grep. Gioi han so match."""
    target = rel if rel != "." else "."

    # Thu rg truoc
    result = _run(
        [
            "rg",
            "--line-number",
            "--no-heading",
            "--color",
            "never",
            "--max-count",
            str(MAX_SEARCH_MATCHES),
            query,
            target,
        ]
    )

    if result.get("error") and "command not found" in str(result.get("error", "")):
        # Fallback grep
        result = _run(
            [
                "grep",
                "-rn",
                "--color=never",
                "-m",
                str(MAX_SEARCH_MATCHES),
                query,
                target,
            ]
        )

    if result.get("error"):
        return [{"query": query, "mode": "content", "success": False, "error": result["error"]}]

    # rg/grep exit 1 = khong co match (khong phai loi)
    code = result["code"]
    lines = [line for line in result["output"].splitlines() if line.strip()]
    truncated = len(lines) >= MAX_SEARCH_MATCHES
    lines = lines[:MAX_SEARCH_MATCHES]

    return [
        {
            "query": query,
            "mode": "content",
            "success": code in (0, 1),
            "matches": lines,
            "truncated": truncated,
        }
    ]


# ============ READ (READ-ONLY RPC) ============


def handle_read_file(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Doc noi dung 1 file cho Bridge RPC (an toan, khong print console).

    params: {path: str, start?: int, end?: int}
    """
    from .constants import MAX_FILE_CHARS
    from .utils.fs import read_file_range, read_text
    from .utils.output import normalize_output

    rel = str(params.get("path", ""))
    path = _get_project_root() / rel

    if not path.exists():
        return [{"path": rel, "success": False, "error": f"File not found: {rel}"}]
    if path.is_dir():
        return [{"path": rel, "success": False, "error": f"Path is a directory: {rel}"}]

    start = params.get("start")
    end = params.get("end")

    try:
        if start is not None or end is not None:
            content = read_file_range(path, start, end)
        else:
            content = read_text(path)
            content = normalize_output(content, MAX_FILE_CHARS)
        return [
            {
                "path": rel,
                "success": True,
                "content": content,
                "start": start,
                "end": end,
            }
        ]
    except Exception as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]
