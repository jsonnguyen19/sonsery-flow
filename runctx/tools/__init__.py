"""Tool handlers for Bridge RPC (read-only + git + roots).

Split from the old readonly.py (690 lines, 4 responsibilities).
Each submodule has one clear responsibility:
- _common.py: shared helpers (_run subprocess, _root_kind).
- git.py: git read-only + git write (stage/unstage/discard).
- fs_read.py: stat, list/tree, search/grep, read_file.
- roots.py: Root Bar (handle_roots, handle_git_root, _is_git_repo).

This package is the entry point for tool handlers: dispatcher.py and tests
import directly from `runctx.tools` (no more readonly.py facade).
"""

from .fs_read import (
    MAX_TREE_DEPTH,
    MAX_TREE_ENTRIES,
    handle_list,
    handle_read_file,
    handle_read_image,
    handle_search,
    handle_stat,
)
from .git import (
    _is_safe_git_ref,
    _is_safe_stash_ref,
    handle_git,
    handle_git_write,
)
from .roots import (
    _is_git_repo,
    handle_git_root,
    handle_pwd,
    handle_roots,
)

__all__ = [
    "MAX_TREE_DEPTH",
    "MAX_TREE_ENTRIES",
    "_is_git_repo",
    "_is_safe_git_ref",
    "_is_safe_stash_ref",
    "handle_git",
    "handle_git_root",
    "handle_git_write",
    "handle_list",
    "handle_pwd",
    "handle_read_file",
    "handle_read_image",
    "handle_roots",
    "handle_search",
    "handle_stat",
]
