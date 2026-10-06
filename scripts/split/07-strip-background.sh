#!/usr/bin/env bash
# ============================================================
# split/07-strip-background.sh — Strip Pro wiring from background.js + watchers.
# ============================================================
# Step 8 of the split pipeline. Removes Pro-only subsystems from
# background.js (analytics handlers, sub-run handlers, chat-fetch,
# mobile-bridge, DeepSeek chat scrape) + the payload-watcher
# analytics/rejection/diff-preview wiring. The role/switch subsystem lives
# in services/role-manager.js and is stripped in 09-strip-tab-role.sh.
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (background.js + payload-watcher part). No logic change.
# ============================================================

# background.js — drop the Pro-only self.getSpeedScaledMs export + its
# comment block. getSpeedScaledMs is only referenced cross-file by
# services/role-manager.js (Pro-only, removed wholesale), so exposing it on
# `self` is dead code in the Community build and its comment mentions the
# Pro-only module. The plain `async function getSpeedScaledMs` declaration
# stays (it may still be used inside background.js itself).
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

src, n = re.subn(
    r'\n// Expose for other importScripts modules[\s\S]*?'
    r'self\.getSpeedScaledMs = getSpeedScaledMs;\n',
    '\n', src, count=1,
)
if n == 0:
    sys.stderr.write("background.js: self.getSpeedScaledMs export not found\n")
    sys.exit(1)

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
# The Pro comment was translated to English (2026-09 refactor), so match
# either language; anchor the strip on the analytics feature name. The
# English block is 3 lines: 'Wrapper ...' / '{ ok, status, data } ...
# analytics' / 'handlers (ANALYTICS/ORIGIN/EXPORT/RESET) ...'. Match all
# three so no residue (e.g. the ANALYTICS/ORIGIN/EXPORT/RESET line) leaks.
src = re.sub(
    r'\n// Wrapper:[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*?'
    r'//[^\n]*analytics[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*?',
    '\n',
    src,
    count=1,
)
# Fallback for the 2026-09 English wording: drop the 3-line block anchored
# on 'Wrapper:' and ending at the 'avoid duplicated code.' line.
src = re.sub(
    r'\n// Wrapper:[^\n]*\n'
    r'// \{ ok, status, data \}[^\n]*analytics[^\n]*\n'
    r'// handlers \(ANALYTICS/ORIGIN/EXPORT/RESET\)[^\n]*\n',
    '\n',
    src,
    count=1,
)
# Residual line from the 3-line English block above: '// handlers
# (ANALYTICS/ORIGIN/EXPORT/RESET) to avoid duplicated code.'. Drop it
# wherever it survives (language-independent, anchored on ANALYTICS).
src = re.sub(
    r'\n// handlers \(ANALYTICS/ORIGIN/EXPORT/RESET\)[^\n]*\n',
    '\n',
    src,
)
# Legacy Vietnamese wording (kept for safety if the Pro comment reverts).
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
# The Pro comment was translated to English (2026-09 refactor), so anchor
# on the code (`RUNCTX_BRIDGE_ORIGIN` sendMessage) and consume any comment
# lines above it, whatever the language.
src = re.sub(
    r'\n\s*//[^\n]*Analytics attribution[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*try \{\n'
    r'\s*const role = window\.__RUNCTX__\.AdapterRegistry\?\.getCurrentRole\?\.\(\) \|\| "unknown";\n'
    r'\s*chrome\.runtime\.sendMessage\(\{ type: "RUNCTX_BRIDGE_ORIGIN", role \}\);\n'
    r'\s*\} catch \{\}\n',
    '\n',
    src,
)
# Fallback: any leftover RUNCTX_BRIDGE_ORIGIN sendMessage line.
src = re.sub(
    r'\n[^\n]*chrome\.runtime\.sendMessage\(\{ type: "RUNCTX_BRIDGE_ORIGIN"[^\n]*\n',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# background.js — strip the RUNCTX_SWITCH_TAB branch from the onMessage
# listener. RUNCTX_SWITCH_TAB is the role subsystem (Pro) and must not ship
# in Community because its handler `.handleSwitchTab(...)` references
# self.__RUNCTX_ROLE__, which does not exist there.
#
# NOTE: the Chat tab + its DeepSeek chat-scrape subsystem (RUNCTX_CHAT_FETCH,
# DEEPSEEK_HOST_RE, findDeepSeekTab, handleChatFetch) were removed from the
# Pro repo entirely, so there is nothing left to strip here.
python3 - "$EXT/background.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

src = re.sub(
    r'\n\s*if \(message\?\.type === "RUNCTX_SWITCH_TAB"\) \{.*?\n\s*return true;\n\s*\}\n',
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

# 2. Drop the trailing comment that only existed for mobile (both the
# Vietnamese wording and the 2026-09 English wording).
src = re.sub(
    r'\n// Message handler cho mobile-bridge[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
src = re.sub(
    r'\n// Message handler for mobile-bridge[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)

# 3. Neutralize the setAutomation banner comment. The Pro repo now has the
# banner on one line (`+ mobile-bridge`) and the trailing line on a second
# line (`... và mobile` / `(message RUNCTX_TOGGLE_AUTOMATION) đều gọi...`),
# so we use a regex that matches either variant instead of exact replaces.
src = src.replace(
    '// AUTOMATION TOGGLE — dùng chung cho hotkey + mobile-bridge',
    '// AUTOMATION TOGGLE — dùng chung cho hotkey + các action handler',
)
src = src.replace(
    '// AUTOMATION TOGGLE — shared by hotkey + mobile-bridge',
    '// AUTOMATION TOGGLE — shared by hotkey + action handlers',
)
src = re.sub(
    r'\n// \(message RUNCTX_TOGGLE_AUTOMATION\)[^\n]*',
    '',
    src,
)
src = src.replace(
    '// RUNCTX_SET_STATE tới mọi tab. Cả hotkey (chrome.commands) và mobile',
    '// RUNCTX_SET_STATE tới mọi tab. Cả hotkey (chrome.commands) và các action handler',
)
src = src.replace(
    'RUNCTX_SET_STATE to every tab. Both the hotkey (chrome.commands) and mobile',
    'RUNCTX_SET_STATE to every tab. Both the hotkey (chrome.commands) and the action handlers',
)
src = re.sub(
    r'\n// \(message RUNCTX_TOGGLE_AUTOMATION\)[^\n]*',
    '',
    src,
)
src = re.sub(r'\n[^\n]*\bmobile\b[^\n]*\n', '\n', src, flags=re.IGNORECASE)

# 4. Drop the pinned-tab comment that referenced mobile bridge.
src = re.sub(
    r'\n\s*// Nếu tab vừa đóng là tab đang được extension ghim \(pinnedTabId dùng cho\n\s*// mobile bridge\)[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY

# content.js — strip the DeepSeek chat-scrape subsystem (DOM scrape +
# older-history scroll + IndexedDB reader). In the Pro repo these are reused
# by the mobile remote, but the Community build does not ship the mobile
# remote, so the whole subsystem is dropped there. This block runs BEFORE the
# mobile comment cleanup below so the removed lines don't leave dangling
# comments.
#
# NOTE (2026-09 refactor): the earlier rule that stripped only the mobile
# comment left the whole scrape subsystem in place because the exact-string
# matches no longer hit after the Pro refactor. We now slice by section
# banners and fail loud if a banner is missing.
python3 - "$EXT/content.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 1. (removed) The RUNCTX_SCRAPE_CHAT onMessage branch no longer exists in
#    the Pro repo — the Chat tab was deleted, so content.js has no such
#    handler to strip. The scraper functions themselves (scrapeDeepSeekChat,
#    sanitizeChatHtml, CHAT_SCRAPE_*) are still kept in Pro because the
#    mobile remote reuses them; the section slice below removes them from
#    the Community build (which does not ship the mobile remote).

# 2. Remove the DEEPSEEK CHAT SCRAPER banner + the entire section up to the
#    LOAD HISTORY banner (which starts the next Pro-only subsystem).
start_m = re.search(r'\n// =+\n// DEEPSEEK CHAT SCRAPER[^\n]*\n// =+\n', src)
if not start_m:
    sys.stderr.write(
        "content.js: DEEPSEEK CHAT SCRAPER banner not found — update the strip rule\n"
    )
    sys.exit(1)
start = start_m.start()
end_m = re.search(r'\n// =+\n// LOAD HISTORY[^\n]*\n// =+\n', src[start:])
if not end_m:
    sys.stderr.write(
        "content.js: LOAD HISTORY banner not found after DEEPSEEK CHAT SCRAPER\n"
    )
    sys.exit(1)
end = start + end_m.start()
# Keep the LOAD HISTORY banner itself; splice between the two banners.
src = src[:start] + '\n' + src[end:]

# 3. Remove the entire LOAD HISTORY / READ FULL HISTORY section, ending at the
#    next top-level section banner (or EOF if none). The end marker is any
#    banner whose title starts with an uppercase letter — the title can
#    contain em-dashes + lowercase words (e.g. `LOAD HISTORY — cuộn ngầm`),
#    so we only require the FIRST character after `// ` to be uppercase.
start_m = re.search(r'\n// =+\n// LOAD HISTORY[^\n]*\n// =+\n', src)
if start_m:
    start = start_m.start()
    next_m = re.search(r'\n// =+\n// [A-Z]', src[start + 10:])
    if next_m:
        end = start + 10 + next_m.start()
        src = src[:start] + '\n' + src[end:]
    else:
        src = src[:start].rstrip() + '\n'

# 3b. Remove the READ FULL HISTORY FROM INDEXEDDB block. It contains the
#     IDB reader (readFullHistoryFromIDB) + helpers (escapeHtml,
#     renderMarkdownSimple, extractMessageText) that only serve the Pro Chat
#     tab. End marker = the next top-level statement that is not part of this
#     block: `let payloadTickRunning = false;`.
#     NOTE: getCurrentSessionId() is intentionally NOT in this block — it is a
#     shared feature and lives above the mobile/IDB section in Pro content.js
#     so it survives this slice (it tags history rows with the conversation id).
start_m = re.search(r'\n// =+\n// READ FULL HISTORY FROM INDEXEDDB', src)
if start_m:
    start = start_m.start()
    end_m = re.search(r'\nlet payloadTickRunning = false;', src[start:])
    if end_m:
        end = start + end_m.start()
        src = src[:start] + '\n' + src[end:]
    else:
        sys.stderr.write(
            "content.js: 'let payloadTickRunning' end marker not found after "
            "READ FULL HISTORY FROM INDEXEDDB — cannot slice the block\n"
        )
        sys.exit(1)

# 4. Drop any leftover CHAT_SCRAPE_* / CHAT_SANITIZE_* const declarations
#    (DeepSeek-specific).
src = re.sub(r'\nconst CHAT_SCRAPE_[A-Z_]+[^\n]*\n', '\n', src)
src = re.sub(r'\nconst CHAT_SANITIZE_[A-Z_]+[^\n]*(?:\n[ \t][^\n]*)*', '\n', src)

# 4b. Remove stray comments that reference the scraped-chat helper outside
#     the scraped section. Two wordings have shipped:
#       - legacy: '// expose scrapeDeepSeekChat ...'
#       - 2026-09 refactor: the English SECURITY NOTE block that names
#         'scrapeDeepSeekChat export MUST be re-reviewed'.
#     Drop the legacy one-liner and the whole English SECURITY NOTE block
#     (from the '// SECURITY NOTE:' line up to the closing '// the page).'
#     line, inclusive), then any remaining line that still names the helper.
src = re.sub(
    r'\n// expose scrapeDeepSeekChat[^\n]*',
    '',
    src,
)
src = re.sub(
    r'\n// SECURITY NOTE:[\s\S]*?\n// the page\)\.\n',
    '\n',
    src,
)
src = re.sub(r'\n[^\n]*scrapeDeepSeekChat[^\n]*(?=\n)', '', src)
# Also drop the CHAT SANITIZE allow-list block that survives the slice above
# (it is only used by sanitizeChatHtml, which is removed).
src = re.sub(
    r'\nconst CHAT_SANITIZE_ALLOWED_TAGS[\s\S]*?\n\};\n',
    '\n',
    src,
)
src = re.sub(
    r'\nconst CHAT_SANITIZE_ALLOWED_ATTRS[\s\S]*?\n\};\n',
    '\n',
    src,
)

# 5. Sanity: every Pro identifier must be gone.
for ident in (
    "scrapeDeepSeekChat",
    "scrollAndScrapeOlder",
    "findScrollContainer",
    "RUNCTX_SCRAPE_CHAT",
    "DEEPSEEK_HOST_RE",
    "msgKey",
    "sanitizeChatHtml",
    "CHAT_SANITIZE_ALLOWED_TAGS",
    "CHAT_SANITIZE_ALLOWED_ATTRS",
):
    if ident in src:
        sys.stderr.write(
            "content.js: Pro identifier '%s' still present after strip\n" % ident
        )
        sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# content.js — neutralize every remaining 'mobile' / 'mobile-bridge' comment.
# The Pro refactor reworded these comments, so the old exact-string rules no
# longer matched and the words leaked into the Community build.
python3 - "$EXT/content.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    '// Expose cho mobile-bridge.js (content script cùng context) tái sử dụng.\n',
    '// Expose trên namespace __RUNCTX__ để các module cùng context tái sử dụng.\n',
)
src = src.replace(
    '// Gắn scraper lên namespace để mobile-bridge.js gọi trực tiếp (cùng tab).\n',
    '',
)
# 2026-09 refactor: the same comments were translated to English and
# reworded. Neutralize both the 'Exposed for mobile-bridge.js ... to reuse.'
# header and the 'Attach the scraper to the namespace so mobile-bridge.js ...'
# trailer, then drop any other line that still names mobile / mobile-bridge.
src = src.replace(
    '// Exposed for mobile-bridge.js (same content script context) to reuse.\n',
    '// Exposed on the __RUNCTX__ namespace for other same-context modules.\n',
)
src = re.sub(
    r'\n// Attach the scraper to the namespace so mobile-bridge\.js[^\n]*\n',
    '\n',
    src,
)
src = re.sub(r'[^\n]*\bcho mobile\b[^\n]*\n', '', src)
src = re.sub(r'[^\n]*\bmobile app\.js\b[^\n]*\n', '', src)
src = re.sub(r'[^\n]*\bmobile-bridge(?:\.js)?\b[^\n]*\n', '', src)
src = re.sub(r'[^\n]*\bmobile\b[^\n]*\n', '', src, flags=re.IGNORECASE)
# Catch any other stray 'mobile' / 'Mobile' word (comment or string).
if re.search(r'\bmobile\b', src, flags=re.IGNORECASE):
    sys.stderr.write(
        "content.js: still references 'mobile' after strip — update the strip rule\n"
    )
    sys.exit(1)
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
