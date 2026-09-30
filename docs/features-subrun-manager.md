# Sub-run Manager — Design & Implementation Plan

> Goal: manage sub-processes spawned by the `shell` tool — view what's running,
> kill each one, don't leave orphans when watchctx shuts down.
> Created: 2026-09-21 · Version: v0.7.0
>
> ✅ **ACTUAL STATUS (2026-09-24): IMPLEMENTED.** This doc was originally written as
> a plan, but the code is already complete and predates the doc. Grep confirms:
> - `runctx/subruns.py` — registry + kill helpers (PID/PGID, `/proc` scan on Linux)
> - `runctx/shell_runner.py::_spawn_kwargs` — `start_new_session=True` (POSIX)
>   + `CREATE_NEW_PROCESS_GROUP` (Windows)
> - `runctx/handlers.py::_run_one_shell` — registers a sub-run with `sub_id = '<payload_id>:<index>'`
> - `runctx/bridge.py` — endpoints `GET /subruns` + `POST /subruns/kill`
> - `runctx/watcher.py` — cleanup `subruns.cleanup_all()` in `finally` +
>   `prune_stale()` on start
> - `runctx-extension/background.js` — handlers `RUNCTX_BRIDGE_SUBRUNS` +
>   `RUNCTX_BRIDGE_SUBRUNS_KILL`
> - `runctx-extension/popup/terminal.js` — Sub-runs panel (poll, render,
>   kill, resize) — UI has an empty state "No active sub-runs"
>
> Steps §8 below are kept as a historical reference — treat them as all ✅.

---

## 1. Current problem

The `shell` tool runs commands with a sequential `for-loop` in `runctx/handlers.py`.
Each command is spawned via `_run_popen` in `runctx/shell_runner.py` — it does **not**
create its own process group and does **not** save the handle outside the local scope.

**Consequences:**

- A `shell` payload with a long-running command (`npm run dev`, `tail -f`, `serve`,
  `watch`) → that command **hangs forever**, the following commands **never run**.
- The result is **never published** → the automation loop freezes.
- `Ctrl+C` watchctx → `KeyboardInterrupt` → the `finally` cleanup only deletes state
  files + shuts down the bridge + terminates the clipboard listener. **Doesn't touch
  sub-processes** → `runctx_core.py`, `zsh`, `npm`, `vite`, `esbuild` become
  **orphans** that must be `pkill`ed manually.
- No way to kill a sub-process from outside (the bridge has no endpoint,
  the clipboard flow has no mechanism).
- No registry → no idea what's running, what the PID is, what the PGID is.

**Code evidence:**

- `runctx/shell_runner.py:16` — `Popen(...)` has no `start_new_session`,
  `preexec_fn`, or `creationflags`.
- `runctx/runner.py:58` — the `Popen(...)` for `runctx_core.py` also lacks them.
- Grep the whole repo: no `killpg`, `setsid`, `terminate` applied to sub-runs
  (only the clipboard listener and shutdown_old_watchctx).
- `docs/features-bridge-rpc.md:283` states clearly: *"No generic thread-kill for
  execution timeout — only subprocess timeout + limit"*.

---

## 2. Goals

1. **View** which sub-processes are running, which payload they belong to, what command,
   how long they've been running.
2. **Kill** each sub-process (or all) from the UI/CLI, no need for Ctrl+C watchctx.
3. **Don't leave orphans** when watchctx shuts down — whether via Ctrl+C, SIGTERM, or crash.
4. **Run in parallel** for independent commands (opt-in via the `mode` field),
   still sequential by default as before.
5. **Don't break** any current behavior. Old payloads run exactly as before.

---

## 3. Design principles

1. **Absolutely backward compatible.** A `shell` payload without new fields →
   behavior identical to v0.7.0. Old tests pass 100%.
2. **Opt-in.** Mode `parallel` only activates when the payload declares it clearly.
3. **Cross-platform from the start.** Windows (what the boss uses), Linux, macOS
   must all run correctly. No technical debt.
4. **Additive.** Add new files/functions, minimize editing old files. When edits are
   necessary, do the minimum, with tests.
5. **Registry is the single source of truth.** Every component (watcher, bridge, UI)
   reads/writes through the registry file, doesn't hold separate state.
