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
#     (registerSpecialType("switch") is stripped by 08-strip-content-and-plan.sh)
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

# background.js — drop the role subsystem wiring:
#   - importScripts("services/role-manager.js") — the whole Pro file is
#     removed from the Community build (03-copy-extension.sh).
#   - the RUNCTX_SWITCH_TAB branch in the onMessage listener (it delegates
#     to self.__RUNCTX_ROLE__.handleSwitchTab, which no longer exists).
#
# All the actual role logic (normalizeRoleEntry / handleTabUrlChange /
# handleSwitchTab / the chrome.tabs.onUpdated listener) lives in
# services/role-manager.js, which is deleted wholesale — no in-place strip
# of background.js is needed for those functions anymore.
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

# Pass 1 — drop the importScripts("services/role-manager.js") line plus
# its leading comment block.
src = re.sub(
    r'\n(?://[^\n]*\n)+[ \t]*importScripts\("services/role-manager\.js"\);\n',
    '\n', src, count=1,
)

# Pass 2 — strip the RUNCTX_SWITCH_TAB branch inside the onMessage listener.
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

# Pass 3 — drop the role-manager reference comment + the handleTabRemoved
# call inside chrome.tabs.onRemoved. The block is matched with a
# whitespace-tolerant regex so prettier reformatting (splitting the
# `self.__RUNCTX_ROLE__` chain across lines) does not break the strip.
#
# The call site looks like (post-prettier):
#
#   // Role cleanup on tab close lives in services/role-manager.js (Pro-only).
#   // The Community split strips both the module and this call site.
#   self.__RUNCTX_ROLE__
#     ?.handleTabRemoved?.(tabId)
#     .catch((err) => console.error("handleTabRemoved failed:", err));
#
src = re.sub(
    r'\n\n  // Role cleanup on tab close lives in services/role-manager\.js[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*self\.__RUNCTX_ROLE__[\s\S]*?handleTabRemoved[\s\S]*?;\n',
    '',
    src,
    count=1,
)
# Fallback for a lingering one-line comment if the call block was already
# consumed by an earlier strip pass.
src = re.sub(
    r'\n// Role cleanup on tab close lives in services/role-manager\.js[^\n]*\n',
    '\n',
    src,
    count=1,
)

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

# popup/tabs.js — drop the Pro-only tab entries + their activation hooks.
# Community ships exactly 4 tabs (flow, stats, history, settings); the
# project / terminal / skills entries are Pro-only and their
# corresponding popup/xxx.js modules are not shipped. The `data-tab`
# buttons are already stripped from popup.html, so the entries here are
# dead lookups (no-op), but they leak the Pro tab inventory in a public
# file — strip them too, and fail loud if the upstream layout changes.
python3 - "$EXT/popup/tabs.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop the Pro-only entries from the tabContents object literal.
for name in ("project", "terminal", "skills"):
    src, n = re.subn(
        r'\n\s*' + re.escape(name) + r': document\.getElementById\("tab-' + re.escape(name) + r'"\),',
        '', src, count=1,
    )

# 2. Drop the if-block that renders skills when its tab is active.
src, n = re.subn(
    r'\n\n\s*// Render skills when switching to skills tab\n'
    r'\s*if \(tabName === "skills"\) \{\n'
    r'(?:\s*[^\n]*\n)*?\s*\}',
    '', src, count=1,
)

# 3. Drop the project-tab activation hook. Anchor on the code (the
# `onProjectTabActivated` call) and match any comment language / wording.
src = re.sub(
    r'\n\n\s*//[^\n]*\n'
    r'\s*if \(tabName === "project"\) \{\n'
    r'\s*window\.__RUNCTX_POPUP__\?\.onProjectTabActivated\?\.\(\);\n'
    r'\s*\}',
    '', src, count=1,
)

# 4. Drop the terminal-tab activation block (banner comment + call). Anchor
# on the `setTerminalTabActive(...)` call and consume the preceding comment
# lines + the call, whatever the comment language.
src = re.sub(
    r'\n\n\s*// Terminal:[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*window\.__RUNCTX_POPUP__\?\.setTerminalTabActive\?\.\(tabName === "terminal"\);',
    '', src, count=1,
)

# 5. (removed) The chat-tab activation block (CHAT_TAB_ENABLED +
#    setChatTabActive) no longer exists in the Pro repo — the Chat tab was
#    deleted, so there is nothing left to strip here.

open(path, "w", encoding="utf-8").write(src)
PY

# popup.js — drop the 'Initial skills render' orphan comment (skills tab is
# not shipped in Community).
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n// Initial skills render \(neu tab skills la default[^\n]*\n',
    '\n', src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-detector.js — strip every reference to the Pro-only
# adapter sites (Qwen, Kimi, Z.ai, Duck.ai, Arena.ai, HuggingFace). Comments
# are dropped; the qwen-markdown code block scan is dropped whole (the
# generic [class*="assistant"] selector above already matches the same DOM in
# the shipped sites); the now-orphan Monaco extractor goes with it.
python3 - "$EXT/services/payload-detector.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. Drop any comment that names a Pro adapter.
for pattern in (
    r'[^\n]*//[^\n]*\bQwen[^\n]*\n',
    r'[^\n]*//[^\n]*\bqwen[^\n]*\n',
    r'[^\n]*//[^\n]*\bKimi\b[^\n]*\n',
    r'[^\n]*//[^\n]*\bkimi\b[^\n]*\n',
    r'[^\n]*//[^\n]*\bZ\.ai\b[^\n]*\n',
    r'[^\n]*//[^\n]*\bDuck\.ai\b[^\n]*\n',
    r'[^\n]*//[^\n]*\bArena\.ai\b[^\n]*\n',
    r'[^\n]*//[^\n]*\bHuggingFace\b[^\n]*\n',
):
    src = re.sub(pattern, '', src)

