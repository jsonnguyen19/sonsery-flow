"""Read-only tool handlers cho Bridge RPC: git, list/tree, search/grep, stat.

Khac handlers.py (clipboard flow):
- Khong print ra console.
- Khong sys.exit — tra dict {path, success, error?}.
- Nhan path da duoc validate boi rpc.py (relative, trong project root).

Moi subprocess co timeout (RPC_SUBPROCESS_TIMEOUT).
Moi traversal/search co limit.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

from .constants import RPC_SUBPROCESS_TIMEOUT
from .root import (
    get_base_root as _get_base_root,
)
from .root import (
    get_package_root as _get_package_root,
)
from .root import (
    get_project_root as _get_project_root,
)
from .root import (
    is_global_access_enabled as _is_global_access_enabled,
)
from .root import (
    resolve_tool_path as _resolve_tool_path,
)
from .root import (
    set_active_root as _set_active_root,
)
from .root import (
    set_global_access as _set_global_access,
)

# Gioi han traversal/match cho tree/search
MAX_TREE_ENTRIES = 1000
MAX_TREE_DEPTH = 8
MAX_SEARCH_MATCHES = 200

# Ref (hash/branch/tag) cho git show — chi cho ky tu an toan, khong bat dau bang
# '-', khong chua '..' de tranh argument injection / path traversal.
_GIT_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$")


def _root_kind(params: dict[str, Any]) -> str:
    """Doc param 'root' tu request. Tra 'package' hoac 'project' (mac dinh).

    Dung cho cac tool doc co the phuc vu tai nguyen cua tool (prompts/) —
    phai resolve theo PACKAGE_ROOT thay vi project root (pwd/active-root).
    Gia tri la khac → coi nhu 'project' (backward-compat).
    """
    value = params.get("root")
    return "package" if value == "package" else "project"


def _is_safe_git_ref(ref: str) -> bool:
    """True neu ref an toan de truyen thang vao git CLI."""
    if not isinstance(ref, str):
        return False  # pyright: ignore[reportUnreachable]
    if ".." in ref:
        return False
    return bool(_GIT_REF_RE.match(ref))


# Stash ref dang 'stash@{N}' — khong lot qua _GIT_REF_RE (co '{', '}', '@'),
# nen can regex rieng, gioi han N de tranh argument injection.
_STASH_REF_RE = re.compile(r"^stash@\{(\d{1,3})\}$")


def _is_safe_stash_ref(ref: str) -> bool:
    """True neu ref la 'stash@{N}' hop le (N: 0..999)."""
    if not isinstance(ref, str):
        return False  # pyright: ignore[reportUnreachable]
    return bool(_STASH_REF_RE.match(ref))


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
        # -uall: liet ke TUNG file trong thu muc untracked (giong VSCode),
        # khong de git gop ca thu muc thanh 1 dong "?? dir/".
        args = ["git", "status", "--porcelain=v1", "--branch", "-uall"]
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
    elif action == "stash-list":
        # Format gon, de parse: <ref>|<date>|<subject>
        args = [
            "git",
            "stash",
            "list",
            "--format=%gd|%ci|%gs",
        ]
    elif action == "stash-show":
        ref = str(params.get("ref", "")).strip()
        if not _is_safe_stash_ref(ref):
            return [{"action": action, "success": False, "error": "invalid or missing stash 'ref'"}]
        args = ["git", "stash", "show", "--no-color", "--patch", ref]
    elif action == "show":
        ref = str(params.get("ref", "")).strip()
        if not _is_safe_git_ref(ref):
            return [{"action": action, "success": False, "error": "invalid or missing 'ref'"}]
        # --stat + --patch + message day du; --no-color de output sach.
        args = [
            "git",
            "show",
            "--no-color",
            "--stat",
            "--patch",
            "--format=fuller",
            ref,
        ]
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
            rel = child.relative_to(root).as_posix()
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
    root_kind = _root_kind(params)
    # Base de tinh entries relative: project root khi global off, chinh `root`
    # khi global on (vi root co the nam ngoai project root).
    root = _resolve_tool_path(rel, root_kind)
    if _is_global_access_enabled():
        display_root = root
    elif root_kind == "package":
        display_root = _get_package_root()
    else:
        display_root = _get_project_root()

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
        rel_child = child.relative_to(display_root).as_posix()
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

    Behavior ve format cua matches:
    - Global OFF: matches la relative to project root (giong truoc day).
    - Global ON: uu tien relative to `display_root` (= root tim kiem). Neu
      root nam trong project_root thi matches relative (nhat quan voi OFF);
      neu root ngoai project_root (vi du /etc) thi matches la absolute path.
      Day la compromise: giu backward-compat cho truong hop pho bien (search
      trong pwd), dong thoi van hoat dong khi search ngoai pwd.
    """
    from .utils.fs import EXCLUDED_DIRS

    root = _resolve_tool_path(rel, root_kind)
    if _is_global_access_enabled():
        display_root = root
    elif root_kind == "package":
        display_root = _get_package_root()
    else:
        display_root = _get_project_root()
    matches: list[str] = []
    truncated = False

    for path in root.rglob(f"*{query}*"):
        try:
            rel_path = path.relative_to(display_root)
            rel_path_str = rel_path.as_posix()
        except ValueError:
            # Path nam ngoai display_root (chi xay ra khi global on va root
            # tro ra ngoai project_root) → dung absolute path lam key.
            rel_path = path
            rel_path_str = path.as_posix()
        parts = rel_path.parts
        if any(p in EXCLUDED_DIRS for p in parts):
            continue
        if len(matches) >= MAX_SEARCH_MATCHES:
            truncated = True
            break
        matches.append(rel_path_str)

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


# ============ ROOTS / GIT ROOT (Root Bar) ============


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
    from .utils.fs import EXCLUDED_DIRS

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
    from .utils.fs import EXCLUDED_DIRS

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


def handle_get_global_access(_params: dict[str, Any]) -> list[dict[str, Any]]:
    """Tra ve trang thai Global Access hien tai."""
    return [{"enabled": _is_global_access_enabled()}]


def handle_set_global_access(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Bat/tat Global Access. params: {enabled: bool}."""
    enabled = params.get("enabled")
    if not isinstance(enabled, bool):
        return [{"success": False, "error": "'enabled' must be a boolean"}]
    try:
        _set_global_access(enabled)
    except OSError as exc:
        return [{"enabled": enabled, "success": False, "error": str(exc)}]
    return [{"enabled": enabled, "success": True}]


def handle_read_file(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Doc noi dung 1 file cho Bridge RPC (an toan, khong print console).

    params: {path: str, start?: int, end?: int}
    """
    from .constants import MAX_FILE_CHARS
    from .utils.fs import read_file_range, read_text
    from .utils.output import normalize_output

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
