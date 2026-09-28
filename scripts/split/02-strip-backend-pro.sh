#!/usr/bin/env bash
# ============================================================
# split/02-strip-backend-pro.sh — Strip Pro-only backend modules.
# ============================================================
# Step 3 of the split pipeline. Removes analytics.py + every Pro-only
# readonly handler + the bridge/watcher/dispatcher/constants/rpc wiring
# that exposes them over RPC.
#
# Verbatim move from the original monolithic split-community.sh section
# 2b (backend strip part). No logic change.
# ============================================================

# ---------- 2b. Strip Pro-only backend modules (docs: analytics = Pro UI) ---
# analytics.py powers the Pro-only Stats sub-tabs (By Tool / By AI /
# Timeline) + export/reset. The Community Stats tab is the basic Overview
# backed by popup/tokens.js, which does NOT touch analytics. Drop the
# module entirely; the bridge + watcher strip below removes every reference.
rm -f "$DEST/runctx/analytics.py"
rm -f "$DEST/tests/python/test_analytics.py"

# readonly.py — drop the Pro-only git_write / roots / git_root handlers.
# git_write is exposed over bridge RPC (RPC_TOOLS) and would let any local
# webpage run `git add/discard` against the project — Pro-only feature
# (Project tab), so it must not ship in the open-source build.
python3 - "$DEST/runctx/readonly.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def drop_function(text, name):
    # Match `def <name>(` at column 0, then walk to the balanced close by
    # consuming until the next top-level `def ` / `class ` / EOF. This is
    # robust against nested defs + docstrings (a brace walker cannot be
    # used in Python).
    pat = re.compile(r'\ndef ' + re.escape(name) + r'\s*\(')
    m = pat.search(text)
    if not m:
        return text, False
    start = m.start()
    # Find the next top-level def/class after start (column 0).
    nxt = re.search(r'\n(?=def |class |# =+\n# )', text[m.end():])
    if nxt:
        end = m.end() + nxt.start() + 1  # keep the leading \n of the next block
    else:
        end = len(text)
    return text[:start] + text[end:], True

# The Pro-only handlers (git / stat / list / tree / search / grep /
# roots / git_root / read_file) are one contiguous block: from the first
# `# ============ GIT ============` banner down to just before
# `def handle_get_global_access`. The two Community handlers
# (handle_get_global_access / handle_set_global_access) sit AFTER that
# block and must survive. Slicing by range is far more robust than
# deleting ~15 functions one by one with a fragile next-def scanner.
start_marker = "# ============ GIT ============"
end_marker = "def handle_get_global_access"
start_idx = src.find(start_marker)
end_idx = src.find(end_marker)
if start_idx == -1 or end_idx == -1 or end_idx <= start_idx:
    sys.stderr.write(
        "readonly.py: GIT..handle_get_global_access markers not found — "
        "check the upstream layout\n"
    )
    sys.exit(1)
src = src[:start_idx] + src[end_idx:]

# `_run` (shared subprocess runner) sits just BEFORE the GIT banner — it
# is only used by the Pro handlers above, so drop it separately. Its next
# top-level marker is the GIT banner comment.
src, _ = drop_function(src, "_run")

# `handle_read_file` sits AFTER handle_set_global_access (end of file) —
# drop it separately. It is the last function in the module.
idx = src.find("def handle_read_file")
if idx != -1:
    src = src[:idx].rstrip() + "\n"

# `_is_safe_git_ref` / `_is_safe_stash_ref` (git ref validators) sit just
# before handle_get_global_access and were only used by handle_git (dropped
# above) — remove them as orphan helpers. Each has a leading _GIT_REF_RE /
# _STASH_REF_RE module constant too.
src, _ = drop_function(src, "_is_safe_git_ref")
src, _ = drop_function(src, "_is_safe_stash_ref")
src = re.sub(r'\n_GIT_REF_RE = re\.compile\([^\n]*\)\n', '\n', src)
src = re.sub(r'\n_STASH_REF_RE = re\.compile\([^\n]*\)\n', '\n', src)

# The `_root_kind` helper (module scope) was only used by the Pro handlers.
src, _ = drop_function(src, "_root_kind")

open(path, "w", encoding="utf-8").write(src)
PY

# dispatcher.py — drop every Pro-only RPC dispatcher + registry entry.
# Community RPC surface = {get_global_access, set_global_access, history
# tools}. The clipboard flow (shell/read/replace/write) goes through
# process_payload directly and keeps its dispatchers.
python3 - "$DEST/runctx/dispatcher.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop Pro dispatcher functions: git / git_write / stat / list / tree /
# search / grep / roots / git_root.
pro_dispatch = (
    "_dispatch_git", "_dispatch_git_write", "_dispatch_stat",
    "_dispatch_list", "_dispatch_tree", "_dispatch_search",
    "_dispatch_grep", "_dispatch_roots", "_dispatch_git_root",
)
for fn in pro_dispatch:
    src = re.sub(
        r'\ndef ' + re.escape(fn) + r'\(payload: Dict\[str, Any\]\) -> Result:\n'
        r'(?:.*?\n)*?\n',
        '\n',
        src,
        count=1,
    )

