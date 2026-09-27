#!/usr/bin/env bash
# ============================================================
# sync-community.sh — Sync core fixes from the Pro repo to the Community repo.
# ============================================================
# See docs/split-3-workflow.md.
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
#   scripts/sync-community.sh [FREE_REPO_DIR]
#   FREE_REPO_DIR defaults to ../sonsery-flow-community
#
# After a successful sync, a tag is created in the Pro repo so the next
# sync can diff against it:
#   git tag sync-to-free-YYYYMMDD

set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FREE="${1:-$(cd "$SRC/.." && pwd)/sonsery-flow-community}"
STAGING="$(mktemp -d -t sonsery-free-sync.XXXXXX)"

trap 'rm -rf "$STAGING"' EXIT

echo "src     : $SRC"
echo "free    : $FREE"
echo "staging : $STAGING"

if [[ ! -d "$FREE/.git" ]]; then
  echo "error: $FREE is not a git repo (no .git). Use split-community.sh for the initial split." >&2
  exit 1
fi

# 1. Build a fresh Community tree into the staging dir.
bash "$SRC/scripts/split-community.sh" "$STAGING" >/dev/null

# 2. Rsync the staging tree over the Community repo, preserving .git and any
#    Community-only files that do not exist in Pro (none by design, but keep
#    the flag for safety).
echo "--- files changing in $FREE ---"
# --delete removes files present in $FREE but absent from staging. By
# design the Community repo has no Community-only files (everything Community lives in the
# Pro repo too), so this is safe. If you ever add a Community-only file, add it
# as an --exclude below.
# Files that live only in the Community repo and must survive a sync.
# Add entries here if the community repo ever grows a hand-written file
# (CONTRIBUTING.md, LICENSE-COMMUNITY, etc.) that does not exist in Pro.
COMMUNITY_ONLY_EXCLUDES=(
  --exclude='.git/'
  --exclude='.community-synced-at'
)
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete "${COMMUNITY_ONLY_EXCLUDES[@]}" --itemize-changes "$STAGING/" "$FREE/"
else
  # Fallback: wipe non-git content and copy fresh.
  echo "warning: rsync not found — wiping all non-.git content in $FREE" >&2
  find "$FREE" -mindepth 1 -maxdepth 1 -not -name '.git' -exec rm -rf {} +
  cp -R "$STAGING/." "$FREE/"
fi

# 3. Tag the Pro repo so the next sync knows where to diff from.
cd "$SRC"
TAG="sync-to-free-$(date +%Y%m%d)"
if git rev-parse "$TAG" >/dev/null 2>&1; then
  echo "tag $TAG already exists — leaving as is"
else
  git tag "$TAG"
  echo "created tag: $TAG"
fi

echo
echo "Sync complete. Next steps:"
echo "  cd $FREE"
echo "  git add -A"
echo "  git commit -m 'sync: core fixes from Pro ($(date +%Y-%m-%d))'"
echo "  git push origin main"