# 2. Drop the qwen-specific selector.
src = src.replace('    ".qwen-markdown",\n', '')

# 3. Drop the block that scans .qwen-markdown-code-body (comment + loop).
src = re.sub(
    r'\n\s*//[^\n]*Monaco[^\n]*\n'
    r'\s*Array\.from\(document\.querySelectorAll\("\.qwen-markdown-code-body"\)\)\.forEach\(\(node\) => \{\n'
    r'\s*pushBlock\(window\.__RUNCTX__\.HashUtils\.cleanCodeBlock\(extractMonacoCodeText\(node\)\)\);\n'
    r'\s*\}\);\n',
    '\n',
    src,
)
# Fallback: block without a leading comment.
src = re.sub(
    r'\n\s*Array\.from\(document\.querySelectorAll\("\.qwen-markdown-code-body"\)\)\.forEach\(\(node\) => \{\n'
    r'\s*pushBlock\(window\.__RUNCTX__\.HashUtils\.cleanCodeBlock\(extractMonacoCodeText\(node\)\)\);\n'
    r'\s*\}\);\n',
    '\n',
    src,
)

# 4. Drop the Monaco extractor (only the removed block used it).
src = re.sub(
    r'\n//[^\n]*Monaco[^\n]*\nfunction extractMonacoCodeText\(container\) \{[\s\S]*?\n\}\n',
    '\n',
    src,
)

# 5. Final pass on any remaining comment that names a Pro adapter.
src = re.sub(r'[^\n]*\bQwen\b[^\n]*\n', lambda m: '' if '//' in m.group(0) else m.group(0), src)
src = re.sub(r'[^\n]*\bKimi\b[^\n]*\n', lambda m: '' if '//' in m.group(0) else m.group(0), src)

# 6. Neutralize the registerSpecialType comments that name the Pro
# multi-agent workflow / the Community split tooling. The Community build
# keeps the pluggable API but must not leak the Pro feature inventory or
# the build tooling wording.
src = src.replace(
    '// Special payload types registered by feature modules (e.g. "switch" from\n'
    '// the multi-agent workflow). Modules push their type here at load time, so\n'
    '// detection is pluggable and the core detector does not need to know about\n'
    '// specific Pro features. The Community split strips the module that\n'
    '// registers "switch", leaving this list empty.\n',
    '// Special payload types registered by feature modules at load time so\n'
    '// detection is pluggable. The list is empty in this build.\n',
)
src = src.replace(
    '  // Feature modules (e.g. the multi-agent switch workflow) call this at load\n'
    '  // time to register their payload type so detection picks it up. The\n'
    '  // Community split removes the caller, leaving the list empty.\n',
    '  // Feature modules call this at load time to register their payload type\n'
    '  // so detection picks it up.\n',
)
# Fallback: drop any remaining comment line that names the Pro workflow or
# the split tooling.
src = re.sub(r'[^\n]*//[^\n]*(?:multi-agent|Pro feature|Community split)[^\n]*\n', '', src)

# 7. Sanity: no Pro adapter names may remain (case-insensitive).
for name in (r'\bqwen\b', r'\bkimi\b', r'\bZ\.ai\b', r'\bDuck\.ai\b', r'\bArena\.ai\b', r'\bHuggingFace\b'):
    if re.search(name, src, flags=re.IGNORECASE):
        sys.stderr.write(
            "payload-detector.js: Pro adapter '%s' still present after strip\n" % name
        )
        sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# services/result-watcher.js — drop the 'Lexical/Kimi' comment hint.
python3 - "$EXT/services/result-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "// Some editors (Lexical/Kimi) need a moment before they accept input, so the\n",
    "// Some editors need a moment before they accept input, so the\n",
)
if re.search(r'\bKimi\b', src):
    sys.stderr.write("result-watcher.js: 'Kimi' still present after strip\n")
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
    r'\n[ \t]*// Check for (?:a )?switch payload.*?'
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

# services/payload-detector.js — nothing to strip.
#
# The detector's special-type list (`RUNCTX_SPECIAL_TYPES`) is populated at
# runtime via `registerSpecialType()`. The Community build strips the caller
# (services/payload-watcher.js — see 08-strip-content-and-plan.sh), so the
# list stays empty on its own. No in-place strip of the detector is needed.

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
    # Root Bar (select repo/workspace) is a Project-tab (Pro) feature.
    "roots",
):
    src = drop_method(src, fn)

# Drop the now-orphan Root Bar banner comment. The 2026-09 refactor
# translated it to English, so match either the Vietnamese or English
# wording (the parenthesis content may be '(select repo/workspace)' or
# '(chọn repo/workspace)').
src = re.sub(
    r'\n\s*// =+ Root Bar \([^)]*\) =+\n',
    '\n',
    src,
)

# The comment wrapper was translated to English too; drop the Pro tool
# names (git) from it in either language.
src = src.replace(
    "// Thin wrapper quanh HttpBridgeTransport.callRpc de goi tool doc\n"
    "// (git, stat, list, tree, search, grep) tu UI.\n",
    "// Thin wrapper quanh HttpBridgeTransport.callRpc de goi tool doc\n"
    "// (stat, list, tree, search, grep) tu UI.\n",
)
src = src.replace(
    "// Thin wrapper around HttpBridgeTransport.callRpc to call read tools\n"
    "// (git, stat, list, tree, search, grep) from the UI.\n",
    "// Thin wrapper around HttpBridgeTransport.callRpc to call read tools\n"
    "// (stat, list, tree, search, grep) from the UI.\n",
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
