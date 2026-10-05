"""Root Bar tool handlers: scan roots + set active root.

Tach tu readonly.py cu.
- handle_roots: liet ke cac root co the chon (workspace + sub-repo).
- handle_git_root: set active root (sub-repo/workspace) cho phien lam viec.
- _is_git_repo: helper detect git repo (thuong/worktree/submodule/unborn).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..root import ROOT_BASE, ROOT_PROJECT
from ..root import get_root as _get_root
from ..root import set_active_root as _set_active_root
from ._common import _run


def _is_git_repo(path: Path) -> tuple[bool, str | None]:
    """Check whether path is a git repo root. Returns (is_git, branch?).

    Supports 3 repo shapes:
    - Normal repo: `.git` is a directory.
    - Worktree / submodule: `.git` is a file containing 'gitdir: <path>'.
    - Freshly initialized repo with no commits (unborn HEAD): git rev-parse
      fails, but it is still a repo.

    For a `.git` file, the gitdir target is validated to exist — if the
    target is missing, the path is treated as not a repo.
    """
    git_dir = path / ".git"
    if not git_dir.exists():
        return False, None
    if git_dir.is_file():
        # Worktree / submodule: parse 'gitdir: <path>'
        try:
            content = git_dir.read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            return False, None
        if not content.startswith("gitdir:"):
            return False, None
        target_raw = content.split(":", 1)[1].strip()
        if not target_raw:
            return False, None
        target = Path(target_raw)
        if not target.is_absolute():
            target = (path / target).resolve()
        if not target.exists():
            return False, None

    result = _run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=path)
    if result.get("code") == 0:
        branch = result.get("output", "").strip() or None
        return True, branch
    # Unborn HEAD (no commits yet) is still a repo
    return True, None


def handle_pwd(params: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"success": True, "path": str(_get_root(ROOT_PROJECT))}]


def handle_roots(params: dict[str, Any]) -> list[dict[str, Any]]:
    """List selectable roots for the Root Bar.

    Scans one level under base root (watchctx PWD):
    - base root (workspace) as the first option.
    - each child dir: is_git (has .git), branch if any.

    params: {depth?: int} — only depth=1 (default) is supported.

    Permissive: no directory is filtered out (node_modules/.git/... are listed
    like any other dir).
    """
    base = _get_root(ROOT_BASE)
    if not base.exists() or not base.is_dir():
        return [{"success": False, "error": f"base root not a directory: {base}"}]

    roots: list[dict[str, Any]] = []

    # First option: base root (workspace)
    base_is_git, base_branch = _is_git_repo(base)
    roots.append(
        {
            "path": ".",
            "name": ".",
            "kind": "repo" if base_is_git else "workspace",
            "is_git": base_is_git,
            "branch": base_branch,
        }
    )

    try:
        children = sorted(base.iterdir(), key=lambda p: p.name)
    except OSError as exc:
        return [{"success": False, "error": str(exc)}]

    for child in children:
        if not child.is_dir():
            continue
        # Skip symlinks pointing outside base
        try:
            if not child.resolve().is_relative_to(base.resolve()):
                continue
        except OSError:
            continue
        is_git, branch = _is_git_repo(child)
        # Skip dot-dirs (e.g. .state, .github, .husky) unless they are git repos
        # to avoid cluttering the Root Bar dropdown.
        if child.name.startswith(".") and not is_git:
            continue
        roots.append(
            {
                "path": child.name,
                "name": child.name,
                "kind": "repo" if is_git else "dir",
                "is_git": is_git,
                "branch": branch,
            }
        )

    # current = active root (may equal base or a sub-root).
    # Compare by relative path so the UI matches option values.
    current_root = _get_root(ROOT_PROJECT)
    current_rel = "."
    try:
        rel = current_root.resolve().relative_to(base.resolve())
        current_rel = rel.as_posix() if str(rel) != "." else "."
    except (OSError, ValueError):
        current_rel = "."

    return [{"success": True, "base": str(base), "current": current_rel, "roots": roots}]


def handle_git_root(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Set the active root (sub-repo/workspace) for the session.

    params: {path: str} — relative to base root, '~' expanded, or absolute.
    "." resets to base root. By default NOTHING is blocked; to tighten later,
    add substrings to constants.PATH_BLOCKLIST.
    Writes to the active-root file for get_root(ROOT_PROJECT).
    """
    import os as _os

    from ..constants import PATH_BLOCKLIST

    rel = str(params.get("path", "."))
    base = _get_root(ROOT_BASE)

    if rel in (".", ""):
        # Reset to base root: remove active-root file
        try:
            _set_active_root(None)
        except OSError as exc:
            return [{"path": rel, "success": False, "error": str(exc)}]
        return [{"path": ".", "success": True, "root": str(base)}]

    expanded = _os.path.expanduser(rel)
    raw = Path(expanded)

    # Flexible: relative resolved against base root; '~'/absolute used as-is.
    target = raw if raw.is_absolute() else base / raw
    try:
        resolved = target.resolve()
    except OSError as exc:
        return [{"path": rel, "success": False, "error": f"cannot resolve path: {exc}"}]

    # Opt-in blocklist (empty by default -> no blocking). Matching is a plain
    # substring test against the resolved path — see root._path_blocklisted.
    from ..root import _path_blocklisted

    for pattern in PATH_BLOCKLIST:
        if pattern and _path_blocklisted(str(resolved), pattern):
            return [
                {
                    "path": rel,
                    "success": False,
                    "error": f"path is blocked by PATH_BLOCKLIST ({pattern}): {rel}",
                }
            ]

    if not resolved.is_dir():
        return [{"path": rel, "success": False, "error": f"not a directory: {rel}"}]

    try:
        _set_active_root(resolved)
    except OSError as exc:
        return [{"path": rel, "success": False, "error": str(exc)}]

    is_git, branch = _is_git_repo(resolved)
    return [
        {
            "path": rel,
            "success": True,
            "root": str(resolved),
            "is_git": is_git,
            "branch": branch,
        }
    ]
