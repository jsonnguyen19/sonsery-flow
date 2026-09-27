#!/usr/bin/env bash
# ============================================================
# split-community.sh — Build the public Community (MIT) repo from the Pro repo.
# ============================================================
# See docs/split-1-file-classification.md and docs/split-3-workflow.md.
#
# This script:
#   1. Copies only the Community files (backend, extension Community subset).
#   2. Strips Pro references from the shared Community files:
#        - popup.html          : Pro <link>/<script>/tab-content blocks
#        - manifest.json       : Pro hosts, adapters, mention/, license.js
#        - background.js       : importScripts("services/license-check.js")
#        - popup/features.js   : default plan -> 'community'
#   3. Leaves Pro-only files behind (never copied).
#
# Usage:
#   scripts/split-community.sh [DEST_DIR]
#   DEST_DIR defaults to ../sonsery-flow-community
#
# The script is idempotent: re-running wipes and re-creates the Community
# extension tree so the result is always the current Pro state, filtered.

set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST_REQUESTED="${1:-$(cd "$SRC/.." && pwd)/sonsery-flow-community}"

# Build into a staging dir first so a mid-run failure does not leave the
# target repo half-written. On success we swap into place.
STAGE=$(mktemp -d -t sonsery-free-build.XXXXXX)
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT
DEST="$STAGE"
FINAL_DEST="$DEST_REQUESTED"

if [[ ! -d "$SRC/runctx-extension" ]]; then
  echo "error: run $0 from inside the sonsery-flow repo (runctx-extension not found)" >&2
  exit 1
fi

if [[ "$SRC" == "$DEST" ]]; then
  echo "error: DEST must differ from SRC ($SRC)" >&2
  exit 1
fi

echo "src : $SRC"
echo "dest: $DEST"

# ---------- 1. Fresh skeleton --------------------------------------------
# Never copy .git: the old history contains Pro code (docs §3.1).
rm -rf "$DEST"
mkdir -p "$DEST"

# ---------- 2. Backend Python (all Community, docs §4.1) ----------------------
for d in runctx tests scripts; do
  [[ -d "$SRC/$d" ]] && cp -R "$SRC/$d" "$DEST/$d"
done
for f in runctx_core.py watchctx.py sync-prompts.py \
         requirements.txt requirements-dev.txt pyproject.toml; do
  [[ -f "$SRC/$f" ]] && cp "$SRC/$f" "$DEST/$f"
done

# sync-prompts.py — trim the PROMPT_NAMES + CONST_NAMES lists down to the
# prompt files that actually ship in the Community build (only agentctx.txt).
# The Pro repo keeps the full list; we patch the copy in $DEST, never the
# source. This is what keeps the Community repo free of Pro-only prompt
# identifiers (dev / reviewer / todo-task / *-skill / e2e-*).
python3 - "$DEST/sync-prompts.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Replace the PROMPT_NAMES list with a Community-only one.
src, n1 = re.subn(
    r'PROMPT_NAMES = \[[^\]]*\]',
    'PROMPT_NAMES = [\n    "agentctx",\n]',
    src,
    count=1,
)

# Replace the CONST_NAMES dict with a Community-only one.
src, n2 = re.subn(
    r'CONST_NAMES = \{[^}]*\}',
    'CONST_NAMES = {\n    "agentctx": "AGENTCTX_CONTENT",\n}',
    src,
    count=1,
)

if n1 == 0 or n2 == 0:
    sys.stderr.write(
        f"sync-prompts.py: PROMPT_NAMES/CONST_NAMES pattern miss "
        f"(n1={n1} n2={n2})\n"
    )
    sys.exit(1)

# Neutralize the Pro-only docstring example so the module docstring does
# not mention dev.txt / reviewer.txt in the Community build.
src = re.sub(
    r'"""Sync prompts from prompts/\*\.txt to runctx-extension/popup/prompts\.js\n\n'
    r'Cấu trúc:\n'
    r'- agentctx\.txt: Generic context \(base\)\n'
    r'- dev\.txt: Kế thừa từ agentctx \+ Dev role\n'
    r'- reviewer\.txt: Kế thừa từ agentctx \+ Reviewer role\n'
    r'"""',
    '"""Sync prompts from prompts/*.txt to runctx-extension/popup/prompts.js\n\n'
    'Each prompts/<name>.txt file is emitted as a JS const (<NAME>_CONTENT)\n'
    'exposed on window. Whatever *.txt is present in prompts/ is what ships.\n'
    'Format: const <NAME>_CONTENT = `...`;\n'
    '"""',
    src,
    count=1,
)

# Neutralize the "Read prompts" comment in main() so the Community copy
# does not mention Pro-only prompt skills / the "Free repo".
src = re.sub(
    r'# Read prompts\. Skip prompt files that do not exist \(e\.g\. Pro-only\n'
    r'\s*# prompt skills in the Free repo\) instead of emitting an empty const —\n'
    r'\s*# that would leave dead `window\.X = X;` references behind\.\n',
    '# Read prompts. Files that do not exist are skipped instead of emitting\n'
    '    # an empty const — that would leave dead `window.X = X;` references.\n',
    src,
    count=1,
)

open(path, "w", encoding="utf-8").write(src)
PY

# Python test suite — the mobile module (mobile/) is Pro-only, so its
# test file must not ship in the Community build. Every other test under
# tests/python/ exercises Community code (bridge, handlers, readonly,
# rpc, root, parser, utils) and is kept.
rm -f "$DEST/tests/python/test_mobile.py"

# tests/python/test_readonly.py — exercises the Pro-only readonly
# handlers (git / stat / list / tree / search / read_file). None of those
# ship in Community, so drop the whole module.
rm -f "$DEST/tests/python/test_readonly.py"

# tests/python/test_rpc.py — the RPC surface in Community is only
# {get_global_access, set_global_access, history tools}. Rewrite the
# validation table to use a Community tool, drop the path-validation tests
# (no Community RPC tool takes a path), drop the symlink/git-valid tests,
# and fix the whitelist assertion.
python3 - "$DEST/tests/python/test_rpc.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Swap the generic validation tool from `git` (Pro) to a Community tool.
src = src.replace('"tool": "git"', '"tool": "get_global_access"')

# 2. Drop the path-validation rows (stat + path) from the param table.
src = re.sub(
    r'\n\s*\("path_absolute".*?\n\s*\("path_traversal".*?\n\s*\("path_excluded".*?\n',
    '\n',
    src,
    flags=re.DOTALL,
)
# 3. Drop the git-specific valid rows.
src = re.sub(
    r'\n\s*\("valid_git".*?\n\s*\("valid_empty_params".*?\n',
    '\n',
    src,
    flags=re.DOTALL,
)
# 3b. Drop the write-tool rows (write is not exposed over Community RPC).
src = re.sub(
    r'\n\s*\("write_missing_files".*?\n\s*\("write_bad_files".*?\n',
    '\n',
    src,
    flags=re.DOTALL,
)

# 4. Drop the whole test_symlink_escape_rejected function.
def drop_test(text, name):
    pat = re.compile(r'\ndef ' + re.escape(name) + r'\(')
    m = pat.search(text)
    if not m:
        return text
    nxt = re.search(r'\n(?=(?:@|def |class |# =+\n))', text[m.end():])
    end = m.end() + nxt.start() if nxt else len(text)
    return text[:m.start()].rstrip() + '\n\n' + text[end:].lstrip('\n')

src = drop_test(src, "test_symlink_escape_rejected")

# 5. Fix the whitelist assertion: Community RPC exposes NO write tool.
src = src.replace(
    '    # write duoc mo cho edit-in-tree; shell/replace van bi chan qua RPC.\n'
    '    assert "shell" not in watchctx.RPC_TOOLS\n'
    '    assert "replace" not in watchctx.RPC_TOOLS\n'
    '    assert "write" in watchctx.RPC_TOOLS\n',
    '    # Community RPC chi cho tool doc + settings/history.\n'
    '    assert "shell" not in watchctx.RPC_TOOLS\n'
    '    assert "replace" not in watchctx.RPC_TOOLS\n'
    '    assert "write" not in watchctx.RPC_TOOLS\n',
)

open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_global_access.py — drop the 4 tests that call the
# Pro-only readonly handlers (read_file / stat / list / search), and
# neutralize the module docstring lines that name them.
python3 - "$DEST/tests/python/test_global_access.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def drop_test(text, name):
    pat = re.compile(r'\ndef ' + re.escape(name) + r'\(')
    m = pat.search(text)
    if not m:
        return text
    nxt = re.search(r'\n(?=(?:@|def |class |# =+\n))', text[m.end():])
    end = m.end() + nxt.start() if nxt else len(text)
    return text[:m.start()].rstrip() + '\n\n' + text[end:].lstrip('\n')

for name in (
    "test_handle_read_file_uses_absolute_when_global_on",
    "test_handle_stat_outside_pwd_when_global_on",
    "test_handle_list_outside_pwd_when_global_on",
    "test_handle_search_by_name_outside_pwd_when_global_on",
):
    src = drop_test(src, name)

# Neutralize the module docstring lines that name the stripped handlers.
src = re.sub(
    r'\n- readonly\.handle_read_file / list / search voi absolute path khi global on\.',
    '',
    src,
)
src = re.sub(r'\n- RPC end-to-end: get/set_global_access qua watchctx\.handle_rpc_request\.',
             '\n- RPC end-to-end: get/set_global_access qua watchctx.handle_rpc_request.',
             src)

open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_global_access.py — neutralize docstring line that references
# Pro-only readonly handlers (read_file/list/search).
python3 - "$DEST/tests/python/test_global_access.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "- readonly.handle_read_file / list / search voi absolute path khi global on.\n",
    "",
)
open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_root.py — strip the Pro-only test groups that exercise
# readonly.handle_roots / readonly.handle_git_root. Those handlers are
# removed above (Project tab is Pro), so the tests would fail with
# AttributeError in the Community build.
python3 - "$DEST/tests/python/test_root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the two section banners.
src = re.sub(r'\n# =+ handle_roots =+\n', '\n', src)
src = re.sub(r'\n# =+ handle_git_root =+\n', '\n', src)

# Drop every test function whose body calls the stripped handlers.
# Match `def test_<name>(` at column 0, walk to the next top-level
# `def `/`@`/`class `/`# ===` so nested defs + decorators are handled.
def drop_test(text, name):
    pat = re.compile(r'\ndef ' + re.escape(name) + r'\(')
    m = pat.search(text)
    if not m:
        return text
    start = m.start()
    # Find the next top-level def/class/decorator/banner after the body.
    nxt = re.search(r'\n(?=(?:@|def |class |# =+\n))', text[m.end():])
    if nxt:
        end = m.end() + nxt.start()
    else:
        end = len(text)
    # Always keep a blank line between the previous block and the next one.
    head = text[:start].rstrip() + '\n\n'
    return head + text[end:].lstrip('\n')

