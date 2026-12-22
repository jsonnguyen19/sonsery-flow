#!/usr/bin/env bash
# ============================================================
# split/03-copy-extension.sh — Copy repo meta + extension tree, prune Pro files.
# ============================================================
# Step 4 of the split pipeline. Copies the repo-meta files (package.json,
# eslint config, README, prompts), strips the split/sync pnpm scripts +
# Pro prompt globals, then copies the whole extension tree and deletes
# every Pro-only file.
#
# Verbatim move from the original monolithic split-community.sh sections
# "Repo meta" + "3. Extension tree". No logic change.
# ============================================================

# ---------- 2c. Repo meta (license, readme, workspace, tooling) ----------
for f in package.json pnpm-workspace.yaml pnpm-lock.yaml vitest.config.js \
         eslint.config.mjs .prettierrc .prettierignore .gitignore .gitattributes \
         .editorconfig LICENSE CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md \
         CHANGELOG.md; do
  [[ -f "$SRC/$f" ]] && cp "$SRC/$f" "$DEST/$f"
done

# .github/ — copy the community-facing repo templates (issue/PR templates,
# dependabot, funding, release notes). The .github/workflows/ dir is NOT
# copied verbatim: the Pro CI workflow references the Pro-only pnpm scripts
# and the `develop` branch. A dedicated community workflow is written below.
if [[ -d "$SRC/.github" ]]; then
  mkdir -p "$DEST/.github"
  for item in ISSUE_TEMPLATE PULL_REQUEST_TEMPLATE.md dependabot.yml \
              FUNDING.yml release.yml; do
    if [[ -e "$SRC/.github/$item" ]]; then
      cp -R "$SRC/.github/$item" "$DEST/.github/$item"
    fi
  done
fi

# package.json — drop the Pro-only pnpm scripts:
#   - split:community / sync:community : Pro build tooling (the scripts
#     themselves were removed above).
#   - ssh:setup / ssh:show / ssh:clear  : Pro-only SSH passphrase helper
#     (scripts/setup-ssh-passphrase.py is removed below).
# Leaving the pnpm entries would point at missing files. This runs here
# (not earlier) because package.json is only on disk after the repo-meta
# copy above.
python3 - "$DEST/package.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))
for key in (
    "split:community",
    "sync:community",
    "ssh:setup",
    "ssh:show",
    "ssh:clear",
    "ext:firefox",
):
    data.get("scripts", {}).pop(key, None)
# mobile/ is Pro-only (the mobile remote is not shipped in Community), so drop
# it from the JS lint scripts — otherwise `eslint runctx-extension mobile`
# points at a missing directory and the Community lint fails.
scripts = data.get("scripts", {})
for key in ("lint:js", "lint:js:fix"):
    if key in scripts:
        scripts[key] = scripts[key].replace(" runctx-extension mobile", " runctx-extension")

# Community build is the public package → drop `private` so tooling can
# publish/inspect it, and point every repo URL at the Community repo (the
# Pro repo stays the source of truth but is not the published artifact).
data.pop("private", None)
COMMUNITY_REPO = "https://github.com/jsonnguyen19/sonsery-flow-community"
COMMUNITY_LANDING = "https://sonseryflow.vercel.app/"
data["repository"] = {
    "type": "git",
    "url": "git+https://github.com/jsonnguyen19/sonsery-flow-community.git",
}
data["homepage"] = COMMUNITY_LANDING
data["bugs"] = {"url": COMMUNITY_REPO + "/issues"}
# Mark the package as the Community edition in metadata tools that read name.
if data.get("description"):
    data["description"] = (
        "AI workflow automation: bridge AI chat (ChatGPT, Claude, Gemini, "
        "DeepSeek) with the terminal. Community edition (MIT, open source)."
    )

json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY

# .github/workflows/ci.yml — write a Community-only CI workflow. The Pro
# workflow (branches `develop`, Pro pnpm scripts) does not apply verbatim.
# Keep the same check matrix the Community `pnpm check` runs, but on `main`
# only and without any Pro-only step.
mkdir -p "$DEST/.github/workflows"
cat > "$DEST/.github/workflows/ci.yml" <<'YAML'
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  js-checks:
    name: JS (extension)
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - name: Setup pnpm
        uses: pnpm/action-setup@v4
        with:
          version: 9

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: ESLint
        run: pnpm lint:js

      - name: Prettier check
        run: pnpm format:js:check

      - name: Vitest
        run: pnpm test:js

  python-checks:
    name: Python (${{ matrix.python-version }})
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        python-version: ["3.10", "3.11", "3.12"]

    steps:
      - uses: actions/checkout@v4

      - name: Setup Python ${{ matrix.python-version }}
        uses: actions/setup-python@v5
        with:
          python-version: ${{ matrix.python-version }}
          cache: pip

      - name: Create venv + install dependencies
        run: |
          python -m venv .venv-test
          .venv-test/bin/pip install --upgrade pip
          .venv-test/bin/pip install -r requirements-dev.txt

      - name: Ruff lint
        run: .venv-test/bin/ruff check .

      - name: Ruff format check
        run: .venv-test/bin/ruff format . --check

      - name: BasedPyright type check
        run: .venv-test/bin/basedpyright

      - name: Pytest
        run: .venv-test/bin/python -m pytest -v
YAML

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
    "PROJECT_CHECK_SKILL_CONTENT",
    "TEST_WRITING_SKILL_CONTENT",
    "REFACTOR_SKILL_CONTENT",
    "DEBUGGING_SKILL_CONTENT",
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
      "$EXT/popup/dom-utils.js" \
      "$EXT/popup/skills.js" "$EXT/popup/skills.css" \
      "$EXT/popup/skill-editor.js" "$EXT/popup/skill-store.js" \
      "$EXT/popup/settings-io.js" \
      "$EXT/popup/__tests__/settings-io.test.js" \
      "$EXT/popup/__tests__/project-history.test.js" \
      "$EXT/popup/roles.js" "$EXT/popup/roles.css" \
      "$EXT/services/diff-preview-modal.js" \
      "$EXT/services/role-manager.js" \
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
# Mobile remote (WS bridge + token UI) is Pro-only for now. It is hardcoded
# to DeepSeek, and we don't want to ship that site-specific coupling in the
# open-source build before we generalise it to chatgpt/claude.
rm -f "$EXT/mobile-bridge.js" "$EXT/popup/mobile-token.js" "$EXT/popup/mobile-token.css"
# License subsystem is Pro-only: key UI + runtime gate. The Community build
# is the free edition and ships no activation path at all.
rm -f "$EXT/popup/license.js" "$EXT/popup/license.css" "$EXT/services/license-gate.js"
# Its unit tests go too — the modules they cover are not shipped.
rm -f "$EXT/services/__tests__/license-gate.test.js"
rm -f "$EXT/services/__tests__/role-manager.test.js"
rm -f "$EXT/popup/__tests__/license.test.js"
# Pro-only brand marks:
#   - logo-pro.svg      (header logo with the small amber star)
#   - icons/48-pro.png  (toolbar icon: original 48.png + the same star)
# Community keeps the plain logo.svg + the original icons/48.png so the
# two builds look distinct at a glance.
rm -f "$EXT/assets/logo-pro.svg" "$EXT/icons/48-pro.png"
# The Pro icon generator itself is build tooling — never ship it in the
# Community repo.
rm -f "$DEST/scripts/make-pro-icon.py"
# setup-ssh-passphrase.py is a Pro-only dev tool (stores the SSH passphrase
# so the git push/fetch tooling can run non-interactively). The Community
# build never ships it. NOTE: runctx/utils/askpass.py STAYS — that is the
# runtime askpass helper used by the core shell tool.
rm -f "$DEST/scripts/setup-ssh-passphrase.py"
# prompts.js.bak is a stale backup of the Pro-era prompts file; it leaks
# every Pro prompt constant into the Community repo even though prompts.js is
# regenerated. Always drop it.
rm -f "$EXT/popup/prompts.js.bak"
# Firefox support is Pro-only. Community ships Chrome/Edge only, so drop the
# Firefox-only helpers and the Firefox build script. The Pro repo keeps them.
rm -f "$EXT/utils/browser-polyfill.js" \
      "$EXT/utils/firefox-shim.js"
rm -f "$DEST/scripts/build-firefox.sh"
# services/__tests__ holds vitest unit tests for the Community extension.
# They ship with the Community build so contributors can run `npx vitest run`
# locally. (Plan to move this into a dedicated test/ dir at the repo root is
# tracked in docs/split/5-checklist.md under P2.)

