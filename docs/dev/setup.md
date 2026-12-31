# Dev Setup

This document is for **contributors / developers** working on Sonsery Flow itself.
If you just want to *use* the tool, see the [Setup (end-user)](../README.md#setup-end-user)
section in the README instead.

## TL;DR

```bash
pnpm install       # Install dev deps (husky pre-commit hook auto-installs via "prepare")
pnpm setup:dev     # Create .venv-test/, install requirements-dev.txt
pnpm check         # lint + format check + typecheck + test
```

## What `pnpm setup:dev` does

Runs `scripts/setup-dev.sh`, which:

- Creates a dedicated **`.venv-test/`** virtualenv (separate from the end-user `venv/`).
- Installs dev tooling from `requirements-dev.txt`: `pytest`, `ruff`, `basedpyright`,
  `pyyaml`, `requests`.

It does **not** create the `run` / `sync` / `run-mobile` wrappers — those belong to
end-user setup (`pnpm run setup`).

### PyPI mirror

`setup-dev.sh` defaults to the **Aliyun mirror** (faster than the original PyPI in VN).
Override with the `PIP_INDEX_URL` env var:

```bash
# Use the original PyPI
PIP_INDEX_URL=https://pypi.org/simple/ bash scripts/setup-dev.sh

# Turn off the mirror (equivalent to the original PyPI)
PIP_INDEX_URL="" bash scripts/setup-dev.sh
```

## Pre-commit hook

`pnpm install` triggers husky's `prepare` script, which installs the pre-commit hook.
On every commit (via husky + lint-staged) it automatically runs:

- **ESLint + Prettier** for JS / CSS / HTML files under `runctx-extension/`
- **ruff check + format** for staged `.py` files

## Commands

All dev commands are defined in `package.json`:

| Command | What it does |
|---|---|
| `pnpm lint` | ruff check (Python) |
| `pnpm lint:fix` | ruff check --fix |
| `pnpm lint:js` | ESLint on `runctx-extension/` + `mobile/` |
| `pnpm format` | ruff format (Python) |
| `pnpm format:check` | ruff format --check |
| `pnpm format:js` | Prettier write on extension assets |
| `pnpm format:js:check` | Prettier check |
| `pnpm typecheck` | basedpyright |
| `pnpm test` | pytest suite (`tests/python/`) |
| `pnpm test:js` | vitest |
| `pnpm check` | lint + lint:js + format:check + format:js:check + typecheck + test (**does not** run `test:js`) |
| `pnpm check:py` | Python-only gate (skip JS) |
| `pnpm check:js` | JS-only gate (lint:js + format:js:check) |

> `pnpm check` does **not** include `pnpm test:js`. Run `pnpm test:js`
> separately when a change touches `runctx-extension/**` logic covered by vitest.

Run `pnpm check` (plus `pnpm test:js` when relevant) before opening a PR — that
is what CI enforces.

## End-user vs Dev setup

| | `pnpm run setup` (end-user) | `pnpm setup:dev` (dev) |
|---|---|---|
| Audience | End-user | Contributor |
| Venv | `venv/` | `.venv-test/` |
| Deps | `requirements.txt` | `requirements-dev.txt` |
| `run` / `sync` wrappers | Yes | No |
| Script | `scripts/setup.py` | `scripts/setup-dev.sh` |

See [`scripts/README.md`](../../scripts/README.md) for the full breakdown of each script.
