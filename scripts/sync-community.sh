#!/usr/bin/env bash
# ============================================================
# sync-community.sh — Sync core fixes from the Pro repo to the Community repo.
# ============================================================
# See docs/split/3-workflow.md.
#
# How it works:
#   - `split-community.sh` already knows exactly which files are Community and how
#     to strip Pro references from the shared files (popup.html,
#     manifest.json, background.js, features.js, settings.js, popup.js).
#   - So the simplest correct sync is: rebuild the Community extension tree
#     from the current Pro tree, then copy it into the existing Community repo
#     while preserving the Community repo's .git/ directory.
#
# Usage:
#   scripts/sync-community.sh [COMMUNITY_REPO_DIR]
#   COMMUNITY_REPO_DIR defaults to ../sonsery-flow-community
#
# After a successful sync, a tag is created in the Pro repo so the next
# sync can diff against it:
#   git tag sync-to-community-YYYYMMDD

set -euo pipefail

# SYNC_PROMPTS_MODE controls which agentctx.txt the Community build ships:
#   en         (default) — English template at scripts/split/assets/agentctx.en.txt
#   vi                   — the Vietnamese copy inherited from the Pro repo
#   standalone           — do not touch the Community repo's agentctx.txt
#                          (and prompts.js) at all; they are community-owned
# See docs/split/3-workflow.md.
SYNC_PROMPTS_MODE="${SYNC_PROMPTS_MODE:-en}"
export SYNC_PROMPTS_MODE
case "$SYNC_PROMPTS_MODE" in
  en|vi|standalone) ;;
  *)
    echo "error: unknown SYNC_PROMPTS_MODE='$SYNC_PROMPTS_MODE' (expected en | vi | standalone)" >&2
    exit 1
    ;;
esac

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMMUNITY_REPO="${1:-$(cd "$SRC/.." && pwd)/sonsery-flow-community}"
# Legacy alias — kept so existing callers / docs that pass the old arg name
# keep working. Internally the script only uses COMMUNITY_REPO from here on.
FREE="$COMMUNITY_REPO"
STAGING="$(mktemp -d -t sonsery-community-sync.XXXXXX)"

trap 'rm -rf "$STAGING"' EXIT

echo "src       : $SRC"
echo "community : $COMMUNITY_REPO"
echo "staging   : $STAGING"
echo "prompts   : $SYNC_PROMPTS_MODE"

if [[ ! -d "$COMMUNITY_REPO/.git" ]]; then
  echo "error: $COMMUNITY_REPO is not a git repo (no .git). Use split-community.sh for the initial split." >&2
  exit 1
fi

# 1. Build a fresh Community tree into the staging dir.
bash "$SRC/scripts/split-community.sh" "$STAGING" >/dev/null

# 2. Rsync the staging tree over the Community repo, preserving .git and any
#    Community-only files that do not exist in Pro (none by design, but keep
#    the flag for safety).
echo "--- files changing in $COMMUNITY_REPO ---"
# --delete removes files present in $COMMUNITY_REPO but absent from staging. By
# design the Community repo has no Community-only files (everything Community
# lives in the Pro repo too), so this is safe. If you ever add a Community-only
# file, add it as an --exclude below.
# Files that live only in the Community repo and must survive a sync.
# Add entries here if the community repo ever grows a hand-written file
# (CONTRIBUTING.md, LICENSE-COMMUNITY, etc.) that does not exist in Pro.
#
# Local-only build artifacts / dev environments MUST be excluded too, otherwise
# `rsync --delete` wipes them every sync and the next `pnpm check` fails with
# "tool not found: .../.venv-test/bin/ruff". These dirs never exist in the
# staging tree (they are gitignored and not built by split-community.sh).
COMMUNITY_ONLY_EXCLUDES=(
  --exclude='.git/'
  --exclude='.community-synced-at'
  --exclude='.venv-test/'
  --exclude='venv/'
  --exclude='node_modules/'
  --exclude='.pytest_cache/'
  --exclude='.ruff_cache/'
  --exclude='__pycache__/'
  --exclude='*.pyc'
  --exclude='.state/'
  --exclude='run'
  --exclude='sync'
  --exclude='run-mobile'
)
# In `standalone` mode the Community repo owns its prompt files: exclude them
# from the --delete rsync so local edits survive syncs. In `en` / `vi` mode
# the seeded copy is authoritative and must overwrite the Community repo.
if [[ "$SYNC_PROMPTS_MODE" == "standalone" ]]; then
  COMMUNITY_ONLY_EXCLUDES+=(
    --exclude='prompts/agentctx.txt'
    --exclude='runctx-extension/popup/prompts.js'
  )
fi
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete "${COMMUNITY_ONLY_EXCLUDES[@]}" --itemize-changes "$STAGING/" "$COMMUNITY_REPO/"
else
  # Fallback: wipe non-git content and copy fresh.
  echo "warning: rsync not found — wiping all non-.git content in $COMMUNITY_REPO" >&2
  find "$COMMUNITY_REPO" -mindepth 1 -maxdepth 1 -not -name '.git' -exec rm -rf {} +
  cp -R "$STAGING/." "$COMMUNITY_REPO/"
fi

# 3. Tag the Pro repo so the next sync knows where to diff from.
cd "$SRC"
TAG="sync-to-community-$(date +%Y%m%d)"
if git rev-parse "$TAG" >/dev/null 2>&1; then
  echo "tag $TAG already exists — leaving as is"
else
  git tag "$TAG"
  echo "created tag: $TAG"
fi

echo
echo "Sync complete. Next steps:"
echo "  cd $COMMUNITY_REPO"
echo "  git add -A"
echo "  git commit -m 'sync: core fixes from Pro ($(date +%Y-%m-%d))'"
echo "  git push origin main"