# vitest.config.js — drop the mention/__tests__ include path. The mention/
# directory is Pro-only and removed from Community; leaving the glob would
# cause vitest to fail with 'no test files found' on the missing directory.
if [[ -f "$DEST/vitest.config.js" ]]; then
  python3 - "$DEST/vitest.config.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\n\s*"runctx-extension/mention/__tests__/\*\*/\*\.test\.js",', '', src)
open(path, "w", encoding="utf-8").write(src)
PY
fi

# scripts/setup.py — drop the Pro-only 'mobile remote server' wrapper. The
# mobile remote server (mobile/, run-mobile wrapper, watchmobile alias) is
# Pro-only and not shipped in Community. Strip every trace so the setup
# script only advertises run + sync.
python3 - "$DEST/scripts/setup.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop ONLY the two `mobile_script = ...` statements, keeping the
#    surrounding if/else block (Windows branch + Linux branch) intact.
#    Strategy: for each `mobile_script = ...` line, drop that single
#    assignment and, if it is followed by a `mobile_content = (...)`
#    multi-line block, drop that whole block too.
#    We must NOT touch run_script / run_content / sync_script / sync_content.
lines = src.splitlines(keepends=True)
out = []
i = 0
while i < len(lines):
    line = lines[i]
    stripped = line.strip()
    if stripped.startswith('mobile_script = self.project_root'):
        # Skip the `mobile_script = ...` line, any comment lines between it
        # and its `mobile_content = (...)` block, the block itself, and one
        # trailing blank line.
        i += 1
        # Skip any comment / blank lines that sit between the two statements.
        while i < len(lines) and (
            lines[i].lstrip().startswith('#')
            or lines[i].strip() == ''
        ):
            i += 1
        if i < len(lines) and lines[i].lstrip().startswith('mobile_content = ('):
            depth = 0
            first = lines[i]
            depth += first.count('(') - first.count(')')
            i += 1
            while i < len(lines) and depth > 0:
                depth += lines[i].count('(') - lines[i].count(')')
                i += 1
            if i < len(lines) and lines[i].strip() == '':
                i += 1
        continue
    out.append(line)
    i += 1
src = ''.join(out)

# 2. Drop the mobile entry from the wrappers tuple (safety net — the entry
#    is usually inside the block we just removed, but a future refactor
#    might move it).
src = re.sub(r'\n\s*\(mobile_script, mobile_content\),', '', src)

# 3. Drop any remaining line that mentions run-mobile / watchmobile / the
#    mobile server paths. (These are plain prints / alias hints that would
#    advertise a wrapper we no longer create.)
kept = []
for line in src.splitlines():
    if re.search(
        r'run-mobile|watchmobile|mobile remote|Mobile remote|mobile\\server\.py|mobile/run_with_tunnel\.sh|mobile/install_cloudflared',
        line,
    ):
        continue
    if 'Mac dinh: Cloudflare tunnel' in line:
        continue
    if 'Tim cloudflared' in line:
        continue
    if '[watchmobile]' in line:
        continue
    kept.append(line)
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'

# 4. Neutralize the setup_hooks docstring line + log line that mentioned
#    run-mobile.
src = src.replace(
    '"""Tao wrapper scripts `run` / `sync` / `run-mobile` o project root."""',
    '"""Tao wrapper scripts `run` / `sync` o project root."""',
)
src = src.replace(
    'self.log("Tao script run/sync/run-mobile...")',
    'self.log("Tao script run/sync...")',
)
src = src.replace(
    "self.log(\"go 'watchctx' / 'watchctx-sync' / 'watchmobile' tu bat ky thu muc nao.\")",
    "self.log(\"go 'watchctx' / 'watchctx-sync' tu bat ky thu muc nao.\")",
)

open(path, "w", encoding="utf-8").write(src)
PY
python3 -m py_compile "$DEST/scripts/setup.py" || { echo "03: setup.py syntax broken after mobile strip" >&2; exit 1; }

# Behavioral check: setup_hooks() must still define run_script + sync_script
# in EVERY platform branch (Windows + Linux). py_compile cannot catch the
# UnboundLocalError that a bad strip introduces — we exec the module AST and
# inspect the function source for the two identifiers.
python3 - "$DEST/scripts/setup.py" <<'PY'
import ast, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
tree = ast.parse(src)
fn = None
for node in ast.walk(tree):
    if isinstance(node, ast.FunctionDef) and node.name == "setup_hooks":
        fn = node
        break
