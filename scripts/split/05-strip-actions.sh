#!/usr/bin/env bash
# ============================================================
# split/05-strip-actions.sh — Strip Pro wiring from popup action scripts.
# ============================================================
# Step 6 of the split pipeline. Removes Pro-only wiring from the popup
# scripts:
#   - popup/actions-inject.js : diff-preview toggle helpers + constants
#   - popup.js                : diff-preview + analytics calls
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (actions + popup.js + settings.js part). No logic change.
# ============================================================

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

