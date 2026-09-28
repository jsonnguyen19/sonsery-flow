#!/usr/bin/env bash
# ============================================================
# split/14-swap-and-report.sh — Swap staging + markers + report.
# ============================================================
# Final step of the split pipeline. Replaces the target Community repo
# with the verified staging tree (preserving the target .git), writes the
# .community-synced-at marker, and prints the summary report.
# ============================================================

# ---------- 5d. Swap staging into the final destination -----------------
# Only now, after all builds and verification passed, replace the target.
# Preserve .git if the target already exists (it belongs to the community
# repo, not to the build).
if [[ -e "$FINAL_DEST" ]]; then
  # Move .git out of the way so it survives the replace.
  if [[ -d "$FINAL_DEST/.git" ]]; then
    mv "$FINAL_DEST/.git" "$STAGE/.git"
  fi
  rm -rf "$FINAL_DEST"
fi
mv "$STAGE" "$FINAL_DEST"
# From here on, write into the final location.
DEST="$FINAL_DEST"
trap - EXIT

# ---------- 6. Sync markers ----------------------------------------------
# Timestamp of the last split — used by sync-community.sh to know when the
# Community repo was last rebuilt. Git-ignored in the Community repo.
echo "$(date +%Y-%m-%dT%H:%M:%S%z)" > "$DEST/.community-synced-at"
if [[ -f "$DEST/.gitignore" ]] && ! grep -q '^\.community-synced-at$' "$DEST/.gitignore"; then
  printf '\n# split-community.sh marker\n.community-synced-at\n' >> "$DEST/.gitignore"
fi

# ---------- 7. Report ----------------------------------------------------
echo
echo "Community repo written to: $DEST"
echo "Files:"
(cd "$DEST" && find . -type f -not -path './.git/*' | sort | head -80)
echo
echo "Next: cd $DEST && git init && git add -A && git commit -m 'community: initial split'"