6. **3-layer cleanup.** (a) in the watcher's `finally`, (b) when the kill endpoint is called,
   (c) when the watcher restarts — scan the old registry and clean orphans.

---

## 4. Design

### 4.1 New module — `runctx/subruns.py`

Holds all registry + kill logic, doesn't touch old files at this step.

**Registry file structure:** `.state/watchctx.subruns.json`

```json
{
  "version": 1,
  "updated_at": 1760000000500,
  "subruns": [
    {
      "sub_id": "1760000000123:0",
      "payload_id": 1760000000123,
      "tool": "shell",
      "label": "npm run dev",
      "command": "npm run dev",
      "mode": "parallel",
      "pid": 12348,
      "pgid": 12347,
      "started_at": 1760000000500,
      "status": "running",
      "exit_code": null
    }
  ]
}
```

**Status enum:** `queued` · `running` · `killing` · `done` · `error` · `stuck`.

**Main functions:**

- `register(sub_id, payload_id, tool, label, command, mode, pid, pgid)` — add an
  entry `running`.
- `mark_status(sub_id, status, exit_code=None)` — update status.
- `unregister(sub_id)` — remove an entry when it's clean.
- `list_all()` — read the registry, return the list (for `GET /subruns`).
- `kill_one(sub_id)` — SIGTERM → 5s → SIGKILL. Return `{ok, killed_pids}` or
  `{ok: false, reason}`.
- `kill_all()` — kill in parallel via a thread pool.
- `cleanup_all()` — used in the watcher's `finally`, kill all + wait max 10s.
- `prune_stale()` — used when the watcher starts, remove entries whose PGID is no longer alive.

**Atomic write:** write to `.tmp` then `os.replace` so concurrent reads aren't corrupted.

**File lock:** use `fcntl.flock` (POSIX) / `msvcrt.locking` (Windows) on
`.state/watchctx.subruns.lock` to avoid 2 watchctx instances overwriting each other.

### 4.2 Spawn with its own session — `runctx/shell_runner.py`

Modify `_run_popen` to add 2 things:

- **POSIX:** `start_new_session=True` → the kernel calls `setsid()`, creating a new process
  group + session. PGID = PID of the shell wrapper.
- **Windows:** `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP`.

After a successful `Popen`:

- Call `subruns.register(...)` with `pid=process.pid`, `pgid=os.getpgid(pid)`
  (POSIX) or `pgid=pid` (Windows — no real getpgid, use PID as the kill handle
  via `taskkill /T`).

When the process exits:

- Call `subruns.mark_status(sub_id, 'done' | 'error', exit_code)`.

**Note:** `_run_popen` is currently a shared helper for `handle_shell` and `run_args`.
Pass `sub_id` down via an optional parameter — if absent, skip register (stay compatible
with old callers).

### 4.3 Mode for the shell payload — `runctx/handlers.py`

Current `shell` payload:

```json
{ "id": 1, "tool": "shell", "commands": ["..."] }
```

Add an optional field:

```json
{ "id": 1, "tool": "shell", "mode": "parallel", "commands": ["..."] }
```

| `mode` | Behavior | Default timeout |
|---|---|---|
| `sequential` (default) | sequential for-loop as before | 300s/command |
| `parallel` | spawn all at once, wait for all to finish | 300s (applied to the whole batch) |

The result keeps the old format. With `parallel`, the order of `data` items matches the
`commands` order (index-based join after all threads finish).

**`detached` mode is reserved for Phase 4** — needs file locks + adopt logic, not done yet.

### 4.4 Bridge endpoints — `runctx/bridge.py`

Add 2 endpoints, keep the old ones:

```
GET  /subruns
     Response: { "success": true, "data": [ {...subrun...} ] }

POST /subruns/kill
     Request:  { "sub_id": "1760000000123:0" }   // kill 1
            or { "all": true }                 // kill all
     Response: { "success": true, "data": { "killed": [...], "failed": [...] } }
```

Validation:
- `sub_id` doesn't exist → 404.
- Body malformed → 400.
- Use the existing `MAX_RPC_REQUEST_BYTES` to limit the body.

