# scripts/split/ — Community build pipeline modules

This folder holds the sub-modules of `scripts/split-community.sh`. Each file is
an **independent feature cluster**, readable on its own to understand what it
strips/copies without reading the whole pipeline.

## Env contract (set by `lib.sh`)

| Variable | Meaning |
|---|---|
| `SRC` | Absolute path to the Pro repo root |
| `DEST` | Staging dir (tmp) — where the build writes |
| `FINAL_DEST` | Path to the final destination Community repo |
| `EXT` | `$DEST/runctx-extension` (convenience) |
| `STAGE` | Alias of `$DEST` |

Every module runs under `set -euo pipefail` inherited from the orchestrator, and must **not**
redeclare the variables above.

## Module order

| # | Module | Feature cluster |
|---|---|---|
| 00 | `00-skeleton.sh` | Create a clean staging dir |
| 01 | `01-copy-backend.sh` | Copy backend Python + patch the test suite (`test_rpc`, `test_root`) + patch `sync-prompts.py` |
| 02 | `02-strip-backend-pro.sh` | Strip `analytics.py`, package `runctx/tools/` (Pro RPC handlers), the ANALYTICS section in constants, and dispatcher/bridge/rpc/root/watcher wiring |
| 03 | `03-copy-extension.sh` | Copy repo meta + extension tree, delete Pro files, regen `prompts.js`, strip mobile remote from `scripts/setup.py` / `about.py` / `README.md` / `vitest.config.js` |
| 04 | `04-strip-popup-html.sh` | Strip Pro blocks from `popup.html` (tabs, Stats analytics, License, Mobile, Diff Preview) |
| 05 | `05-strip-actions.sh` | Strip Pro wiring from `actions-inject.js`, `popup.js`, `settings.js` |
| 06 | `06-strip-manifest-and-adapters.sh` | Strip Pro hosts/adapters/mention from `manifest.json` + `helpers.js` |
| 07 | `07-strip-background.sh` | Strip Pro subsystems from `background.js` (analytics, subruns, chat-fetch DeepSeek, switch-tab, mobile) + strip chat-scrape + IndexedDB reader from `content.js` + `payload-watcher.js` |
| 08 | `08-strip-content-and-plan.sh` | Strip `@MENTION` from `content.js`, dev/reviewer branch, license importScripts, plan comments, neutralize the "Pro repo / split tooling" comment in shared files |
| 09 | `09-strip-tab-role.sh` | Strip Tab Role (multi-agent switch) from popup + background + content + services |
| 10 | `10-rebrand-readme.sh` | Rebrand the README for Community |
| 11 | `11-format.sh` | Run prettier --write on the Community ext tree |
| 12 | `12-verify.sh` | Verify no Pro reference remains (identifiers, RPC tools, ANALYTICS const, mobile in ext + setup scripts, tab count) |
| 13 | `13-prune-cache.sh` | Prune `__pycache__` / `.pyc` |
| 14 | `14-swap-and-report.sh` | Swap staging into the destination + marker + report |

## Debugging a single module

You can source `lib.sh` + a module directly to run it standalone:

```bash
SRC="$(pwd)" bash -c 'source scripts/split/lib.sh; DEST=$STAGE EXT=$DEST/runctx-extension source scripts/split/00-skeleton.sh'
```

## When adding a new Pro feature

1. Determine which cluster the feature belongs to (backend / popup / background / role ...).
2. Add the strip block to the right module (`02`, `04`...`09`) — **don't** create a new module unless the feature is an independent cluster.
3. Add the identifier to `pro_identifiers` in `12-verify.sh` so the build fails if the strip misses.
4. Update `docs/split/1-file-classification.md` if there's a new file.