if fn is None:
    sys.stderr.write("setup.py: setup_hooks() not found after strip\n")
    sys.exit(1)
assigned = {t.id for n in ast.walk(fn) if isinstance(n, ast.Assign)
            for t in n.targets if isinstance(t, ast.Name)}
for name in ("run_script", "sync_script"):
    if name not in assigned:
        sys.stderr.write(
            "setup.py: '%s' not assigned in setup_hooks after mobile strip "
            "— the strip removed the wrong block\n" % name
        )
        sys.exit(1)
# Also confirm mobile_script is gone from the whole file.
if "mobile_script" in src or "mobile_content" in src:
    sys.stderr.write("setup.py: mobile_script/mobile_content still present\n")
    sys.exit(1)
PY

# scripts/about.py — drop the Pro-only 'mobile remote server' command listing +
# the watchmobile alias hint (both Windows + Linux variants).
python3 - "$DEST/scripts/about.py" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop any line whose payload is only about mobile.
lines = src.splitlines()
kept = []
for line in lines:
    if re.search(r'run-mobile|watchmobile|Mobile remote server', line):
        continue
    kept.append(line)
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'

# Fix the two 'run + sync + mobile' style lists that lost their tail.
src = src.replace(".\\run.bat / .\\sync.bat /", ".\\run.bat / .\\sync.bat")
src = src.replace('./run / ./sync /', './run / ./sync')

open(path, "w", encoding="utf-8").write(src)
PY
python3 -m py_compile "$DEST/scripts/about.py" || { echo "03: about.py syntax broken after mobile strip" >&2; exit 1; }

# scripts/README.md — drop lines describing the run-mobile wrapper.
python3 - "$DEST/scripts/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
lines = src.splitlines()
kept = []
for line in lines:
    if re.search(r'run-mobile|watchmobile|Mobile remote', line):
        continue
    kept.append(line)
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'
# Fix dangling lists.
src = src.replace('Tao wrapper `run` / `sync` / `run-mobile` o project root', 'Tao wrapper `run` / `sync` o project root')
src = src.replace('./run          # Chay watchctx (clipboard watcher + HTTP bridge)\n./sync         # Dong bo prompts vao extension\n', './run          # Chay watchctx (clipboard watcher + HTTP bridge)\n./sync         # Dong bo prompts vao extension\n')
open(path, "w", encoding="utf-8").write(src)
PY

# README.md — drop the run-mobile mentions (wrapper description + alias hint)
# AND the reference to examples/ (that folder is Pro-only; not shipped).
python3 - "$DEST/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
lines = src.splitlines()
kept = []
for line in lines:
    if re.search(r'run-mobile|watchmobile|Mobile remote', line):
        continue
    if re.search(r'examples/', line):
        continue
    kept.append(line)
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'
open(path, "w", encoding="utf-8").write(src)
PY

# scripts/README.md — drop the dangling reference to examples/ as well.
python3 - "$DEST/scripts/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
lines = src.splitlines()
kept = [l for l in lines if not re.search(r'examples/', l)]
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'
open(path, "w", encoding="utf-8").write(src)
PY

# scripts/about.py + setup.py — drop the 'examples/' hint lines.
for f in "$DEST/scripts/about.py" "$DEST/scripts/setup.py"; do
  python3 - "$f" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
lines = src.splitlines()
kept = [l for l in lines if not re.search(r'examples/', l)]
src = '\n'.join(kept)
if not src.endswith('\n'):
    src += '\n'
open(path, "w", encoding="utf-8").write(src)
PY
done
python3 -m py_compile "$DEST/scripts/about.py" "$DEST/scripts/setup.py" || { echo "03: about/setup syntax broken after examples strip" >&2; exit 1; }

