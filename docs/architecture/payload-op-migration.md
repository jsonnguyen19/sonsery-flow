# Payload key migration: `tool` -> `op`

## Why

Some recent model versions and harnesses use their own internal function-calling / tool vocabulary (for example DSML-style markup). A payload key named `tool` collides with that vocabulary:

- The model confuses our payload with its own native tool calls and starts emitting internal markup instead of plain JSON.
- The model may treat the payload as a file operation of its own harness and misbehave.

The fix is to rename the field that carries the action name to something neutral, while keeping the canonical action values (`shell`, `read`, `replace`, `write`) unchanged so the model still remembers them well.

> **Note:** the canonical key was first renamed `tool` -> `op`. The external names the AI
> actually sees are now configurable in `runctx/payload_schema.json` (`op` -> `action`,
> `shell` -> `run_step`, ...). See "Configurable schema" below.

## What changed

The payload key is now `op`:

```json
{ "id": 1793070337708, "op": "shell", "mode": "sequential", "commands": ["ls", "pwd"] }
```

Before:

```json
{ "id": 1793070337708, "tool": "shell", "mode": "sequential", "commands": ["ls", "pwd"] }
```

The old `tool` key is **no longer accepted** for clipboard payloads (no backward-compat shim). A payload with `tool` is rejected with `Unknown payload format. Missing 'op' field.` or ignored by the watcher.

`op` was chosen as the **canonical** key (not `action`) because `action` is already used inside RPC params (`git`, `git_write`). The external name the AI writes is configurable and is currently `action`.

## Configurable schema (external names)

Canonical names are internal and never change (`op`, `shell`, `read`, `replace`, `write`,
`commands`, `files`, `mode`). The names the AI sees are configured in
`runctx/payload_schema.json` and mapped to canonical at the parse boundary by
`runctx/schema.py::normalize_payload` (Python) and
`runctx-extension/services/payload-detector.js::normalizePayload` (extension).

Current mapping:

| Canonical | External (AI sees) |
| --- | --- |
| `op` | `action` |
| `shell` / `read` / `replace` / `write` | `run_step` / `fetch_data` / `patch_data` / `commit_data` |
| `commands` / `files` | `tasks` / `items` |
| `mode` | `strategy` |
| `sequential` / `parallel` | `sequence` / `parallel` |

To rename anything: edit `runctx/payload_schema.json`, run `python3 sync-prompts.py`
(regenerates `runctx-extension/services/payload-schema.js`), update `prompts/*.txt`,
reload the extension, restart `watchctx`.

## Single source of truth

| Side | Location |
| --- | --- |
| Backend | `runctx/constants.py` -> `PAYLOAD_KEY = "op"` |
| Extension | `runctx-extension/services/payload-detector.js` -> `PAYLOAD_KEY`, `getPayloadOp()` |
| Prompts | `prompts/*.txt` (regenerated into `runctx-extension/popup/prompts.js` by `sync-prompts.py`) |

Two places cannot import the shared constant and keep a local copy with a comment: `popup/actions-manual.js` (runs inside `executeScript`, no access to `window.__RUNCTX__`). If you change the key, update it there too.

## What did NOT change (on purpose)

- **Bridge RPC envelope** `POST /rpc` body `{ id, tool, params }`. It is an internal extension <-> bridge protocol and is never shown to an AI. `rpc._flatten_request` reads `tool` from the envelope and writes `PAYLOAD_KEY` into the flattened payload. `params` must not contain `PAYLOAD_KEY`.
- **Analytics and history rows**: the stored field `tool` (and `by_tool`) keeps its name, so existing data files stay valid.
- **Sub-run registry** field `tool`.
- Action values: `shell`, `read`, `replace`, `write`, `switch`.
- The `type: switch` alias used by the multi-agent flow.

## Files touched

- Backend: `constants.py`, `payload.py`, `dispatcher.py`, `watcher.py`, `runner.py`, `max_lines.py`, `rpc.py`.
- Extension: `payload-detector.js`, `payload-watcher.js`, `diff-preview-modal.js`, `content.js`, `popup/actions-manual.js`, `popup/prompts.js` (generated).
- Prompts: all files in `prompts/` and `scripts/split/assets/agentctx.en.txt`.
- Tests: Python tests that build or parse payloads, plus `payload-dedup.test.js`.
- Docs: README and the architecture, community, feature and adapter docs.

## Migration steps

1. Pull the change and run `./sync` (or `pnpm sync:prompts`) so `prompts.js` matches `prompts/*.txt`.
2. Reload the extension in the browser.
3. Restart `watchctx`.
4. Start a **new** chat and paste the updated prompt. Old chats still carry the old prompt and will keep producing `tool` payloads, which are now ignored.
5. Custom skills saved in the popup that contain `"tool"` must be edited by hand to `"op"`.

## Changing the key again

1. Change `PAYLOAD_KEY` in `runctx/constants.py` and in `payload-detector.js`.
2. Update the local copy in `popup/actions-manual.js`.
3. Replace the key in `prompts/*.txt` and `scripts/split/assets/agentctx.en.txt`, then run `python3 sync-prompts.py`.
4. Update the payload samples in tests and docs.
5. Verify with a search that no payload-level occurrence of the old key remains:

```bash
grep -rnE '"tool"' runctx runctx-extension prompts tests --include='*.py' --include='*.js' --include='*.txt'
```

Expected leftovers: RPC envelope, analytics/history/subruns fields, and their tests.

## Verification done

- `pytest`: 1195 passed, 9 skipped.
- `vitest`: 180 passed.
- `ruff`, `prettier` and `eslint`: clean.
- Search review: no payload-level `tool` left in `runctx/`, `runctx-extension/`, `prompts/`, or the payload tests.
