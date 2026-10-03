#!/usr/bin/env bash
# ============================================================
# split/06-strip-manifest-and-adapters.sh — manifest + adapters + helpers.
# ============================================================
# Step 7 of the split pipeline. Strips Pro hosts/adapters/mention from
# manifest.json, drops @mention support from gemini/deepseek adapters,
# and trims the supported-host list in popup/helpers.js.
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (manifest + adapters + helpers part). No logic change.
# ============================================================

# manifest.json — rebrand + swap toolbar icon + remove Pro hosts/adapters/mention/license/diff-preview.
python3 - "$EXT/manifest.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))

# Rebrand the extension for the community/open-source build and swap the
# toolbar icon to the plain (no-star) mark so Pro vs Community is obvious
# at a glance in the Chrome toolbar.
data["icons"] = {"48": "icons/48.png"}
data.setdefault("action", {})["default_icon"] = "icons/48.png"
data["name"] = "Sonsery Flow Community"
data["description"] = (
    "AI workflow automation (community edition) — bridge AI chat to your "
    "terminal across ChatGPT, Claude, Gemini, DeepSeek. Zero API keys."
)
# Repoint the manifest homepage at the public Community repo (the Pro
# homepage_url inherited from the Pro manifest points at the closed repo).
data["homepage_url"] = "https://github.com/jsonnguyen19/sonsery-flow-community"

# Hosts kept in Pro only. Gemini + DeepSeek are part of the Community set
# (their adapters ship in Community too), so they are NOT in this list.
pro_hosts = {
    "https://chat.qwen.ai/*", "https://chat.z.ai/*",
    "https://www.kimi.ai/*", "https://kimi.ai/*",
    "https://www.kimi.com/*", "https://kimi.com/*",
    "https://huggingface.co/*", "https://ptero.pro/*",
    "https://duck.ai/*", "https://arena.ai/*",
    "https://aistudio.google.com/*",
}
pro_js = {
    "adapters/qwen.js",
    "adapters/zai.js", "adapters/kimi.js", "adapters/huggingface.js",
    "adapters/ptero.js", "adapters/duck.js", "adapters/arena.js",
    "adapters/aistudio.js",
    "services/diff-preview-modal.js",
    "services/license-gate.js",
    "mention/rpc-bridge.js", "mention/id-injector.js", "mention/core.js",
    "mobile-bridge.js",
}

data["host_permissions"] = [h for h in data.get("host_permissions", []) if h not in pro_hosts]

for cs in data.get("content_scripts", []):
    cs["matches"] = [m for m in cs.get("matches", []) if m not in pro_hosts]
    cs["js"] = [j for j in cs.get("js", []) if j not in pro_js]
# (currently a single content_scripts entry — the loop above is future-proof)

for war in data.get("web_accessible_resources", []):
    war["resources"] = [r for r in war.get("resources", []) if not r.startswith("mention/")]
    war["matches"] = [m for m in war.get("matches", []) if m not in pro_hosts]

json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY

# adapters (gemini.js, deepseek.js) — strip @mention support. The
# mention/ folder is removed from the Community build, so adapters must
# not advertise supportsMention nor call window.__RUNCTX__.Mention.*.
python3 - "$EXT/adapters/deepseek.js" "$EXT/adapters/gemini.js" <<'PY'
import re, sys
for path in sys.argv[1:]:
    src = open(path, encoding="utf-8").read()
    # Drop the `supportsMention: true,` line (and any adjacent comment line
    # that mentions @mention / mention support).
    src = re.sub(r'\n\s*//[^\n]*@mention[^\n]*\n', '\n', src)
    src = re.sub(r'\n\s*supportsMention:\s*true,', '', src)
    # Replace the whole `window.__RUNCTX__.Mention?.<fn>?.() || null`
    # expression with a plain `null`, so we do not leave `null || null`
    # behind.
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+\?\.\(\)\s*\|\|\s*null',
        'null',
        src,
    )
    # Fallback for any remaining Mention reference.
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+\?\.\(\)',
        'null',
        src,
    )
    src = re.sub(
        r'window\.__RUNCTX__\.Mention\?\.[A-Za-z_]+',
        'null',
        src,
    )
    open(path, "w", encoding="utf-8").write(src)
PY

# adapters/deepseek.js — strip the Pro-only rate-limit auto-retry block.
# The auto-retry feature (sticky toast + 5s auto-click on the retry button)
# is Pro-only. The whole section is wrapped in @runctx-pro-block markers so
# it can be removed precisely, leaving the Community adapter untouched.
python3 - "$EXT/adapters/deepseek.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n?\s*// @runctx-pro-block:start[\s\S]*?// @runctx-pro-block:end\n?',
    '\n',
    src,
)
# Belt-and-suspenders: drop a lone marker comment line.
src = re.sub(r'\n[ \t]*//[ \t]*@runctx-pro-block-[^\n]*', '', src)
open(path, "w", encoding="utf-8").write(src)
PY

