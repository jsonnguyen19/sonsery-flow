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

## maxLines (optional, any tool)

```json
{
    "id": 1791200100814,
    "tool": "read",
    "maxLines": 500,
    "files": [{ "path": "config.js" }]
}
```

`maxLines`: positive integer = max number of lines of text (`shell` `output` / `read` `content`) the whole result may return, shared between items. It is set by the extension prompt when Settings > Response > Max Result Lines is not Unlimited (Auto = 1500 on chatgpt.com, which refuses pasted input beyond ~2000 lines). Only `shell` and `read` results are trimmed. See [`payload-response.md`](payload-response.md#maxlines-truncation).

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
