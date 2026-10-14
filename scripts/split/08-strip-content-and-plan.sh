#!/usr/bin/env bash
# ============================================================
# split/08-strip-content-and-plan.sh — content.js + shared comments.
# ============================================================
# Step 9 of the split pipeline. Strips the @MENTION block from
# content.js, the dev/reviewer branch from actions-inject.js, and
# neutralizes the Pro-only comments in the shared Community files.
#
# Verbatim move from the original monolithic split-community.sh section
# 4 (content + shared-comment part). No logic change.
# ============================================================

# Shared Community files — strip references to internal docs (docs/split-*.md)
# that are NOT shipped in the Community repo (docs/ folder is Pro-only).
python3 - "$EXT/background.js" "$EXT/adapters/index.js" "$EXT/content-marker.js" <<'PY'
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

# Shared Community files — neutralize comments that name the split tooling or
# call the source repo "the Pro repo / Pro product". Those comments were added
# when the runtime plan gate was removed. Fail loudly if one is not found so a
# future comment edit in the Pro repo cannot silently leak into the build.
python3 - "$EXT" <<'PY'
import os, sys
ext = sys.argv[1]
edits = {
    'adapters/index.js': [(
        '\n'.join([
            '  // This repo is the Pro product, so every registered adapter is always',
            '  // available. The Community build is produced at build time by',
            '  // scripts/split-community.sh (which drops the Pro-only adapter files and',
            '  // the corresponding manifest entries), so no runtime plan gate is needed.',
        ]),
        '\n'.join([
            '  // This repo ships every registered adapter; there is no runtime plan gate.',
        ]),
    )],
}
for rel, pairs in edits.items():
    path = os.path.join(ext, rel)
    src = open(path, encoding='utf-8').read()
    for old, new in pairs:
        if old not in src:
            sys.stderr.write('08: comment block not found in ' + rel + ' - update the strip rule\n')
            sys.exit(1)
        src = src.replace(old, new, 1)
    open(path, 'w', encoding='utf-8').write(src)
PY

# adapters/index.js — the getCurrentRole() accessor was only used by the
# Pro analytics origin attribution (payload-watcher POST /origin). The call
# is stripped above; keep the method (harmless public accessor) but drop
# the analytics-specific comment so the Community build does not leak the
# feature name.
python3 - "$EXT/adapters/index.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# The Pro comment was translated to English (2026-09 refactor), so match
# either language and neutralize the Pro-only analytics feature name.
# Anchor on the `getCurrentRole` accessor + the analytics mention.
src = re.sub(
    r'\n\s*//[^\n]*analytics attribution[^\n]*\n',
    '\n',
    src,
    count=1,
)
# Legacy Vietnamese wording (kept for safety if the Pro comment reverts).
src = src.replace(
    '  // Dung cho analytics attribution: payload copy tu tab AI nao.\n',
    '  // Tra role hien tai cua adapter dang active (neu co).\n',
)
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

# popup.js — drop the license init block (Pro-only; license.js is not
# shipped, so the guard would never fire but the comment would still leak
# the feature name).
python3 - "$EXT/popup.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = re.sub(
    r'\n// Setup license UI \(activate/deactivate \+ status\)\n'
    r'if \(window\.__RUNCTX_POPUP__\?\.initLicenseUI\) \{\n'
    r'\s*window\.__RUNCTX_POPUP__\.initLicenseUI\(\);\n'
    r'\}\n',
    '\n',
    src,
)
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
        '      contextText = `You are an AI assistant. Help write code in a local project via the runctx workflow.\n\n'
        'WHEN INTERACTING WITH THE PROJECT:\n'
        '- Use runctx payload (batch/edit/write)\n'
        '- Do not guess file contents, imports, paths\n'
        '- Always investigate before implementing\n'
        '- After the code block write "runctx"\n\n'
        'When the task is complete:\n'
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
# The 2026-09 refactor translated this comment to English, so match
# either wording, plus the two-line English variant (the 'kept in sync'
# note + the 'cannot import directly' continuation).
src = re.sub(
    r'\n*// Mirror cua mention/id-injector\.js[^\n]*\n',
    '\n',
    src,
)
src = re.sub(
    r'\n*// Mirror of mention/id-injector\.js[^\n]*\n(?:\s*//[^\n]*\n)*',
    '\n',
    src,
)
src = re.sub(r'\n[^\n]*mention/id-injector[^\n]*\n', '\n', src)
open(path, "w", encoding="utf-8").write(src)
PY

# services/payload-watcher.js — drop the registerSpecialType("switch")
# line. The "switch" payload type belongs to the multi-agent workflow
# (Pro-only). Removing this registration leaves the detector's special-type
# list empty, which is the desired Community behaviour.
python3 - "$EXT/services/payload-watcher.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Drop the comment block + the registerSpecialType call.
src, n = re.subn(
    r'\n// Register the "switch" payload type[\s\S]*?registerSpecialType\?\.\("switch"\);\n',
    '\n',
    src,
    count=1,
)
if n == 0:
    sys.stderr.write(
        "payload-watcher.js: registerSpecialType('switch') line not found\n"
    )
    sys.exit(1)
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

