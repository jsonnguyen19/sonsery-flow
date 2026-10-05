# Server Payload Request Format

Request payload samples for `shell` / `read` / `replace` / `write`.
Response format: [`payload-response.md`](payload-response.md).

Every payload needs `id` (integer) + `tool`. YAML also accepted.

---

## Path rules

- `shell` — shell-native paths (relative, `~`, `$HOME`, absolute, glob).
- `read` / `replace` / `write` — **relative to watcher CWD only**.
  ❌ absolute, ❌ `~`, ❌ `..`, ❌ excluded dirs (`node_modules`, `.git`, `venv`, `dist`, ...).

---

## shell

```json
{
    "id": 1791200100810,
    "tool": "shell",
    "mode": "sequential",
    "commands": ["ls", "pwd"]
}
```

```json
{
    "id": 1791200100810,
    "tool": "shell",
    "mode": "parallel",
    "commands": [
        "pwd",
        "ls -la ~/projects",
        "cat /home/$USER/.gitconfig",
        "find ./src -name '*.js' | head -20",
        "cd /tmp && ls"
    ]
}
```

`mode`: `sequential` (default) | `parallel`.

---

## maxResponse (optional, any tool)

```json
{
    "id": 1791200100814,
    "tool": "read",
    "maxResponse": 800,
    "files": [{ "path": "config.js" }]
}
```

`maxResponse`: positive integer = estimated max tokens for the result (about 4 chars per token). It is set by the extension prompt when Settings > Response > Max Response Length is not Unlimited. Only `shell` and `read` results are trimmed. See [`payload-response.md`](payload-response.md#maxresponse-truncation).

---

## read

```json
{
    "id": 1791200100811,
    "tool": "read",
    "files": [
        { "path": "config.js", "start": 10, "end": 25 },
        { "path": "package.json" }
    ]
}
```

```json
{ "id": 1791200100811, "tool": "read", "path": "package.json" }
```

`start` / `end` 1-based, optional. ❌ `/etc/hosts`, `~/notes.txt`, `../x`, `node_modules/x`.

---

## replace

```json
{
    "id": 1791200100812,
    "tool": "replace",
    "files": [
        { "path": "file1.js", "search": "old", "replace": "new" }
    ]
}
```

`search` must match exactly once.

---

## write

```json
{
    "id": 1791200100813,
    "tool": "write",
    "files": [
        { "path": "file1.js", "content": "export const x = 1;\n" }
    ]
}
```

Trailing newline appended. Parent dirs auto-created.
