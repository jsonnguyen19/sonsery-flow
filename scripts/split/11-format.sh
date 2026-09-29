#!/usr/bin/env bash
# ============================================================
# split/11-format.sh — prettier --write on the Community ext tree.
# ============================================================
# Step 12 of the split pipeline. The strip passes (04..10) remove blocks
# with regex-based Python edits that do not always leave the surrounding
# whitespace prettier-clean. Without this step the Community repo fails
# `pnpm format:js:check` (CI red) even though the Pro repo is clean.
#
# We run prettier from the Pro repo's node_modules (the Community staging
# tree has no node_modules at build time), pointed at the staged ext tree.
# `.prettierrc` / `.prettierignore` are copied by 03-copy-extension.sh, so
# prettier picks up the same config as the Pro repo.
#
# Runs BEFORE 12-verify.sh so verify checks the formatted output.
# ============================================================

if [[ ! -d "$EXT" ]]; then
  echo "11-format.sh: EXT not found ($EXT)" >&2
  exit 1
fi

PRETTIER_CJS="$SRC/node_modules/prettier/bin/prettier.cjs"
if [[ ! -f "$PRETTIER_CJS" ]]; then
  echo "error: prettier not found at $PRETTIER_CJS — run 'pnpm install' in the Pro repo first" >&2
  exit 1
fi

# Resolve a node binary. This script may be run from a minimal environment
# (CI, a `sh -c` wrapper, a build hook) where `node` is not on PATH even
# though it exists — e.g. under nvm in WSL. Fall back to the common nvm
# install location so the split does not silently skip formatting.
NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  for candidate in \
    "$HOME/.nvm/versions/node"/v*/bin/node \
    /usr/local/bin/node \
    /usr/bin/node; do
    if [[ -x "$candidate" ]]; then
      NODE_BIN="$candidate"
      break
    fi
  done
fi
if [[ -z "$NODE_BIN" ]]; then
  echo "error: node not found on PATH nor in the usual nvm/usr locations — install Node >=18 or run 'pnpm install' first" >&2
  exit 1
fi

# Why we call the .cjs entrypoint via `node` instead of node_modules/.bin/prettier:
# the pnpm-generated .bin wrapper is a `#!/bin/sh` script that does `exec node`,
# and on this WSL setup `/bin/sh` (dash) fails to resolve `node` when PATH is
# very long (the WSL Windows-path entries in PATH break dash's exec lookup).
# Invoking node directly sidesteps the shell wrapper entirely.
#
# Prettier ignores unknown files via .prettierignore (copied from Pro), so we
# can target the whole ext tree with the same glob the Pro repo uses. cd into
# $DEST so prettier resolves .prettierrc / .prettierignore from the staged
# Community repo root, not from the Pro repo root.
(
  cd "$DEST"
  "$NODE_BIN" "$PRETTIER_CJS" --write "runctx-extension/**/*.{js,css,html}" \
    --log-level warn
)

echo "ok: prettier formatted Community ext tree"

# ---------- Python: ruff (unused imports + format) ------------------------
# The backend/test strip passes (01, 02) drop functions and imports with regex,
# which leaves unused imports (vd test_rpc.py: Path, bridge_module) and blank
# lines that fail `pnpm lint` / `pnpm format:check` in the Community repo.
# Use the Pro repo's ruff and run inside $DEST so the copied pyproject.toml
# config applies. --no-cache keeps .ruff_cache out of the staging tree.
RUFF_BIN="$SRC/.venv-test/bin/ruff"
if [[ ! -x "$RUFF_BIN" ]]; then
  RUFF_BIN="$(command -v ruff || true)"
fi
if [[ -z "$RUFF_BIN" ]]; then
  echo "error: ruff not found (.venv-test/bin/ruff or PATH) — run 'pnpm setup:dev' in the Pro repo first" >&2
  exit 1
fi
(
  cd "$DEST"
  "$RUFF_BIN" check . --select F401,I001 --fix --no-cache --quiet
  "$RUFF_BIN" format . --no-cache --quiet
)

echo "ok: ruff fixed + formatted Community Python tree"
