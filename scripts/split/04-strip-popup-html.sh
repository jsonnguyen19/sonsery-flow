#!/usr/bin/env bash
# ============================================================
# split/04-strip-popup-html.sh — Strip Pro blocks from popup.html.
# ============================================================
# Step 5 of the split pipeline. Removes every Pro-only block from the
# shared popup.html: Pro tab buttons + tab-content divs, Pro scripts/
# stylesheets, Stats analytics sub-tabs, License UI, Mobile Remote,
# Diff Preview toggle.
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (popup.html strip part). No logic change.
# ============================================================

# ---------- 4. Strip Pro references from shared Community files ---------------
# popup.html — drop the Firefox-only polyfill <script> tag. Firefox support
# is Pro-only; the file utils/browser-polyfill.js is removed from Community by
# 03-copy-extension.sh, so the tag would be a dead 404 reference.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\s*<script[^>]*"utils/browser-polyfill\.js"[^>]*></script>\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# popup.html — drop Pro stylesheets, scripts, and tab-content blocks.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

pro_css = ("skills", "project", "terminal", "chat")
pro_js = ("skill-store", "skill-editor", "settings-io", "skills",
          "project", "terminal", "chat", "dom-utils")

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

# 2b. Drop the leading "Analytics actions (shared across all sub-tabs)"
#     comment. It is a Pro-only prose marker that names the (stripped)
#     sub-tabs feature; leaving it behind is a semantic leak in Community.
src = re.sub(
    r'[ \t]*<!--[^>]*Analytics actions[^>]*-->\s*\n',
    '',
    src,
)

# 3. Drop the Pro sub-panels (windows, bytool, byai, timeline). Each is a
#    `<div class="stats-panel" data-panel="X">...` closed by a balanced
#    </div> at the same indent. `windows` is the rate-limit diagnostic panel
#    (Pro-only) — must be stripped too or it leaks into Community.
#    Also drop the leading `<!-- Sub-panel: X ... -->` comment on the line
#    before the panel, otherwise the comment survives as a prose leak that
#    names the Pro feature.
# Note: the panel *key* (used in data-panel=) differs from the label in the
# leading comment. Map both so the strip matches `<!-- Sub-panel: By Tool -->`
# (label with spaces) as well as the bare key form.
panel_labels = {
    "windows": "Windows",
    "bytool": "By Tool",
    "byai": "By AI",
    "timeline": "Timeline",
}
for panel, label in panel_labels.items():
    src = re.sub(
        r'[ \t]*<!-- Sub-panel: ' + re.escape(label) + r'[^>]*-->\s*\n',
        '',
        src,
        flags=re.IGNORECASE,
    )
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
#    Reset analytics). The Pro-only block carries id="statsActionsPro"
#    in the Pro repo (added so Pro gating can target it by ID). Match the
#    opening tag by class + allow extra attributes on the same <div>, then
#    non-greedily consume up to the first </div> (which closes this block;
#    the inner buttons have no nested <div>).
m = re.search(
    r'[ \t]*<div class="btn-group stats-actions"[^>]*>.*?</div>\n',
    src,
    flags=re.DOTALL,
)
if m:
    src = src[:m.start()] + src[m.end():]

# 4b. Drop any leftover <div class="btn-group stats-actions" id="statsActionsPro">
#     wrapper that survived step 4 (defensive; step 4 is expected to catch it).
m = re.search(
    r'[ \t]*<div class="[^"]*\bstats-actions\b[^"]*"[^>]*id="statsActionsPro"[^>]*>.*?</div>\n',
    src,
    flags=re.DOTALL,
)
if m:
    src = src[:m.start()] + src[m.end():]

# 5. The Overview panel is the only one left, so the sub-tab wiring
#    (`data-panel`, `active`) is dead. Keep the `stats-panel` class so the
#    Community build still gets the flex-column + gap layout (defined in
#    popup/stats.css) that spaces the summary grid from the operations row;
#    only drop the Pro-only data-panel/active hooks.
src = src.replace(
    '<div class="stats-panel active" data-panel="overview">',
    '<div class="stats-panel">',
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

# popup.html — strip the Mobile Remote section + its script/css tags.
python3 - "$EXT/popup.html" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(r'\s*<link[^>]*"popup/mobile-token\.css"[^>]*>\n', '\n', src)
src = re.sub(r'\s*<script[^>]*"popup/mobile-token\.js"[^>]*></script>\n', '\n', src)
# License section is Pro-only (free edition ships no key UI).
src = re.sub(r'\s*<link[^>]*"popup/license\.css"[^>]*>\n', '\n', src)
src = re.sub(r'\s*<script[^>]*"popup/license\.js"[^>]*></script>\n', '\n', src)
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

# License section (Pro-only) — same depth-counter approach. It lives
# after Mobile Remote in the Settings tab.
m = re.search(
    r'[ \t]*<div class="section-divider">\s*<div class="section-header">License</div>',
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

# Sync section (Pro-only) — bundles customSkills, which only exist in Pro.
# Remove the whole section-divider block so Community has no dead Export/
# Import buttons (popup/settings-io.js is deleted from Community by
# 03-copy-extension.sh).
m = re.search(
    r'[ \t]*<div class="section-divider">\s*<div class="section-header">Sync</div>',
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
