#!/usr/bin/env bash
# ============================================================
# split-community.sh — Build the public Community (MIT) repo from the Pro repo.
# ============================================================
# See docs/split/1-file-classification.md and docs/split/3-workflow.md.
#
# This script is a THIN ORCHESTRATOR. The actual build logic lives in
# scripts/split/NN-*.sh, one module per feature cluster:
#
#   00-skeleton.sh              fresh staging dir
#   01-copy-backend.sh          copy backend + patch test suite
#   02-strip-backend-pro.sh     strip analytics + Pro readonly handlers
#   03-copy-extension.sh        copy repo meta + ext tree, prune Pro files
#   03b-seed-community-prompts.sh  seed the Community agentctx.txt (per SYNC_PROMPTS_MODE)
#   03c-copy-docs.sh            copy docs/community/ (the only docs the Community ships)
#   04-strip-popup-html.sh      strip Pro blocks from popup.html
#   05-strip-actions.sh         strip Pro wiring from popup action scripts
#   06-strip-manifest-and-adapters.sh  manifest + adapters + helpers
#   07-strip-background.sh      strip Pro subsystems from background.js
#   08-strip-content-and-plan.sh       content.js + plan + shared comments
#   09-strip-tab-role.sh        strip Tab Role (switch multi-agent)
#   10-rebrand-readme.sh        rebrand README for Community
#   11-format.sh                prettier --write on the Community ext tree
#   12-verify.sh                fail if any Pro reference remains
#   13-prune-cache.sh           prune __pycache__ / .pyc
#   14-swap-and-report.sh       swap staging into place + report
#
# Each module is idempotent and independent: it reads/writes only $DEST
# and $EXT, and can be sourced directly for debugging (see lib.sh for the
# env contract).
#
# Usage:
#   scripts/split-community.sh [DEST_DIR]
#   DEST_DIR defaults to ../sonsery-flow-community
#
# The script is idempotent: re-running wipes and re-creates the Community
# extension tree so the result is always the current Pro state, filtered.
# ============================================================

set -euo pipefail

# ---------- Bootstrap -----------------------------------------------------
# Resolve SRC from this script's location (scripts/ -> repo root).
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST_REQUESTED="${1:-$(cd "$SRC/.." && pwd)/sonsery-flow-community}"
export SRC DEST_REQUESTED

# lib.sh sets up $DEST (staging tmp) / $FINAL_DEST / $EXT and the traps.
# shellcheck source=scripts/split/lib.sh
source "$SRC/scripts/split/lib.sh"
export DEST FINAL_DEST EXT STAGE

SPLIT_DIR="$SRC/scripts/split"

run_module() {
  local mod="$1"
  # shellcheck disable=SC1090
  source "$SPLIT_DIR/$mod"
}

# ---------- Pipeline ------------------------------------------------------
run_module 00-skeleton.sh
run_module 01-copy-backend.sh
run_module 02-strip-backend-pro.sh
run_module 03-copy-extension.sh
run_module 03b-seed-community-prompts.sh
run_module 03c-copy-docs.sh
run_module 04-strip-popup-html.sh
run_module 05-strip-actions.sh
run_module 06-strip-manifest-and-adapters.sh
run_module 07-strip-background.sh
run_module 07b-strip-term.sh
run_module 08-strip-content-and-plan.sh
run_module 09-strip-tab-role.sh
run_module 10-rebrand-readme.sh
run_module 11-format.sh
run_module 12-verify.sh
run_module 13-prune-cache.sh
run_module 14-swap-and-report.sh
