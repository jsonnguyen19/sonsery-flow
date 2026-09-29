"""FS read-only tool handlers: stat, list/tree, search/grep, read_file.

Tach tu readonly.py cu.
- handle_stat: thong tin nhanh 1 file/folder.
- handle_list: liet ke file/folder (1 cap hoac recursive).
- handle_search: tim file theo ten (glob) hoac noi dung (grep).
- handle_read_file: doc noi dung 1 file cho Bridge RPC.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..root import (
    get_package_root as _get_package_root,
)
from ..root import (
    get_project_root as _get_project_root,
)
from ..root import (
    resolve_tool_path as _resolve_tool_path,
)
from ._common import _root_kind, _run

# Gioi han traversal cho tree: chi giu depth de tranh symlink loop / dir
# long nhau vo han. Khong cap so entries/matches vi day la tool local, response
# to bao nhieu cung duoc (frontend da render streaming).
MAX_TREE_DEPTH = 8


def handle_stat(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Thong tin nhanh 1 file/folder.

    params: {path: str}
    """
    rel = str(params.get("path", "."))
    path = _resolve_tool_path(rel, _root_kind(params))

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


def _walk_tree(root: Path, max_depth: int) -> list[str]:
    """BFS/DFS gioi han depth. Tra danh sach path relative to root.

    Khong con cap so entries: tool local, tra het. Chi giu max_depth de
    tranh symlink loop / dir long nhau vo han.
    """
    from ..utils.fs import EXCLUDED_DIRS

    entries: list[str] = []
    stack: list[tuple[Path, int]] = [(root, 0)]

    while stack:
        current, depth = stack.pop()
        if depth > max_depth:
            continue
        try:
            children = sorted(current.iterdir(), key=lambda p: p.name)
        except OSError:
            continue
        for child in children:
            if child.name in EXCLUDED_DIRS:
                continue
            rel = child.relative_to(root).as_posix()
            entries.append(rel + ("/" if child.is_dir() else ""))
            if child.is_dir():
                stack.append((child, depth + 1))

    return entries


def handle_list(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Liet ke file/folder.

    params: {path?: str, recursive?: bool}
    - path: relative, mac dinh "."
    - recursive: true -> tree (co depth/entry limit), false -> 1 cap
    """
    rel = str(params.get("path", "."))
    recursive = bool(params.get("recursive", False))
    root_kind = _root_kind(params)
    root = _resolve_tool_path(rel, root_kind)
    if root_kind == "package":
        display_root = _get_package_root()
    else:
        display_root = _get_project_root()

    if not root.exists() or not root.is_dir():
        return [{"path": rel, "success": False, "error": f"not a directory: {rel}"}]

    if recursive:
        entries = _walk_tree(root, MAX_TREE_DEPTH)
        return [
            {
                "path": rel,
                "success": True,
                "entries": entries,
                "truncated": False,
            }
        ]

    from ..utils.fs import EXCLUDED_DIRS

    try:
        children = sorted(root.iterdir(), key=lambda p: p.name)
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    entries = []
    for child in children:
        if child.name in EXCLUDED_DIRS:
            continue
        rel_child = child.relative_to(display_root).as_posix()
        entries.append(rel_child + ("/" if child.is_dir() else ""))

    return [{"path": rel, "success": True, "entries": entries}]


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
    root_kind = _root_kind(params)
    root = _resolve_tool_path(rel, root_kind)

    if not root.exists():
        return [{"query": query, "success": False, "error": f"path not found: {rel}"}]

    if mode == "name":
        return _search_by_name(query, rel, root_kind)
    if mode == "content":
        return _search_by_content(query, rel)
    return [{"query": query, "success": False, "error": f"unknown search mode: {mode}"}]


def _search_by_name(query: str, rel: str, root_kind: str = "project") -> list[dict[str, Any]]:
    """Glob theo ten, gioi han so match.

    Matches la relative to display_root (project root hoac package root).
    """
    from ..utils.fs import EXCLUDED_DIRS

    root = _resolve_tool_path(rel, root_kind)
    if root_kind == "package":
        display_root = _get_package_root()
    else:
        display_root = _get_project_root()
    matches: list[str] = []

    for path in root.rglob(f"*{query}*"):
        try:
            rel_path = path.relative_to(display_root)
            rel_path_str = rel_path.as_posix()
        except ValueError:
            # Path nam ngoai display_root (vd: symlink) → dung absolute path lam key.
            rel_path = path
            rel_path_str = path.as_posix()
        parts = rel_path.parts
        if any(p in EXCLUDED_DIRS for p in parts):
            continue
        matches.append(rel_path_str)

    return [
        {
            "query": query,
            "mode": "name",
            "success": True,
            "matches": matches,
            "truncated": False,
        }
    ]


def _search_by_content(query: str, rel: str) -> list[dict[str, Any]]:
    """Grep noi dung bang rg, fallback grep. Tra het match (tool local)."""
    target = rel if rel != "." else "."

    # Thu rg truoc
    result = _run(
        [
            "rg",
            "--line-number",
            "--no-heading",
            "--color",
            "never",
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
                query,
                target,
            ]
        )

    if result.get("error"):
        return [{"query": query, "mode": "content", "success": False, "error": result["error"]}]

    # rg/grep exit 1 = khong co match (khong phai loi)
    code = result["code"]
    lines = [line for line in result["output"].splitlines() if line.strip()]

    return [
        {
            "query": query,
            "mode": "content",
            "success": code in (0, 1),
            "matches": lines,
            "truncated": False,
        }
    ]


def handle_read_file(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Doc noi dung 1 file cho Bridge RPC (an toan, khong print console).

    params: {path: str, start?: int, end?: int}
    """
    from ..utils.fs import read_file_range, read_text

    rel = str(params.get("path", ""))
    path = _resolve_tool_path(rel, _root_kind(params))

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