for name in (
    "test_handle_roots_lists_sub_repos",
    "test_handle_roots_current_reflects_active",
    "test_handle_roots_base_is_git",
    "test_handle_roots_base_missing",
    "test_handle_roots_skips_symlink_escape",
    "test_handle_git_root_valid_sub",
    "test_handle_git_root_dot_resets",
    "test_handle_git_root_rejects_parent",
    "test_handle_git_root_rejects_absolute",
    "test_handle_git_root_rejects_excluded",
    "test_handle_git_root_rejects_file",
    "test_handle_git_root_rejects_nonexistent",
    "test_handle_git_root_rejects_symlink_escape",
    # helper-level tests for _is_git_repo (dropped from readonly.py)
    "test_is_git_repo_gitdir_file_valid",
    "test_is_git_repo_gitdir_file_missing_target",
    "test_is_git_repo_gitdir_file_empty",
    "test_is_git_repo_gitdir_file_wrong_prefix",
):
    src = drop_test(src, name)

open(path, "w", encoding="utf-8").write(src)
PY

# Community repo does NOT need the split/sync tooling itself — those are
# build tools of the Pro repo. Shipping them would (a) leak the full Pro
# prompt inventory in the pro_identifiers verify array + strip rules, and
# (b) confuse Community users with `pnpm split:community` scripts that
# would rebuild a repo from a repo that has no Pro code. Remove both
# scripts here; the pnpm entries in package.json are stripped later (after
# the repo-meta copy at section 2d — package.json is not on disk yet).
rm -f "$DEST/scripts/split-community.sh"
rm -f "$DEST/scripts/sync-community.sh"

# scripts/README.md — drop the split/sync tooling references if present.
if [[ -f "$DEST/scripts/README.md" ]]; then
  python3 - "$DEST/scripts/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Drop any table row / section that mentions split-community or sync-community.
