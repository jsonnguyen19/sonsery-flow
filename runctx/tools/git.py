"""Git tool handlers cho Bridge RPC: read-only + mutation co kiem soat.

Tach tu readonly.py cu.
- handle_git: status, diff, log, branch, stash-list, stash-show, show.
- handle_git_write: stage, unstage, discard (+ *-all).
"""

from __future__ import annotations

import re
from typing import Any

from ._common import _run

# Ref (hash/branch/tag) for git show — safe chars only, no leading '-',
# no '..' to prevent argument injection / path traversal.
_GIT_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$")

# Stash refs like 'stash@{N}' do not match _GIT_REF_RE (contains '{', '}', '@'),
# so a separate regex is used, with N bounded to prevent argument injection.
_STASH_REF_RE = re.compile(r"^stash@\{(\d{1,3})\}$")


def _is_safe_git_ref(ref: str) -> bool:
    """True if ref is safe to pass directly to the git CLI."""
    if not isinstance(ref, str):
        return False  # pyright: ignore[reportUnreachable]
    if ".." in ref:
        return False
    return bool(_GIT_REF_RE.match(ref))


def _is_safe_stash_ref(ref: str) -> bool:
    """True if ref is a valid 'stash@{N}' (N: 0..999)."""
    if not isinstance(ref, str):
        return False  # pyright: ignore[reportUnreachable]
    return bool(_STASH_REF_RE.match(ref))


def handle_git(params: dict[str, Any]) -> list[dict[str, Any]]:
    """Git read-only: status, diff, log, branch.

    params: {action: "status"|"diff"|"log"|"branch", limit?: int}
    """
    action = str(params.get("action", "status"))
    limit = int(params.get("limit", 20))

    if action == "status":
        # -uall: list each file inside untracked dirs (like VSCode),
        # instead of collapsing the whole dir into "?? dir/".
        args = ["git", "status", "--porcelain=v1", "--branch", "-uall"]
    elif action == "diff":
        target_path = params.get("path")
        staged = bool(params.get("staged", False))
        head = bool(params.get("head", False))
        if head:
            # HEAD <-> working tree (staged + unstaged)
            args = ["git", "diff", "HEAD"]
        elif staged:
            # HEAD <-> index (staged changes)
            args = ["git", "diff", "--cached"]
        else:
            # index <-> working tree (unstaged changes)
            args = ["git", "diff"]
        if target_path:
            args.extend(["--", str(target_path)])
    elif action == "log":
        args = ["git", "log", f"-{max(1, min(limit, 100))}", "--oneline"]
    elif action == "branch":
        args = ["git", "branch", "--list"]
    elif action == "stash-list":
        # Compact parseable format: <ref>|<date>|<subject>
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
        # --stat + --patch + full message; --no-color for clean output.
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
    """Git mutations (controlled): stage, unstage, discard (+ *-all).

    params: {action, path?}
    - stage / unstage / discard: require 'path'.
    - stage-all / unstage-all / discard-all: no 'path', affect the whole repo.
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
