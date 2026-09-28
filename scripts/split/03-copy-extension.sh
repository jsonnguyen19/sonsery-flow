#!/usr/bin/env bash
# ============================================================
# split/03-copy-extension.sh — Copy repo meta + extension tree, prune Pro files.
# ============================================================
# Step 4 of the split pipeline. Copies the repo-meta files (package.json,
# eslint config, README, prompts), strips the split/sync pnpm scripts +
# Pro prompt globals, then copies the whole extension tree and deletes
# every Pro-only file.
#
# Verbatim move from the original monolithic split-community.sh sections
# "Repo meta" + "3. Extension tree". No logic change.
# ============================================================

# ---------- 2c. Repo meta (license, readme, workspace, tooling) ----------
for f in package.json pnpm-workspace.yaml pnpm-lock.yaml vitest.config.js \
         eslint.config.mjs .prettierrc .prettierignore .gitignore .gitattributes; do
  [[ -f "$SRC/$f" ]] && cp "$SRC/$f" "$DEST/$f"
done

# package.json — drop the Pro-only pnpm scripts:
#   - split:community / sync:community : Pro build tooling (the scripts
#     themselves were removed above).
#   - ssh:setup / ssh:show / ssh:clear  : Pro-only SSH passphrase helper
#     (scripts/setup-ssh-passphrase.py is removed below).
# Leaving the pnpm entries would point at missing files. This runs here
# (not earlier) because package.json is only on disk after the repo-meta
# copy above.
python3 - "$DEST/package.json" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path, encoding="utf-8"))
for key in (
    "split:community",
    "sync:community",
    "ssh:setup",
    "ssh:show",
    "ssh:clear",
):
    data.get("scripts", {}).pop(key, None)
