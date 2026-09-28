#!/usr/bin/env bash
# ============================================================
# split/13-prune-cache.sh — Prune Python caches (final pass).
# ============================================================
# Step 13 of the split pipeline, runs AFTER 12-verify.sh.
#
# The verify block runs `python3 -c 'from runctx...'` from the staging
# tree, which regenerates runctx/__pycache__ + *.pyc. An earlier cleanup
# pass would be undone, so this must run right before the staging swap —
# otherwise the shipped Community repo contains compiled bytecode of
# Community modules (and, more subtly, of the stripped Pro handlers if
# the verify import ran before the strip was complete).
# ============================================================

# ---------- 5c-bis. Prune Python caches (final pass) -------------------
find "$DEST" -type d -name '__pycache__' -prune -exec rm -rf {} +
find "$DEST" -type f -name '*.pyc' -delete
# Also sweep .pytest_cache / .ruff_cache if they leaked in.
find "$DEST" -type d \( -name '.pytest_cache' -o -name '.ruff_cache' \) -prune -exec rm -rf {} +
