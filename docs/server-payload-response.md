# Server Payload Response Format

Document describing the response format returned by `runctx_core` / `watchctx` for every tool.

> **Note:** The tool-based format (`tool: shell|read|replace|write`) requires the payload to **have an `id` (integer)**. The old format (`type: edit|write|batch`) doesn't require `id` (backward compat).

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

---

## 1. Shell response

```json
{
    "success": true,
    "data": [
        { "command": "ls", "output": "file1.js\nfile2.js", "error": null },
        { "command": "pwd", "output": "/workspace", "error": null }
    ],
    "error": null
}
```

---

## 2. Read response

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

## Critical errors

If there's a critical error (timeout, connection, ...):

```json
{
    "success": false,
    "data": [],
    "error": "Connection timeout"
}
```
