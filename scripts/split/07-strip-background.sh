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
