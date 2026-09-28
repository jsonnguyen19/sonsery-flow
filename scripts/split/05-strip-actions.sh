#!/usr/bin/env bash
# ============================================================
# split/05-strip-actions.sh — Strip Pro wiring from popup action scripts.
# ============================================================
# Step 6 of the split pipeline. Removes Pro-only wiring from the popup
# scripts:
#   - popup/actions-inject.js : diff-preview toggle helpers + constants
#   - popup.js                : diff-preview + license + analytics calls
#   - popup/settings.js       : License UI block + its exports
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

# popup/brand-init.js — drop the Pro logo branch. assets/logo-pro.svg is
# removed from the Community build, so the "isPro ? ... : ..." ternary
# would reference a missing asset. Collapse it to always point at the
# plain logo + neutral alt text.
python3 - "$EXT/popup/brand-init.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Collapse the src ternary: `img.src = isPro ? "assets/logo-pro.svg" : "assets/logo.svg";`
# -> `img.src = "assets/logo.svg";`
src, n1 = re.subn(
    r'img\.src\s*=\s*isPro\s*\?\s*"assets/logo-pro\.svg"\s*:\s*"assets/logo\.svg";',
    'img.src = "assets/logo.svg";',
    src,
    count=1,
)

# Collapse the alt ternary: `img.alt = isPro ? "Sonsery Flow Pro" : "Sonsery Flow";`
# -> `img.alt = "Sonsery Flow";`
src, n2 = re.subn(
    r'img\.alt\s*=\s*isPro\s*\?\s*"Sonsery Flow Pro"\s*:\s*"Sonsery Flow";',
    'img.alt = "Sonsery Flow";',
    src,
    count=1,
)

if n1 == 0:
    sys.stderr.write(
        "brand-init.js: logo src ternary pattern not found — check the\n"
        "upstream brand-init.js still swaps logo-pro.svg when plan is pro.\n"
    )
    sys.exit(1)

# The `isPro` variable is now unused — drop its declaration to avoid a
# lint warning (`var isPro = plan === "pro";`).
src = re.sub(r'\n\s*var isPro = plan === "pro";', '', src)

open(path, "w", encoding="utf-8").write(src)
PY