src = re.sub(
    r'[^\n]*\b(split-community|sync-community|split:community|sync:community)\b[^\n]*\n',
    '',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY
fi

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

# Repo meta (license, readme, workspace, tooling) -------------------------
for f in package.json pnpm-workspace.yaml pnpm-lock.yaml vitest.config.js \
         eslint.config.mjs .prettierrc .prettierignore .gitignore .gitattributes; do
  [[ -f "$SRC/$f" ]] && cp "$SRC/$f" "$DEST/$f"
done

# package.json — drop the split/sync pnpm scripts. The scripts themselves
# were removed above; leaving the pnpm entries would point at missing
# files. This runs here (not earlier) because package.json is only on
# disk after the repo-meta copy above.
python3 - "$DEST/package.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))
for key in ("split:community", "sync:community"):
    data.get("scripts", {}).pop(key, None)
json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY

# eslint.config.mjs — the runctxGlobals map declares every cross-file global
# prompt constant. In the Community build only AGENTCTX_CONTENT ships, so
# drop the Pro-only entries from the globals map (they would otherwise leak
# the Pro prompt inventory into the public repo's lint config).
#
# NOTE: this MUST run after the repo-meta copy above — the file is not on
# disk yet at the top of the script.
python3 - "$DEST/eslint.config.mjs" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

pro_prompt_consts = (
    "TODO_TASK_CONTENT",
    "DEV_CONTENT",
    "REVIEWER_CONTENT",
    "PAYLOAD_SKILL_CONTENT",
    "DEV_SKILL_CONTENT",
    "REVIEWER_SKILL_CONTENT",
    "E2E_CRUD_SKILL_CONTENT",
    "E2E_SWITCH_AGENTS_CONTENT",
)

for name in pro_prompt_consts:
    # Match a whole line: optional leading whitespace + NAME + ':' + value + ','
    src, n = re.subn(
        r'^[ \t]*' + re.escape(name) + r'\s*:\s*"readonly"\s*,\s*\n',
        '',
        src,
        count=1,
        flags=re.MULTILINE,
    )
    if n == 0:
        sys.stderr.write(
            f"eslint.config.mjs: Pro prompt const not found to strip: {name}\n"
        )
        sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# README — copy then rebrand for the community build below (after the
# extension tree is pruned) so the description matches the shipped
# feature set (chatgpt/claude/gemini/deepseek, no Pro tabs).
[[ -f "$SRC/README.md" ]] && cp "$SRC/README.md" "$DEST/README.md"
for d in prompts; do
  [[ -d "$SRC/$d" ]] && cp -R "$SRC/$d" "$DEST/$d"
done

# ---------- 3. Extension tree — copy whole, then prune Pro ---------------
mkdir -p "$DEST/runctx-extension"
cp -R "$SRC/runctx-extension/." "$DEST/runctx-extension/"

EXT="$DEST/runctx-extension"

# 3a. Pro-only extension files (docs §4.3) — delete after copy.
rm -f "$EXT/popup/project.js" "$EXT/popup/project.css" \
      "$EXT/popup/terminal.js" "$EXT/popup/terminal.css" \
      "$EXT/popup/chat.js" "$EXT/popup/chat.css" \
      "$EXT/popup/skills.js" "$EXT/popup/skills.css" \
      "$EXT/popup/skill-editor.js" "$EXT/popup/skill-store.js" "$EXT/popup/skills-io.js" \
      "$EXT/popup/roles.js" "$EXT/popup/roles.css" \
      "$EXT/services/diff-preview-modal.js" \
      "$EXT/services/license-check.js" \
      "$EXT/utils/diff.js"
# Stats sub-tabs (By Tool / By AI / Timeline + Export/Reset analytics) are
# Pro-only. The Community Stats tab is the basic Overview rendered by
# popup/tokens.js (session/input/output counters). Drop the analytics UI
# file + its stylesheet so the open-source build has nothing to strip back
# in later.
rm -f "$EXT/popup/stats.js" "$EXT/popup/stats-analytics.css"
rm -rf "$EXT/mention"
rm -f "$EXT/adapters/qwen.js" \
      "$EXT/adapters/zai.js" "$EXT/adapters/kimi.js" "$EXT/adapters/huggingface.js" \
      "$EXT/adapters/ptero.js" "$EXT/adapters/duck.js" "$EXT/adapters/arena.js" \
      "$EXT/adapters/aistudio.js"
# license.js (content API) is Pro — it talks to the Pro license-check.js in
# background. Community has no license subsystem at all.
rm -f "$EXT/services/license.js"
# Mobile remote (WS bridge + token UI) is Pro-only for now. It is hardcoded
# to DeepSeek, and we don't want to ship that site-specific coupling in the
# open-source build before we generalise it to chatgpt/claude.
rm -f "$EXT/mobile-bridge.js" "$EXT/popup/mobile-token.js" "$EXT/popup/mobile-token.css"
# Pro-only brand marks:
#   - logo-pro.svg      (header logo with the small amber star)
#   - icons/48-pro.png  (toolbar icon: original 48.png + the same star)
# Community keeps the plain logo.svg + the original icons/48.png so the
# two builds look distinct at a glance.
rm -f "$EXT/assets/logo-pro.svg" "$EXT/icons/48-pro.png"
# The Pro icon generator itself is build tooling — never ship it in the
# Community repo.
rm -f "$DEST/scripts/make-pro-icon.py"
# prompts.js.bak is a stale backup of the Pro-era prompts file; it leaks
# every Pro prompt constant into the Community repo even though prompts.js is
# regenerated. Always drop it.
rm -f "$EXT/popup/prompts.js.bak"
# services/__tests__ holds vitest unit tests. They reference Pro identifiers
# on purpose (they check the plan gate), and some assertions use the legacy
# 'free' string to lock the Community branch behavior. The verify block's
# free_hits grep whitelists this directory — the tests would otherwise trip
# a false-positive. Keeping the tests is deliberate: they ship with the
# Community build so contributors can run `npx vitest run` locally.
# (Plan to move this into a dedicated test/ dir at the repo root is tracked
# in docs/split-5-checklist.md under P2.)

# Pro prompt skill files (keep prompts/agentctx.txt)
if [[ -d "$EXT/prompts" ]]; then
  find "$EXT/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# Repo-level prompts/ also contains Pro prompt files. Keep only agentctx.txt.
if [[ -d "$DEST/prompts" ]]; then
  find "$DEST/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# Regenerate popup/prompts.js from the remaining prompts/*.txt. The source
# file is auto-generated and — after the prune above — only agentctx.txt is
# left, so the output contains only AGENTCTX_CONTENT (no dev/reviewer/skill
# constants). This keeps popup/actions-inject.js (which references
# AGENTCTX_CONTENT) working while dropping all Pro prompt constants.
if [[ -f "$DEST/sync-prompts.py" ]]; then
  ( cd "$DEST" && python3 sync-prompts.py >/dev/null ) || {
    echo "error: sync-prompts.py failed in $DEST" >&2
    exit 1
  }
  # sync-prompts.py writes a prompts.js.bak on every run. That backup still
  # contains every Pro prompt constant — never ship it in the Community repo.
  rm -f "$EXT/popup/prompts.js.bak"
fi

# NOTE: __pycache__ / *.pyc cleanup runs at the END of the script (just
# before the staging swap), not here. The verify block below imports
# `runctx.constants` + `runctx.dispatcher` from the staging tree, which
# regenerates __pycache__ — so a cleanup pass here would be undone.
# See "Prune Python caches (final pass)" in section 5d.

# ---------- 4. Strip Pro references from shared Community files ---------------
# popup.html — drop Pro stylesheets, scripts, and tab-content blocks.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

pro_css = ("skills", "project", "terminal", "chat")
pro_js = ("skill-store", "skill-editor", "skills-io", "skills",
          "project", "terminal", "chat")

for name in pro_css:
    src = re.sub(rf'\s*<link[^>]*"popup/{name}\.css"[^>]*>\n', "", src)
for name in pro_js:
    src = re.sub(rf'\s*<script[^>]*"popup/{name}\.js"[^>]*></script>\n', "", src)

# Remove the <button class="tab-btn" data-tab="X" ...> for Pro tabs.
pro_tabs = ("project", "terminal", "chat", "skills")
for tab in pro_tabs:
    src = re.sub(
        rf'\s*<button[^>]*data-tab="{tab}"[^>]*>(?:.*?)</button>\n',
        '\n',
        src,
        flags=re.DOTALL,
    )

# Remove <div id="tab-X" ...> ... </div> for Pro tabs. Match the opening tag
# then the balanced closing </div> via a simple depth counter on <div/</div>.
for tab in pro_tabs:
    # Also drop the leading `<!-- Tab: X -->` comment if present, so the
    # Community popup.html does not carry empty Pro-tab markers.
    src = re.sub(
        rf'[ \t]*<!-- Tab: {tab.capitalize()} -->\s*\n', '', src
    )
    pattern = re.compile(rf'[ \t]*<div id="tab-{tab}"[^>]*>')
    m = pattern.search(src)
    if not m:
        continue
    start = m.start()
    # consume leading whitespace / newline
    i = m.end()
    depth = 1
    while i < len(src) and depth > 0:
        nxt_open = src.find("<div", i)
        nxt_close = src.find("</div>", i)
        if nxt_close == -1:
            break
        if nxt_open != -1 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 4
        else:
            depth -= 1
            i = nxt_close + 6
    end = i
    # eat one trailing newline if present
    if src[end:end+1] == "\n":
        end += 1
    src = src[:start] + src[end:]

open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — strip the Pro-only Stats analytics sub-tabs. The
# Community Stats tab keeps ONLY the Overview panel (tokens.js renders it).
# Removes: the <link> for stats-analytics.css, the <script> for stats.js,
# the .stats-subtabs bar, and the three Pro sub-panels (bytool/byai/
# timeline) + the analytics actions (Export CSV/JSON, Reset analytics).
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the analytics stylesheet + script tags.
src = re.sub(r'\s*<link[^>]*"popup/stats-analytics\.css"[^>]*>\n', '\n', src)
src = re.sub(r'\s*<script[^>]*"popup/stats\.js"[^>]*></script>\n', '\n', src)

# 2. Drop the sub-tabs bar (only renders the 4 sub-tab buttons).
src = re.sub(
    r'[ \t]*<div class="stats-subtabs" id="statsSubtabs">.*?</div>\n',
    '',
    src,
    count=1,
    flags=re.DOTALL,
)

# 3. Drop the three Pro sub-panels (bytool, byai, timeline). Each is a
#    `<div class="stats-panel" data-panel="X">...` closed by a balanced
#    </div> at the same indent.
for panel in ("bytool", "byai", "timeline"):
    m = re.search(
        r'[ \t]*<div class="stats-panel" data-panel="' + re.escape(panel) + r'">',
        src,
    )
    if not m:
        continue
    start = m.start()
    i = src.find('>', start) + 1
    depth = 1
    while i < len(src) and depth > 0:
        nxt_open = src.find('<div', i)
        nxt_close = src.find('</div>', i)
        if nxt_close == -1:
            break
        if nxt_open != -1 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 4
        else:
            depth -= 1
            i = nxt_close + 6
    end = i
    if src[end:end+1] == "\n":
        end += 1
    src = src[:start] + src[end:]

# 4. Drop the analytics actions button group (Export CSV / Export JSON /
#    Reset analytics).
m = re.search(
    r'[ \t]*<div class="btn-group stats-actions">.*?</div>\n',
    src,
    flags=re.DOTALL,
)
if m:
    src = src[:m.start()] + src[m.end():]

# 5. The Overview panel is the only one left, so the sub-tab wrapper
#    classes (`stats-panel active` + `data-panel`) are dead. Rewrite the
#    panel div to a plain container so no analytics-specific class name
#    leaks into the Community markup.
src = src.replace(
    '<div class="stats-panel active" data-panel="overview">',
    '<div class="stats-overview">',
)
src = src.replace(
    '<!-- Sub-panel: Overview -->',
    '<!-- Stats: Overview (Community) -->',
)

open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — sanity check: no inline <script> allowed (MV3 CSP).
if grep -q '<script>' "$EXT/popup.html"; then
  echo "warning: inline <script> found in $EXT/popup.html — MV3 CSP will block it" >&2
fi

# popup.html — strip the License UI section (Pro-only, references
# services/license.js which is not shipped in Community).
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# The License section is a <div class="section-divider"> containing the
# section header 'License'. Match with a whitespace-tolerant regex so
# prettier reformatting cannot break the strip (indent-agnostic).
m = re.search(
    r'[ \t]*<div class="section-divider">\s*<div class="section-header">License</div>',
    src,
)
if m:
    # Match starts at the section-divider opening <div>; walk forward to its
    # balanced </div> using a depth counter.
    start = m.start()
    i = src.find(">", start) + 1
    depth = 1
    while i < len(src) and depth > 0:
        nxt_open = src.find("<div", i)
        nxt_close = src.find("</div>", i)
        if nxt_close == -1:
            break
        if nxt_open != -1 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 4
        else:
            depth -= 1
            i = nxt_close + 6
    end = i
    if src[end:end+1] == "\n":
        end += 1
    src = src[:start] + src[end:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — strip the Mobile Remote section + its script/css tags.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\s*<link[^>]*"popup/mobile-token\.css"[^>]*>\n', '\n', src)
src = re.sub(r'\s*<script[^>]*"popup/mobile-token\.js"[^>]*></script>\n', '\n', src)
m = re.search(
    r'[ \t]*<div class="section-divider">\s*<div class="section-header">Mobile Remote</div>',
    src,
)
if m:
    start = m.start()
    i = src.find(">", start) + 1
    depth = 1
    while i < len(src) and depth > 0:
        nxt_open = src.find("<div", i)
        nxt_close = src.find("</div>", i)
        if nxt_close == -1:
            break
        if nxt_open != -1 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 4
        else:
            depth -= 1
            i = nxt_close + 6
    end = i
    if src[end:end+1] == "\n":
        end += 1
    src = src[:start] + src[end:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — strip the Diff Preview toggle (Pro-only feature; the
# service that implements it — services/diff-preview-modal.js — is removed
# from Community, so the toggle would be dead UI).
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the <div class="row"> block that contains 'Diff Preview' label.
m = re.search(
    r'[ \t]*<div class="row">\s*<div class="label">\s*<strong>Diff Preview</strong>',
    src,
)
if m:
    start = m.start()
    # Walk forward to the balanced </div> of this row.
    i = src.find('>', start) + 1
    depth = 1
    while i < len(src) and depth > 0:
        nxt_open = src.find('<div', i)
        nxt_close = src.find('</div>', i)
        if nxt_close == -1:
            break
        if nxt_open != -1 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 4
        else:
            depth -= 1
            i = nxt_close + 6
    end = i
    if src[end:end+1] == "\n":
        end += 1
    src = src[:start] + src[end:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup/actions-inject.js — drop the diff-preview toggle wiring (Community does
# not ship diff-preview-modal.js, and the toggle UI is stripped above).
python3 - "$EXT/popup/actions-inject.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Remove the diff-preview helper functions + their setup call. Precisely:
# drop any top-level `function setupDiffPreviewToggle` block and the
# `setupDiffPreviewToggle()` call. The load/save helpers become unused, so
# strip them too when they reference diffPreviewMode.
def drop_function(text, name):
    pat = re.compile(r'\n*(?:async\s+)?function\s+' + re.escape(name) + r'\s*\([^)]*\)\s*\{')
    m = pat.search(text)
    if not m:
        return text
    start = m.start()
    i = text.find('{', m.end() - 1)
    depth = 1
    i += 1
    while i < len(text) and depth > 0:
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
        i += 1
    if text[i:i+1] == '\n':
        i += 1
    return text[:start] + '\n' + text[i:]

for fn in ("setupDiffPreviewToggle", "loadDiffPreviewState"):
    src = drop_function(src, fn)
# Drop the setup call.
src = re.sub(r'\n\s*setupDiffPreviewToggle\(\);\s*\n', '\n', src)
# Drop the window.__RUNCTX_POPUP__ exports that point at the removed
# functions — otherwise the assignment references undefined identifiers
# and throws ReferenceError at load time.
for fn in ("setupDiffPreviewToggle", "loadDiffPreviewState"):
    src = re.sub(
        r'\n*window\.__RUNCTX_POPUP__\.' + re.escape(fn) + r'\s*=\s*' + re.escape(fn) + r';\s*',
        '\n',
        src,
    )
# Drop the now-orphan DIFF PREVIEW TOGGLE banner + its constants, which only
# existed to serve the removed functions.
src = re.sub(
    r"\n*// =+\n// DIFF PREVIEW TOGGLE\n// =+\n(?:[^\n]*\n)*?"
    r"const DIFF_PREVIEW_MODE_ALWAYS = ['\"]always['\"];\n"
    r"const DIFF_PREVIEW_MODE_NEVER = ['\"]never['\"];\n",
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the direct calls to the diff-preview helpers, which live in
# popup/actions-inject.js and are stripped above. Without this, popup.js
# throws ReferenceError on load in the Community repo.
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Remove the two calls plus their leading comment line (if present).
src = re.sub(
    r'\n*// Setup diff-preview toggle\nsetupDiffPreviewToggle\(\);\n',
    '\n',
    src,
)
src = re.sub(
    r'\n*// Load diff-preview state\nloadDiffPreviewState\(\);\n',
    '\n',
    src,
)
# Safety net: strip any leftover bare calls (no comment prefix).
src = re.sub(r'\n\s*setupDiffPreviewToggle\(\);\s*\n', '\n', src)
src = re.sub(r'\n\s*loadDiffPreviewState\(\);\s*\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the setupLicenseUI() call (no license subsystem in Community).
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n// Setup License UI \(Activate / Deactivate license key\)\nif \(window\.__RUNCTX_POPUP__\?\.setupLicenseUI\) \{\n  window\.__RUNCTX_POPUP__\.setupLicenseUI\(\);\n\}\n',
    "\n",
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the Pro analytics refresh + init calls. The Community
# Stats tab renders only the Overview panel (tokens.js); stats.js is not
# shipped, so any call into it would be dead.
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the `window.__RUNCTX_POPUP__?.refreshAnalytics?.();` line (with its
# surrounding try/await context preserved by only removing the line).
src = re.sub(
    r'\n\s*window\.__RUNCTX_POPUP__\?\.refreshAnalytics\?\.\(\);\n',
    '\n',
    src,
)

# Drop the analytics init block + its banner comment.
src = re.sub(
    r'\n// Init Stats analytics sub-tab[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*window\.__RUNCTX_POPUP__\?\.initStatsAnalytics\?\.\(\);\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — drop the Pro analytics + origin message handlers. The
# /analytics and /origin endpoints do not exist in the Community bridge
# (stripped above), so leaving the handlers would proxy to a 404.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

for msg in (
    "RUNCTX_BRIDGE_ANALYTICS",
    "RUNCTX_BRIDGE_ORIGIN",
    "RUNCTX_BRIDGE_ANALYTICS_EXPORT",
    "RUNCTX_BRIDGE_ANALYTICS_RESET",
):
    src = re.sub(
        r'\n\s*if \(message\?\.type === "' + re.escape(msg) + r'"\) \{.*?\n\s*return true;\n\s*\}\n',
        '\n',
        src,
        count=1,
        flags=re.DOTALL,
    )

# Drop the proxyBridgeJson() helper comment that referenced analytics.
src = src.replace(
    '// Wrapper: goi proxyBridgeRequest + parse JSON + tra ve shape thong nhat\n'
    '// { ok, status, data } hoac { ok: false, error }. Dung cho cac handler\n'
    '// analytics (ANALYTICS/ORIGIN/EXPORT/RESET) de tranh lap code.\n',
    '// Wrapper: goi proxyBridgeRequest + parse JSON + tra ve shape thong nhat\n'
    '// { ok, status, data } hoac { ok: false, error }.\n',
)

open(path, "w", encoding="utf-8").write(src)
PY

# background.js — drop the Pro sub-run panel handlers (Tab Terminal UI).
# The /subruns and /subruns/kill endpoints are stripped above; these
# handlers would only proxy to a 404 in the Community build.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

for msg in ("RUNCTX_BRIDGE_SUBRUNS", "RUNCTX_BRIDGE_SUBRUNS_KILL"):
    src = re.sub(
        r'\n\s*if \(message\?\.type === "' + re.escape(msg) + r'"\) \{.*?\n\s*return true;\n\s*\}\n',
        '\n',
        src,
        count=1,
        flags=re.DOTALL,
    )

open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-watcher.js — drop the analytics origin attribution call.
# It posts to /origin, which does not exist in the Community bridge.
python3 - "$EXT/services/payload-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n\s*// Analytics attribution: bao cho bridge biet payload nay copy tu AI nao\.\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*try \{\n'
    r'\s*const role = window\.__RUNCTX__\.AdapterRegistry\?\.getCurrentRole\?\.\(\) \|\| "unknown";\n'
    r'\s*chrome\.runtime\.sendMessage\(\{ type: "RUNCTX_BRIDGE_ORIGIN", role \}\);\n'
    r'\s*\} catch \{\}\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup/settings.js — drop the license UI block + expose lines.
python3 - "$EXT/popup/settings.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Remove the LICENSE UI section (from the banner comment through the last
# renderLicenseStatus() call, just before the 'Expose to window' block).
start = src.find('// ============================================================\n// LICENSE UI')
end = src.find('// Expose to window for other scripts')
if start != -1 and end != -1 and end > start:
    src = src[:start] + src[end:]
# Drop the two expose lines for license helpers.
src = src.replace(
    'window.__RUNCTX_POPUP__.renderLicenseStatus = renderLicenseStatus;\n',
    '',
)
src = src.replace(
    'window.__RUNCTX_POPUP__.setupLicenseUI = setupLicenseUI;\n',
    '',
)
open(path, "w", encoding="utf-8").write(src)
PY

# manifest.json — rebrand + swap toolbar icon + remove Pro hosts/adapters/mention/license/diff-preview.
python3 - "$EXT/manifest.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))

# Rebrand the extension for the community/open-source build and swap the
# toolbar icon to the plain (no-star) mark so Pro vs Community is obvious
# at a glance in the Chrome toolbar.
data["icons"] = {"48": "icons/48.png"}
data.setdefault("action", {})["default_icon"] = "icons/48.png"
data["name"] = "Sonsery Flow Community"
data["description"] = (
    "AI workflow automation (community edition) — bridge AI chat to your "
    "terminal across ChatGPT, Claude, Gemini, DeepSeek. Zero API keys."
)

# Hosts kept in Pro only. Gemini + DeepSeek are part of the Community set
# (their adapters ship in Community too), so they are NOT in this list.
pro_hosts = {
    "https://chat.qwen.ai/*", "https://chat.z.ai/*",
    "https://www.kimi.ai/*", "https://kimi.ai/*",
    "https://www.kimi.com/*", "https://kimi.com/*",
    "https://huggingface.co/*", "https://ptero.pro/*",
    "https://duck.ai/*", "https://arena.ai/*",
    "https://aistudio.google.com/*",
}
pro_js = {
    "adapters/qwen.js",
    "adapters/zai.js", "adapters/kimi.js", "adapters/huggingface.js",
    "adapters/ptero.js", "adapters/duck.js", "adapters/arena.js",
    "adapters/aistudio.js",
    "services/diff-preview-modal.js",
    "services/license.js",
    "mention/rpc-bridge.js", "mention/id-injector.js", "mention/core.js",
    "mobile-bridge.js",
}

data["host_permissions"] = [h for h in data.get("host_permissions", []) if h not in pro_hosts]

for cs in data.get("content_scripts", []):
    cs["matches"] = [m for m in cs.get("matches", []) if m not in pro_hosts]
    cs["js"] = [j for j in cs.get("js", []) if j not in pro_js]
# (currently a single content_scripts entry — the loop above is future-proof)

for war in data.get("web_accessible_resources", []):
    war["resources"] = [r for r in war.get("resources", []) if not r.startswith("mention/")]
    war["matches"] = [m for m in war.get("matches", []) if m not in pro_hosts]

json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY

# adapters (gemini.js, deepseek.js) — strip @mention support. The
# mention/ folder is removed from the Community build, so adapters must
# not advertise supportsMention nor call window.__RUNCTX__.Mention.*.
python3 - "$EXT/adapters/deepseek.js" "$EXT/adapters/gemini.js" <<'PY'
import re, sys
for path in sys.argv[1:]:
    src = open(path, encoding="utf-8").read()
    # Drop the `supportsMention: true,` line (and any adjacent comment line
    # that mentions @mention / mention support).
    src = re.sub(r'\n\s*//[^\n]*@mention[^\n]*\n', '\n', src)
    src = re.sub(r'\n\s*supportsMention:\s*true,', '', src)
    # Replace the whole `window.__RUNCTX__.Mention?.<fn>?.() || null`
    # expression with a plain `null`, so we do not leave `null || null`
    # behind.
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+\?\.\(\)\s*\|\|\s*null',
        'null',
        src,
    )
    # Fallback for any remaining Mention reference.
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+\?\.\(\)',
        'null',
        src,
    )
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+',
        'null',
        src,
    )
    open(path, "w", encoding="utf-8").write(src)
PY

# popup/helpers.js — reduce the autoCollapseSidebar supported-host list
# to the two Community hosts. The list is only a fast pre-check before
# injecting the collapse script; leaving Pro hosts in leaks the full Pro
# host inventory into the open-source build.
python3 - "$EXT/popup/helpers.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Block 1 (autoCollapseSidebar): flat list.
pattern1 = re.compile(
    r'const supported =\s*\n(?:\s*tab\.url\.includes\([^\n]*\) \|\|\s*\n?)*\s*tab\.url\.includes\([^\n]*\);',
    re.MULTILINE,
)
replacement1 = (
    'const supported =\n'
    '      tab.url.includes("chatgpt.com") ||\n'
    '      tab.url.includes("claude.ai") ||\n'
    '      tab.url.includes("gemini.google.com") ||\n'
    '      tab.url.includes("chat.deepseek.com");'
)
src, n1 = pattern1.subn(replacement1, src, count=1)

# Block 2 (runInTab): wrapped in `tab.url && (...)`.
pattern2 = re.compile(
    r'const supported =\s*\n\s*tab\.url &&\s*\n'
    r'\s*\(tab\.url\.includes\("chatgpt\.com"\) \|\|\s*\n'
    r'(?:\s*tab\.url\.includes\([^\n]*\) \|\|\s*\n?)*'
    r'\s*tab\.url\.includes\("aistudio\.google\.com"\)\);',
    re.MULTILINE,
)
replacement2 = (
    'const supported =\n'
    '    tab.url &&\n'
    '    (tab.url.includes("chatgpt.com") ||\n'
    '      tab.url.includes("claude.ai") ||\n'
    '      tab.url.includes("gemini.google.com") ||\n'
    '      tab.url.includes("chat.deepseek.com"));'
)
src, n2 = pattern2.subn(replacement2, src, count=1)

if n1 == 0 or n2 == 0:
    sys.stderr.write(f"helpers.js: pattern miss n1={n1} n2={n2}\n")
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — strip the DeepSeek chat-scrape subsystem. It only serves
# the Pro Chat tab (RUNCTX_CHAT_FETCH), which doesn't exist in the Community
# build. Removing DEEPSEEK_HOST_RE + findDeepSeekTab + handleChatFetch + the
# onMessage branch keeps the open-source build clean.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Remove the block from the CHAT FETCH banner through the end of
#    handleChatFetch() (the function right before handleSwitchTab).
banner = re.search(r'\n// =+\n// CHAT FETCH[^\n]*\n// =+\n', src)
if banner:
    start = banner.start()
    end_marker = src.find('async function handleSwitchTab', start)
    if end_marker != -1:
        src = src[:start] + '\n' + src[end_marker:]

# 2. Remove the RUNCTX_CHAT_FETCH branch from the onMessage listener.
src = re.sub(
    r'\n\s*if \(message\?\.type === "RUNCTX_CHAT_FETCH"\) \{.*?\n\s*return true;\n\s*\}\n',
    '\n',
    src,
    count=1,
    flags=re.DOTALL,
)
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — strip the mobile-bridge specific branches + comments.
# - the RUNCTX_TOGGLE_AUTOMATION message handler (only mobile-bridge sends it)
# - the two comments that reference mobile-bridge (216-218, 707)
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the RUNCTX_TOGGLE_AUTOMATION branch from the onMessage listener.
src = re.sub(
    r'\n\s*if \(message\?\.type === "RUNCTX_TOGGLE_AUTOMATION"\) \{.*?\n\s*\}\n',
    '\n',
    src,
    count=1,
    flags=re.DOTALL,
)

# 2. Drop the trailing comment that only existed for mobile.
src = re.sub(
    r'\n// Message handler cho mobile-bridge[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)

# 3. Neutralize the setAutomation banner comment.
src = src.replace(
    '// AUTOMATION TOGGLE — dùng chung cho hotkey + mobile-bridge',
    '// AUTOMATION TOGGLE — dùng chung cho hotkey + các action handler',
)
src = src.replace(
    '// (message RUNCTX_TOGGLE_AUTOMATION) đều gọi hàm này -> không lệch logic.',
    '// đều gọi hàm này -> không lệch logic.',
)

# 4. Drop the pinned-tab comment that referenced mobile bridge.
src = re.sub(
    r'\n\s*// Nếu tab vừa đóng là tab đang được extension ghim \(pinnedTabId dùng cho\n\s*// mobile bridge\)[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# content.js — neutralize the two comments that reference mobile-bridge.
python3 - "$EXT/content.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    '// Expose cho mobile-bridge.js (content script cùng context) tái sử dụng.\n',
    '// Expose trên namespace __RUNCTX__ để các module cùng context tái sử dụng.\n',
)
src = src.replace(
    '// Gắn scraper lên namespace để mobile-bridge.js gọi trực tiếp (cùng tab).\n',
    '// Gắn scraper lên namespace để các module cùng context gọi trực tiếp.\n',
)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-watcher.js — strip the sendRejectionFeedback helper.
# It is only called from the diff-preview gate (which is removed above), so
# in the Community build it is dead Pro logic (references the Pro reject
# flow). Removing it keeps the open-source file focused on the core copy
# pipeline.
python3 - "$EXT/services/payload-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the REJECTION FEEDBACK banner + the whole async function.
pattern = re.compile(
    r'\n// =+\n// REJECTION FEEDBACK\n// =+\n(?:[^\n]*\n)*?'
    r'async function sendRejectionFeedback\(\{ tool, reason, files, commands \}\) \{.*?\n\}\n',
    re.DOTALL,
)
src, n = pattern.subn('\n', src, count=1)
if n == 0:
    sys.stderr.write("payload-watcher.js: sendRejectionFeedback pattern not found\n")
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-watcher.js — strip the diff-preview gate block. It
# references window.__RUNCTX__.DiffPreviewModal, which only exists in the
# Pro build (services/diff-preview-modal.js). The runtime already guards
# with `if (PreviewModal && ...)`, but leaving the block in the Community
# build is dead code and leaks Pro details.
python3 - "$EXT/services/payload-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match from the banner comment through the end of the enclosing try/catch.
pattern = re.compile(
    r'\n[ \t]*// ---- Diff preview gate.*?\n[ \t]*\} catch \(previewErr\) \{.*?\n[ \t]*\}\n',
    re.DOTALL,
)
src = pattern.sub('\n', src, count=1)
open(path, "w", encoding="utf-8").write(src)
PY

# Shared Community files — strip references to internal docs (docs/split-*.md)
# that are NOT shipped in the Community repo (docs/ folder is Pro-only).
python3 - "$EXT/background.js" "$EXT/adapters/index.js" "$EXT/content-marker.js" "$EXT/popup/plan-init.js" <<'PY'
import os, re, sys
for path in sys.argv[1:]:
    if not os.path.exists(path):
        continue
    src = open(path, encoding="utf-8").read()
    src = re.sub(
        r'[^\n]*docs/split-[0-9A-Za-z\-*]*\.md[^\n]*\n',
        '',
        src,
    )
    open(path, "w", encoding="utf-8").write(src)
PY

# adapters/index.js — the getCurrentRole() accessor was only used by the
# Pro analytics origin attribution (payload-watcher POST /origin). The call
# is stripped above; keep the method (harmless public accessor) but drop
# the analytics-specific comment so the Community build does not leak the
# feature name.
python3 - "$EXT/adapters/index.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    '  // Dung cho analytics attribution: payload copy tu tab AI nao.\n',
    '  // Tra role hien tai cua adapter dang active (neu co).\n',
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup/features.js — collapse the Pro-aware banner comment into a
# shorter Community-appropriate one that describes the plan mechanism
# without leaking Pro/license details.
python3 - "$EXT/popup/features.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

new_header = (
    "// ============================================================\n"
    "// FEATURE FLAGS\n"
    "// ============================================================\n"
    "// Central place to \"unplug\" features without deleting code.\n"
    "// Flip a flag to true to re-enable the feature fully.\n"
    "//\n"
    "// PLAN\n"
    "// ----\n"
    "// `window.__RUNCTX_PLAN__` is the single source of truth for the plan.\n"
    "// It is hydrated from chrome.storage.local.currentPlan by\n"
    "// popup/plan-init.js before any plan-gated UI is rendered.\n"
    "//\n"
    "// Default is 'community'. A Pro license activated via Settings flips it\n"
    "// to 'pro' and the popup reloads with the full UI.\n"
    "//\n"
    "// Quick toggle for dev/test (DevTools console of the popup):\n"
    "//   chrome.storage.local.set({ currentPlan: \"pro\"       }, () => location.reload());\n"
    "//   chrome.storage.local.set({ currentPlan: \"community\" }, () => location.reload());\n"
    "//   chrome.storage.local.remove(\"currentPlan\",             () => location.reload());\n"
    "// --------------------------------------------------------------------\n"
)

idx = src.find("window.__RUNCTX_PLAN__ = ")
if idx != -1:
    src = new_header + "\n" + src[idx:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup/plan-init.js — trim the license-specific comment in the storage
# callback into a short, Community-neutral note. The upstream comment block
# ends with "See docs/split-4-rules.md rule 8." — the docs/split-* strip
# above already removed that line, leaving a dangling "See". This pass
# rewrites the whole block cleanly.
python3 - "$EXT/popup/plan-init.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n\s*// No stored plan: default to \'community\'[^\n]*\n(?:\s*//[^\n]*\n)*',
    "\n        // No stored plan: default to 'community'.\n",
    src,
)
src = re.sub(
    r'\n\s*// No stored plan: default to \'free\'[^\n]*\n(?:\s*//[^\n]*\n)*',
    "\n        // No stored plan: default to 'community'.\n",
    src,
)
# Safety net: collapse a dangling "See\n" line left by the docs/split-*.md
# strip above (upstream comment ended with "See docs/split-4-rules.md rule 8.").
src = re.sub(r'\n\s*// See\s*\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the Pro-only bullet from the header index.
python3 - "$EXT/popup.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace('//   - popup/skills.js    (renderSkills)\n', '')
open(path, "w", encoding="utf-8").write(src)
PY

# popup/actions-inject.js — replace the whole dev/reviewer/agentctx
# branch with a single agentctx branch. The dev/reviewer branches reference
# DEV_CONTENT/REVIEWER_CONTENT, which are Pro prompt constants and no longer
# exist in the Community prompts.js (see sync-prompts.py regen above).
python3 - "$EXT/popup/actions-inject.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Find 'if (selected === "dev") {' and walk to its balanced close, then
# consume the following 'else if (selected === "reviewer") { ... }' and
# the trailing 'else { ... }' — the whole if/else-if/else chain.
start_re = re.compile(r'[ \t]*if \(selected === "dev"\) \{')
m = start_re.search(src)
if m:
    start = m.start()

    def balance(text, i):
        depth = 0
        while i < len(text):
            c = text[i]
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return i + 1
            i += 1
        return i

    # dev block
    j = src.find("{", m.end() - 1)
    j = balance(src, j)
    # else-if reviewer block
    m2 = re.compile(r'\s*else if \(selected === "reviewer"\) \{').match(src, j)
    if m2:
        j = src.find("{", m2.end() - 1)
        j = balance(src, j)
    # final else block
    m3 = re.compile(r'\s*else \{').match(src, j)
    if m3:
        j = src.find("{", m3.end() - 1)
        j = balance(src, j)

    # Replacement: a single unconditional agentctx assignment. Keep the same
    # variable names the rest of the handler uses (contextText, label).
    replacement = (
        '    contextText = AGENTCTX_CONTENT;\n'
        '    label = "Agentctx injected";\n'
        '    if (!contextText || contextText.trim() === "") {\n'
        '      contextText = `Bạn là AI assistant. Hỗ trợ code trong project local bằng runctx workflow.\n\n'
        'KHI CẦN TƯƠNG TÁC PROJECT:\n'
        '- Dùng runctx payload (batch/edit/write)\n'
        '- Không đoán file contents, imports, paths\n'
        '- Luôn investigate trước khi implement\n'
        '- Sau code block ghi "runctx"\n\n'
        'Khi hoàn thành task:\n'
        '{\n  "type": "done"\n}`;\n'
        '      toastInTab("⚠️ AGENTCTX_CONTENT empty, using fallback", "warn");\n'
        '    }'
    )
    src = src[:start] + replacement + src[j:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — remove the Pro-only options from the inject dropdown.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Strip <option value="dev">...</option> and <option value="reviewer">...</option>.
for value in ("dev", "reviewer"):
    src = re.sub(
        rf'\s*<option value="{value}">[^<]*</option>\n',
        '\n',
        src,
    )
open(path, "w", encoding="utf-8").write(src)
PY

# popup/actions-inject.js — drop the orphan comment referencing the
# Pro mention/id-injector.js (the file is removed from Community).
python3 - "$EXT/popup/actions-inject.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n*// Mirror cua mention/id-injector\.js[^\n]*\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# content.js — drop the @MENTION init block (Pro feature: mention/ is
# removed from Community, so the IIFE would spam "core.js not loaded" warnings).
python3 - "$EXT/content.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Locate the banner + IIFE.
m = re.search(r'\n// =+\n// @MENTION\b[^\n]*\n// =+\n', src)
if m:
    start = m.start()
    # Find the first '(function initMention()' after the banner.
    i = src.find("(function initMention()", start)
    if i != -1:
        # Walk forward through the body, balancing braces. `j` ends up at the
        # index of the '}' that closes the IIFE body.
        j = src.find("{", i)
        depth = 0
        while j < len(src):
            c = src[j]
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        # Now consume the tail ')();' up to and including the terminating ';'.
        k = src.find(";", j)
        if k != -1:
            j = k + 1
        # Consume one trailing newline.
        if src[j:j+1] == "\n":
            j += 1
        src = src[:start] + src[j:]
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — drop the Pro license importScripts line. Match the
# banner comment (3 lines) + the importScripts call with whitespace-tolerant
# patterns, so it survives future edits to the comment wording.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Remove any leading comment block that ends with the importScripts call.
# The comment block is 3 lines on the current Pro source, but we tolerate
# a variable number of comment lines.
pattern = re.compile(
    r'\n(?://[^\n]*\n)+[ \t]*importScripts\("services/license-check\.js"\);\n',
)
src, n = pattern.subn('\n', src, count=1)
if n == 0:
    sys.stderr.write(
        "background.js: importScripts('services/license-check.js') not found\n"
    )
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

# popup/features.js — default plan for the public repo. NOTE: this pass
# deliberately leaves the default plan value alone. The 'pro' -> 'community'
# flip happens once, later in the "Community-facing plan value" pass
# (search for that header below). Do NOT flip 'pro' -> 'free' here: that
# would make the pipeline depend on the later pass running afterwards,
# which is fragile if the order ever changes.


# ---------- 5. Community manifest tweaks --------------------------------------
# The Community manifest must not declare `side_panel` to point at a popup that
# has Pro-only CSS removed above — that's fine, we keep the same popup.html.
# Nothing to do here beyond the strip already done.

# ---------- 5b. Rebrand README for the community build --------------------
# Only chatgpt + claude + gemini + deepseek are shipped in Community; strip
# the other site names from the README description.
if [[ -f "$DEST/README.md" ]]; then
  python3 - "$DEST/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "# Sonsery Flow - AI Workflow Automation",
    "# Sonsery Flow Community - AI Workflow Automation",
)
src = re.sub(
    r"Công cụ giúp tự động hóa workflow giữa AI Chat \(ChatGPT, Claude[^)]*\) và terminal\.",
    "Công cụ giúp tự động hóa workflow giữa AI Chat (ChatGPT, Claude, Gemini, DeepSeek) và terminal. Community edition — MIT, open source.",
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY
fi

# ---------- 5b-bis. Strip Tab Role (switch multi-agent is Pro-only) -----
# Tab Role (Dev / Reviewer + Retry + Switch buttons) is 100% Pro: the switch
# pipeline (RUNCTX_SWITCH_TAB -> handleSwitchTab -> inject + auto-send in the
# other tab) is part of the multi-agent workflow. Strip the whole block from
# the Community build.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the <link rel="stylesheet" href="popup/roles.css"> tag.
# Prettier may inline multiple tags on one line, so match whitespace
# (including none) around the tag rather than requiring a newline.
src = re.sub(r'\s*<link[^>]*"popup/roles\.css"[^>]*>', '', src)

# 2. Drop the <script src="popup/roles.js"></script> tag.
src = re.sub(
    r'\s*<script[^>]*"popup/roles\.js"[^>]*></script>', '', src
)

# 3. Drop the whole Tab Role section (banner + role-row + roleStatus).
#
# We anchor on the closing `</div>` at the SAME indent as the section
# opener (8 spaces in the prettier-formatted popup.html). A naive
# brace/div depth counter mis-counts the opener because the preceding
# `<!-- Tab Role -->` comment sits on its own line — walking from the
# comment consumes the opener twice and overshoots into the next section
# (Inject Context / Pin Tab / Danger Zone). Anchoring on the indent-level
# `</div>` avoids the whole class of bugs.
m = re.search(
    r'(?P<indent>[ \t]*)<!-- Tab Role -->\s*\n'
    r'[ \t]*<div class="section-divider">',
    src,
)
if not m:
    sys.stderr.write(
        "popup.html: Tab Role section opener not found — check the strip rule\n"
    )
    sys.exit(1)
start = m.start()
# Find the first `\n<indent></div>` after start; that is the section's
# closing div at the same indentation level as the opener.
indent = m.group("indent")
close_re = re.compile(
    r'\n' + re.escape(indent) + r'</div>(?=\s*\n)',
)
close_m = close_re.search(src, m.end())
if not close_m:
    sys.stderr.write(
        "popup.html: Tab Role section closer not found — check the strip rule\n"
    )
    sys.exit(1)
end = close_m.end()
# Consume the leading whitespace of the line before the opener, plus any
# trailing blank line left behind.
if src[end:end+1] == "\n":
    end += 1
src = src[:start] + src[end:]
open(path, "w", encoding="utf-8").write(src)
PY

# popup/actions.js — drop the role + switch handlers and their exports.
python3 - "$EXT/popup/actions.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def drop_function(text, name):
    pat = re.compile(
        r'\n*(?:async\s+)?function\s+' + re.escape(name) + r'\s*\([^)]*\)\s*\{'
    )
    m = pat.search(text)
    if not m:
        return text
    start = m.start()
    i = text.find('{', m.end() - 1)
    depth = 1
    i += 1
    while i < len(text) and depth > 0:
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
        i += 1
    if text[i:i+1] == '\n':
        i += 1
    return text[:start] + '\n' + text[i:]

for fn in (
    "setupRoleButtons",
    "setupSwitchRoleButton",
    "setupRefreshSwitchButton",
):
    src = drop_function(src, fn)

for fn in (
    "setupRoleButtons",
    "setupSwitchRoleButton",
    "setupRefreshSwitchButton",
):
    src = re.sub(
        r'\n*window\.__RUNCTX_POPUP__\.' + re.escape(fn) + r'\s*=\s*'
        + re.escape(fn) + r';\s*',
        '\n',
        src,
    )

src = re.sub(
    r'\n// Set role buttons \(ONLY set role, no context injection\)\n',
    '\n',
    src,
)
src = re.sub(
    r'\n// Manual switch: jump to the tab currently holding the OTHER role\.\n'
    r'(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
src = re.sub(
    r'\n// Manual retry: ask the content script to grab the LAST switch payload[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the setup calls for the removed role / switch buttons.
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\n*// Setup role buttons\nsetupRoleButtons\(\);\n', '\n', src)
src = re.sub(
    r'\n*// Setup switch-role button \(jump to the other role\x27s tab\)\n'
    r'setupSwitchRoleButton\(\);\n',
    '\n', src,
)
src = re.sub(
    r'\n*// Setup refresh-switch button \(retry tracking a pending switch payload\)\n'
    r'setupRefreshSwitchButton\(\);\n',
    '\n', src,
)
src = re.sub(r'\n\s*setupRoleButtons\(\);\s*\n', '\n', src)
src = re.sub(r'\n\s*setupSwitchRoleButton\(\);\s*\n', '\n', src)
src = re.sub(r'\n\s*setupRefreshSwitchButton\(\);\s*\n', '\n', src)

# Drop the stale header index line that referenced popup/roles.js.
src = re.sub(r'\n\s*//\s*- popup/roles\.js\s*\([^)]*\)\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — drop the RUNCTX_SWITCH_TAB branch + handleSwitchTab().
# Also drop the entire tab-role auto-unset subsystem (roles are Pro-only):
#   - normalizeRoleEntry()
#   - handleTabUrlChange()
#   - chrome.tabs.onUpdated listener (only served handleTabUrlChange)
#   - the role-cleanup half of chrome.tabs.onRemoved
# The pinned-tab cleanup half of onRemoved stays (Pin is a Community feature).
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def walk_balanced(text, start_idx_of_open_brace):
    i = start_idx_of_open_brace
    depth = 0
    in_str = None
    while i < len(text):
        c = text[i]
        if in_str:
            if c == '\\':
                i += 2
                continue
            if c == in_str:
                in_str = None
        else:
            if c in ('"', "'", "`"):
                in_str = c
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    return i + 1
        i += 1
    return len(text)

# Pass 1 — strip the RUNCTX_SWITCH_TAB branch inside the onMessage listener.
pat = re.compile(
    r'\n\s*if \(message\?\.type === "RUNCTX_SWITCH_TAB"\) \s*\{'
)
m = pat.search(src)
if m:
    open_brace = src.find('{', m.end() - 1)
    end = walk_balanced(src, open_brace)
    if src[end:end+1] == '\n':
        end += 1
    src = src[:m.start()] + '\n' + src[end:]

# Pass 2 — strip the handleSwitchTab function itself. We anchor on the
# top-level `}` at column 0 (Prettier format) because a full brace walk can
# be fooled by `}` inside template literals such as
# `\`Target tab ${targetTabId} no longer exists.\``.
pat = re.compile(r'^async function handleSwitchTab\s*\([^)]*\)\s*\{', re.MULTILINE)
m = pat.search(src)
if m:
    end_m = re.search(r'\n\}\n(?=\S|\n)', src[m.start():])
    if end_m:
        end = m.start() + end_m.end()
        src = src[:m.start()] + src[end:]

# Pass 3 — strip the ROLE subsystem from background.js (roles are Pro-only).
#
# Removes: normalizeRoleEntry(), handleTabUrlChange(), the banner comment,
# and the chrome.tabs.onUpdated listener (it only called handleTabUrlChange).
# The chrome.tabs.onRemoved listener is rewritten in a second pass below to
# keep only the pinned-tab cleanup half (Pin is a Community feature).

def strip_function(text, name, is_async=False):
    prefix = "async function " if is_async else "function "
    pat = re.compile(
        re.escape(prefix) + re.escape(name) + r'\s*\([^)]*\)\s*\{',
        re.MULTILINE,
    )
    m = pat.search(text)
    if not m:
        return text, False
    end_m = re.search(r'\n\}\n(?=\S|\n)', text[m.start():])
    if not end_m:
        return text, False
    end = m.start() + end_m.end()
    return text[:m.start()] + text[end:], True

src, _ = strip_function(src, "normalizeRoleEntry")
src, _ = strip_function(src, "handleTabUrlChange", is_async=True)

# Drop the banner comment that only described the auto-unset subsystem.
src = re.sub(
    r'\n// =+\n// TAB ROLE - AUTO UNSET ON SESSION CHANGE\n// =+\n(?:\s*//[^\n]*\n)*',
    '\n', src,
)

# Drop the chrome.tabs.onUpdated listener (it only called handleTabUrlChange).
src = re.sub(
    r'\nchrome\.tabs\.onUpdated\.addListener\(\([^)]*\) => \{.*?\n\}\);\n',
    '\n', src, count=1, flags=re.DOTALL,
)

open(path, "w", encoding="utf-8").write(src)
PY

# background.js — rewrite chrome.tabs.onRemoved so it only cleans up the
# pinned tab + the persisted processed-payload queue. The role cleanup half
# referenced tabRoles/tabUrls (Pro-only) and is dropped here.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

pat = re.compile(
    r'\nchrome\.tabs\.onRemoved\.addListener\(async \(tabId\) => \{.*?\n\}\);\n',
    re.DOTALL,
)
m = pat.search(src)
if m:
    new_body = (
        '\nchrome.tabs.onRemoved.addListener(async (tabId) => {\n'
        '  // Cleanup persisted processed-payload queue cho tab vừa đóng.\n'
        '  // Queue này do content script ghi (`processedPayloadKeys_<tabId>`).\n'
        '  // Xóa ở đây để tránh leak storage + tránh va chạm nếu Chrome tái sử dụng\n'
        '  // tabId cho tab mới (khi đó queue cũ sẽ khiến tab mới skip nhầm payload).\n'
        '  try {\n'
        '    await chrome.storage.local.remove(`processedPayloadKeys_${tabId}`);\n'
        '  } catch {\n'
        '    // storage fail — bỏ qua, không nghiêm trọng.\n'
        '  }\n'
        '\n'
        '  // Nếu tab vừa đóng là tab đang được extension ghim (pinnedTabId) -> xoá\n'
        '  // để automation không còn target tới tab đã chết.\n'
        '  const state = await chrome.storage.local.get(["pinnedTabId"]);\n'
        '  if (state.pinnedTabId === tabId) {\n'
        '    await chrome.storage.local.set({ pinnedTabId: null });\n'
        '    console.log(`📍 Cleared pinnedTabId ${tabId} (tab closed)`);\n'
        '  }\n'
        '});\n'
    )
    src = src[:m.start()] + new_body + src[m.end():]

open(path, "w", encoding="utf-8").write(src)
PY

# popup/tabs.js — drop all remaining role references:
#   - the two renderRoleStatus() calls (roles.js is Pro-only)
#   - the `"tabRoles"` storage key in render()
#   - the RUNCTX_ROLE_CHANGED listener block (now empty)
python3 - "$EXT/popup/tabs.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop renderRoleStatus() calls. Fail fast if the pattern does not match —
# the verify block also catches this via the pro_identifiers list, but
# exiting early gives a clearer error pointing at the exact strip rule.
src, n = re.subn(r'\n\s*renderRoleStatus\(\);\s*\n', '\n', src)
if n == 0:
    sys.stderr.write(
        "tabs.js: no renderRoleStatus() call found to strip — check the\n"
        "upstream popup/tabs.js still calls renderRoleStatus() twice.\n"
    )
    sys.exit(1)

# Drop the `"tabRoles",` line from the storage.get(...) array.
src, n = re.subn(r'\n\s*"tabRoles",\n', '\n', src)
if n == 0:
    sys.stderr.write(
        "tabs.js: no 'tabRoles' storage key found to strip — check the\n"
        "upstream render() still reads it.\n"
    )
    sys.exit(1)

# Drop the ROLE CHANGE NOTIFICATION banner + listener block.
src, n = re.subn(
    r'\n// =+\n// ROLE CHANGE NOTIFICATION\n// =+\n(?:\s*//[^\n]*\n)*'
    r'if \(typeof chrome !== "undefined" && chrome\.runtime\?\.onMessage\) \{.*?\n\}\n',
    '\n', src, count=1, flags=re.DOTALL,
)
if n == 0:
    sys.stderr.write(
        "tabs.js: ROLE CHANGE NOTIFICATION block not found — banner may have\n"
        "been reformatted; check split-community.sh strip rules.\n"
    )
    sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# content.js — drop switch handling: RUNCTX_REFRESH_SWITCH branch,
# handleSwitchPayload(), and the `onSwitch:` callback wiring.
#
# Two passes are needed because the RUNCTX_REFRESH_SWITCH handler and the
# handleSwitchPayload function are separate constructs. Both use a shared
# brace-walker that skips string / template literals so a `}` inside a
# template like `\`✅ Switched to ${target}\`` does not fool the depth
# counter.
python3 - "$EXT/content.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def walk_balanced(text, start_idx_of_open_brace):
    """Return index right after the matching close brace for the { at
    start_idx_of_open_brace. Skips string literals ('...', "...") and
    template literals (`...`), including escaped chars. Returns len(text)
    if no match is found."""
    i = start_idx_of_open_brace
    depth = 0
    in_str = None
    while i < len(text):
        c = text[i]
        if in_str:
            if c == '\\':
                i += 2
                continue
            if c == in_str:
                in_str = None
        else:
            if c in ('"', "'", "`"):
                in_str = c
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    return i + 1
        i += 1
    return len(text)

# Pass 1 — strip the RUNCTX_REFRESH_SWITCH handler.
pat = re.compile(
    r'\n\s*if \(message\?\.type === "RUNCTX_REFRESH_SWITCH"\) \s*\{'
)
m = pat.search(src)
if m:
    open_brace = src.find('{', m.end() - 1)
    end = walk_balanced(src, open_brace)
    # Consume one trailing newline if present.
    if src[end:end+1] == '\n':
        end += 1
    src = src[:m.start()] + '\n' + src[end:]

# Pass 2 — strip the handleSwitchPayload function. Same anchoring as
# handleSwitchTab: top-level `}` at column 0 to survive template literals.
pat = re.compile(r'^async function handleSwitchPayload\s*\([^)]*\)\s*\{', re.MULTILINE)
m = pat.search(src)
if m:
    end_m = re.search(r'\n\}\n(?=\S|\n)', src[m.start():])
    if end_m:
        end = m.start() + end_m.end()
        src = src[:m.start()] + src[end:]

# Pass 3 — drop the `onSwitch: handleSwitchPayload,` option.
src = re.sub(r'\n\s*onSwitch: handleSwitchPayload,\s*\n', '\n', src)

# Pass 4 — drop the guard comment.
src = re.sub(
    r'\n// Guard for the manual switch-retry \(RUNCTX_REFRESH_SWITCH\):\n'
    r'(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)

# Pass 5 — drop the orphan `let pendingSwitchTick = false;` variable.
src = re.sub(r'\nlet pendingSwitchTick = false;\n', '\n', src)

open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-watcher.js — drop the switch branch in copyPayloadIfNeeded.
python3 - "$EXT/services/payload-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
pattern = re.compile(
    r'\n[ \t]*// Check for switch payload.*?'
    r'\n[ \t]*try \{\s*\n[ \t]*const parsed = JSON\.parse\(stablePayload\.payload\);.*?'
    r'\n[ \t]*\} catch \{\s*\n[ \t]*// Not JSON or invalid, proceed with normal copy\s*\n[ \t]*\}\n',
    re.DOTALL,
)
src, n = pattern.subn('\n', src, count=1)
if n == 0:
    sys.stderr.write(
        "payload-watcher.js: switch branch pattern not found\n"
    )
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-detector.js — drop RUNCTX_SPECIAL_TYPES + special check,
# and remove "switch" from the tool list scan.
python3 - "$EXT/services/payload-detector.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

src = re.sub(r'\nconst RUNCTX_SPECIAL_TYPES = \[[^\]]*\];\n', '\n', src)

src = re.sub(
    r'const allTools = \[\.\.\.RUNCTX_TOOLS, "switch"\];',
    'const allTools = RUNCTX_TOOLS;',
    src,
)

pattern = re.compile(
    r'\n[ \t]*// Check for special types.*?'
    r'\n[ \t]*const hasSpecial = RUNCTX_SPECIAL_TYPES\.some\(\(type\) => \{.*?'
    # The closing pattern must match `});` (close arrow fn body + some call
    # + statement semicolon), NOT `};` — a bare `};` does not exist in the
    # upstream file and would make the regex over-shoot into the next
    # function, eating large chunks of the file.
    r'\n[ \t]*\}\);\n',
    re.DOTALL,
)
src, n = pattern.subn('\n', src, count=1)
if n == 0:
    sys.stderr.write(
        "payload-detector.js: hasSpecial block pattern not found\n"
    )
    sys.exit(1)

src = re.sub(r'return hasTool \|\| hasSpecial;', 'return hasTool;', src)

# Tidy: the tool-declaration comment no longer needs the switch caveat.
src = src.replace(
    "// Check for tool-based payload (including switch)",
    "// Check for tool-based payload",
)
open(path, "w", encoding="utf-8").write(src)
PY

# services/rpc-client.js — drop all git / git_write / setGitRoot wrappers.
python3 - "$EXT/services/rpc-client.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

def drop_method(text, name):
    pat = re.compile(
        r'\n\s*' + re.escape(name) + r'\s*\([^)]*\)\s*\{'
    )
    m = pat.search(text)
    if not m:
        return text
    start = m.start()
    i = text.find('{', m.end() - 1)
    depth = 1
    i += 1
    while i < len(text) and depth > 0:
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
        i += 1
    if text[i:i+1] == ',':
        i += 1
    if text[i:i+1] == '\n':
        i += 1
    return text[:start] + '\n' + text[i:]

for fn in (
    "gitStatus",
    "gitDiff",
    "gitStage",
    "gitUnstage",
    "gitDiscard",
    "gitStageAll",
    "gitUnstageAll",
    "gitDiscardAll",
    "gitLog",
    "gitBranch",
    "gitStashList",
    "gitStashShow",
    "gitShow",
    "setGitRoot",
    # Root Bar (chọn repo/workspace) is a Project-tab (Pro) feature.
    "roots",
):
    src = drop_method(src, fn)

# Drop the now-orphan Root Bar banner comment.
src = re.sub(
    r'\n\s*// =+ Root Bar \(chọn repo/workspace\) =+\n',
    '\n',
    src,
)

src = src.replace(
    "// Thin wrapper quanh HttpBridgeTransport.callRpc de goi tool doc\n"
    "// (git, stat, list, tree, search, grep) tu UI.\n",
    "// Thin wrapper quanh HttpBridgeTransport.callRpc de goi tool doc\n"
    "// (stat, list, tree, search, grep) tu UI.\n",
)
open(path, "w", encoding="utf-8").write(src)
PY

# manifest.json + utils/diff.js — diff.js is Pro-only, drop it from the
# content script list and delete the file from the Community tree.
python3 - "$EXT/manifest.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))
for cs in data.get("content_scripts", []):
    cs["js"] = [j for j in cs.get("js", []) if j != "utils/diff.js"]
json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY
rm -f "$EXT/utils/diff.js"

# Community-facing plan value: rename 'free' -> 'community' in the
# files that survive into the Community build. NOTE: popup/plan-init.js is
# deliberately NOT in this list — it must keep the 'free' literal so its
# legacy-value migration works. The Pro source already uses 'community' as
# the canonical value; this pass is a safety net for any leftover 'free'
# string in the shared files.
python3 - "$EXT/popup/features.js" "$EXT/adapters/index.js" "$EXT/popup/tabs.js" <<'PY'
import os, sys
for path in sys.argv[1:]:
    if not os.path.exists(path):
        continue
    src = open(path, encoding="utf-8").read()
    src = src.replace('"free"', '"community"')
    src = src.replace("'free'", "'community'")
    open(path, "w", encoding="utf-8").write(src)
PY

# popup/features.js — flip the build-time default plan from 'pro' to
# 'community' for the public repo. This is the ONLY place that rewrites
# the default value; the earlier "default plan for the public repo" pass
# (section 5) deliberately leaves it alone.
#
# Use a whitespace-tolerant regex (not an exact string match) so prettier
# reformatting of the `|| "pro"` line cannot silently break the flip.
python3 - "$EXT/popup/features.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the plan-default assignment regardless of quote style or whitespace:
#   window.__RUNCTX_PLAN__ = window.__RUNCTX_PLAN__ || "pro";
pattern = re.compile(
    r'(window\.__RUNCTX_PLAN__\s*=\s*window\.__RUNCTX_PLAN__\s*\|\|\s*)'
    r'(["\'])(pro)(["\'])(\s*;)'
)
new_src, n = pattern.subn(
    lambda m: m.group(1) + m.group(2) + 'community' + m.group(4) + m.group(5),
    src,
    count=1,
)
if n == 0:
    sys.stderr.write(
        "features.js: __RUNCTX_PLAN__ default assignment pattern not found\n"
    )
    sys.exit(1)
src = new_src
open(path, "w", encoding="utf-8").write(src)
PY

# ---------- 5c. Verify: no Pro references left in the extension -------
# Fail loudly if a future Pro change introduced an identifier we forgot to
# strip. This turns silent regressions into an explicit build error.
EXT_JS="$EXT"
pro_identifiers=(
  'DiffPreviewModal' 'diffPreviewModal' 'setupLicenseUI' 'renderLicenseStatus'
  'licenseStatus' 'LemonSqueezy' 'MentionController' 'MentionRpcBridge'
  'DEV_CONTENT' 'REVIEWER_CONTENT' 'TODO_TASK_CONTENT' 'PAYLOAD_SKILL_CONTENT'
  'E2E_CRUD_SKILL_CONTENT' 'E2E_SWITCH_AGENTS_CONTENT'
  # switch multi-agent (Pro) — nothing in Community may reference these.
  'RUNCTX_SWITCH_TAB' 'handleSwitchTab' 'handleSwitchPayload'
  'RUNCTX_REFRESH_SWITCH' 'setupRoleButtons' 'setupSwitchRoleButton'
  'setupRefreshSwitchButton' 'RUNCTX_SPECIAL_TYPES'
  # role UI (Pro) — the whole section is stripped from popup.html.
  'setDevBtn' 'setReviewerBtn' 'switchRoleBtn' 'refreshSwitchBtn'
  # git RPC wrappers are Pro-only (project.js) — no Community file may
  # reference them.
  'gitStatus' 'gitDiff' 'gitStage' 'gitUnstage' 'gitDiscard'
  'gitStageAll' 'gitUnstageAll' 'gitDiscardAll' 'gitLog' 'gitBranch'
  'gitStashList' 'gitStashShow' 'gitShow' 'setGitRoot'
  # diff utils is Pro-only (Project tab diff preview).
  'DiffUtils'
  # role storage keys — only written by the (now stripped) role subsystem.
  'tabUrls'
  # catch any stray role-related identifier we may have missed.
  'RUNCTX_ROLE_CHANGED'
  # Stats analytics sub-tabs are Pro-only (By Tool / By AI / Timeline +
  # Export/Reset). Community Stats = Overview from tokens.js only.
  'RUNCTX_BRIDGE_ANALYTICS' 'RUNCTX_BRIDGE_ORIGIN'
  'refreshAnalytics' 'initStatsAnalytics'
  'statsByToolList' 'statsByAiList' 'statsTimelineChart'
  'statsExportCsv' 'statsExportJson' 'statsResetAnalytics'
  # git write + roots are Project-tab (Pro) features and must not be
  # reachable over the Community bridge RPC.
  'git_write' 'handle_git_write' 'handle_roots' 'handle_git_root'
  # sub-run panel (Tab Terminal, Pro) — the /subruns + /subruns/kill
  # endpoints and their message handlers must not ship. NOTE: runctx/subruns.py
  # itself stays (watcher orphan cleanup).
  'RUNCTX_BRIDGE_SUBRUNS' '_handle_subruns_kill'
)
violations=""
for id in "${pro_identifiers[@]}"; do
  hits=$(grep -rl "$id" "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - $id -> $hits"$"\n"
  fi
done

# Explicit check: the Community build must NOT contain a legacy 'free' string
# in runtime files. The only allowed exception is popup/plan-init.js, which
# deliberately keeps the 'free' literal to migrate older installs. Test files
# under services/__tests__/ are also allowed to reference 'free' to lock the
# legacy-value behavior.
free_hits=$(grep -rl '"free"\|\x27free\x27' "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null \
  | grep -v '/services/__tests__/' \
  | grep -v '/popup/plan-init\.js$' \
  || true)
if [[ -n "$free_hits" ]]; then
  violations+="  - legacy 'free' string still present -> $free_hits"$"\n"
fi
# Also fail if any Pro-only file slipped through.
pro_files=(
  "$EXT_JS/popup/project.js" "$EXT_JS/popup/terminal.js" "$EXT_JS/popup/chat.js"
  "$EXT_JS/popup/skills.js" "$EXT_JS/popup/skill-editor.js" "$EXT_JS/popup/skill-store.js"
  "$EXT_JS/popup/skills-io.js" "$EXT_JS/popup/prompts.js.bak"
  "$EXT_JS/popup/roles.js" "$EXT_JS/popup/roles.css"
  "$EXT_JS/services/license.js" "$EXT_JS/services/license-check.js"
  "$EXT_JS/services/diff-preview-modal.js"
  "$EXT_JS/utils/diff.js"
  # Stats analytics (Pro sub-tabs + export/reset) must not ship.
  "$EXT_JS/popup/stats.js" "$EXT_JS/popup/stats-analytics.css"
  # Pro-only brand assets (header logo + toolbar icon with the amber star).
  "$EXT_JS/assets/logo-pro.svg"
  "$EXT_JS/icons/48-pro.png"
)
for f in "${pro_files[@]}"; do
  if [[ -f "$f" ]]; then
    violations+="  - file present: $f"$"\n"
  fi
done
if [[ -d "$EXT_JS/mention" ]]; then
  violations+="  - dir present: $EXT_JS/mention"$"\n"
fi

# Brand asset sanity: Community must ship the plain logo + brand-init.js
# + the original toolbar icon, and must NOT reference the Pro logo asset
# anywhere in the shipped tree.
for f in "$EXT_JS/assets/logo.svg" "$EXT_JS/popup/brand-init.js" "$EXT_JS/icons/48.png"; do
  if [[ ! -f "$f" ]]; then
    violations+="  - missing Community brand file: $f"$"\n"
  fi
done
logo_pro_refs=$(grep -rl 'logo-pro\.svg' "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
if [[ -n "$logo_pro_refs" ]]; then
  violations+="  - logo-pro.svg still referenced -> $logo_pro_refs"$"\n"
fi

# Community build must not ship the Pro repo's own split/sync tooling.
# Those files contain the full strip rules + Pro inventory; they are
# build-time-only and must never land in the public repo.
for f in "$DEST/scripts/split-community.sh" "$DEST/scripts/sync-community.sh"; do
  if [[ -f "$f" ]]; then
    violations+="  - build tool shipped in Community: $f"$"\n"
  fi
done
# The split/sync pnpm scripts must be gone from the Community package.json.
if [[ -f "$DEST/package.json" ]]; then
  for key in 'split:community' 'sync:community'; do
    if grep -q "\"$key\"" "$DEST/package.json"; then
      violations+="  - package.json still declares pnpm script: $key"$"\n"
    fi
  done
fi

# sync-prompts.py — Community build must NOT still list Pro prompt names
# in PROMPT_NAMES / CONST_NAMES. The split pass above trims those two
# constants; this check catches a regression where a future Pro prompt is
# added and the trim rule misses it.
if [[ -f "$DEST/sync-prompts.py" ]]; then
  for pro_prompt in todo-task payload-skill dev-skill reviewer-skill e2e-crud-skill e2e-switch-agents; do
    if grep -q "\"$pro_prompt\"" "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro prompt: $pro_prompt"$"\n"
    fi
  done
  # dev / reviewer are also Pro prompt names, but they are substrings of
  # other identifiers (dev-skill, reviewer-skill) already checked above.
  # Match them as quoted, comma-terminated list/dict entries only.
  for pro_prompt in dev reviewer; do
    if grep -qE "\"$pro_prompt\"[[:space:]]*," "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro prompt: $pro_prompt"$"\n"
    fi
  done
  # Pro-only JS const names must not appear anywhere in the file either.
  for pro_const in DEV_CONTENT REVIEWER_CONTENT TODO_TASK_CONTENT PAYLOAD_SKILL_CONTENT DEV_SKILL_CONTENT REVIEWER_SKILL_CONTENT E2E_CRUD_SKILL_CONTENT E2E_SWITCH_AGENTS_CONTENT; do
    if grep -q "$pro_const" "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro const: $pro_const"$"\n"
    fi
  done
fi

# eslint.config.mjs — must not declare Pro prompt globals in the
# runctxGlobals map. Catches a regression if the Pro repo adds a new
# prompt const that the strip rule above does not know about.
if [[ -f "$DEST/eslint.config.mjs" ]]; then
  for pro_const in DEV_CONTENT REVIEWER_CONTENT TODO_TASK_CONTENT PAYLOAD_SKILL_CONTENT DEV_SKILL_CONTENT REVIEWER_SKILL_CONTENT E2E_CRUD_SKILL_CONTENT E2E_SWITCH_AGENTS_CONTENT; do
    if grep -q "^[[:space:]]*$pro_const[[:space:]]*:" "$DEST/eslint.config.mjs"; then
      violations+="  - eslint.config.mjs still declares Pro prompt global: $pro_const"$"\n"
    fi
  done
fi

# Backend Python — same guard. The Community build must not contain the
# analytics module, and the shared backend files must not reference the
# stripped Pro handlers/imports.
BACKEND="$DEST/runctx"
if [[ -f "$BACKEND/analytics.py" ]]; then
  violations+="  - backend file present: runctx/analytics.py"$"\n"
fi
for ident in 'import analytics' 'from . import analytics' '_analytics' \
             'def handle_git_write' 'def handle_roots' 'def handle_git_root' \
             'def handle_git(' 'def handle_stat' 'def handle_list' \
             'def handle_search' 'def handle_read_file' 'def handle_git(' \
             'def _run(' 'def _walk_tree' 'def _search_by_name' \
             'def _search_by_content' 'def _is_git_repo'; do
  hits=$(grep -rl "$ident" "$BACKEND" --include='*.py' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - backend identifier '$ident' -> $hits"$"\n"
  fi
done
# The Pro RPC tools must be gone from constants.py (the RPC whitelist).
# NOTE: only check constants.py — strings like "search" also appear as the
# `replace` tool's {path, search, replace} key in handlers.py/payload.py and
# must NOT be matched.
for tool in '"git_write"' '"roots"' '"git_root"' \
            '"git"' '"stat"' '"list"' '"tree"' '"search"' '"grep"'; do
  hits=$(grep -ln "$tool" "$BACKEND/constants.py" 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - backend RPC tool $tool -> $hits"$"\n"
  fi
done
# Sanity: RPC_TOOLS in the Community build must be exactly the 6-tool set.
rpc_check=$(cd "$DEST" && python3 -c "import sys; sys.path.insert(0,'.'); from runctx.constants import RPC_TOOLS; print('|'.join(sorted(RPC_TOOLS)))" 2>/dev/null || echo "IMPORT_FAIL")
expected_rpc="clear_history|get_global_access|get_history|get_history_detail|set_global_access|set_history_cap"
if [[ "$rpc_check" != "$expected_rpc" ]]; then
  violations+="  - RPC_TOOLS mismatch: got '$rpc_check' expected '$expected_rpc'"$"\n"
fi
# Sanity: dispatcher registry must not expose Pro tools.
disp_check=$(cd "$DEST" && python3 -c "import sys; sys.path.insert(0,'.'); from runctx import dispatcher; print('|'.join(sorted(dispatcher._TOOL_HANDLERS)))" 2>/dev/null || echo "IMPORT_FAIL")
for pt in git git_write stat list tree search grep roots git_root; do
  if [[ "|$disp_check|" == *"|$pt|"* ]]; then
    violations+="  - dispatcher still exposes Pro tool: $pt"$"\n"
  fi
done

# Tab count guard: the Community popup must expose exactly the 4 Community
# tabs. If a future Pro build adds a new tab that the strip rules do not know
# about, this check fails instead of silently shipping a Pro tab.
tab_count=$(grep -oE 'data-tab="[a-z]+"' "$EXT_JS/popup.html" | sort -u | wc -l | tr -d ' ')
if [[ "$tab_count" != "4" ]]; then
  violations+="  - popup.html distinct data-tab count = $tab_count (expected 4)"$"\n"
fi
if [[ -n "$violations" ]]; then
  echo "error: Pro references remain in the Community build:" >&2
  printf '%s' "$violations" >&2
  exit 1
fi
# Report against the FINAL destination path so the log line is meaningful
# (the staging path is a temp dir and would leak into build logs).
echo "ok: no Pro references in $FINAL_DEST/runctx-extension"

# ---------- 5c-bis. Prune Python caches (final pass) -------------------
# The verify block above runs `python3 -c 'from runctx...'` from the
# staging tree, which regenerates runctx/__pycache__ + *.pyc. The earlier
# cleanup pass (before section 4) ran before that, so it does not catch
# these. Do a final sweep NOW, before the staging tree is swapped into
# $FINAL_DEST — otherwise the shipped Community repo contains compiled
# bytecode of Community modules (and, more subtly, of the stripped Pro
# handlers if the verify import ran before the strip was complete).
find "$DEST" -type d -name '__pycache__' -prune -exec rm -rf {} +
find "$DEST" -type f -name '*.pyc' -delete
# Also sweep .pytest_cache / .ruff_cache if they leaked in.
find "$DEST" -type d \( -name '.pytest_cache' -o -name '.ruff_cache' \) -prune -exec rm -rf {} +

# ---------- 5d. Swap staging into the final destination -----------------
# Only now, after all builds and verification passed, replace the target.
# Preserve .git if the target already exists (it belongs to the community
# repo, not to the build).
if [[ -e "$FINAL_DEST" ]]; then
  # Move .git out of the way so it survives the replace.
  if [[ -d "$FINAL_DEST/.git" ]]; then
    mv "$FINAL_DEST/.git" "$STAGE/.git"
  fi
  rm -rf "$FINAL_DEST"
fi
mv "$STAGE" "$FINAL_DEST"
# From here on, write into the final location.
DEST="$FINAL_DEST"
trap - EXIT

# ---------- 6. Sync markers ----------------------------------------------
# Timestamp of the last split — used by sync-community.sh to know when the
# Community repo was last rebuilt. Git-ignored in the Community repo.
echo "$(date +%Y-%m-%dT%H:%M:%S%z)" > "$DEST/.community-synced-at"
if [[ -f "$DEST/.gitignore" ]] && ! grep -q '^\.community-synced-at$' "$DEST/.gitignore"; then
  printf '\n# split-community.sh marker\n.community-synced-at\n' >> "$DEST/.gitignore"
fi

# ---------- 7. Report ----------------------------------------------------
echo
echo "Community repo written to: $DEST"
echo "Files:"
(cd "$DEST" && find . -type f -not -path './.git/*' | sort | head -80)
echo
echo "Next: cd $DEST && git init && git add -A && git commit -m 'community: initial split'"