# adapters/chatgpt.js, adapters/claude.js — strip the Pro @mention block.
# The Pro code is wrapped in two marker comments (@runctx-mention-block +
# @runctx-mention-merge) so we can remove it precisely (the deepseek/gemini
# regex above would leave helper functions + CSS behind). The Community
# adapters keep only matches/getBusyReason/getSendButton.
#
# IMPORTANT: any identifier defined inside a marker block must ONLY be
# referenced from inside a marker block. The Community-safe fallback lives in
# the base adapter object OUTSIDE the markers.
#
# Both chatgpt.js and claude.js use the same markers, so we run one generic
# strip pass over both. Add new Pro-only @mention adapters to this list.
python3 - "$EXT/adapters/chatgpt.js" "$EXT/adapters/claude.js" <<'PY'
import re, sys
for path in sys.argv[1:]:
    src = open(path, encoding="utf-8").read()

    # Drop the block between the two 'block' markers (helpers + CSS + caret/insert).
    src = re.sub(
        r'\n?\s*// @runctx-mention-block:start[\s\S]*?// @runctx-mention-block:end\n?',
        '\n',
        src,
    )

    # Drop the Object.assign(...) merge of the mention capabilities.
    src = re.sub(
        r'\n?\s*// @runctx-mention-merge:start[\s\S]*?// @runctx-mention-merge:end\n?',
        '\n',
        src,
    )

    # Belt-and-suspenders:
    #   - drop a lone marker comment line (only `// @runctx-mention-*`).
    #   - drop a stray `supportsMention: true,`.
    # We deliberately do NOT strip every line that contains the word "mention":
    # plain-English comments about the feature are harmless, and stripping them
    # leaves dangling fragments of multi-line comments behind.
    src = re.sub(r'\n[ \t]*//[ \t]*@runctx-mention-[^\n]*', '', src)
    src = re.sub(r'\n\s*supportsMention:\s*true,', '', src)

    open(path, "w", encoding="utf-8").write(src)
PY

# popup/helpers.js — reduce the autoCollapseSidebar supported-host list
# to the two Community hosts. The list is only a fast pre-check before
# injecting the collapse script; leaving Pro hosts in leaks the full Pro
# host inventory into the open-source build.
python3 - "$EXT/popup/helpers.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# Block 1 (autoCollapseSidebar): flat list.
pattern1 = re.compile(
    r'const supported =\s*\n(?:\s*tab\.url\.includes\([^\n]*\) \|\|\s*\n?)*\s*tab\.url\.includes\([^\n]*\);',
    re.MULTILINE,
)
replacement1 = (
    'const supported =\n'
    '      tab.url.includes("chatgpt.com") ||\n'
    '      tab.url.includes("claude.ai") ||\n'
    '      tab.url.includes("gemini.google.com") ||\n'
    '      tab.url.includes("chat.deepseek.com");'
)
src, n1 = pattern1.subn(replacement1, src, count=1)

# Block 2 (runInTab): wrapped in `tab.url && (...)`.
pattern2 = re.compile(
    r'const supported =\s*\n\s*tab\.url &&\s*\n'
    r'\s*\(tab\.url\.includes\("chatgpt\.com"\) \|\|\s*\n'
    r'(?:\s*tab\.url\.includes\([^\n]*\) \|\|\s*\n?)*'
    r'\s*tab\.url\.includes\("aistudio\.google\.com"\)\);',
    re.MULTILINE,
)
replacement2 = (
    'const supported =\n'
    '    tab.url &&\n'
    '    (tab.url.includes("chatgpt.com") ||\n'
    '      tab.url.includes("claude.ai") ||\n'
    '      tab.url.includes("gemini.google.com") ||\n'
    '      tab.url.includes("chat.deepseek.com"));'
)
src, n2 = pattern2.subn(replacement2, src, count=1)

if n1 == 0 or n2 == 0:
    sys.stderr.write(f"helpers.js: pattern miss n1={n1} n2={n2}\n")
    sys.exit(1)

# Neutralize stray comments that name Pro-only adapters (Qwen, etc.). The
# verify pass greps for Pro adapter names case-insensitively, so a comment
# mention is treated as a leak. Keep only the Community adapter names.
src = src.replace(
    "React controlled composers (Qwen, ChatGPT, Claude...).",
    "React controlled composers (ChatGPT, Claude, Gemini, DeepSeek).",
)
src = src.replace(
    "Prefer the current site's adapter (Qwen/Gemini/DeepSeek...).",
    "Prefer the current site's adapter (ChatGPT/Claude/Gemini/DeepSeek).",
)

open(path, "w", encoding="utf-8").write(src)
PY
