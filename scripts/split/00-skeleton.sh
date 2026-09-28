#!/usr/bin/env bash
# ============================================================
# split/00-skeleton.sh — Fresh staging skeleton.
# ============================================================
# Step 1 of the split pipeline. Wipes + re-creates the staging dir.
# Never copies .git: the old history contains Pro code (docs/split-0 §3.1).
# ============================================================

# ---------- 1. Fresh skeleton --------------------------------------------
# Never copy .git: the old history contains Pro code (docs §3.1).
rm -rf "$DEST"
mkdir -p "$DEST"
