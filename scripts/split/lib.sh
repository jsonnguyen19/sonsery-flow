#!/usr/bin/env bash
# ============================================================
# split/lib.sh — Shared setup for the split-community pipeline.
# ============================================================
# Sourced by split-community.sh (the orchestrator) AND by every
# scripts/split/NN-*.sh module. Provides the env contract:
#
#   SRC          absolute path of the Pro repo root
#   DEST         staging dir the build writes into (tmp)
#   FINAL_DEST   final Community repo path (-- arg / default sibling)
#   EXT          $DEST/runctx-extension (convenience)
#   STAGE        alias of $DEST (kept for legacy wording in modules)
#
# Modules MUST NOT re-declare these. They run under `set -euo pipefail`
# inherited from the orchestrator.
# ============================================================

# Resolve SRC relative to this lib (scripts/split/ -> repo root).
if [[ -z "${SRC:-}" ]]; then
  SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fi

# Guards — run from inside the Pro repo.
if [[ ! -d "$SRC/runctx-extension" ]]; then
  echo "error: run split-community.sh from inside the sonsery-flow repo (runctx-extension not found at $SRC)" >&2
  exit 1
fi

# DEST_REQUESTED is set by the orchestrator; fall back to the sibling
# default so a module can also be sourced directly for debugging.
DEST_REQUESTED="${DEST_REQUESTED:-$(cd "$SRC/.." && pwd)/sonsery-flow-community}"

# STAGE / DEST — build into a staging dir first so a mid-run failure does
# not leave the target repo half-written. On success we swap into place.
if [[ -z "${STAGE:-}" ]]; then
  STAGE=$(mktemp -d -t sonsery-free-build.XXXXXX)
  # Cleanup only when we created the stage ourselves (orchestrator owns the
  # trap otherwise).
  trap 'rm -rf "$STAGE"' EXIT
fi
DEST="$STAGE"
FINAL_DEST="$DEST_REQUESTED"
EXT="$DEST/runctx-extension"

# Sanity: DEST must differ from SRC.
if [[ "$SRC" == "$DEST" ]]; then
  echo "error: DEST must differ from SRC ($SRC)" >&2
  exit 1
fi

echo "src : $SRC"
echo "dest: $DEST"
