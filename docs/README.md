# Documentation index

All Sonsery Flow docs live here, grouped by topic. Pick the folder that matches
what you need.

> **Reading order tip:** if you're new, start with
> [`architecture/tabs.md`](architecture/tabs.md) (what each side-panel tab does)
> then [`architecture/automation-flow.md`](architecture/automation-flow.md)
> (how the AI ↔ watchctx loop works).

---

## Folders

### `architecture/` — how the system fits together

| Doc | Contents |
|---|---|
| [`architecture/tabs.md`](architecture/tabs.md) | Every side-panel tab: what it shows, which files implement it, Pro/Community availability |
| [`architecture/automation-flow.md`](architecture/automation-flow.md) | The AI ↔ watchctx loop end to end: detection, dedup, clipboard, bridge, dispatch, result injection |
| [`architecture/payload-request.md`](architecture/payload-request.md) | JSON **request** payload format for each tool (`shell` / `read` / `replace` / `write`) — templates for testing |
| [`architecture/payload-response.md`](architecture/payload-response.md) | JSON **response** format returned by `watchctx` for each tool (`shell` / `read` / `replace` / `write`) |

### `features/` — feature deep dives

Each file starts with a **Build:** tag telling you whether the feature ships in
Community, Pro, or both.

| Doc | Build | Contents |
|---|---|---|
| [`features/bridge-rpc.md`](features/bridge-rpc.md) | Community + Pro (git/fs Pro) | Synchronous read tools over HTTP (`/rpc`, `/subruns`, `/analytics`) |
| [`features/multi-agent.md`](features/multi-agent.md) | **Pro only** | Dev ↔ Reviewer role switch via the `switch` payload |
| [`features/diff-preview.md`](features/diff-preview.md) | **Pro only** | Preview `replace` / `write` + dangerous `shell` before applying |
| [`features/mention-files.md`](features/mention-files.md) | **Pro only** | `@`-mention files inside the chat composer |
| [`features/custom-skills.md`](features/custom-skills.md) | **Pro only** | User-defined skills (CRUD, import/export) |
| [`features/analytics.md`](features/analytics.md) | Community (overview) + Pro (sub-tabs) | Stats sub-tabs: By Tool / By AI / Timeline + CSV/JSON export |
| [`features/subrun-manager.md`](features/subrun-manager.md) | Community (core) + Pro (UI) | Track + kill shell sub-processes (`/subruns`) |

### `adapters/` — web AI adapter reference

| Doc | Contents |
|---|---|
| [`adapters/list.md`](adapters/list.md) | Full adapter list (13 in Pro, 5 in Community) + which AI to pick for which job |
| [`adapters/debugging.md`](adapters/debugging.md) | How to debug an adapter when an AI site changes its DOM |

### `dev/` — developer / contributor docs

| Doc | Build | Contents |
|---|---|---|
| [`dev/setup.md`](dev/setup.md) | Community + Pro | Contributor setup: `.venv-test/`, lint, format, typecheck, tests |
| [`dev/firefox.md`](dev/firefox.md) | **Pro only** | Firefox build + install + throttling tweaks |

### `split/` — Pro ↔ Community build process (Pro only)

Internal process docs for building the Community repo from Pro.

| Doc | Contents |
|---|---|
| [`split/0-overview.md`](split/0-overview.md) | Read first — Community/Pro boundary + architecture decision |
| [`split/1-file-classification.md`](split/1-file-classification.md) | Which files are Community, which are Pro |
| [`split/2-storage-and-pricing.md`](split/2-storage-and-pricing.md) | License storage shape, key format, pricing |
| [`split/3-workflow.md`](split/3-workflow.md) | `split:community` / `sync:community` workflows |
| [`split/4-rules.md`](split/4-rules.md) | Architecture rules that keep the split clean |
| [`split/5-checklist.md`](split/5-checklist.md) | Implementation checklist + status |
| [`split/6-community-review-workflow.md`](split/6-community-review-workflow.md) | Daily workflow for shipping Community fixes |

### `strategy/` — business & marketing (Pro only)

| Doc | Contents |
|---|---|
| [`strategy/competitive-positioning.md`](strategy/competitive-positioning.md) | Positioning vs Cursor / Claude Code |
| [`strategy/landing-page.md`](strategy/landing-page.md) | Landing-page spec |
| [`strategy/faq.md`](strategy/faq.md) | Customer-facing FAQ + objection handling |

### `community/` — Community-owned docs

Reserved for docs that only exist in the **Community repo** and must survive
every sync. `sync-community.sh` excludes this folder from the `--delete` rsync,
so hand-written files here are never overwritten.

---

## Root docs (outside `docs/`)

| File | Contents |
|---|---|
| [`../README.md`](../README.md) | Project overview + end-user quick start |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | Contribution guide |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Release notes |
| [`../SECURITY.md`](../SECURITY.md) | Security policy |
| [`../CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) | Community code of conduct |