# requirements.txt — drop mobile-only deps (websockets, qrcode) and fix the
# 'end-user ... mobile' comment. The Community backend never imports either of
# those — they are used only by the Pro mobile remote server (mobile/server.py).
python3 - "$DEST/requirements.txt" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "# Runtime deps cho end-user (watchctx, runctx_core, mobile)",
    "# Runtime deps cho end-user (watchctx, runctx_core)",
)
src = re.sub(r'\nwebsockets>=13\.0\n', '\n', src)
src = re.sub(r'\nqrcode>=7\.4\.2\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# requirements-dev.txt — drop the Pro-only websockets dep + its comment.
python3 - "$DEST/requirements-dev.txt" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n# Mobile remote server \(tests/python/test_mobile\.py import mobile\.server\)\nwebsockets>=13\.0\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# scripts/render-assets.sh — this script renders landing/ SVG assets via Chrome
# headless. landing/ is not copied to Community, so the script can never run
# here. Drop it to avoid shipping dead code that references a Pro-only folder.
rm -f "$DEST/scripts/render-assets.sh"

# popup.html — drop the '<!-- Analytics actions -->' orphan comment (Stats
# analytics sub-tabs are Pro-only). And popup/actions.js — drop 'roles' from
# the header comment (the role subsystem is Pro-only).
python3 - "$DEST/runctx-extension/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\n\s*<!--\s*Analytics actions\s*-->\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY
python3 - "$DEST/runctx-extension/popup/actions.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    '// ACTION HANDLERS: automation state, roles, pin, reset tokens',
    '// ACTION HANDLERS: automation state, pin, reset tokens',
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the setupProjectTab() call (Project tab is a Pro-only feature;
# popup/project.js is not shipped in Community). The optional-chaining guard
# means it no-ops here, but the block still leaks the Pro function name.
python3 - "$DEST/runctx-extension/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n// Setup Project tab \(Bridge RPC\)\nif \(window\.__RUNCTX_POPUP__\?\.setupProjectTab\) \{\n'
    r'\s*window\.__RUNCTX_POPUP__\.setupProjectTab\(\);\n\}\n',
    '\n',
    src,
)
# Safety net: bare call without the if-guard.
src = re.sub(r'\n\s*window\.__RUNCTX_POPUP__\?\.setupProjectTab\?\.\(\);\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-detector.js — neutralize the site-specific comments that
# name Pro-only adapters (Qwen / Z.ai / Duck.ai / Arena.ai / HuggingFace).
# The selectors + code paths stay (they are generic enough to match other
# markdown renderers), only the wording is rewritten so the public repo does
# not advertise which Pro adapters exist.
python3 - "$DEST/runctx-extension/services/payload-detector.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "    // HuggingFace Chat (huggingface.co/chat)\n",
    "    // Generic assistant wrappers\n",
)
src = src.replace(
    "    // Qwen (chat.qwen.ai) - try several common wrappers\n",
    "    // Generic assistant wrappers (multiple markdown renderers)\n",
)
src = src.replace(
    "// Extract text from a Monaco-rendered code block (Qwen).\n",
    "// Extract text from a Monaco-rendered code block.\n",
)
src = src.replace(
    "// Extract text from a CodeMirror 6 code block (Z.ai / others).\n",
    "// Extract text from a CodeMirror 6 code block.\n",
)
src = src.replace(
    "  // Qwen Monaco-rendered code blocks\n",
    "  // Monaco-rendered code blocks\n",
)
src = src.replace(
    "  // Z.ai CodeMirror-rendered code blocks\n",
    "  // CodeMirror-rendered code blocks\n",
)
src = src.replace(
    "  // Duck.ai (streamdown) code blocks: <div data-streamdown=\"code-block-body\">\n",
    "  // Streamdown-rendered code blocks: <div data-streamdown=\"code-block-body\">\n",
)
src = src.replace(
    "  // Arena.ai (shiki) code blocks: <pre class=\"shiki shiki-code-block\"><code>.\n",
    "  // Shiki-rendered code blocks: <pre class=\"shiki shiki-code-block\"><code>.\n",
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup/helpers.js — rewrite the two comments that name Qwen (Pro adapter).
python3 - "$DEST/runctx-extension/popup/helpers.js" <<'PY'
import sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "// React controlled composer (Qwen, ChatGPT, Claude...).",
    "// React controlled composer (ChatGPT, Claude, ...).",
)
src = src.replace(
    "// Uu tien adapter cua site hien tai (Qwen/Gemini/DeepSeek...).",
    "// Uu tien adapter cua site hien tai (ChatGPT/Claude/Gemini/DeepSeek).",
)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.js + popup/tabs.js — drop the optional renderSkills() call. renderSkills
# is a Pro-only popup function (popup/skills.js is removed from Community);
# the optional chaining means it silently no-ops here but it leaks the Pro
# function name in a public file.
for f in "$DEST/runctx-extension/popup.js" "$DEST/runctx-extension/popup/tabs.js"; do
  python3 - "$f" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\n\s*window\.__RUNCTX_POPUP__\?\.renderSkills\?\.\(\);\n', '\n', src)
src = re.sub(r'\n\s*await window\.__RUNCTX_POPUP__\?\.renderSkills\?\.\(\);\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY
done

# package.json — drop the landing/** lint-staged block (landing/ is not shipped).
python3 - "$DEST/package.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))
data.get("lint-staged", {}).pop("landing/**/*.{js,css}", None)
data.get("lint-staged", {}).pop("mobile/static/**/*.js", None)
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY

# eslint.config.mjs — drop the landing/** block entirely (landing/ is not shipped).
python3 - "$DEST/eslint.config.mjs" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the whole { // Landing page ... } object at top level of the array.
src = re.sub(
    r'\n  \{\n    // Landing page[\s\S]*?\n  \},\n',
    '\n',
    src,
)
# Match the whole { // Mobile remote web app ... } object (mobile/ is not shipped).
src = re.sub(
    r'\n  \{\n    // Mobile remote web app[\s\S]*?\n  \},\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-detector.js — drop the 'Qwen/DeepSeek wrappers' comment
# (Qwen is a Pro-only adapter, not shipped in Community).
python3 - "$DEST/runctx-extension/services/payload-detector.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    'fragile: Qwen/DeepSeek wrappers change, and a wrong root hides new payloads',
    'fragile: site wrappers change, and a wrong root hides new payloads',
)
open(path, "w", encoding="utf-8").write(src)
PY

# eslint.config.mjs — the runctxGlobals map still declares globals for the
# Pro-only role/skills/diff-preview UI (renderSkills, renderRoleStatus,
# setTabRole, setupRoleButtons, setupSwitchRoleButton,
# setupRefreshSwitchButton, setupDiffPreviewToggle, loadDiffPreviewState).
# Those functions no longer exist in Community, so the declarations are dead
# (harmless but leak the Pro feature inventory in a public file). Drop them
# along with the orphan '// popup/skills.js' / '// popup/roles.js' comments.
python3 - "$DEST/eslint.config.mjs" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Drop the whole '// popup/skills.js' section (comment + one declaration).
src = re.sub(r'\n\s*// popup/skills\.js\n(?:\s*[A-Za-z_]+: "readonly",\n)+', '\n', src)

# Drop the whole '// popup/roles.js' section.
src = re.sub(r'\n\s*// popup/roles\.js\n(?:\s*[A-Za-z_]+: "readonly",\n)+', '\n', src)

# Drop the whole '// popup/dom-utils.js' section (escapeHtml / escapeRegExp —
# the file is stripped from Community, so its cross-file globals are dead).
src = re.sub(
    r'\n\s*// popup/dom-utils\.js[^\n]*\n(?:\s*[A-Za-z_]+: "readonly",\n)+',
    '\n',
    src,
)

# Inside the '// popup/actions.js' section, drop individual role/diff-preview
# declarations.
for name in (
    'setupRoleButtons',
    'setupSwitchRoleButton',
    'setupRefreshSwitchButton',
    'setupDiffPreviewToggle',
    'loadDiffPreviewState',
):
    src = re.sub(r'\n\s*' + re.escape(name) + r': "readonly",', '', src)

open(path, "w", encoding="utf-8").write(src)
PY

# Pro prompt skill files (keep prompts/agentctx.txt)
if [[ -d "$EXT/prompts" ]]; then
  find "$EXT/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# Repo-level prompts/ also contains Pro prompt files. Keep only agentctx.txt.
if [[ -d "$DEST/prompts" ]]; then
  find "$DEST/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# NOTE: popup/prompts.js is regenerated by 03b-seed-community-prompts.sh,
# which runs AFTER this module and seeds prompts/agentctx.txt according to
# SYNC_PROMPTS_MODE (en | vi | standalone). Regenerating here would bake in
# the Vietnamese Pro copy before the mode is applied — so it lives there.

# NOTE: __pycache__ / *.pyc cleanup runs at the END of the script (just
# before the staging swap), not here. The verify block below imports
# `runctx.constants` + `runctx.dispatcher` from the staging tree, which
# regenerates __pycache__ — so a cleanup pass here would be undone.
# See "Prune Python caches (final pass)" in section 5d.
