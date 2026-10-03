#!/usr/bin/env bash
# ============================================================
# split/03c-copy-docs.sh — Copy `docs/` into the Community build
# and prune Pro-only docs.
# ============================================================
# Runs right after 03b-seed-community-prompts.sh.
#
# What ships to the Community repo:
#   docs/README.md              (rewritten for Community — see below)
#   docs/architecture/**        (shared)
#   docs/features/**            (shared; per-file Build: tags already say
#                                "Pro only" — those files stay, the tag tells
#                                the reader the feature isn't in this build)
#   docs/adapters/**            (shared)
#   docs/dev/setup.md           (shared)
#   docs/community/**           (Community-owned; seeded empty)
#
# What is DELETED from the Community build:
#   docs/split/**               (internal Pro/Community build process)
#   docs/strategy/**            (pricing + competitor + landing copy)
#   docs/dev/firefox.md         (Community does not ship the Firefox build)
#
# `sync-community.sh` excludes `docs/community/` from the --delete rsync, so
# the Community repo can grow its own docs without them being wiped.
#
# See docs/split/1-file-classification.md and docs/split/3-workflow.md.

set -euo pipefail

# $SRC / $DEST are provided by lib.sh via split-community.sh.
if [[ -d "$SRC/docs" ]]; then
  mkdir -p "$DEST/docs"
  # Copy everything, then prune. Simple + robust against new files.
  cp -R "$SRC/docs/." "$DEST/docs/"
fi

# ---------- Prune Pro-only docs ------------------------------------------
rm -rf "$DEST/docs/split"
rm -rf "$DEST/docs/strategy"
rm -f  "$DEST/docs/dev/firefox.md"

# ---------- Rewrite docs/README.md for Community --------------------------
# The Pro index links to docs/split/**, docs/strategy/**, docs/dev/firefox.md
# which no longer exist in this build. Replace the whole index with a short
# Community-facing version that only links to the docs that DO exist.
if [[ -f "$DEST/docs/README.md" ]]; then
  cat > "$DEST/docs/README.md" <<'MD'
# Documentation index

All Sonsery Flow docs live here, grouped by topic.

> **Reading order tip:** if you're new, start with
> [`architecture/tabs.md`](architecture/tabs.md) (what each side-panel tab does)
> then [`architecture/automation-flow.md`](architecture/automation-flow.md)
> (how the AI ↔ watchctx loop works).

---

## Folders

### `architecture/` — how the system fits together

| Doc | Contents |
|---|---|
| [`architecture/tabs.md`](architecture/tabs.md) | Every side-panel tab: what it shows, which files implement it |
| [`architecture/automation-flow.md`](architecture/automation-flow.md) | The AI ↔ watchctx loop end to end |
| [`architecture/payload-response.md`](architecture/payload-response.md) | JSON response format returned by `watchctx` |

### `features/` — feature deep dives

Each file starts with a **Build:** tag. Files tagged *Pro only* describe
features that are **not** in this Community build — kept as reference.

| Doc | Build | Contents |
|---|---|---|
| [`features/bridge-rpc.md`](features/bridge-rpc.md) | Community + Pro | Synchronous read tools over HTTP |
| [`features/analytics.md`](features/analytics.md) | Community (overview) + Pro | Stats sub-tabs |
| [`features/subrun-manager.md`](features/subrun-manager.md) | Community (core) + Pro | Shell sub-process registry |
| [`features/multi-agent.md`](features/multi-agent.md) | Pro only | Dev ↔ Reviewer switch |
| [`features/diff-preview.md`](features/diff-preview.md) | Pro only | Preview changes before applying |
| [`features/mention-files.md`](features/mention-files.md) | Pro only | `@`-mention files in the composer |
| [`features/custom-skills.md`](features/custom-skills.md) | Pro only | User-defined skills |

### `adapters/` — web AI adapter reference

| Doc | Contents |
|---|---|
| [`adapters/list.md`](adapters/list.md) | Adapter list + which AI to pick for which job |
| [`adapters/debugging.md`](adapters/debugging.md) | How to debug an adapter when an AI site changes |

### `dev/` — developer / contributor docs

| Doc | Contents |
|---|---|
| [`dev/setup.md`](dev/setup.md) | Contributor setup: lint, format, typecheck, tests |

### `community/` — Community-owned docs

Docs that only exist in this repo. Never overwritten by a sync.

---

## Root docs (outside `docs/`)

| File | Contents |
|---|---|
| [`../README.md`](../README.md) | Project overview + quick start |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | Contribution guide |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Release notes |
| [`../SECURITY.md`](../SECURITY.md) | Security policy |
| [`../CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) | Code of conduct |
MD
fi

# ---------- Ensure docs/community/ exists (Community-owned) ----------------
mkdir -p "$DEST/docs/community"
touch "$DEST/docs/community/.gitkeep"
