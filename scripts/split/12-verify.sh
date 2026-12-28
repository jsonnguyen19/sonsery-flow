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
  'DiffPreviewModal' 'diffPreviewModal'
  'MentionController' 'MentionRpcBridge'
  # @mention is stripped from every adapter by the generic glob pass in
  # 06-strip-manifest-and-adapters.sh. `supportsMention` is the Pro marker
  # flag; catching it here turns "a new adapter added @mention but forgot the
  # marker comments" into a build error. We do NOT flag generic names like
  # getCaretRect / insertText — those are legitimately used by other Community
  # modules (transports/dom.js, popup/helpers.js, adapters/index.js).
  'supportsMention' 'MentionAdapterTemplate'
  'DEV_CONTENT' 'REVIEWER_CONTENT' 'TODO_TASK_CONTENT' 'PAYLOAD_SKILL_CONTENT'
  'E2E_CRUD_SKILL_CONTENT' 'E2E_SWITCH_AGENTS_CONTENT'
  'PROJECT_CHECK_SKILL_CONTENT' 'TEST_WRITING_SKILL_CONTENT'
  'REFACTOR_SKILL_CONTENT' 'DEBUGGING_SKILL_CONTENT'
  # switch multi-agent (Pro) — nothing in Community may reference these.
  'RUNCTX_SWITCH_TAB' 'handleSwitchTab' 'handleSwitchPayload'
  'RUNCTX_REFRESH_SWITCH' 'setupRoleButtons' 'setupSwitchRoleButton'
  'setupRefreshSwitchButton'
  # role subsystem now lives in services/role-manager.js (Pro-only file).
  'normalizeRoleEntry' 'handleTabUrlChange' '__RUNCTX_ROLE__'
  # DeepSeek rate-limit auto-retry is Pro-only (@runctx-pro-block in
  # adapters/deepseek.js). Nothing in Community may reference these.
  'setupDeepSeekAutoRetry' 'getRetryButton' 'RETRY_TOAST_ID' 'runctx-ds-autoretry'
  # NOTE: registerSpecialType is deliberately NOT listed here. The method
  # itself lives in the shared services/payload-detector.js (Community ships
  # it), but the only caller — the "switch" registration in
  # services/payload-watcher.js — is stripped by 08-strip-content-and-plan.sh.
  # Without a caller the detector's special-type list stays empty, which is
  # the desired Community behaviour. Flagging the method name here would be
  # a false positive.
  # role UI (Pro) — the whole section is stripped from popup.html.
  'setDevBtn' 'setReviewerBtn' 'switchRoleBtn' 'refreshSwitchBtn'
  # git RPC wrappers are Pro-only (project.js) — no Community file may
  # reference them.
  'gitStatus' 'gitDiff' 'gitStage' 'gitUnstage' 'gitDiscard'
  'gitStageAll' 'gitUnstageAll' 'gitDiscardAll' 'gitLog' 'gitBranch'
  'gitStashList' 'gitStashShow' 'gitShow' 'setGitRoot'
  # ROOT_BASE / _resolve_base back the Root Bar + git_root tool (both Pro).
  # Community ships only ROOT_PROJECT + ROOT_PACKAGE.
  'ROOT_BASE' '_resolve_base'
  # diff utils is Pro-only (Project tab diff preview).
  'DiffUtils'
  # role storage keys — only written by the (now stripped) role subsystem.
  'tabUrls'
  # catch any stray role-related identifier we may have missed.
  'RUNCTX_ROLE_CHANGED'
  # Stats analytics sub-tabs are Pro-only (Windows / By Tool / By AI /
  # Timeline + Export/Reset). Community Stats = Overview from tokens.js only.
  'RUNCTX_BRIDGE_ANALYTICS' 'RUNCTX_BRIDGE_ORIGIN'
  'refreshAnalytics' 'initStatsAnalytics'
  'statsByToolList' 'statsByAiList' 'statsTimelineChart'
  'statsExportCsv' 'statsExportJson' 'statsResetAnalytics'
  # Pro-only id on the analytics actions block; must be stripped along with
  # the block itself (04-strip-popup-html.sh step 4). If it leaks, the strip
  # regex failed silently and the Pro actions block is still present.
  'statsActionsPro'
  # Windows (rate-limit diagnostic) sub-panel is Pro-only — its markup ids
  # and CSS classes must not leak into Community popup.html.
  'statsWindowsGrid' 'stats-win-grid' 'stats-win-cell'
  'stats-win-label' 'stats-win-value' 'stats-win-rate'
  'stats-session-row' 'stats-session-cell'
  'statsSessionCount' 'statsSessionAvg' 'statsSessionMax'
  'data-subtab="windows"' 'data-panel="windows"'
  # Prose leak: the sub-panel marker comment must not survive the strip.
  'Sub-panel: Windows'
  # git write + roots are Project-tab (Pro) features and must not be
  # reachable over the Community bridge RPC.
  'git_write' 'handle_git_write' 'handle_roots' 'handle_git_root'
  # sub-run panel (Tab Terminal, Pro) — the /subruns + /subruns/kill
  # endpoints and their message handlers must not ship. NOTE: runctx/subruns.py
  # itself stays (watcher orphan cleanup).
  'RUNCTX_BRIDGE_SUBRUNS' '_handle_subruns_kill'
  # Interactive terminal (Pro-only): term / term_kill RPC + confirm modal +
  # UI denylist + interactive input/run/kill block. Stripped by
  # 07b-strip-term.sh. The interactive identifiers below catch a regression
  # where the terminal.js block marker was renamed/removed but the code inside
  # it still shipped (the marker-only check would silently pass).
  'termConfirmModal' '__RUNCTX_TERM_DENYLIST__' 'TERM_RPC_TOOLS' 'runctx-term-block'
  'submitCommand' 'killActive' 'confirmDenylist' 'callTermKill' 'callTerm'
  'TERM_HISTORY_KEY' 'TERM_ACTIVE_SUB_KEY' 'TERM_WARNED_KEY'
  'termInteractive' 'termInputBar' 'termRunBtn' 'termKillBtn' 'termStatus'
  # Settings Sync (export/import) is Pro-only — it bundles customSkills and
  # ships popup/settings-io.js. The Sync section in popup.html must be
  # stripped, and neither button id may survive.
  'settingsExportBtn' 'settingsImportBtn' 'settings-io.js' 'SettingsIO'
  # Chat scraper helpers — still present in the Pro repo (the mobile remote
  # reuses scrapeDeepSeekChat / sanitizeChatHtml), but must NOT ship in the
  # Community build (which does not ship the mobile remote).
  'scrapeDeepSeekChat' 'scrollAndScrapeOlder' 'findScrollContainer'
  # License subsystem (Pro-only) — key UI + runtime gate. The Community
  # build is the free edition with no activation path, so none of these
  # identifiers may remain. NOTE: do NOT add the bare word 'license' —
  # it legitimately appears in LICENSE file references.
  'LicenseGate' 'initLicenseUI' 'licenseKeyInput' 'licenseActivateBtn'
  'licenseDeactivateBtn' 'licenseStatusRow' 'licenseStatusText' 'licenseMeta'
  'licenseKeyHint' 'runctx-license-blocked' 'license_instance_id'
  # Hint shown below the key input when no key is stored. Lives inside the
  # License section-divider (stripped by 04-strip-popup-html.sh) and its CSS
  # class lives in popup/license.css (deleted by 03-copy-extension.sh). Listed
  # here so a broken depth-counter strip fails the build instead of silently
  # shipping the hint to Community.
  'licenseUnlicensedHint' 'license-hint'
)
violations=""
for id in "${pro_identifiers[@]}"; do
  hits=$(grep -rl "$id" "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - $id -> $hits"$"\n"
  fi
done

# Also fail if any Pro-only file slipped through.
pro_files=(
  # Firefox support is Pro-only — these files must not ship in Community.
  "$EXT_JS/utils/browser-polyfill.js"
  "$EXT_JS/utils/firefox-shim.js"
  "$DEST/scripts/build-firefox.sh"
  "$EXT_JS/popup/project.js" "$EXT_JS/popup/terminal.js"
  "$EXT_JS/popup/skills.js" "$EXT_JS/popup/skill-editor.js" "$EXT_JS/popup/skill-store.js"
  # settings-io bundles customSkills (Pro-only) + is deleted by 03-copy-extension.sh
  "$EXT_JS/popup/settings-io.js"
  "$EXT_JS/popup/__tests__/settings-io.test.js"
  # Covers Pro-only popup/project.js; project.js is deleted in Community, so
  # this test must not ship (it would readFileSync a missing file and fail).
  "$EXT_JS/popup/__tests__/project-history.test.js"
  "$EXT_JS/popup/prompts.js.bak"
  "$EXT_JS/popup/roles.js" "$EXT_JS/popup/roles.css"
  # License subsystem is Pro-only (free edition has no activation).
  "$EXT_JS/popup/license.js" "$EXT_JS/popup/license.css"
  "$EXT_JS/services/license-gate.js"
  # Its unit tests go with it — the modules they cover are not shipped.
  "$EXT_JS/services/__tests__/license-gate.test.js"
  "$EXT_JS/popup/__tests__/license.test.js"
  "$EXT_JS/services/diff-preview-modal.js"
  "$EXT_JS/services/role-manager.js"
  "$EXT_JS/services/__tests__/role-manager.test.js"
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

# Enforce requirement: tests/python/conftest.py must be IDENTICAL between
# Pro and Community. Any Pro-only fixture that leaks into conftest.py would
# otherwise be silently copied (this was the root cause of a past blocker —
# the subruns-registry fixture). $SRC is the Pro repo root (exported by
# split-community.sh).
#
# Loud preflight (docs/split/4-rules.md #7): fail if any input is missing, so
# this gate can never silently short-circuit when $SRC/$DEST is unset or the
# files moved. A silently-skipped identity check is worse than no check.
if [[ -z "${SRC:-}" ]]; then
  violations+="  - 12-verify: SRC is unset; cannot enforce conftest identity"$"\n"
elif [[ ! -f "$SRC/tests/python/conftest.py" ]]; then
  violations+="  - 12-verify: missing $SRC/tests/python/conftest.py"$"\n"
elif [[ ! -f "$DEST/tests/python/conftest.py" ]]; then
  violations+="  - 12-verify: missing $DEST/tests/python/conftest.py"$"\n"
elif ! diff -q "$DEST/tests/python/conftest.py" "$SRC/tests/python/conftest.py" >/dev/null 2>&1; then
  violations+="  - tests/python/conftest.py differs between Pro and Community"$"\n"
fi

# Interactive terminal (Pro-only) backend + UI files must not ship, and no
# term marker / tool may survive in the Community backend.
for f in "$DEST/runctx/term_runner.py" "$DEST/tests/python/test_term.py" "$EXT_JS/popup/term-denylist.js"; do
  if [[ -f "$f" ]]; then
    violations+="  - Pro term file present: $f"$"\n"
  fi
done
term_py_hits=$(grep -rlE 'runctx-pro-block:term|RPC_TERM_TOOLS|_dispatch_term|term_runner|_check_term_auth' "$DEST/runctx" "$DEST/tests" --include='*.py' 2>/dev/null || true)
if [[ -n "$term_py_hits" ]]; then
  violations+="  - Pro term reference in backend -> $term_py_hits"$"\n"
fi

# JS markers: background.js ships in Community, so its @runctx-term-block
# MUST be stripped by 07b. Finding one means the strip silently missed it.
term_js_markers=$(grep -rlE '@runctx-term-block' "$EXT_JS" --include='*.js' 2>/dev/null || true)
if [[ -n "$term_js_markers" ]]; then
  violations+="  - Pro term JS marker survived -> $term_js_markers"$"\n"
fi
# HTML markers: defensive only. 04 deletes the whole #tab-terminal div (which
# holds the only HTML marker) before this runs, so an empty result is the
# normal path. A hit here means BOTH 04 and 07b's belt-and-suspenders strip
# regressed simultaneously.
term_html_markers=$(grep -rlE '@runctx-term-block' "$EXT_JS" --include='*.html' 2>/dev/null || true)
if [[ -n "$term_html_markers" ]]; then
  violations+="  - Pro term HTML marker survived -> $term_html_markers"$"\n"
fi

# Positive assertions: features that MUST exist in the Community build.
# Guards against the strip passes (04/05) accidentally eating a shared block.
#   - #statsResetSession: Reset session button ships in BOTH editions.
#   - bindResetSessionButton: the click handler lives in tokens.js (which
#     every edition ships) because stats.js is Pro-only and stripped.
if ! grep -q 'id="statsResetSession"' "$EXT_JS/popup.html" 2>/dev/null; then
  violations+="  - missing in Community: id=\"statsResetSession\" in popup.html"$"\n"
fi
if ! grep -q 'bindResetSessionButton' "$EXT_JS/popup/tokens.js" 2>/dev/null; then
  violations+="  - missing in Community: bindResetSessionButton in popup/tokens.js"$"\n"
fi

# Pro-only marker comments must never survive the strip. If one does, it
# means a marker block was not matched (e.g. a renamed marker) and the code
# inside it leaked into the Community build.
marker_hits=$(grep -rlE '@runctx-(mention|pro)-block|@runctx-mention-merge' "$EXT_JS" --include='*.js' 2>/dev/null || true)
if [[ -n "$marker_hits" ]]; then
  violations+="  - Pro marker comment survived strip -> $marker_hits"$"\n"
fi

# Brand asset sanity: Community must ship the plain logo + the original
# toolbar icon. The Pro logo asset (logo-pro.svg) is not shipped.
for f in "$EXT_JS/assets/logo.svg" "$EXT_JS/icons/48.png"; do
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
  for key in 'split:community' 'sync:community' 'ssh:setup' 'ssh:show' 'ssh:clear' 'ext:firefox'; do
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
  for pro_prompt in todo-task payload-skill dev-skill reviewer-skill e2e-crud-skill e2e-switch-agents chat-dev chat-reviewer; do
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

# Constants — ROOT_BASE must be gone from the Community constants.py.
if [[ -f "$DEST/runctx/constants.py" ]]; then
  if grep -q 'ROOT_BASE' "$DEST/runctx/constants.py"; then
    violations+="  - constants.py still declares ROOT_BASE"$"\n"
  fi
fi
# Backend root.py must not reference ROOT_BASE / _resolve_base either.
if [[ -f "$DEST/runctx/root.py" ]]; then
  if grep -qE 'ROOT_BASE|_resolve_base' "$DEST/runctx/root.py"; then
    violations+="  - root.py still references ROOT_BASE/_resolve_base"$"\n"
  fi
fi

# eslint.config.mjs — must not declare Pro prompt globals in the
# runctxGlobals map. Catches a regression if the Pro repo adds a new
# prompt const that the strip rule above does not know about.
if [[ -f "$DEST/eslint.config.mjs" ]]; then
  for pro_const in DEV_CONTENT REVIEWER_CONTENT TODO_TASK_CONTENT PAYLOAD_SKILL_CONTENT DEV_SKILL_CONTENT REVIEWER_SKILL_CONTENT E2E_CRUD_SKILL_CONTENT E2E_SWITCH_AGENTS_CONTENT PROJECT_CHECK_SKILL_CONTENT TEST_WRITING_SKILL_CONTENT REFACTOR_SKILL_CONTENT DEBUGGING_SKILL_CONTENT; do
    if grep -q "^[[:space:]]*$pro_const[[:space:]]*:" "$DEST/eslint.config.mjs"; then
      violations+="  - eslint.config.mjs still declares Pro prompt global: $pro_const"$"\n"
    fi
  done
  # Also fail if the map still declares the Pro-only UI globals (role /
  # skills / diff-preview). Those functions do not exist in Community, so
  # the declaration leaks the Pro feature inventory in a public file.
  for pro_global in renderSkills renderRoleStatus setTabRole \
                    setupRoleButtons setupSwitchRoleButton setupRefreshSwitchButton \
                    setupDiffPreviewToggle loadDiffPreviewState; do
    if grep -q "^[[:space:]]*$pro_global[[:space:]]*:" "$DEST/eslint.config.mjs"; then
      violations+="  - eslint.config.mjs still declares Pro UI global: $pro_global"$"\n"
    fi
  done
  # The landing/ block inside the array is dead (landing/ is not shipped).
  if grep -q '"landing/\*\*/\*\*\.js"' "$DEST/eslint.config.mjs"; then
    violations+="  - eslint.config.mjs still has landing/** block"$"\n"
  fi
fi

# package.json lint-staged must not reference the (unshipped) landing/ tree.
if [[ -f "$DEST/package.json" ]]; then
  if grep -q '"landing/\*\*/\*\*\.{js,css}"' "$DEST/package.json"; then
    violations+="  - package.json lint-staged still lists landing/**"$"\n"
  fi
fi

# Extension code must not call renderSkills() (Pro function).
render_skills_hits=$(grep -rl 'renderSkills' "$EXT_JS" --include='*.js' 2>/dev/null || true)
if [[ -n "$render_skills_hits" ]]; then
  violations+="  - renderSkills() still referenced -> $render_skills_hits"$'\n'
fi

# CSS comments and selectors must not name Pro-only classes/files/tabs. The
# scrollbar refactor moved styling into a shared base.css whose comment used
# to mention .subrun-list (Tab Terminal, Pro), mention/mention.css (Pro
# overlay), and the Pro-only tabs (project / skills / terminal). Those are
# prose leaks: they tell a Community reader that Pro-only features exist.
# Scan CSS too (the JS/HTML identifier guards above do not).
for pro_css_ref in 'subrun-list' 'mention/mention' 'mention/mention\.css' 'stats-analytics\.css' 'stats-win' 'stats-session'; do
  hits=$(grep -rlE "$pro_css_ref" "$EXT_JS" --include='*.css' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - Pro-only CSS reference '$pro_css_ref' -> $hits"$'\n'
  fi
done
# Pro-only tab names must not survive in CSS comments/selectors either. Match
# the tab name as a standalone word so legitimate words are not caught (the
# word 'project' also appears in unrelated contexts such as ROOT_PROJECT, so
# anchor on a data-tab-like or bare-tab usage in CSS comments only). This
# guard targets the tab inventory, not the many shared words — so only flag
# when the comment clearly lists tabs (comma-joined with 'settings'/'stats'
# neighbours) or the literal Pro tab selectors.
for pro_tab_ref in '\.tab-project' '\.tab-skills' '\.tab-terminal' 'data-tab="project"' 'data-tab="skills"' 'data-tab="terminal"'; do
  hits=$(grep -rlE "$pro_tab_ref" "$EXT_JS" --include='*.css' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - Pro-only tab CSS reference '$pro_tab_ref' -> $hits"$'\n'
  fi
done

# Site-specific Pro adapters must not be named in the ext tree (comments or
# selectors). Community ships only chatgpt / claude / gemini / deepseek /
# fallback, so any of the other adapter names in code/comments is a leak.
for adapter in qwen zai 'Z\.ai' 'Duck\.ai' 'Arena\.ai' huggingface ptero kimi; do
  hits=$(grep -rliE "\\b${adapter}\\b" "$EXT_JS" --include='*.js' --include='*.html' --include='*.json' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - Pro adapter name '$adapter' still referenced -> $hits"$'\n'
  fi
done

# Pro popup modules must not be invoked from popup.js / tabs.js (they are
# not shipped in Community and would be a ReferenceError if not for the
# optional-chaining no-op).
for fn in setupProjectTab onProjectTabActivated setTerminalTabActive; do
  hits=$(grep -rl "$fn" "$EXT_JS" --include='*.js' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - Pro popup hook '$fn' still referenced -> $hits"$'\n'
  fi
done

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
             'def _search_by_content' 'def _is_git_repo' 'git_root' 'fs_read'; do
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
            '"git"' '"stat"' '"list"' '"tree"' '"search"' '"grep"' '"pwd"'; do
  hits=$(grep -ln "$tool" "$BACKEND/constants.py" 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - backend RPC tool $tool -> $hits"$"\n"
  fi
done
# runctx/tools/ (Pro RPC handlers, ex-readonly.py) must be gone and nothing may
# import it — otherwise the Community backend fails at import time.
if [[ -d "$BACKEND/tools" ]]; then
  violations+="  - backend dir present: runctx/tools"$'\n'
fi
# Explicit assertion: roots.py (handle_roots / handle_git_root / _is_git_repo)
# MUST be dropped — it is the main consumer of the stripped ROOT_BASE kind and
# would be a NameError at import time if it shipped.
if [[ -f "$BACKEND/tools/roots.py" ]]; then
  violations+="  - backend file present: runctx/tools/roots.py"$'\n'
fi
tools_refs=$(grep -rlE 'runctx\.tools|from \.tools|from runctx import tools|import tools' \
  "$DEST/runctx" "$DEST/tests" --include='*.py' 2>/dev/null || true)
if [[ -n "$tools_refs" ]]; then
  violations+="  - Pro tools package still referenced -> $tools_refs"$'\n'
fi
# ANALYTICS constants (incl. KNOWN_AI_ROLES = full Pro adapter list) must not ship.
for const in ANALYTICS_FILE ANALYTICS_CAP ANALYTICS_VERSION KNOWN_AI_ROLES \
             KNOWN_ERROR_TYPES ORIGIN_TTL_SECONDS CHARS_PER_TOKEN; do
  hits=$(grep -rl "$const" "$DEST/runctx" "$DEST/tests" --include='*.py' 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - Pro analytics constant '$const' -> $hits"$'\n'
  fi
done
# Sanity: RPC_TOOLS in the Community build must be exactly the 4-tool set.
rpc_check=$(cd "$DEST" && python3 -c "import sys; sys.path.insert(0,'.'); from runctx.constants import RPC_TOOLS; print('|'.join(sorted(RPC_TOOLS)))" 2>/dev/null || echo "IMPORT_FAIL")
expected_rpc="clear_history|get_history|get_history_detail|set_history_cap"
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

# The Community build must not mention the split tooling or call itself a
# derivative of the Pro repo/product (comments included).
leak_hits=$(grep -rlE 'split-community|sync-community|split:community|Pro repo|Pro product' \
  "$DEST/runctx-extension" "$DEST/runctx" "$DEST/tests" \
  --include='*.js' --include='*.html' --include='*.py' --include='*.json' 2>/dev/null || true)
if [[ -n "$leak_hits" ]]; then
  violations+="  - split tooling / Pro repo wording leaked -> $leak_hits"$'\n'
fi

# The Community build must not reference 'mobile' anywhere in the ext tree
# (the mobile remote feature is Pro-only). This catches comments that the Pro
# refactor reworded without the split rules being updated.
mobile_hits=$(grep -rlE '\bmobile\b|\bMobile\b' "$EXT_JS" --include='*.js' --include='*.html' 2>/dev/null || true)
if [[ -n "$mobile_hits" ]]; then
  violations+="  - 'mobile' still referenced (ext tree) -> $mobile_hits"$'\n'
fi

# Setup scripts + README must not advertise the Pro-only mobile remote server
# (run-mobile wrapper / watchmobile alias / mobile/server.py). Those wrappers
# are not shipped in Community and the setup would print dead commands.
for f in "$DEST/README.md" "$DEST/scripts/README.md" "$DEST/scripts/setup.py" "$DEST/scripts/about.py" "$DEST/vitest.config.js"; do
  if [[ ! -f "$f" ]]; then continue; fi
  hits=$(grep -lE 'run-mobile|watchmobile|Mobile remote server|mobile/server\.py|mobile/run_with_tunnel\.sh|runctx-extension/mention/__tests__' "$f" 2>/dev/null || true)
  if [[ -n "$hits" ]]; then
    violations+="  - mobile/setup leak in $(basename "$f")"$'\n'
  fi
done

# The Community repo never ships examples/ or landing/ (both are Pro-only).
# Any remaining reference to them is a broken link / dead reference.
for f in "$DEST/README.md" "$DEST/scripts/README.md" "$DEST/scripts/setup.py" "$DEST/scripts/about.py"; do
  if [[ ! -f "$f" ]]; then continue; fi
  if grep -q 'examples/' "$f" 2>/dev/null; then
    violations+="  - 'examples/' ref in $(basename "$f") (folder not shipped)"$'\n'
  fi
done
if [[ -f "$DEST/scripts/render-assets.sh" ]]; then
  violations+="  - Pro-only tool shipped: scripts/render-assets.sh (needs landing/)"$'\n'
fi

# Community requirements must not list mobile-only deps.
for f in "$DEST/requirements.txt" "$DEST/requirements-dev.txt"; do
  if [[ ! -f "$f" ]]; then continue; fi
  if grep -qE '^(websockets|qrcode)' "$f" 2>/dev/null; then
    violations+="  - mobile-only dep still in $(basename "$f")"$'\n'
  fi
  if grep -qiE '\bmobile\b' "$f" 2>/dev/null; then
    violations+="  - 'mobile' still referenced in $(basename "$f")"$'\n'
  fi
done

# Tab count guard: the Community popup must expose exactly the 4 Community
# tabs. If a future Pro build adds a new tab that the strip rules do not know
# about, this check fails instead of silently shipping a Pro tab.
tab_count=$(grep -oE 'data-tab="[a-z]+"' "$EXT_JS/popup.html" | sort -u | wc -l | tr -d ' ')
if [[ "$tab_count" != "4" ]]; then
  violations+="  - popup.html distinct data-tab count = $tab_count (expected 4)"$"\n"
fi

# Docs guard: the only docs the Community ships are docs/community/**. Any
# other top-level entry under docs/ means a Pro-internal doc leaked in.
if [[ -d "$DEST/docs" ]]; then
  while IFS= read -r entry; do
    name=$(basename "$entry")
    # `community/` holds the public docs; `assets/` holds public image assets
    # referenced by the README (thumbnail, diagrams). Everything else is a
    # Pro-internal doc leak.
    if [[ "$name" != "community" && "$name" != "assets" ]]; then
      violations+="  - unexpected docs entry in Community build: docs/$name"$"\n"
    fi
  done < <(find "$DEST/docs" -mindepth 1 -maxdepth 1)
fi

if [[ -n "$violations" ]]; then
  echo "error: Pro references remain in the Community build:" >&2
  printf '%s' "$violations" >&2
  exit 1
fi
# Report against the FINAL destination path so the log line is meaningful
# (the staging path is a temp dir and would leak into build logs).
echo "ok: no Pro references in $FINAL_DEST/runctx-extension"
