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
| [`architecture/tabs.md`](architecture/tabs.md) | Every side-panel tab: what it shows, which files implement it |
| [`architecture/automation-flow.md`](architecture/automation-flow.md) | The AI ↔ watchctx loop end to end: detection, dedup, clipboard, bridge, dispatch, result injection |
| [`architecture/payload-request.md`](architecture/payload-request.md) | JSON **request** payload format for each tool (`shell` / `read` / `replace` / `write`) — templates for testing |
| [`architecture/payload-response.md`](architecture/payload-response.md) | JSON **response** format returned by `watchctx` for each tool (`shell` / `read` / `replace` / `write`) |

### `features/` — feature deep dives

| Doc | Contents |
|---|---|
| [`features/bridge-rpc.md`](features/bridge-rpc.md) | Synchronous read tools over HTTP (`/rpc`, `/subruns`, `/analytics`) |
| [`features/multi-agent.md`](features/multi-agent.md) | Dev ↔ Reviewer role switch via the `switch` payload |
| [`features/diff-preview.md`](features/diff-preview.md) | Preview `replace` / `write` + dangerous `shell` before applying |
| [`features/mention-files.md`](features/mention-files.md) | `@`-mention files inside the chat composer |
| [`features/custom-skills.md`](features/custom-skills.md) | User-defined skills (CRUD, import/export) |
| [`features/analytics.md`](features/analytics.md) | Stats sub-tabs: By Tool / By AI / Timeline + CSV/JSON export |
| [`features/subrun-manager.md`](features/subrun-manager.md) | Track + kill shell sub-processes (`/subruns`) |
| [`features/accounts.md`](features/accounts.md) | Track usage limits per account and pick the next one |

### `adapters/` — web AI adapter reference

| Doc | Contents |
|---|---|
| [`adapters/list.md`](adapters/list.md) | Full adapter list + which AI to pick for which job |
| [`adapters/debugging.md`](adapters/debugging.md) | How to debug an adapter when an AI site changes its DOM |

### `dev/` — developer / contributor docs

| Doc | Contents |
|---|---|
| [`dev/setup.md`](dev/setup.md) | Contributor setup: `.venv-test/`, lint, format, typecheck, tests |
| [`dev/firefox.md`](dev/firefox.md) | Firefox build + install + throttling tweaks |

### `community/` — Community-owned docs

Reserved for community-owned docs. Hand-written files here are never
overwritten by generated content.

---

## Root docs (outside `docs/`)

| File | Contents |
|---|---|
| [`../README.md`](../README.md) | Project overview + end-user quick start |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | Contribution guide |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Release notes |
| [`../SECURITY.md`](../SECURITY.md) | Security policy |
| [`../CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) | Community code of conduct |
