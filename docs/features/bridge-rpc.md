# Bridge RPC — synchronous read tools over HTTP

> Lets the extension ask the backend directly (e.g. "give me git status") and get
> the result immediately, instead of only polling the clipboard result.
>
> **Build:** Community + Pro (the git/fs/roots tools are Pro only; the history
> tools ship in both).
>
> This doc reflects the current code.

---

## 1. Why

The clipboard loop is one-way and async. Some UI actions (the Project tab) need
immediate, typed answers — `git status`, `ls`, file content, search results.
Bridge RPC is a **request/response** endpoint on the same HTTP server that
already serves `/result` and `/log`.

RPC **never** touches the clipboard and never waits for `watchctx`'s watcher
loop. It runs synchronously in the bridge's HTTP thread pool.

---

## 2. Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/rpc` | One RPC request → one JSON response |
| `GET` | `/subruns` | List active shell sub-runs |
| `POST` | `/subruns/kill` | Kill a sub-run by id |
| `GET` | `/analytics` | Aggregate payload analytics (Pro) |
| `POST` | `/analytics/origin` | Set the current AI attribution (Pro) |
| `GET` | `/analytics/export?format=csv\|json` | Export analytics (Pro) |
| `POST` | `/analytics/reset` | Reset analytics (Pro) |
| `GET` | `/result` / `POST` `/result/consume` | Latest result for the clipboard loop |
| `GET` | `/log?since=&limit=` | watchctx stdout/stderr tail |
| `GET` | `/state` | watchctx pwd / active root / bridge port |
| `POST` | `/shutdown` | Stop the watcher |

---

## 3. Request / response shape

`POST /rpc` body:

```json
{
  "id": 1234567890,
  "tool": "git",
  "params": { "action": "status" }
}
```

`runctx/rpc.py::_flatten_request` validates:

- `id` must be an integer (not bool).
- `tool` must be a non-empty string.
- `params` (optional) must be an object; it **must not** contain `id` or `tool`
  (those are reserved — this is why history lookup uses `payload_id`, not `id`).
- `tool` must be in the `RPC_TOOLS` whitelist in `runctx/constants.py`.
- Every `path` in params is validated against the active root (or the package
  root when `params.root == "package"`):
  - must be relative, no `..`, no excluded dirs (`.git`, `node_modules`, …),
  - after `resolve()` must stay inside the root.

Response:

```json
{ "id": 1234567890, "success": true, "data": [ ... ], "error": null }
```

HTTP status codes:

| Status | Meaning |
|---|---|
| `400` | malformed request / override attempt / invalid path |
| `403` | tool not in the `RPC_TOOLS` whitelist |
| `200` | request accepted — check `success` for tool-level failure |

---

## 4. RPC tool whitelist

The whitelist lives in `runctx/constants.py` (`RPC_TOOLS`). It is one
registry shared by `rpc.py` (dispatch gate), the split verify step
(`scripts/split/12-verify.sh`), and the client wrappers.

Tools currently allowed:

| Tool | Purpose |
|---|---|
| `git` | `status`, `diff`, `log`, `branch`, `show`, `stash-list`, `stash-show` |
| `git_write` | `stage`, `unstage`, `discard`, `stage-all`, `unstage-all`, `discard-all` |
| `stat` | File metadata |
| `list` | Non-recursive directory listing |
| `tree` | Recursive directory listing |
| `search` | Filename glob (`mode=name`) or content grep (`mode=content`) |
| `grep` | Alias for `search` with `mode=content` |
| `roots` | List available roots / workspaces |
| `git_root` | Set the active git root |
| `get_history` | Page through payload history |
| `get_history_detail` | One history row (needs `payload_id`, optional `ts`) |
| `clear_history` | Wipe the history file |
| `set_history_cap` | Change the history cap |

All of these are **Pro** in the shipped build; the Community split removes the
handlers (`runctx/tools/*`, `runctx/analytics.py`) and the corresponding client
wrappers in `services/rpc-client.js`, so the Community RPC surface is limited to
the history tools.

---

## 5. Client side

`services/rpc-client.js` (`window.__RUNCTX__.RpcClient`) is a thin wrapper
around `HttpBridgeTransport.callRpc(tool, params)`. It exposes one generic
`call()` plus a named wrapper per tool.

`background.js` proxies the HTTP call (`RUNCTX_BRIDGE_RPC`) so the content
script / popup never fetch localhost directly (avoids PNA and keeps the port
resolution in one place — see `background.js::resolveBridgePort`).

---

## 6. Split behaviour

- Community build: `rpc-client.js` keeps only the history wrappers; the
  `git*` / `stat` / `list` / `tree` / `search` / `grep` / `roots` / `git_root`
  wrappers are stripped by `03-copy-extension.sh` + `06-strip-manifest-and-adapters.sh`.
- Backend: `runctx/tools/` and `runctx/analytics.py` are deleted, and the
  wiring in `dispatcher.py` / `constants.py` / `bridge.py` / `rpc.py` is
  stripped by `02-strip-backend-pro.sh`.
- `scripts/split/12-verify.sh` asserts the Community `RPC_TOOLS` and
  `_TOOL_HANDLERS` no longer include any of the Pro-only tool names, and that
  the Community backend does not import `runctx.tools`.
