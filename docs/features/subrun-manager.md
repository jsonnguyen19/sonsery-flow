# Sub-run Manager — running shell sub-processes

> Manage sub-processes spawned by the `shell` tool: see what is running, kill
> them individually, avoid orphans when `watchctx` exits.
>
> **Build:** Community (registry + bridge cleanup) + Pro (Terminal-tab UI).
>
> This doc reflects the current code (`runctx/subruns.py`,
> `runctx/platform/*`).

---

## 1. Overview

Each command in a `shell` payload that has an `id` is registered as a
**sub-run** under `sub_id = '<payload_id>:<index>'`. The registry is exposed
over the HTTP bridge so the extension can list and kill them.

Registry file: `.state/watchctx.subruns.json` — atomic write + file lock
(`runctx.platform.lock`). The module only orchestrates; all
cross-platform process primitives (kill, pid-alive, process-group) live in
`runctx.platform.*`.

---

## 2. Public API

`runctx/subruns.py` exposes:

| Function | Purpose |
|---|---|
| `register` | Add a sub-run entry when a command starts |
| `mark_status` | Update state (`running` / `done` / `failed` / `killed`) |
| `unregister` | Remove an entry when the command finishes cleanly |
| `list_all` / `get_one` | Read the registry |
| `kill_one` / `kill_all` | Signal a specific / all sub-runs |
| `cleanup_all` | Called in `watcher.py`'s `finally` — kill everything still running |
| `prune_stale` | Called on watcher start — drop entries whose process is gone |

Registry writes use `_FileLock` (POSIX `fcntl.flock`, Windows
`msvcrt.locking`) and are best-effort: if the lock cannot be acquired within a
short timeout, the write proceeds anyway (rare races are acceptable).

---

## 3. Process isolation

When spawning a shell command (`shell_runner.py::_spawn_kwargs`):

- **POSIX** — `start_new_session=True` puts the process in its own session, so
  a kill can target the whole process group.
- **Windows** — `CREATE_NEW_PROCESS_GROUP`; kill uses the platform wrapper
  (`runctx/platform/process.py`) which maps `SIGTERM` / `SIGKILL` to the
  Windows equivalents.

This is what lets `kill_one` terminate the full tree of a running command, not
just the direct child.

---

## 4. Bridge endpoints

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/subruns` | `{ success: true, data: subruns.list_all(), error: null }` |
| `POST` | `/subruns/kill` | Kill by `sub_id`; returns `{ ok, killed }` |

Kill is two-stage: `SIGTERM` first, then `SIGKILL` after `KILL_GRACE_SECONDS` if
the process is still alive; `KILL_FINAL_WAIT` bounds the total wait.

---

## 5. Watcher lifecycle

- **Start** — `prune_stale()` removes registry entries whose PID/PGID is no
  longer alive (e.g. after a crash / reboot).
- **Run** — each `shell` command with a `payload_id` gets a `sub_id` and is
  registered before spawn, updated on exit.
- **Shutdown** — `cleanup_all()` in `watcher.py`'s `finally` kills everything
  still running so no orphan sub-runs survive `watchctx`.

---

## 6. UI

The Terminal tab (Pro) has a sub-run panel driven by the bridge
(`GET /subruns`, `POST /subruns/kill`). It shows the current commands, their
status, and a kill button per entry. See [`tabs.md`](../architecture/tabs.md) → Terminal tab.

---

## 7. Split behaviour

`subruns.py` and its platform helpers are **Community** (part of the core shell
tool), but the Terminal-tab UI that consumes the registry is **Pro**. In the
Community build the registry still works (sub-processes are tracked and cleaned
up on exit) — only the panel is missing. The bridge endpoints `/subruns` and
`/subruns/kill` are **Pro-only** and stripped by `02-strip-backend-pro.sh`.
