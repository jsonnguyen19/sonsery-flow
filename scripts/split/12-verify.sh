#!/usr/bin/env bash
# ============================================================
# split/12-verify.sh — Verify: no Pro references left in the build.
# ============================================================
# Step 13 of the split pipeline. Fails loudly if a future Pro change
# introduced an identifier we forgot to strip. This turns silent
# regressions into an explicit build error.
#
# Verbatim move from the original monolithic split-community.sh section
# 5c. No logic change.
# ============================================================

# ---------- 5c. Verify: no Pro references left in the extension -------
# Fail loudly if a future Pro change introduced an identifier we forgot to
# strip. This turns silent regressions into an explicit build error.
EXT_JS="$EXT"
pro_identifiers=(
  'DiffPreviewModal' 'diffPreviewModal' 'setupLicenseUI' 'renderLicenseStatus'
  'licenseStatus' 'LemonSqueezy' 'MentionController' 'MentionRpcBridge'
  'DEV_CONTENT' 'REVIEWER_CONTENT' 'TODO_TASK_CONTENT' 'PAYLOAD_SKILL_CONTENT'
  'E2E_CRUD_SKILL_CONTENT' 'E2E_SWITCH_AGENTS_CONTENT'
  # switch multi-agent (Pro) — nothing in Community may reference these.
  'RUNCTX_SWITCH_TAB' 'handleSwitchTab' 'handleSwitchPayload'
  'RUNCTX_REFRESH_SWITCH' 'setupRoleButtons' 'setupSwitchRoleButton'
  'setupRefreshSwitchButton' 'RUNCTX_SPECIAL_TYPES'
  # role UI (Pro) — the whole section is stripped from popup.html.
  'setDevBtn' 'setReviewerBtn' 'switchRoleBtn' 'refreshSwitchBtn'
  # git RPC wrappers are Pro-only (project.js) — no Community file may
  # reference them.
  'gitStatus' 'gitDiff' 'gitStage' 'gitUnstage' 'gitDiscard'
  'gitStageAll' 'gitUnstageAll' 'gitDiscardAll' 'gitLog' 'gitBranch'
  'gitStashList' 'gitStashShow' 'gitShow' 'setGitRoot'
  # diff utils is Pro-only (Project tab diff preview).
  'DiffUtils'
  # role storage keys — only written by the (now stripped) role subsystem.
  'tabUrls'
  # catch any stray role-related identifier we may have missed.
  'RUNCTX_ROLE_CHANGED'
  # Stats analytics sub-tabs are Pro-only (By Tool / By AI / Timeline +
  # Export/Reset). Community Stats = Overview from tokens.js only.
  'RUNCTX_BRIDGE_ANALYTICS' 'RUNCTX_BRIDGE_ORIGIN'
  'refreshAnalytics' 'initStatsAnalytics'
  'statsByToolList' 'statsByAiList' 'statsTimelineChart'
  'statsExportCsv' 'statsExportJson' 'statsResetAnalytics'
  # git write + roots are Project-tab (Pro) features and must not be
  # reachable over the Community bridge RPC.
  'git_write' 'handle_git_write' 'handle_roots' 'handle_git_root'
  # sub-run panel (Tab Terminal, Pro) — the /subruns + /subruns/kill
  # endpoints and their message handlers must not ship. NOTE: runctx/subruns.py
  # itself stays (watcher orphan cleanup).
  'RUNCTX_BRIDGE_SUBRUNS' '_handle_subruns_kill'
)
violations=""
for id in "${pro_identifiers[@]}"; do
  hits=$(grep -rl "$id" "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - $id -> $hits"$"\n"
  fi
done

# Explicit check: the Community build must NOT contain a legacy 'free' string
# in runtime files. The only allowed exception is popup/plan-init.js, which
# deliberately keeps the 'free' literal to migrate older installs. Test files
# under services/__tests__/ are also allowed to reference 'free' to lock the
# legacy-value behavior.
free_hits=$(grep -rl '"free"\|\x27free\x27' "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null \
  | grep -v '/services/__tests__/' \
  | grep -v '/popup/plan-init\.js$' \
  || true)
if [[ -n "$free_hits" ]]; then
  violations+="  - legacy 'free' string still present -> $free_hits"$"\n"
fi
# Also fail if any Pro-only file slipped through.
pro_files=(
  "$EXT_JS/popup/project.js" "$EXT_JS/popup/terminal.js" "$EXT_JS/popup/chat.js"
  "$EXT_JS/popup/skills.js" "$EXT_JS/popup/skill-editor.js" "$EXT_JS/popup/skill-store.js"
  "$EXT_JS/popup/skills-io.js" "$EXT_JS/popup/prompts.js.bak"
  "$EXT_JS/popup/roles.js" "$EXT_JS/popup/roles.css"
  "$EXT_JS/services/license.js" "$EXT_JS/services/license-check.js"
  "$EXT_JS/services/diff-preview-modal.js"
  "$EXT_JS/utils/diff.js"
  # Stats analytics (Pro sub-tabs + export/reset) must not ship.
  "$EXT_JS/popup/stats.js" "$EXT_JS/popup/stats-analytics.css"
  # Pro-only brand assets (header logo + toolbar icon with the amber star).
  "$EXT_JS/assets/logo-pro.svg"
  "$EXT_JS/icons/48-pro.png"
)
for f in "${pro_files[@]}"; do
  if [[ -f "$f" ]]; then
    violations+="  - file present: $f"$"\n"
  fi
done
if [[ -d "$EXT_JS/mention" ]]; then
  violations+="  - dir present: $EXT_JS/mention"$"\n"
fi

# Brand asset sanity: Community must ship the plain logo + brand-init.js
# + the original toolbar icon, and must NOT reference the Pro logo asset
# anywhere in the shipped tree.
for f in "$EXT_JS/assets/logo.svg" "$EXT_JS/popup/brand-init.js" "$EXT_JS/icons/48.png"; do
  if [[ ! -f "$f" ]]; then
    violations+="  - missing Community brand file: $f"$"\n"
  fi
done
logo_pro_refs=$(grep -rl 'logo-pro\.svg' "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
if [[ -n "$logo_pro_refs" ]]; then
  violations+="  - logo-pro.svg still referenced -> $logo_pro_refs"$"\n"
fi

# Pro-only dev tooling must not ship in the Community repo.
if [[ -f "$DEST/scripts/setup-ssh-passphrase.py" ]]; then
  violations+="  - Pro dev tool shipped: scripts/setup-ssh-passphrase.py"$"\n"
fi
if [[ -f "$DEST/scripts/make-pro-icon.py" ]]; then
  violations+="  - Pro dev tool shipped: scripts/make-pro-icon.py"$"\n"
fi

# Community build must not ship the Pro repo's own split/sync tooling.
# Those files contain the full strip rules + Pro inventory; they are
# build-time-only and must never land in the public repo.
for f in "$DEST/scripts/split-community.sh" "$DEST/scripts/sync-community.sh"; do
  if [[ -f "$f" ]]; then
    violations+="  - build tool shipped in Community: $f"$"\n"
  fi
done
if [[ -d "$DEST/scripts/split" ]]; then
  violations+="  - build tooling dir shipped in Community: scripts/split/"$"\n"
fi
# The Pro-only pnpm scripts must be gone from the Community package.json.
if [[ -f "$DEST/package.json" ]]; then
  for key in 'split:community' 'sync:community' 'ssh:setup' 'ssh:show' 'ssh:clear'; do
    if grep -q "\"$key\"" "$DEST/package.json"; then
      violations+="  - package.json still declares pnpm script: $key"$"\n"
    fi
  done
fi

# sync-prompts.py — Community build must NOT still list Pro prompt names
# in PROMPT_NAMES / CONST_NAMES. The split pass above trims those two
# constants; this check catches a regression where a future Pro prompt is
# added and the trim rule misses it.
if [[ -f "$DEST/sync-prompts.py" ]]; then
  for pro_prompt in todo-task payload-skill dev-skill reviewer-skill e2e-crud-skill e2e-switch-agents; do
    if grep -q "\"$pro_prompt\"" "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro prompt: $pro_prompt"$"\n"
    fi
  done
  # dev / reviewer are also Pro prompt names, but they are substrings of
  # other identifiers (dev-skill, reviewer-skill) already checked above.
  # Match them as quoted, comma-terminated list/dict entries only.
  for pro_prompt in dev reviewer; do
    if grep -qE "\"$pro_prompt\"[[:space:]]*," "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro prompt: $pro_prompt"$"\n"
    fi
  done
  # Pro-only JS const names must not appear anywhere in the file either.
  for pro_const in DEV_CONTENT REVIEWER_CONTENT TODO_TASK_CONTENT PAYLOAD_SKILL_CONTENT DEV_SKILL_CONTENT REVIEWER_SKILL_CONTENT E2E_CRUD_SKILL_CONTENT E2E_SWITCH_AGENTS_CONTENT; do
    if grep -q "$pro_const" "$DEST/sync-prompts.py"; then
      violations+="  - sync-prompts.py still references Pro const: $pro_const"$"\n"
    fi
  done
fi

# eslint.config.mjs — must not declare Pro prompt globals in the
# runctxGlobals map. Catches a regression if the Pro repo adds a new
# prompt const that the strip rule above does not know about.
if [[ -f "$DEST/eslint.config.mjs" ]]; then
  for pro_const in DEV_CONTENT REVIEWER_CONTENT TODO_TASK_CONTENT PAYLOAD_SKILL_CONTENT DEV_SKILL_CONTENT REVIEWER_SKILL_CONTENT E2E_CRUD_SKILL_CONTENT E2E_SWITCH_AGENTS_CONTENT; do
    if grep -q "^[[:space:]]*$pro_const[[:space:]]*:" "$DEST/eslint.config.mjs"; then
      violations+="  - eslint.config.mjs still declares Pro prompt global: $pro_const"$"\n"
    fi
  done
fi

# Backend Python — same guard. The Community build must not contain the
# analytics module, and the shared backend files must not reference the
# stripped Pro handlers/imports.
BACKEND="$DEST/runctx"
if [[ -f "$BACKEND/analytics.py" ]]; then
  violations+="  - backend file present: runctx/analytics.py"$"\n"
fi
for ident in 'import analytics' 'from . import analytics' '_analytics' \
             'def handle_git_write' 'def handle_roots' 'def handle_git_root' \
             'def handle_git(' 'def handle_stat' 'def handle_list' \
             'def handle_search' 'def handle_read_file' 'def handle_git(' \
             'def _run(' 'def _walk_tree' 'def _search_by_name' \
             'def _search_by_content' 'def _is_git_repo'; do
  hits=$(grep -rl "$ident" "$BACKEND" --include='*.py' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - backend identifier '$ident' -> $hits"$"\n"
  fi
done
# The Pro RPC tools must be gone from constants.py (the RPC whitelist).
# NOTE: only check constants.py — strings like "search" also appear as the
# `replace` tool's {path, search, replace} key in handlers.py/payload.py and
# must NOT be matched.
for tool in '"git_write"' '"roots"' '"git_root"' \
            '"git"' '"stat"' '"list"' '"tree"' '"search"' '"grep"'; do
  hits=$(grep -ln "$tool" "$BACKEND/constants.py" 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - backend RPC tool $tool -> $hits"$"\n"
  fi
done
# Sanity: RPC_TOOLS in the Community build must be exactly the 6-tool set.
rpc_check=$(cd "$DEST" && python3 -c "import sys; sys.path.insert(0,'.'); from runctx.constants import RPC_TOOLS; print('|'.join(sorted(RPC_TOOLS)))" 2>/dev/null || echo "IMPORT_FAIL")
expected_rpc="clear_history|get_global_access|get_history|get_history_detail|set_global_access|set_history_cap"
if [[ "$rpc_check" != "$expected_rpc" ]]; then
  violations+="  - RPC_TOOLS mismatch: got '$rpc_check' expected '$expected_rpc'"$"\n"
fi
# Sanity: dispatcher registry must not expose Pro tools.
disp_check=$(cd "$DEST" && python3 -c "import sys; sys.path.insert(0,'.'); from runctx import dispatcher; print('|'.join(sorted(dispatcher._TOOL_HANDLERS)))" 2>/dev/null || echo "IMPORT_FAIL")
for pt in git git_write stat list tree search grep roots git_root; do
  if [[ "|$disp_check|" == *"|$pt|"* ]]; then
    violations+="  - dispatcher still exposes Pro tool: $pt"$"\n"
  fi
done

# Tab count guard: the Community popup must expose exactly the 4 Community
# tabs. If a future Pro build adds a new tab that the strip rules do not know
# about, this check fails instead of silently shipping a Pro tab.
tab_count=$(grep -oE 'data-tab="[a-z]+"' "$EXT_JS/popup.html" | sort -u | wc -l | tr -d ' ')
if [[ "$tab_count" != "4" ]]; then
  violations+="  - popup.html distinct data-tab count = $tab_count (expected 4)"$"\n"
fi
if [[ -n "$violations" ]]; then
  echo "error: Pro references remain in the Community build:" >&2
  printf '%s' "$violations" >&2
  exit 1
fi
# Report against the FINAL destination path so the log line is meaningful
# (the staging path is a temp dir and would leak into build logs).
echo "ok: no Pro references in $FINAL_DEST/runctx-extension"
