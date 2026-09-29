"""Tool handlers cho Bridge RPC (read-only + git + roots).

Tach tu readonly.py cu (690 dong, ganh 4 nhom trach nhiem).
Moi module con giu 1 nhom trach nhiem ro rang:
- _common.py: helper dung chung (_run subprocess, _root_kind).
- git.py: git read-only + git write (stage/unstage/discard).
- fs_read.py: stat, list/tree, search/grep, read_file.
- roots.py: Root Bar (handle_roots, handle_git_root, _is_git_repo).

Package nay la entry point cho tool handlers: dispatcher.py va tests
import truc tiep tu `runctx.tools` (khong con facade readonly.py).
"""

from .fs_read import (
    MAX_TREE_DEPTH,
    handle_list,
    handle_read_file,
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
    handle_roots,
)

__all__ = [
    "MAX_TREE_DEPTH",
    "_is_git_repo",
    "_is_safe_git_ref",
    "_is_safe_stash_ref",
    "handle_git",
    "handle_git_root",
    "handle_git_write",
    "handle_list",
    "handle_read_file",
    "handle_roots",
    "handle_search",
    "handle_stat",
]