json.dump(data, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(path, "a", encoding="utf-8").write("\n")
PY

# eslint.config.mjs — the runctxGlobals map declares every cross-file global
# prompt constant. In the Community build only AGENTCTX_CONTENT ships, so
# drop the Pro-only entries from the globals map (they would otherwise leak
# the Pro prompt inventory into the public repo's lint config).
#
# NOTE: this MUST run after the repo-meta copy above — the file is not on
# disk yet at the top of the script.
python3 - "$DEST/eslint.config.mjs" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()

pro_prompt_consts = (
    "TODO_TASK_CONTENT",
    "DEV_CONTENT",
    "REVIEWER_CONTENT",
    "PAYLOAD_SKILL_CONTENT",
    "DEV_SKILL_CONTENT",
    "REVIEWER_SKILL_CONTENT",
    "E2E_CRUD_SKILL_CONTENT",
    "E2E_SWITCH_AGENTS_CONTENT",
)

for name in pro_prompt_consts:
    # Match a whole line: optional leading whitespace + NAME + ':' + value + ','
    src, n = re.subn(
        r'^[ \t]*' + re.escape(name) + r'\s*:\s*"readonly"\s*,\s*\n',
        '',
        src,
        count=1,
        flags=re.MULTILINE,
    )
    if n == 0:
        sys.stderr.write(
            f"eslint.config.mjs: Pro prompt const not found to strip: {name}\n"
        )
        sys.exit(1)

open(path, "w", encoding="utf-8").write(src)
PY

# README — copy then rebrand for the community build below (after the
# extension tree is pruned) so the description matches the shipped
# feature set (chatgpt/claude/gemini/deepseek, no Pro tabs).
[[ -f "$SRC/README.md" ]] && cp "$SRC/README.md" "$DEST/README.md"
for d in prompts; do
  [[ -d "$SRC/$d" ]] && cp -R "$SRC/$d" "$DEST/$d"
done

# ---------- 3. Extension tree — copy whole, then prune Pro ---------------
mkdir -p "$DEST/runctx-extension"
cp -R "$SRC/runctx-extension/." "$DEST/runctx-extension/"

EXT="$DEST/runctx-extension"

# 3a. Pro-only extension files (docs §4.3) — delete after copy.
rm -f "$EXT/popup/project.js" "$EXT/popup/project.css" \
      "$EXT/popup/terminal.js" "$EXT/popup/terminal.css" \
      "$EXT/popup/chat.js" "$EXT/popup/chat.css" \
      "$EXT/popup/skills.js" "$EXT/popup/skills.css" \
      "$EXT/popup/skill-editor.js" "$EXT/popup/skill-store.js" "$EXT/popup/skills-io.js" \
      "$EXT/popup/roles.js" "$EXT/popup/roles.css" \
      "$EXT/services/diff-preview-modal.js" \
      "$EXT/services/license-check.js" \
      "$EXT/utils/diff.js"
# Stats sub-tabs (By Tool / By AI / Timeline + Export/Reset analytics) are
# Pro-only. The Community Stats tab is the basic Overview rendered by
# popup/tokens.js (session/input/output counters). Drop the analytics UI
# file + its stylesheet so the open-source build has nothing to strip back
# in later.
rm -f "$EXT/popup/stats.js" "$EXT/popup/stats-analytics.css"
rm -rf "$EXT/mention"
rm -f "$EXT/adapters/qwen.js" \
      "$EXT/adapters/zai.js" "$EXT/adapters/kimi.js" "$EXT/adapters/huggingface.js" \
      "$EXT/adapters/ptero.js" "$EXT/adapters/duck.js" "$EXT/adapters/arena.js" \
      "$EXT/adapters/aistudio.js"
# license.js (content API) is Pro — it talks to the Pro license-check.js in
# background. Community has no license subsystem at all.
rm -f "$EXT/services/license.js"
# Mobile remote (WS bridge + token UI) is Pro-only for now. It is hardcoded
# to DeepSeek, and we don't want to ship that site-specific coupling in the
# open-source build before we generalise it to chatgpt/claude.
rm -f "$EXT/mobile-bridge.js" "$EXT/popup/mobile-token.js" "$EXT/popup/mobile-token.css"
# Pro-only brand marks:
#   - logo-pro.svg      (header logo with the small amber star)
#   - icons/48-pro.png  (toolbar icon: original 48.png + the same star)
# Community keeps the plain logo.svg + the original icons/48.png so the
# two builds look distinct at a glance.
rm -f "$EXT/assets/logo-pro.svg" "$EXT/icons/48-pro.png"
# The Pro icon generator itself is build tooling — never ship it in the
# Community repo.
rm -f "$DEST/scripts/make-pro-icon.py"
# setup-ssh-passphrase.py is a Pro-only dev tool (stores the SSH passphrase
# so the git push/fetch tooling can run non-interactively). The Community
# build never ships it. NOTE: runctx/utils/askpass.py STAYS — that is the
# runtime askpass helper used by the core shell tool.
rm -f "$DEST/scripts/setup-ssh-passphrase.py"
# prompts.js.bak is a stale backup of the Pro-era prompts file; it leaks
# every Pro prompt constant into the Community repo even though prompts.js is
# regenerated. Always drop it.
rm -f "$EXT/popup/prompts.js.bak"
# services/__tests__ holds vitest unit tests. They reference Pro identifiers
# on purpose (they check the plan gate), and some assertions use the legacy
# 'free' string to lock the Community branch behavior. The verify block's
# free_hits grep whitelists this directory — the tests would otherwise trip
# a false-positive. Keeping the tests is deliberate: they ship with the
# Community build so contributors can run `npx vitest run` locally.
# (Plan to move this into a dedicated test/ dir at the repo root is tracked
# in docs/split-5-checklist.md under P2.)

# Pro prompt skill files (keep prompts/agentctx.txt)
if [[ -d "$EXT/prompts" ]]; then
  find "$EXT/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# Repo-level prompts/ also contains Pro prompt files. Keep only agentctx.txt.
if [[ -d "$DEST/prompts" ]]; then
  find "$DEST/prompts" -maxdepth 1 -type f ! -name 'agentctx.txt' -delete
fi

# Regenerate popup/prompts.js from the remaining prompts/*.txt. The source
# file is auto-generated and — after the prune above — only agentctx.txt is
# left, so the output contains only AGENTCTX_CONTENT (no dev/reviewer/skill
# constants). This keeps popup/actions-inject.js (which references
# AGENTCTX_CONTENT) working while dropping all Pro prompt constants.
if [[ -f "$DEST/sync-prompts.py" ]]; then
  ( cd "$DEST" && python3 sync-prompts.py >/dev/null ) || {
    echo "error: sync-prompts.py failed in $DEST" >&2
    exit 1
  }
  # sync-prompts.py writes a prompts.js.bak on every run. That backup still
  # contains every Pro prompt constant — never ship it in the Community repo.
  rm -f "$EXT/popup/prompts.js.bak"
fi

# NOTE: __pycache__ / *.pyc cleanup runs at the END of the script (just
# before the staging swap), not here. The verify block below imports
# `runctx.constants` + `runctx.dispatcher` from the staging tree, which
# regenerates __pycache__ — so a cleanup pass here would be undone.
# See "Prune Python caches (final pass)" in section 5d.
