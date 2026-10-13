#!/usr/bin/env bash
# ============================================================
# split/02-strip-backend-pro.sh — Strip Pro-only backend modules.
# ============================================================
# Step 3 of the split pipeline. Removes analytics.py + every Pro-only
# runctx/tools package + the bridge/watcher/dispatcher/constants/rpc wiring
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

# runctx/tools/ (git / fs_read / roots / _common) — the package that replaced
# the old readonly.py. Every handler in it backs a Pro-only feature (Project
# tab, @mention, diff-preview, Root Bar), so the whole package is dropped
# instead of sliced. Its callers (dispatcher / rpc / root) are trimmed below.
rm -rf "$DEST/runctx/tools"

# dispatcher.py — drop every Pro-only RPC dispatcher + registry entry.
# Community RPC surface = {history tools}. The clipboard flow (shell/read/replace/write) goes through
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
    # `pwd` backs the Pro @mention `!pwd` command (mention/core.js).
    "_dispatch_pwd",
)
for fn in pro_dispatch:
    src = re.sub(
        r'\ndef ' + re.escape(fn) + r'\(payload: Dict\[str, Any\]\) -> Result:\n'
        r'(?:.*?\n)*?\n',
        '\n',
        src,
        count=1,
    )

# Trim the tools import block to only the Community handlers.
# The block is:
#   from .tools import (
#       handle_git, ...
#   )
# Drop every Pro name; the emptied import block is removed right after.
for name in (
    "handle_git_write", "handle_roots", "handle_git_root",
    "handle_git", "handle_list", "handle_read_file", "handle_search",
    "handle_stat",
    # `handle_pwd` lives in runctx/tools/roots.py (Pro package, dropped).
    "handle_pwd",
):
    src = re.sub(r'\n\s*' + re.escape(name) + r',', '', src)

# All names are gone -> `from .tools import (\n)` would be a syntax error.
src = re.sub(r'from \.tools import \(\s*\)\n', '', src)

