"""Root Bar tool handlers: scan roots + set active root.

Tach tu readonly.py cu.
- handle_roots: liet ke cac root co the chon (workspace + sub-repo).
- handle_git_root: set active root (sub-repo/workspace) cho phien lam viec.
- _is_git_repo: helper detect git repo (thuong/worktree/submodule/unborn).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..root import (
    get_base_root as _get_base_root,
)
from ..root import (
    get_project_root as _get_project_root,
)
from ..root import (
    set_active_root as _set_active_root,
)
from ._common import _run


def _is_git_repo(path: Path) -> tuple[bool, str | None]:
    """Kiem tra path co phai git repo root khong. Tra (is_git, branch?).

    Ho tro 3 dang repo:
    - Repo thuong: `.git` la directory.
    - Worktree / submodule: `.git` la file chua 'gitdir: <path>'.
    - Repo vua init chua co commit (unborn HEAD): git rev-parse fail nhung
      van tinh la repo.

    Voi `.git` file, validate gitdir target ton tai — neu file .git tro toi
    gitdir khong hop le thi coi nhu khong phai repo.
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
    # repo chua co commit (unborn HEAD) van la repo
    return True, None


def handle_roots(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Liet ke cac root co the chon trong Root Bar.

    Scan 1 cap con trong base root (PWD cua watchctx), tra ve:
    - base root (workspace) lam option dau tien.
    - moi folder con: is_git (co .git), branch neu co.

    params: {depth?: int} — hien tai chi ho tro depth=1 (mac dinh).
    """
    from ..utils.fs import EXCLUDED_DIRS

    base = _get_base_root()
    if not base.exists() or not base.is_dir():
        return [{"success": False, "error": f"base root not a directory: {base}"}]

    roots: list[dict[str, Any]] = []

    # Option dau: base root (workspace)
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
        if child.name in EXCLUDED_DIRS:
            continue
        if not child.is_dir():
            continue
        # Skip neu la symlink tro ra ngoai base
        try:
            if not child.resolve().is_relative_to(base.resolve()):
                continue
        except OSError:
            continue
        is_git, branch = _is_git_repo(child)
        # Skip dot-dirs (vd .state, .github, .husky) tru khi chung la git repo
        # — tranh dropdown Root Bar bi roi.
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

    # current = active root dang duoc dung (co the = base hoac sub-root).
    # So sanh theo path relative de UI match duoc voi option value.
    current_root = _get_project_root()
    current_rel = "."
    try:
        rel = current_root.resolve().relative_to(base.resolve())
        current_rel = rel.as_posix() if str(rel) != "." else "."
    except (OSError, ValueError):
        current_rel = "."

    return [{"success": True, "base": str(base), "current": current_rel, "roots": roots}]


def handle_git_root(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Set active root (sub-repo/workspace) cho phien lam viec.

    params: {path: str} — relative toi base root. "." = reset ve base root.
    Validate: path phai nam trong base root (khong escape, khong ..).
    Ghi vao _ACTIVE_ROOT_FILE de _get_project_root() doc.
    """
    from ..utils.fs import EXCLUDED_DIRS

    rel = str(params.get("path", "."))
    base = _get_base_root()

    if rel in (".", ""):
        # Reset ve base root: xoa active-root file
        try:
            _set_active_root(None)
        except OSError as exc:
            return [{"path": rel, "success": False, "error": str(exc)}]
        return [{"path": ".", "success": True, "root": str(base)}]

    raw = Path(rel)
    if raw.is_absolute():
        return [{"path": rel, "success": False, "error": "absolute paths are not allowed"}]
    if ".." in raw.parts:
        return [{"path": rel, "success": False, "error": "parent traversal is not allowed"}]
    if any(part in EXCLUDED_DIRS for part in raw.parts):
        excluded = next(part for part in raw.parts if part in EXCLUDED_DIRS)
        return [
            {
                "path": rel,
                "success": False,
                "error": f"path contains excluded directory '{excluded}'",
            }
        ]

    target = base / raw
    try:
        resolved = target.resolve()
    except OSError as exc:
        return [{"path": rel, "success": False, "error": f"cannot resolve path: {exc}"}]

    if not resolved.is_relative_to(base.resolve()):
        return [{"path": rel, "success": False, "error": "path escapes base root"}]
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
