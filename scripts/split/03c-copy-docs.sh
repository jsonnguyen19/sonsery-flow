#!/usr/bin/env bash
# ============================================================
# split/03c-copy-docs.sh — Copy the Community docs into the build.
# ============================================================
# Runs right after 03b-seed-community-prompts.sh.
#
# Only ONE folder is copied: `docs/community/`. That folder holds the docs
# written specifically for the public MIT build (getting-started, architecture,
# tabs, adapters, tools). The Pro repo's own docs (`docs/architecture/`,
# `docs/features/`, `docs/adapters/`, `docs/dev/`, `docs/split/`, `docs/strategy/`)
# are internal and MUST NOT leak into the Community repo.
#
# The Community repo has no other docs — if it ever needs its own file, add it
# under `docs/community/` here in the Pro repo and re-sync.
#
# See docs/split/1-file-classification.md and docs/split/3-workflow.md.

set -euo pipefail

# $SRC / $DEST are provided by lib.sh via split-community.sh.
rm -rf "$DEST/docs"
if [[ -d "$SRC/docs/community" ]]; then
  mkdir -p "$DEST/docs"
  cp -R "$SRC/docs/community" "$DEST/docs/community"
fi
# Public image assets referenced by the README (thumbnail, diagrams). These are
# safe for the Community build — no Pro-only content lives in docs/assets/.
if [[ -d "$SRC/docs/assets" ]]; then
  mkdir -p "$DEST/docs/assets"
  cp -R "$SRC/docs/assets/." "$DEST/docs/assets/"
fi