# Drop the registry entries for every Pro tool.
for tool in (
    "git", "git_write", "stat", "list", "tree", "search", "grep",
    "roots", "git_root", "pwd",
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
# Community extension only calls history tools (History tab) over RPC. Every other RPC tool backs the
# Project tab / @mention / diff-preview (all Pro) and is stripped from
# readonly.py + dispatcher.py above.
python3 - "$DEST/runctx/constants.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop every Pro RPC tool entry from RPC_TOOLS.
for tool in (
    "git", "git_write", "list", "tree", "search", "grep", "stat",
    "read", "write", "roots", "git_root", "pwd",
):
    src = re.sub(r'\n\s*"' + re.escape(tool) + r'",', '', src)

# Drop the whole ANALYTICS section (ANALYTICS_*, ORIGIN_TTL_SECONDS,
# CHARS_PER_TOKEN, KNOWN_AI_ROLES, KNOWN_ERROR_TYPES). analytics.py is the only
# consumer once watcher.py is stripped (below), and KNOWN_AI_ROLES lists every
# Pro adapter name, so keeping it would leak the Pro inventory.
src, n_an = re.subn(
    r'\n# =+ ANALYTICS =+\n.*?(?=\n# =+ HISTORY =+\n)',
    '',
    src,
    count=1,
    flags=re.DOTALL,
)
if n_an == 0:
    sys.stderr.write("constants.py: ANALYTICS section not found\n")
    sys.exit(1)
src = src.replace(" (dung cho Root Bar / git_root)", "")
src = src.replace(" (used by Root Bar / git_root)", "")
# 'Root Bar' is a Pro-only feature name; neutralize remaining mentions.
src = src.replace("Active root chosen from the Root Bar", "Active root chosen by the user")
src = src.replace("active-root (used by Root Bar / git_root)", "active-root")
# @mention / @@ are Pro-only trigger syntax (the mention/ overlay is dropped
# from Community). Neutralize the ROOT_PACKAGE docstring so the trigger
# syntax does not leak in a shipped comment.
src = src.replace(
    "# - package: tool root (prompts/ @@ mentions) — independent of pwd.",
    "# - package: tool root (prompts/) — independent of pwd.",
)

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
# NOTE: /chat is NOT dropped — it is the shared (Pro+Community) chat-tracking
# endpoint that tags history rows with a conversation id.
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
# NOTE: _handle_chat is NOT dropped — it backs the shared /chat endpoint.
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

# root.py (third pass) — neutralize the resolve_tool_path docstring's list of
# Pro-only handler names (handle_stat / handle_read_file / handle_list /
# handle_search). Those handlers live in runctx/tools/ (Pro package, dropped),
# so naming them in a shipped docstring leaks the Pro surface. Done line-based
# so it is robust to wrapping/indent changes.
python3 - "$DEST/runctx/root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Replace the two-line "Callers (handle_stat, handle_read_file, handle_list,
# handle_search) ..." sentence with a generic wording (VI + EN).
src = re.sub(
    r'Callers \(handle_stat,\n\s*handle_read_file, handle_list, handle_search\) already catch',
    'Callers already catch',
    src,
)
src = re.sub(
    r'Caller \(handle_stat, handle_read_file,\n\s*handle_list, handle_search\) da catch',
    'Caller da catch',
    src,
)
# Catch-all: drop any remaining Pro handler name in this file.
for pro_name in ("handle_stat", "handle_read_file", "handle_list", "handle_search"):
    src = re.sub(r'\b' + re.escape(pro_name) + r'\b', 'the file tools', src)

open(path, "w", encoding="utf-8").write(src)
PY

# root.py (second pass) — indentation-tolerant neutralize of leftover Pro names
# in docstrings/comments. The exact-string replaces above miss when the indent
# differs from what the file really has.
python3 - "$DEST/runctx/root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# 2026-09 refactor translated the docstrings to English; neutralize both
# the Vietnamese and English wordings, and every Pro name regardless of
# language.
src = src.replace("handle_git_root()", "active-root")
src = src.replace("shared giữa rpc.py và runctx.tools.", "shared giữa các module backend.")
src = src.replace(
    "shared between rpc.py and runctx.tools.",
    "shared between the backend modules.",
)
# 'Root Bar' is a Pro-only feature name; neutralize remaining mentions in
# the shared root.py docstrings/comments.
src = src.replace('choosing ". (workspace)" in the Root Bar', 'choosing ". (workspace)"')
src = src.replace('active-root (chosen by the user via the Root Bar)', 'active-root (chosen by the user)')
# @mention / @@ are Pro-only trigger syntax; neutralize the ROOT_PACKAGE
# docstring so the trigger syntax does not leak in a shipped comment.
src = src.replace(
    "# - package: tool root (prompts/ mention @@) — does NOT depend on pwd.",
    "# - package: tool root (prompts/) — does NOT depend on pwd.",
)
src = re.sub(
    r"2 chỗ \(rpc\.py cho path validation, runctx\.tools cho tool execution\)\.",
    "2 chỗ.",
    src,
)
src = re.sub(
    r"copied in two places \(rpc\.py for path validation, runctx\.tools for tool\n"
    r"execution\)\.",
    "copied in two places.",
    src,
)
src = src.replace(" (dung cho Root Bar / git_root)", "")
src = src.replace(" (used by Root Bar / git_root)", "")
src = src.replace("cac noi\n# dung (fs_read, rpc, ...)", "cac noi\n# dung (rpc, ...)")
src = src.replace("consumers (fs_read, rpc, ...)", "consumers (rpc, ...)")
# 'Root Bar' is a Pro-only feature name (Project tab). Neutralize any
# remaining mention of it in the shared backend docstrings/comments.
src = src.replace('choosing ". (workspace)" in the Root Bar', 'choosing ". (workspace)" as the active root')
src = src.replace('active-root (chosen by the user via the Root Bar)', 'active-root (chosen by the user)')
src = src.replace('active-root (chosen by the user via the Root Bar) ', 'active-root (chosen by the user) ')
open(path, "w", encoding="utf-8").write(src)
PY

# rpc.py — drop the Pro-only git_root validation branch. git_root is a
# Project-tab (Pro) RPC tool; the Community bridge must not accept it.
python3 - "$DEST/runctx/rpc.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the `if tool == "git_root":` branch inside _validate_params_paths.
# The branch comment was translated to English, so match any comment lines
# (or none) between the `if` and the `_resolve_within_root(... ROOT_BASE)`
# call.
src = re.sub(
    r'\n\s*if tool == "git_root":\n'
    r'(?:\s*#[^\n]*\n)*'
    r'(?:\s*if "path" in params:\n'
    r'\s*_resolve_within_root\(params\["path"\], base_root=_get_root\(ROOT_BASE\)\)\n)'
    r'\s*return\n',
    '\n',
    src,
)

# Neutralize the docstring mention of git_root/git_write/roots so grep
# verification does not false-positive (both languages).
src = src.replace(
    "deu ho tro param nay; git/git_write/roots/git_root thi khong (luon project).",
    "deu ho tro param nay; git thi khong (luon project).",
)
src = src.replace(
    "support this param; git/git_write/roots/git_root do not (always project).",
    "support this param; git does not (always project).",
)
src = src.replace(
    "    Voi tool git_root thi caller truyen base_root=get_root(ROOT_BASE) vi path duoc\n"
    "    chon TRUOC khi active-root duoc set.\n",
    "",
)
src = src.replace(
    "    For the git_root tool, the caller passes base_root=get_root(ROOT_BASE) because\n"
    "    the path is chosen BEFORE active-root is set.\n",
    "",
)
src = src.replace(
    "PACKAGE_ROOT,\n    # git_root -> base_root). Day la contract cua caller.",
    "PACKAGE_ROOT).\n    # Day la contract cua caller.",
)
src = src.replace(
    "    # git_root -> base_root). This is the caller's contract.",
    "    # This is the caller's contract.",
)
# ROOT_BASE was only used by the stripped git_root branch -> unused import.
src = src.replace(
    "from .root import ROOT_BASE, ROOT_PACKAGE, ROOT_PROJECT, normalize_root_kind\n",
    "from .root import ROOT_PACKAGE, ROOT_PROJECT, normalize_root_kind\n",
)

# Safety net: drop ANY remaining line that mentions `git_root` (docstrings,
# comments). The git_root tool is Pro-only; no Community file may name it.
# Reflow the wrapping docstring so removing a mid-sentence line does not
# leave a dangling fragment.
src = re.sub(
    r"get_root\(ROOT_PROJECT\), i\.e\. active root\)\. For the git_root tool, the\n"
    r"\s*# \(base_root is passed by the caller per root_kind: package -> PACKAGE_ROOT\)\n",
    "get_root(ROOT_PROJECT), i.e. active root).\n",
    src,
)
src = re.sub(r'\n[^\n]*git_root[^\n]*', '', src)
src = re.sub(r'[^\n]*git_root[^\n]*\n', '', src)

# Neutralize the dangling "caller passes base_root=get_root(ROOT_BASE)" line
# in the _resolve_within_root docstring. ROOT_BASE / git_root are Pro-only
# concepts (the Root Bar / git_root tool); the Community build must not name
# them. Replace the whole sentence with a neutral one.
src = re.sub(
    r'caller passes base_root=get_root\(ROOT_BASE\)\.',
    'the active project root).',
    src,
)
src = re.sub(r'[^\n]*ROOT_BASE[^\n]*\n', '', src)

open(path, "w", encoding="utf-8").write(src)
PY

# root.py + constants.py — drop the ROOT_BASE root kind. 'base' (the watchctx
# PWD, ignoring active-root) is a Pro-only concept: it only exists to back the
# Root Bar / git_root tool (both stripped). Community needs just ROOT_PROJECT
# + ROOT_PACKAGE. The base resolution is inlined into _resolve_project so the
# shared PWD fallback keeps working.
python3 - "$DEST/runctx/root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the `ROOT_BASE,` import from the constants import block. Indent-
#    tolerant (any leading whitespace) so an import-block reformat does not
#    slip past.
src = re.sub(r'^[ \t]*ROOT_BASE,[ \t]*\n', '', src, flags=re.MULTILINE)

# 2. Inline _resolve_base() into _resolve_project(): replace the call with the
#    PWD read + fallback, so the resolver no longer depends on a stripped fn.
src = src.replace(
    '    base = _resolve_base()\n',
    '    base = _read_root_file(PWD_FILE) or PACKAGE_ROOT\n',
)

# 3. Drop the whole _resolve_base() function definition. Match the def line and
#    consume lines until the next top-level block boundary (a top-level `def `,
#    `class `, decorator, module-level comment banner, or EOF). Robust whether
#    the function sits mid-file or at the end.
src = re.sub(
    r'\ndef _resolve_base\(\) -> Path:\n'
    r'(?:.*?\n)*?'
    r'(?=\ndef |\nclass |\n@|\n# =+|\Z)',
    '\n',
    src,
    count=1,
)

# 4. Drop the ROOT_BASE entry from the _ROOT_RESOLVERS dict (indent-tolerant).
src = re.sub(r'^[ \t]*ROOT_BASE: _resolve_base,[ \t]*\n', '', src, flags=re.MULTILINE)

# 5. Drop every line that mentions ROOT_BASE / _resolve_base (docstrings,
#    comments, stale references). NEVER blind-replace the token: a future Pro
#    comment describing ROOT_BASE semantics would become a WRONG statement if
#    silently renamed to ROOT_PROJECT. Deleting the line is the safe move; the
#    12-verify.sh pass fails the build if any mention survives.
src = re.sub(r'^[^\n]*\bROOT_BASE\b[^\n]*\n', '', src, flags=re.MULTILINE)
src = re.sub(r'^[^\n]*\b_resolve_base\b[^\n]*\n', '', src, flags=re.MULTILINE)

# 6. Fix docstrings/comments that still describe the (removed) boundary check:
#    the Community resolver no longer validates that an active root lives
#    inside the base root, so the wording must match the permissive behavior.
src = src.replace(
    '- Logic to read + validate the active root (must live inside the base root).',
    '- Logic to read the active root (permissive: no boundary check).',
)
src = src.replace(
    '    The caller must validate that target is inside the base root BEFORE calling.\n'
    '    This function does not validate — it only writes/deletes.',
    '    This function does not validate — it only writes/deletes.',
)

# 7. Drop the 'base' root-kind bullet from the ROOT FACTORY comment block
#    (the 'base' kind no longer exists in Community).
src = re.sub(r'\n# - base:.*(?=\n)', '', src)

open(path, "w", encoding="utf-8").write(src)
PY

# constants.py — drop the ROOT_BASE constant (Pro-only root kind).
python3 - "$DEST/runctx/constants.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the `ROOT_BASE = "base"` assignment line (+ its doc comment if present).
src = re.sub(r'\n# - base:.*\n', '\n', src)
src = re.sub(r'\nROOT_BASE = "base"\n', '\n', src)

# Neutralize the boundary wording on the active-root comment (no longer
# enforced in Community — the resolver is permissive).
src = src.replace(
    '# Active root chosen by the user (must be inside base root).',
    '# Active root chosen by the user.',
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

# CHARS_PER_TOKEN was only used by the analytics append hook (stripped below);
# the ANALYTICS constants are dropped from constants.py, so drop the import too.
src = re.sub(r'\n    CHARS_PER_TOKEN,', '', src)

# Drop the origin snapshot comment + line. The Pro comment was
# translated to English (2026-09 refactor), so match either language and
# keep the regex anchored on the `_origin_role = _analytics.get_origin()`
# code line (language-independent).
src = re.sub(
    r'\n\s*# [^\n]*(?:origin|NGAY khi nhan payload)[^\n]*\n'
    r'(?:\s*# [^\n]*\n)*'
    r'\s*_origin_role = _analytics\.get_origin\(\)\n',
    '\n',
    src,
)

# Drop the analytics append try/except block. Anchor on the code (the
# `_analytics.append(` call + the `except Exception as _an_exc:` handler),
# not on the comment language (the Pro comment was translated to English).
src = re.sub(
    r'\n\s*# [^\n]*\n'
    r'\s*try:\n'
    r'\s*_tool_name_an = [\s\S]*?'
    r'\s*except Exception as _an_exc:\n'
    r'\s*print\(f"WARN: analytics append failed: \{_an_exc\}"\)\n',
    '\n',
    src,
)

open(path, "w", encoding="utf-8").write(src)
PY
