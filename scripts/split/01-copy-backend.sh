#!/usr/bin/env bash
# ============================================================
# split/01-copy-backend.sh — Copy backend Python + patch test suite.
# ============================================================
# Step 2 of the split pipeline. Copies the Community backend (all of
# runctx/ tests/ scripts/ + the facade entrypoints) into the staging
# tree, then patches the copied test suite + sync-prompts.py so the
# Community build does not reference Pro-only prompt names or handlers.
#
# Everything here is a verbatim move from the original monolithic
# split-community.sh section 2. No logic change.
# ============================================================

# ---------- 2. Backend Python (all Community, docs §4.1) ----------------------
for d in runctx tests scripts; do
  [[ -d "$SRC/$d" ]] && cp -R "$SRC/$d" "$DEST/$d"
done
for f in runctx_core.py watchctx.py sync-prompts.py \
         requirements.txt requirements-dev.txt pyproject.toml; do
  [[ -f "$SRC/$f" ]] && cp "$SRC/$f" "$DEST/$f"
done

# pyproject.toml — drop the Pro-only `mobile` package from the basedpyright
# include list. The Community build does not ship mobile/, so leaving it in
# makes `basedpyright` exit non-zero ("File or directory .../mobile does not
# exist") and fails `pnpm check` even though there are no type errors.
python3 - "$DEST/pyproject.toml" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the basedpyright include array entry for "mobile" (with optional
# trailing comma + whitespace) and drop it.
src, n = re.subn(r'"mobile"\s*,\s*', '', src, count=1)
if n == 0:
    sys.stderr.write(
        "pyproject.toml: basedpyright include entry \"mobile\" not found to strip\n"
    )
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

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
# not mention dev.txt / reviewer.txt in the Community build. The 2026-09
# refactor translated the Pro docstring to English ('Layout:' instead of
# 'Cấu trúc:', 'Inherits from' instead of 'Kế thừa từ'), so match the
# English wording (and keep the Vietnamese variant for safety).
src = re.sub(
    r'"""Sync prompts from prompts/\*\.txt to runctx-extension/popup/prompts\.js\n\n'
    r'(?:Cấu trúc|Layout):\n'
    r'- agentctx\.txt: Generic context \(base\)\n'
    r'- dev\.txt: (?:Kế thừa từ|Inherits from) agentctx \+ Dev role\n'
    r'- reviewer\.txt: (?:Kế thừa từ|Inherits from) agentctx \+ Reviewer role\n'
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
# {history tools}. Rewrite the
# validation table to use a Community tool, drop the path-validation tests
# (no Community RPC tool takes a path), drop the symlink/git-valid tests,
# and fix the whitelist assertion.
python3 - "$DEST/tests/python/test_rpc.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Swap the generic validation tool from `git` (Pro) to a Community tool.
src = src.replace('"tool": "git"', '"tool": "get_history"')

# 2. Drop the path-validation rows (stat + path) from the param table,
#    together with any comment line immediately above them (the Pro source
#    adds a '# Permissive by default: ...' note; leaving it behind would be a
#    dangling comment with no rows to explain).
src = re.sub(
    r'\n(?:\s*#[^\n]*\n)*\s*\("path_absolute".*?\n\s*\("path_traversal".*?\n\s*\("path_excluded".*?\n',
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

# 4. Drop every test function that exercises the Pro-only `stat` RPC tool
# (Community exposes NO path-taking tool). Match by CONTENT instead of a
# hard-coded name so renames on the Pro side do not silently leak the test
# into the Community build (which then fails with 403 "tool not allowed").
def iter_top_level_tests(text):
    pat = re.compile(r'^def (test_[A-Za-z0-9_]+)\(', re.MULTILINE)
    matches = list(pat.finditer(text))
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        yield m.start(), end

spans = []
for start, end in iter_top_level_tests(src):
    block = src[start:end]
    if '"tool": "stat"' in block or "'tool': 'stat'" in block:
        spans.append((start, end))
for start, end in sorted(spans, reverse=True):
    head = src[:start].rstrip() + '\n\n'
    src = head + src[end:].lstrip('\n')

# 5. Fix the whitelist assertion: Community RPC exposes NO write tool.
#
# The Pro source comment was translated to English in the 2026-09 i18n pass
# ("write is opened up for edit-in-tree; shell/replace remain blocked over
# RPC."). Match both the English and the legacy Vietnamese wording so the
# patch does not silently no-op after a source translation.
whitelist_en = (
    '    # write is opened up for edit-in-tree; shell/replace remain blocked over RPC.\n'
    '    assert "shell" not in watchctx.RPC_TOOLS\n'
    '    assert "replace" not in watchctx.RPC_TOOLS\n'
    '    assert "write" in watchctx.RPC_TOOLS\n'
)
whitelist_vi = (
    '    # write duoc mo cho edit-in-tree; shell/replace van bi chan qua RPC.\n'
    '    assert "shell" not in watchctx.RPC_TOOLS\n'
    '    assert "replace" not in watchctx.RPC_TOOLS\n'
    '    assert "write" in watchctx.RPC_TOOLS\n'
)
whitelist_community = (
    '    # Community RPC exposes read + settings/history tools only.\n'
    '    assert "shell" not in watchctx.RPC_TOOLS\n'
    '    assert "replace" not in watchctx.RPC_TOOLS\n'
    '    assert "write" not in watchctx.RPC_TOOLS\n'
)
src, n_en = re.subn(re.escape(whitelist_en), whitelist_community, src, count=1)
if n_en == 0:
    src, n_vi = re.subn(re.escape(whitelist_vi), whitelist_community, src, count=1)
else:
    n_vi = 0
if n_en == 0 and n_vi == 0:
    sys.stderr.write(
        "test_rpc.py: whitelist assertion block not found to patch "
        "(neither English nor Vietnamese wording matched)\n"
    )
    sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_package_root.py — exercises Pro-only readonly handlers
# (list / read_file / tree), stripped from Community, so drop the module.
rm -f "$DEST/tests/python/test_package_root.py"

# tests/python/test_root.py — strip the Pro-only test groups that exercise
# readonly.handle_roots / readonly.handle_git_root. Those handlers are
# removed above (Project tab is Pro), so the tests would fail with
# AttributeError in the Community build.
python3 - "$DEST/tests/python/test_root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the Pro-only section banners.
src = re.sub(r'\n# =+ handle_roots =+\n', '\n', src)
src = re.sub(r'\n# =+ handle_git_root =+\n', '\n', src)
src = re.sub(r'\n# =+ _is_git_repo[^\n]*=+\n', '\n', src)

# Rebuild the file by KEEPING only the top-level `def test_*` blocks that do
# NOT touch the Pro-only `runctx.tools` handlers. Rebuilding from a kept-list
# (instead of splicing spans) is immune to off-by-one drift from adjacent
# blocks. Everything between tests (helpers, fixtures, banners) is preserved
# from the original text outside the test ranges.
PRO_TOOL_REFS = (
    "tools.handle_roots",
    "tools.handle_git_root",
    "tools._is_git_repo",
)

# Header = everything before the first top-level `def test_` (imports, the
# _git_init helper, the workspace fixture, etc.).
first_test = re.search(r'^def test_', src, re.MULTILINE)
if first_test is None:
    open(path, "w", encoding="utf-8").write(src)
    sys.exit(0)
header = src[: first_test.start()]
body = src[first_test.start():]

# Split the body into top-level test blocks. A block starts at a line that
# begins with `def test_` (column 0) and runs until the next such line.
starts = [m.start() for m in re.finditer(r'^def test_', body, re.MULTILINE)]
starts.append(len(body))
kept = []
for i in range(len(starts) - 1):
    block = body[starts[i]: starts[i + 1]]
    if any(ref in block for ref in PRO_TOOL_REFS):
        continue
    kept.append(block.rstrip() + '\n')

out = header.rstrip() + '\n\n\n' + '\n'.join(kept).rstrip() + '\n'
open(path, "w", encoding="utf-8").write(out)
PY

# tests/python/test_root.py (second pass) — once the Pro-only tests above are
# dropped nothing uses the `tools` package (removed from Community), so its
# import must go too, otherwise the whole test module fails at import time.
python3 - "$DEST/tests/python/test_root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'^from runctx import tools\n', '', src, flags=re.MULTILINE)
# Rewrite the module docstring: drop Pro feature names (Root Bar / git_root).
# Substring-based so a prefix/wording change does not slip past.
src = re.sub(
    r'^"""(?:Tests for the|Test the) Root Bar feature: root resolution, roots scan, git_root setter\.',
    '"""Tests for root resolution (get_root, normalize_root_kind, set_active_root).',
    src,
    flags=re.MULTILINE,
)
# Catch-all: neutralize any stray Pro feature name left in this file.
src = src.replace("Root Bar feature", "root resolution")
src = src.replace("git_root setter", "active-root setter")
src = src.replace("roots scan", "root scan")
src = re.sub(r'^- tools\.handle_[a-z_]+:[^\n]*\n', '', src, flags=re.MULTILINE)
if re.search(r'\btools\.', src):
    sys.stderr.write("test_root.py: still references tools.* after strip\n")
    sys.exit(1)
open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_root.py + test_root_factory.py — drop the ROOT_BASE tests.
# ROOT_BASE (the Pro-only 'base' root kind backing the Root Bar / git_root) is
# stripped from the Community backend, so any test touching it (or get_root
# ('base'), or the ROOT_KINDS == {project, package, base} assertion) would
# fail on import/attr-access. Remove those tests from the Community copies.
python3 - "$DEST/tests/python/test_root.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop every top-level test whose body mentions ROOT_BASE.
def drop_tests_by_content(text, needles):
    pat = re.compile(r'^def (test_[A-Za-z0-9_]+)\(', re.MULTILINE)
    matches = list(pat.finditer(text))
    spans = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        if any(n in text[m.start():end] for n in needles):
            spans.append((m.start(), end))
    for start, end in sorted(spans, reverse=True):
        text = text[:start].rstrip() + '\n\n' + text[end:].lstrip('\n')
    return text

src = drop_tests_by_content(src, ("ROOT_BASE", 'get_root("base")', "get_root('base')"))
open(path, "w", encoding="utf-8").write(src)
PY

python3 - "$DEST/tests/python/test_root_factory.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop tests that assert on the 'base' kind.
def drop_test(text, name):
    pat = re.compile(r'\ndef ' + re.escape(name) + r'\(')
    m = pat.search(text)
    if not m:
        return text
    nxt = re.search(r'\n(?=(?:@|def |class |# =+\n))', text[m.end():])
    end = m.end() + nxt.start() if nxt else len(text)
    return text[: m.start()].rstrip() + '\n\n' + text[end:].lstrip('\n')

src = drop_test(src, "test_get_root_dispatch_by_kind")

# 2. Fix the ROOT_KINDS assertion: only project + package remain.
src = src.replace(
    'assert set(root_module.ROOT_KINDS) == {"project", "package", "base"}',
    'assert set(root_module.ROOT_KINDS) == {"project", "package"}',
)

# 3. Drop tests whose body still mentions 'base' (e.g. the client-cannot-
#    select-base boundary test).
def drop_tests_by_content(text, needles):
    pat = re.compile(r'^def (test_[A-Za-z0-9_]+)\(', re.MULTILINE)
    matches = list(pat.finditer(text))
    spans = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        if any(n in text[m.start():end] for n in needles):
            spans.append((m.start(), end))
    for start, end in sorted(spans, reverse=True):
        text = text[:start].rstrip() + '\n\n' + text[end:].lstrip('\n')
    return text

src = drop_tests_by_content(src, ("ROOT_BASE", 'get_root("base")', "ROOT_BASE"))

# 4. Guard: no ROOT_BASE may remain in the Community test copy.
if "ROOT_BASE" in src:
    sys.stderr.write("test_root_factory.py: ROOT_BASE still present after strip\n")
    sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_watcher_flow.py — the watcher test drives the loop end
# to end and asserts on the Pro-only analytics sink. `02-strip-backend-pro.sh`
# removes runctx/analytics.py + the `_analytics` wiring from watcher.py, so the
# copied test would fail at setup with AttributeError in the Community build.
# Strip every analytics reference (fixture field, monkeypatch, asserts) and
# rename the combined analytics+history resilience test to history-only.
python3 - "$DEST/tests/python/test_watcher_flow.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the analytics=[] field from the SimpleNamespace fixture.
src = re.sub(r'\n\s*analytics=\[\],', '', src, count=1)

# 2. Drop the _analytics monkeypatch line; keep the _history one.
src = re.sub(
    r'\n\s*monkeypatch\.setattr\(watcher_mod\._analytics, "append",[^\n]*\)',
    '',
    src,
    count=1,
)

# 3. Drop the analytics asserts in the valid-payload test (keep history asserts).
src = re.sub(
    r'\n\s*assert len\(env\.analytics\) == 1\n'
    r'\s*assert env\.analytics\[0\]\["tool"\] == "shell"\n'
    r'\s*assert env\.analytics\[0\]\["success"\] is True\n'
    r'\s*assert env\.analytics\[0\]\["payload_id"\] == 1',
    '',
    src,
    count=1,
)

# 4. Drop the analytics assert in the failed-run test.
src = re.sub(
    r'\n\s*assert env\.analytics\[0\]\["success"\] is False',
    '',
    src,
    count=1,
)

# 5. Rename the analytics+history resilience test and drop its _analytics
#    monkeypatch (the _history one stays).
src = src.replace(
    "def test_watcher_survives_analytics_and_history_errors(env, monkeypatch):",
    "def test_watcher_survives_history_errors(env, monkeypatch):",
)
src = re.sub(
    r'\n\s*monkeypatch\.setattr\(watcher_mod\._analytics, "append", _boom\)',
    '',
    src,
    count=1,
)

# Guard: no analytics reference may remain in the Community test copy.
if "analytics" in src:
    sys.stderr.write("test_watcher_flow.py: analytics reference still present after strip\n")
    sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# tests/python/test_bridge_chat.py — the /chat endpoint + /origin
# backward-compat tests. Community keeps /chat (shared) but strips /origin
# (Pro-only analytics route), so drop the TestOriginBackwardCompat class.
# The /chat tests (TestChatEndpoint) stay.
python3 - "$DEST/tests/python/test_bridge_chat.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop `class TestOriginBackwardCompat:` through to EOF (it is the last class
# in the file). Anchor on the class header so nothing else is touched.
src = re.sub(
    r'\nclass TestOriginBackwardCompat:[\s\S]*\Z',
    '\n',
    src,
)

# Also drop the now-unused /origin mention in the module docstring so the
# Community copy does not reference a stripped endpoint.
src = src.replace(
    '- /origin with no chat_id field must NOT clear a chat id set via /chat\n'
    '  (backward-compat: modern clients send chat_id via /chat).\n'
    '- /origin WITH chat_id still stores it (legacy clients).\n',
    '',
)

# Guard: no /origin reference may remain in the Community test copy.
if "/origin" in src or "TestOriginBackwardCompat" in src:
    sys.stderr.write("test_bridge_chat.py: /origin reference still present after strip\n")
    sys.exit(1)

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
# scripts/split/ holds the split pipeline modules themselves — same reasoning
# as above: build-time-only, contains the full strip rules + Pro inventory.
rm -rf "$DEST/scripts/split"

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
