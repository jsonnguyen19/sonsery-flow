# Server Payload Response Format

Document describing the response format returned by `runctx_core` / `watchctx` for every tool.

The matching request payload format is documented separately in
[`payload-request.md`](payload-request.md).

> **Note:** The tool-based format (`tool: shell|read|replace|write`) requires the payload to **have an `id` (integer)** — see `runctx/dispatcher.py::process_payload`. YAML payloads are also accepted (`runctx/watcher.py::_declares_runctx_tool` checks the first lines of the code fence).

---

## Common format

The response **always** has the form:

```json
{
    "success": true,
    "data": [
        // Result per item in the array
    ],
    "error": "error if any"
}
```

The top-level `success` is the AND of every item's `success` (when applicable);
the top-level `error` is a short summary (e.g. `"Some replacements failed"`) or
`null`.

---

## 1. Shell response

Shell items carry the command, exit code, and combined output (stdout+stderr).
There is **no** per-item `error` field:

```json
{
    "success": true,
    "data": [
        { "command": "ls", "exit_code": 0, "output": "file1.js\nfile2.js" },
        { "command": "pwd", "exit_code": 0, "output": "/workspace" }
    ],
    "error": null
}
```

---

## 2. Read response

`read` accepts either a `files` array or a single `path` string. Every item
carries `path`, `success`, and (on success) `content`:

```json
{
    "success": true,
    "data": [
        { "path": "config.js", "success": true, "content": "export const API = '...'" },
        { "path": "package.json", "success": true, "content": "{...}" }
    ],
    "error": null
}
```

When the file doesn't exist (top-level `success` = false, `error` has the message):

```json
{
    "success": false,
    "data": [
        { "path": "missing.js", "success": false, "error": "File not found: missing.js" }
    ],
    "error": "Some files failed to read"
}
```

---

## 3. Replace response

Success (search matches exactly once):

```json
{
    "success": true,
    "data": [
        { "path": "file1.js", "success": true, "message": "Updated file1.js" }
    ],
    "error": null
}
```

Failure (matches 0 or >1 times, or the file doesn't exist):

```json
{
    "success": false,
    "data": [
        {
            "path": "file2.js",
            "success": false,
            "error": "Search matched 0 times (expected exactly 1)",
            "search": "old string",
            "matches": 0
        }
    ],
    "error": "Some replacements failed"
}
```

---

## 4. Write response

```json
{
    "success": true,
    "data": [
        { "path": "file1.js", "success": true, "message": "Wrote file1.js" },
        { "path": "file2.js", "success": true, "message": "Wrote file2.js" }
    ],
    "error": null
}
```

---

## maxLines truncation

When the payload has `maxLines`, the server counts the lines of the `output` / `content` text across all result items. When the total exceeds the cap, it keeps the first lines, shares the line budget between items (small items free budget for big ones), and adds:

- per item `truncated`: `{ shown_lines, total_lines, remaining_lines }`, plus `next_start` for `read` (line to pass as `start` in the next payload — drop the old `end`). `next_start` is omitted on a hard-cut (`shown_lines: 0`, e.g. a single huge line); in that case follow up with a narrower shell command (`sed -n 'N,100000p' file`).
- top-level `max_lines`: `{ limit_lines, total_lines_before, truncated_items, hint }`.

A secondary safety cap of 160 chars per allowed line protects against a few huge lines (e.g. a minified bundle): such a result is cut early even if its line count is under `maxLines`.

The AI must send a new payload for the missing part. Without `maxLines` nothing changes.

```json
{
    "success": true,
    "data": [
        {
            "path": "big.js",
            "success": true,
            "content": "1: ...",
            "truncated": { "shown_lines": 500, "total_lines": 900, "remaining_lines": 400, "next_start": 501 }
        }
    ],
    "error": null,
    "max_lines": { "limit_lines": 500, "total_lines_before": 900, "truncated_items": 1, "hint": "..." }
}
```

---

## Critical errors

If there's a critical error (timeout, connection, ...):

```json
{
    "success": false,
    "data": [],
    "error": "Connection timeout"
}
```
