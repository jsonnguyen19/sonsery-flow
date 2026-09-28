#!/usr/bin/env bash
# ============================================================
# split/08-strip-content-and-plan.sh — content.js + plan + shared comments.
# ============================================================
# Step 9 of the split pipeline. Strips the @MENTION block from
# content.js, the dev/reviewer branch from actions-inject.js, the
# license importScripts line from background.js, and neutralizes the
# plan/license comments in the shared Community files.
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (content + plan + shared-comment part). No logic change.
# ============================================================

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
