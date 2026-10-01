#!/usr/bin/env bash
# ============================================================
# split/03b-seed-community-prompts.sh — Seed Community prompt files.
# ============================================================
# Runs AFTER 03-copy-extension.sh (which copies prompts/ from Pro and
# prunes everything except agentctx.txt). This module decides WHICH
# agentctx.txt the Community build ends up with, based on the
# SYNC_PROMPTS_MODE env var:
#
#   en         (default) — use the standalone English template at
#                          scripts/split/assets/agentctx.en.txt
#   vi                   — keep the Vietnamese copy inherited from Pro
#                          (prompts/agentctx.txt in the Pro repo)
#   standalone           — do NOT write agentctx.txt into staging at all;
#                          sync-community.sh then excludes it from rsync so
#                          the Community repo keeps whatever it currently has
#                          (community-owned, edits survive syncs)
#
# Rationale: agentctx.txt is the "soul" of the workflow. The Pro repo keeps
# a Vietnamese copy for the author's personal use; the public Community repo
# ships an English copy so international contributors can read/translate it.
# See docs/split-3-workflow.md for the operator-facing walkthrough.
#
# Contract (set by lib.sh + orchestrator):
#   SRC   absolute path of the Pro repo root
#   DEST  staging dir the build writes into
# ============================================================

MODE="${SYNC_PROMPTS_MODE:-en}"

case "$MODE" in
  en)
    ASSET="$SRC/scripts/split/assets/agentctx.en.txt"
    if [[ ! -f "$ASSET" ]]; then
      echo "error: SYNC_PROMPTS_MODE=en but template missing: $ASSET" >&2
      exit 1
    fi
    cp "$ASSET" "$DEST/prompts/agentctx.txt"
    echo "prompts: agentctx.txt <= EN template (scripts/split/assets/agentctx.en.txt)"
    ;;
  vi)
    if [[ ! -f "$DEST/prompts/agentctx.txt" ]]; then
      echo "error: SYNC_PROMPTS_MODE=vi but $DEST/prompts/agentctx.txt missing (03-copy-extension.sh did not copy it)" >&2
      exit 1
    fi
    echo "prompts: agentctx.txt <= VI copy inherited from Pro"
    ;;
  standalone)
    # Remove the VI copy inherited from Pro. sync-community.sh will exclude
    # prompts/agentctx.txt from rsync so the Community repo's own file is
    # preserved (community-owned, survives syncs).
    rm -f "$DEST/prompts/agentctx.txt"
    echo "prompts: agentctx.txt <= standalone (staging removed; rsync will preserve the Community copy)"
    ;;
  *)
    echo "error: unknown SYNC_PROMPTS_MODE='$MODE' (expected en | vi | standalone)" >&2
    exit 1
    ;;
esac

# Regenerate popup/prompts.js from the prompts/*.txt that survived the
# 03-copy-extension prune + the seeding above. After the prune only
# agentctx.txt is left, so the output contains only AGENTCTX_CONTENT (no
# dev/reviewer/skill constants). This keeps popup/actions-inject.js (which
# references AGENTCTX_CONTENT) working while dropping all Pro prompt
# constants.
#
# In `standalone` mode agentctx.txt was removed from staging, so
# sync-prompts.py emits a prompts.js with NO constants at all. That is
# fine: sync-community.sh also excludes prompts.js from rsync in that mode
# so the Community repo keeps its own generated file. (See sync-community.sh
# for the matching exclude.)
if [[ -f "$DEST/sync-prompts.py" ]]; then
  ( cd "$DEST" && python3 sync-prompts.py >/dev/null ) || {
    echo "error: sync-prompts.py failed in $DEST" >&2
    exit 1
  }
  # sync-prompts.py writes a prompts.js.bak on every run. That backup still
  # contains every Pro prompt constant — never ship it in the Community repo.
  rm -f "$EXT/popup/prompts.js.bak"
fi