# Trim the readonly import block to only the Community handlers.
# The block is:
#   from .readonly import (
#       handle_get_global_access,
#       handle_git, ...
#   )
# Drop the Pro names, keep the two global-access handlers.
for name in (
    "handle_git_write", "handle_roots", "handle_git_root",
    "handle_git", "handle_list", "handle_read_file", "handle_search",
    "handle_stat",
):
    src = re.sub(r'\n\s*' + re.escape(name) + r',', '', src)

# Drop the registry entries for every Pro tool.
for tool in (
    "git", "git_write", "stat", "list", "tree", "search", "grep",
    "roots", "git_root",
):
    src = re.sub(
        r'\n\s*"' + re.escape(tool) + r'": _dispatch_[a-z_]+,',
        '',
        src,
    )

# _dispatch_read: drop the Pro `path` branch (handle_read_file). The
# Community clipboard read flow always passes a `files` array, so the
# branch that routed a bare `path` to the RPC file reader is dead here.
src = re.sub(
    r'\n\s*if "path" in payload and "files" not in payload:\n'
    r'\s*results = handle_read_file\(payload\)\n'
    r'\s*all_success = all\(r\.get\("success", False\) for r in results\)\n'
    r'\s*return all_success, results, None if all_success else "read failed"\n',
    '\n',
    src,
)

open(path, "w", encoding="utf-8").write(src)
PY

# constants.py — trim RPC_TOOLS to the Community surface only. The
# Community extension only calls get/set_global_access (Settings) +
# history tools (History tab) over RPC. Every other RPC tool backs the
# Project tab / @mention / diff-preview (all Pro) and is stripped from
# readonly.py + dispatcher.py above.
python3 - "$DEST/runctx/constants.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop every Pro RPC tool entry from RPC_TOOLS.
for tool in (
    "git", "git_write", "list", "tree", "search", "grep", "stat",
    "read", "write", "roots", "git_root",
):
    src = re.sub(r'\n\s*"' + re.escape(tool) + r'",', '', src)

open(path, "w", encoding="utf-8").write(src)
PY

# bridge.py — drop the Pro-only analytics + origin endpoints.
python3 - "$DEST/runctx/bridge.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the GET /analytics route.
src = re.sub(
    r'\n        if path == "/analytics":\n'
    r'            from \. import analytics as _analytics\n\n'
    r'            self\.send_json\(\{"success": True, "data": _analytics\.aggregate\(\), "error": None\}\)\n'
    r'            return\n',
    '\n',
    src,
)

# Drop the POST /origin, /analytics/export, /analytics/reset routes.
for route in ("/origin", "/analytics/export", "/analytics/reset"):
    src = re.sub(
        r'\n        if self\.path\.startswith\("' + re.escape(route) + r'"\):\n'
        r'            self\._handle_[a-z_]+?\(\)\n'
        r'            return\n',
        '\n',
        src,
    )

# Drop the handler methods _handle_origin / _handle_analytics_export /
# _handle_analytics_reset. They are indented methods on BridgeHandler; walk
# to the next `    def ` at the same 4-space indent.
def drop_method(text, name):
    pat = re.compile(r'\n    def ' + re.escape(name) + r'\(self\) -> None:\n')
    m = pat.search(text)
    if not m:
        return text
    start = m.start()
    nxt = re.search(r'\n    def ', text[m.end():])
    if nxt:
        end = m.end() + nxt.start() + 1
    else:
        end = len(text)
    return text[:start] + text[end:]

for fn in ("_handle_origin", "_handle_analytics_export", "_handle_analytics_reset"):
    src = drop_method(src, fn)

# Safety net: if a method was glued onto the previous line by an earlier
# strip (no leading newline), drop_method misses it. Re-run with a looser
# pattern that matches `def <name>(self)` anywhere, and ALWAYS keep a
# newline before the next `def` so the preceding statement is not glued.
for fn in ("_handle_origin", "_handle_analytics_export", "_handle_analytics_reset"):
    pat = re.compile(r'def ' + re.escape(fn) + r'\(self\) -> None:\n')
    m = pat.search(src)
    if m:
        nxt = re.search(r'\n    def ', src[m.end():])
        # Keep the leading `\n` of the next block (do NOT consume it).
        end = m.end() + nxt.start() if nxt else len(src)
        head = src[:m.start()].rstrip() + '\n'
        src = head + src[end:]

