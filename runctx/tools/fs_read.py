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

from ..root import get_root as _get_root
from ..root import resolve_tool_path as _resolve_tool_path
from ._common import _root_kind, _run

# Tree traversal depth limit to avoid symlink loops / infinitely nested dirs.
MAX_TREE_DEPTH = 8

# Cap the number of entries returned by a recursive tree walk. Prevents
# huge payloads (e.g. listing a home dir with many projects) that would make
# the @mention index slow/loading forever on the client.
MAX_TREE_ENTRIES = 5000

# Directory names skipped by the recursive tree walk. These are almost always
# noise for @mention (deps, VCS, build output, caches) and can explode the
# entry count when the root is a multi-project folder. Match is on the exact
# child directory name (case-insensitive).
SKIP_DIR_NAMES = {
    "node_modules",
    ".git",
    ".hg",
    ".svn",
    "dist",
    "build",
    "coverage",
    "__pycache__",
    ".venv",
    "venv",
    "env",
    ".env",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
    ".parcel-cache",
    ".pytest_cache",
    ".ruff_cache",
    ".mypy_cache",
    ".idea",
    ".vscode",
    ".DS_Store",
}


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


def _walk_tree(
    root: Path, max_depth: int, max_entries: int | None = None
) -> tuple[list[str], bool]:
    """BFS/DFS gioi han depth + entries. Tra (danh sach path relative, truncated).

    - max_depth: tranh symlink loop / dir long nhau vo han.
    - max_entries: cap so entry tra ve (None = khong cap). Khi bi cat,
      truncated=True va dung walk ngay.

    Skip cac thu muc noise (deps/VCS/build/cache) de khong lam no index.
    """
    entries: list[str] = []
    stack: list[tuple[Path, int]] = [(root, 0)]
    truncated = False

    while stack:
        current, depth = stack.pop()
        if depth > max_depth:
            continue
        try:
            children = sorted(current.iterdir(), key=lambda p: p.name)
        except OSError:
            continue
        for child in children:
            # Skip noise directories by exact name (case-insensitive).
            if child.is_dir() and child.name.lower() in SKIP_DIR_NAMES:
                continue
            rel = child.relative_to(root).as_posix()
            entries.append(rel + ("/" if child.is_dir() else ""))
            if max_entries is not None and len(entries) >= max_entries:
                truncated = True
                stack = []
                break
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
    root_kind = _root_kind(params)
    root = _resolve_tool_path(rel, root_kind)
    display_root = _get_root(root_kind)

    if not root.exists() or not root.is_dir():
        return [{"path": rel, "success": False, "error": f"not a directory: {rel}"}]

    if recursive:
        entries, truncated = _walk_tree(root, MAX_TREE_DEPTH, MAX_TREE_ENTRIES)
        return [
            {
                "path": rel,
                "success": True,
                "entries": entries,
                "truncated": truncated,
            }
        ]

    try:
        children = sorted(root.iterdir(), key=lambda p: p.name)
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    # Permissive: list every child (no directory filtered out).
    entries = []
    for child in children:
        rel_child = child.relative_to(display_root).as_posix()
        entries.append(rel_child + ("/" if child.is_dir() else ""))

    return [{"path": rel, "success": True, "entries": entries}]


def handle_search(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Find files by name (glob) or content (grep).

    params: {query: str, path?: str, mode?: "name"|"content"}
    - mode="name"    -> find files by name (glob, case-insensitive)
    - mode="content" -> grep content using rg (fallback grep)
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
    Permissive: no directory is filtered out.
    """
    root = _resolve_tool_path(rel, root_kind)
    display_root = _get_root(root_kind)
    matches: list[str] = []

    for path in root.rglob(f"*{query}*"):
        try:
            rel_path_str = path.relative_to(display_root).as_posix()
        except ValueError:
            # Path outside display_root (e.g. symlink) -> use absolute path as key.
            rel_path_str = path.as_posix()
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

    # Try rg first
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
        # Fallback to grep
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

    # rg/grep exit 1 = no match (not an error)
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


def handle_read_image(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Read an image file and return it as base64 + mime for preview.

    params: {path: str}

    Returns: [{path, success, content (base64), mime, size}]
    Rejects non-image extensions and files larger than MAX_RPC_IMAGE_BYTES.
    """
    import base64
    import mimetypes

    from ..constants import MAX_RPC_IMAGE_BYTES

    rel = str(params.get("path", ""))
    path = _resolve_tool_path(rel, _root_kind(params))

    if not path.exists():
        return [{"path": rel, "success": False, "error": f"File not found: {rel}"}]
    if path.is_dir():
        return [{"path": rel, "success": False, "error": f"Path is a directory: {rel}"}]

    ext = path.suffix.lower().lstrip(".")
    if ext not in _IMAGE_EXTENSIONS:
        return [{"path": rel, "success": False, "error": f"Not an image file: {rel}"}]

    try:
        size = path.stat().st_size
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]
    if size > MAX_RPC_IMAGE_BYTES:
        return [
            {
                "path": rel,
                "success": False,
                "error": f"Image too large ({size} bytes > {MAX_RPC_IMAGE_BYTES})",
            }
        ]

    try:
        raw = path.read_bytes()
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    # Prefer our explicit table (consistent across OSes), then fall back to
    # the platform mimetypes database.
    mime = _IMAGE_EXT_MIME.get(ext)
    if not mime:
        guess, _ = mimetypes.guess_type(str(path))
        mime = guess if guess and guess.startswith("image/") else "application/octet-stream"

    return [
        {
            "path": rel,
            "success": True,
            "content": base64.b64encode(raw).decode("ascii"),
            "mime": mime,
            "size": size,
        }
    ]


# Extensions the 'read_image' RPC tool will serve (base64) for preview.
_IMAGE_EXTENSIONS = {
    "png",
    "apng",
    "jpg",
    "jpeg",
    "jpe",
    "jfif",
    "gif",
    "webp",
    "bmp",
    "ico",
    "svg",
    "avif",
}

_IMAGE_EXT_MIME = {
    "png": "image/png",
    "apng": "image/apng",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "jpe": "image/jpeg",
    "jfif": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
    "bmp": "image/bmp",
    "ico": "image/x-icon",
    "svg": "image/svg+xml",
    "avif": "image/avif",
}


def handle_read_file(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Read a file's content for Bridge RPC (safe, no console output).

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