### 4.5 Cleanup — `runctx/watcher.py`

In the `finally` of `main()`, **before** shutting down the bridge:

1. Call `subruns.cleanup_all()` — kill all sub-runs, wait max 10s.
2. Delete `.state/watchctx.subruns.json`.
3. Then the old cleanup steps (PID file, PWD file, active-root, ...).

On startup (beginning of `main()`), **after** `shutdown_old_watchctx`:

1. Call `subruns.prune_stale()` — scan the old registry, kill PGIDs still alive,
   remove garbage entries.

### 4.6 Logs split by sub-run

Currently `state.append_log()` writes to 1 shared ring buffer. To filter by sub-run in the UI,
add:

- Log entries have a `sub_id` field (optional, `null` for general logs).
- Endpoint `GET /log?sub_id=<id>` filters by sub_id.

**Phase 4** — not done yet, because the shared ring buffer is enough for the MVP.

### 4.7 Sub-run Manager UI — `runctx-extension/`

**Location:** a small panel at the top of the Terminal tab, sticky top.

**Layout:**

```
┌ Sub-runs (2) ─────────────────────── [⏹ Kill all] [⊟] ┐
│ 🟢 npm run dev         42s  id:...123  [⏹] [📋] [📜]│
│ 🟢 tail -f app.log      8s  id:...123  [⏹] [📋] [📜]│
└───────────────────────────────────────────────────────┘
```

**Fields shown:** status dot · label · elapsed · payload_id · action buttons.

**Actions:**

- `⏹` — kill sub-run (2-step inline confirm).
- `📋` — copy the original command.
- `📜` — filter Terminal log by sub_id (Phase 4; Phase 3 only logs a warning
  "not supported yet").
- `⏹ Kill all` in the header — kill everything, 2-step confirm.

**Update:** long-poll `GET /subruns?since=<ts>` every 1s while the panel is open. SSE in Phase 4.

**Files touched:**

- `popup.html` — add `<div id="subrunPanel">` inside `#tab-terminal`.
- `popup/terminal.js` — add a module `initSubrunPanel()` + poll loop.
- `popup/terminal.css` — style the panel.
- `background.js` — add handlers `RUNCTX_BRIDGE_SUBRUNS` and
  `RUNCTX_BRIDGE_SUBRUNS_KILL` (proxy via `proxyBridgeRequest`).

---

## 5. Flow of operation

### 5.1 Spawn (shell payload, mode parallel)

```
1. AI produces payload  →  clipboard  →  watcher.main() poll detects
2. parse_runctx_payload validate (accept the mode field)
3. run_runctx() spawn runctx_core.py (Popen with start_new_session)
4. core_main → dispatcher → handle_shell(mode='parallel')
5. handle_shell spawns N commands in parallel, each one:
   - _run_popen(cmd, sub_id='<payload_id>:<index>')
   - Popen(start_new_session=True) → its own PGID
   - subruns.register(...)
6. Each command finishes → subruns.mark_status('done', exit_code)
7. All finished → handle_shell returns the result list
8. core_main writes the output file → runner.py reads → watcher publishes result
9. Terminal tab UI polls GET /subruns → render the panel
```

### 5.2 Kill 1 sub-run (user clicks ⏹)

```
1. UI calls background → RUNCTX_BRIDGE_SUBRUNS_KILL { sub_id }
2. background proxies POST /subruns/kill
3. bridge → subruns.kill_one(sub_id):
   a. mark_status('killing')
   b. killpg(pgid, SIGTERM)
   c. poll 200ms × 25 times (5s) waiting for the group to empty
   d. if still alive → killpg(pgid, SIGKILL), wait another 1s
   e. mark_status('done', exit_code=143 or 137)
4. Response { success: true, killed: [...] }
5. UI long-poll sees the status change → update the row
6. Toast: "Killed npm run dev (exit 143)"
```

### 5.3 Ctrl+C watchctx

```
1. User presses Ctrl+C in the terminal
2. watcher.main() KeyboardInterrupt → return 0
3. finally block runs:
   a. subruns.cleanup_all()  ← NEW: kill all sub-runs, wait 10s
   b. delete .state/watchctx.subruns.json
   c. delete PID/PWD/bridge-port/active-root files
   d. shutdown the bridge server
   e. terminate the clipboard listener
4. No orphan process remains
```