# Drop any leftover analytics import lines (defensive).
src = re.sub(r'\n\s*from \. import analytics as _analytics\n', '\n', src)

# --- Sub-run endpoint is Pro-only (Tab Terminal UI) ----------------------
# NOTE: runctx/subruns.py itself STAYS in the Community build — the watcher
# uses it for orphan cleanup (prune_stale on start, cleanup_all on exit) and
# shell_runner/handlers register sub-runs so cleanup can find them. What is
# Pro-only is the bridge surface that lets the Terminal tab list + kill
# sub-runs from outside. Strip the HTTP endpoints and the kill handler.

# GET /subruns route.
src = re.sub(
    r'\n        if path == "/subruns":\n'
    r'            from \. import subruns as _subruns\n\n'
    r'            # Convention giong /rpc: \{success, data, error\}\.\n'
    r'            self\.send_json\(\{"success": True, "data": _subruns\.list_all\(\), "error": None\}\)\n'
    r'            return\n',
    '\n',
    src,
)

# POST /subruns/kill route.
src = re.sub(
    r'\n        if self\.path\.startswith\("/subruns/kill"\):\n'
    r'            self\._handle_subruns_kill\(\)\n'
    r'            return\n',
    '\n',
    src,
)

# _handle_subruns_kill method.
def drop_method2(text, name):
    pat = re.compile(r'\n    def ' + re.escape(name) + r'\(self\) -> None:\n')
    m = pat.search(text)
    if not m:
        return text
    nxt = re.search(r'\n    def ', text[m.end():])
    end = m.end() + nxt.start() + 1 if nxt else len(text)
    return text[:m.start()] + '\n' + text[end:]

src = drop_method2(src, "_handle_subruns_kill")

open(path, "w", encoding="utf-8").write(src)
PY

# root.py — neutralize docstring lines that reference Pro-only readonly
# handlers (handle_git_root / handle_stat / handle_read_file / handle_list /
# handle_search). All of those are stripped from readonly.py above; the
# Community build must not leak their names.
python3 - "$DEST/runctx/root.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "        dù handle_git_root() đã validate trước khi ghi, nhưng nếu file bị sửa\n",
    "        dù active-root đã được validate trước khi ghi, nhưng nếu file bị sửa\n",
)
src = src.replace(
    "    path invalid hoac permission denied. Caller (handle_stat, handle_read_file,\n"
    "    handle_list, handle_search) da catch OSError/Exception va tra dict\n",
    "    path invalid hoac permission denied. Caller da catch OSError/Exception\n"
    "    va tra dict\n",
)
open(path, "w", encoding="utf-8").write(src)
PY

# rpc.py — drop the Pro-only git_root validation branch. git_root is a
# Project-tab (Pro) RPC tool; the Community bridge must not accept it.
python3 - "$DEST/runctx/rpc.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the `if tool == "git_root":` branch inside _validate_params_paths.
src = re.sub(
    r'\n\s*if tool == "git_root":\n'
    r'(?:\s*# [^\n]*\n)*'
    r'(?:\s*if "path" in params:\n'
    r'\s*_resolve_within_root\(params\["path"\], base_root=_get_base_root\(\)\)\n)'
    r'\s*return\n',
    '\n',
    src,
)

# Neutralize the docstring mention of git_root/git_write/roots so grep
# verification does not false-positive.
src = src.replace(
    "deu ho tro param nay; git/git_write/roots/git_root thi khong (luon project).",
    "deu ho tro param nay; git thi khong (luon project).",
)
src = src.replace(
    "Voi tool git_root thi caller truyen base_root=_get_base_root() vi path duoc\n",
    "",
)

open(path, "w", encoding="utf-8").write(src)
PY

# watcher.py — drop the analytics import + the append hook + the origin
# snapshot. The Community watcher keeps history + subrun cleanup.
python3 - "$DEST/runctx/watcher.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the `from . import analytics as _analytics` import line.
src = re.sub(r'\nfrom \. import analytics as _analytics\n', '\n', src)

# Drop the origin snapshot comment + line.
src = re.sub(
    r'\n\s*# Snapshot origin NGAY khi nhan payload[^\n]*\n'
    r'(?:\s*# [^\n]*\n)*'
    r'\s*_origin_role = _analytics\.get_origin\(\)\n',
    '\n',
    src,
)

# Drop the analytics append try/except block. Match from the
# `# Best-effort: ghi analytics` comment through its `except Exception as
# _an_exc:` handler close.
src = re.sub(
    r'\n\s*# Best-effort: ghi analytics[^\n]*\n'
    r'\s*try:\n'
    r'(?:.*?\n)*?'
    r'\s*except Exception as _an_exc:\n'
    r'\s*print\(f"WARN: analytics append failed: \{_an_exc\}"\)\n',
    '\n',
    src,
)

open(path, "w", encoding="utf-8").write(src)
PY