# content.js — drop the license gate wiring (Pro-only). Rules, applied in
# order:
#   0. strip any `@runctx-pro-block:start ... :end` marker blocks (generic
#      escape hatch used by the reactive activity gate + others),
#   1. strip the LicenseGate.init() bootstrap right after the payload/result
#      tick flags,
#   2. strip the RUNCTX_REFRESH_SWITCH gate (switch-retry path),
#   3. strip the payload-tick gate inside startPayloadInterval,
#   4. strip the result-tick gate inside startResultInterval.
# Fail loudly if any anchor is missing so a future edit can't silently
# leak license code into the Community build.
python3 - "$EXT/content.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

# 0. Strip any `@runctx-pro-block:start ... :end` marker blocks. This is the
#    generic escape hatch used elsewhere (06-strip-manifest-and-adapters.sh);
#    keep it here so content.js can also use markers without a dedicated rule.
pro_block_re = re.compile(r'\n?\s*// @runctx-pro-block:start[\s\S]*?// @runctx-pro-block:end\n?')
src = pro_block_re.sub('\n', src)

# 1. Init block (comment + try/catch guard).
init_re = re.compile(
    r'\n// Init license gate \(reads storage \+ subscribes to changes\)\.\n'
    r'// Gate blocks the tick when status is invalid / unlicensed\.\n'
    r'try \{\n'
    r'\s*window\.__RUNCTX__\?\.LicenseGate\?\.init\?\.\(\);\n'
    r'\} catch \{\n'
    r'\s*/\* noop \*/\n'
    r'\}\n'
)
if not init_re.search(src):
    sys.stderr.write('08: license init block not found in content.js\n')
    sys.exit(1)
src = init_re.sub('\n', src, count=1)

# 2. Payload-tick gate — the larger block (with the sticky toast + setTimeout).
#    It is immediately followed by the `const pinned = await isPinnedToThisTab();`
#    line, so anchor on that to keep the match tight.
# Strip order matters: the switch gate (top of file) is stripped first,
# then the payload tick gate, then the result tick gate. The payload gate
# uses a non-greedy match, so leaving the switch block in place would let
# it greedily span into the wrong block.

# 2. RUNCTX_REFRESH_SWITCH gate — the switch-retry path calls
#    handleSwitchPayload() directly, bypassing the two interval ticks, so it
#    has its own gate block. Anchored on the RUNCTX_REFRESH_SWITCH branch.
gate_switch_re = re.compile(
    r'\n\s*// License gate: this path calls handleSwitchPayload\(\) directly[^\n]*\n'
    r'(?:\s*//[^\n]*\n)*'
    r'\s*const gate = window\.__RUNCTX__\?\.LicenseGate;\n'
    r'\s*if \(gate\?\.isBlocked\?\.\(\)\) \{\n'
    r'\s*sendResponse\(\{ ok: false, error: gate\.reason\?\.\(\) \|\| "License required" \}\);\n'
    r'\s*return true;\n'
    r'\s*\}\n'
)
if not gate_switch_re.search(src):
    sys.stderr.write('08: switch-retry license gate not found in content.js\n')
    sys.exit(1)
src = gate_switch_re.sub('\n', src, count=1)

# 3. Payload-tick gate — the larger block (with the sticky toast + setTimeout).
#    It is immediately followed by the `const pinned = await isPinnedToThisTab();`
#    line, so anchor on that to keep the match tight.
gate_payload_re = re.compile(
    r'\n\s*const gate = window\.__RUNCTX__\?\.LicenseGate;\n'
    r'\s*if \(gate\?\.isBlocked\?\.\(\)\) \{\n'
    r'[\s\S]*?\n\s*return;\n'
    r'\s*\}\n'
    r'(?=\s*const pinned = await isPinnedToThisTab\(\);\n\s*if \(pinned\) \{\n'
    r'\s*await __RUNCTX__\.PayloadWatcher\.copyPayloadIfNeeded)'
)
if not gate_payload_re.search(src):
    sys.stderr.write('08: payload license gate not found in content.js\n')
    sys.exit(1)
src = gate_payload_re.sub('\n', src, count=1)

# 4. Result-tick gate — the minimal block (plain if + return).
gate_result_re = re.compile(
    r'\n\s*const gate = window\.__RUNCTX__\?\.LicenseGate;\n'
    r'\s*if \(gate\?\.isBlocked\?\.\(\)\) \{\n'
    r'\s*return;\n'
    r'\s*\}\n'
)
if not gate_result_re.search(src):
    sys.stderr.write('08: result license gate not found in content.js\n')
    sys.exit(1)
src = gate_result_re.sub('\n', src, count=1)

open(path, "w", encoding="utf-8").write(src)
PY