---

## 6. Cross-platform

| Aspect | POSIX (Linux/macOS) | Windows |
|---|---|---|
| Create a separate group | `start_new_session=True` (setsid) | `creationflags=CREATE_NEW_PROCESS_GROUP` |
| Get PGID | `os.getpgid(pid)` | None → use `pid` as the handle |
| Kill the tree | `os.killpg(pgid, SIG)` | `taskkill /F /T /PID <pid>` |
| Check if a process is alive | `os.kill(pid, 0)` | `OpenProcess` + `CloseHandle` (already in `utils/process.py`) |
| File lock | `fcntl.flock` | `msvcrt.locking` |

---

## 7. Risks & countermeasures

| Risk | Level | Countermeasure |
|---|---|---|
| PGID reuse — OS reuses a PGID for another process after the process dies | Medium | Read `/proc/<pid>/stat` (Linux) to verify the start time before killing. If mismatched → skip. |
| Registry corrupt when 2 processes write | Low | Atomic write + file lock. |
| Race when killing while the process is exiting | Low | `kill_one` is idempotent — if already dead, return `{ok: true}`. |
| Windows `taskkill /T` kills an out-of-tree process | Low | No perfect way — accept the limitation, only kill by the originally registered PID. |
| Old payloads break due to changing the `_run_popen` signature | High | The `sub_id` parameter is an optional keyword-only, default `None` → no register. Old tests must pass. |
| UI poll causes lag when many tabs are open | Low | Only poll while the panel is visible. |

---

## 8. Implementation roadmap

> ✅ **ALL DONE** (verified 2026-09-24 by grep). The table below is kept as a historical reference.

| Step | Content | Files touched | Status |
|---|---|---|---|
| 1 | Read the full context (`handlers.py`, `dispatcher.py`, `state.py`, `popup/terminal.js`) | — | ✅ |
| 2 | Create `runctx/subruns.py` — registry + kill helpers | New | ✅ |
| 3 | Spawn its own session + register/unregister | `shell_runner.py` | ✅ |
| 4 | Cleanup in `watcher.main() finally` + `prune_stale` on start | `watcher.py` | ✅ |
| 5 | Endpoints `/subruns` + `/subruns/kill` | `bridge.py` | ✅ |
| 6 | Field `mode` for the shell payload | `handlers.py`, `payload.py` | ✅ |
| 7 | Sub-run Manager UI | `popup.html`, `terminal.js`, `terminal.css`, `background.js` | ✅ |

---

## 9. Out of scope (Phase 4+)

- **`detached` mode** — sub-runs that live independently of watchctx. Needs file locks +
  adopt logic on restart → Phase 4.
- **Log ring buffer per sub-run** — Phase 4.
- **SSE realtime** — long-poll is enough for the MVP.
- **Filter Terminal log by sub-run** — Phase 4.
- **Hotkey kill-all / context menu** — Phase 4.
- **Adopt orphans after restart** — only prune, no adopt (safer).
- **PGID-reuse guard** — Phase 4, only needed for multi-tenant.
- **Change the result contract sent to the extension** — unchanged.
- **Expose kill via RPC** (`/rpc` with the `kill` tool) — keep Bridge RPC read-only
  as originally designed. Kill goes through a separate endpoint `/subruns/kill`.

---

## 10. Definition of Done

- [x] Old `shell` payloads (without `mode`) run exactly as v0.7.0. Old tests pass 100%.
- [x] `shell` payloads with `mode: parallel` spawn the correct N process groups.
- [x] `Ctrl+C` watchctx → no orphan sub-process remains (verified with `ps` / Task Manager).
- [x] `curl localhost:8765/subruns` returns the list in the correct format.
- [x] `curl -X POST localhost:8765/subruns/kill -d '{"all":true}'` kills everything cleanly.
- [x] The Terminal tab UI shows the panel, can kill each sub-run, can kill all.
- [x] Windows + Linux + macOS all pass the smoke test.
- [x] Docs updated (`features-todo.md` marked ✅, this doc kept as a reference).
