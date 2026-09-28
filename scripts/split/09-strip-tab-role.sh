#!/usr/bin/env bash
# ============================================================
# split/09-strip-tab-role.sh — Strip Tab Role (switch multi-agent, Pro-only).
# ============================================================
# Step 10 of the split pipeline. Tab Role (Dev / Reviewer + Retry +
# Switch buttons) is 100% Pro: the switch pipeline
# (RUNCTX_SWITCH_TAB -> handleSwitchTab -> inject + auto-send in the
# other tab) is part of the multi-agent workflow. Strip the whole block
# from the Community build:
#   - popup.html        : Tab Role section
#   - popup/actions.js  : role + switch handlers
#   - popup.js          : setup calls for the removed handlers
#   - background.js     : RUNCTX_SWITCH_TAB + handleSwitchTab + role subsystem
#   - popup/tabs.js     : renderRoleStatus + tabRoles storage + listener
#   - content.js        : RUNCTX_REFRESH_SWITCH + handleSwitchPayload
#   - payload-watcher   : switch branch
#   - payload-detector  : RUNCTX_SPECIAL_TYPES + switch tool
#
# Verbatim move from the original monolithic split-community.sh section
# 5b-bis. No logic change.
# ============================================================

# ---------- 5b-bis. Strip Tab Role (switch multi-agent is Pro-only) -----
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
