# Server Payload Response Format

Tài liệu mô tả format response trả về từ `runctx_core` / `watchctx` cho mọi tool.

> **Lưu ý:** Mọi payload **phải có `id` (integer, Unix timestamp ms)** và `tool`. Chỉ hỗ trợ tool-based format (`tool: shell|read|replace|write`). Format cũ (`type: edit|write|batch`) đã bị xoá.

---

## Format chung

Response trả về **luôn** có dạng:

```json
{
    "success": true,
    "data": [
        // Kết quả từng item trong array
    ],
    "error": "lỗi nếu có"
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

Khi file không tồn tại (top-level `success` = false, `error` có message):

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

Thành công (search match đúng 1 lần):

```json
{
    "success": true,
    "data": [
        { "path": "file1.js", "success": true, "message": "Updated file1.js" }
    ],
    "error": null
}
```

Thất bại (match 0 hoặc >1 lần, hoặc file không tồn tại):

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

## Lỗi nghiêm trọng

Nếu có lỗi nghiêm trọng (timeout, connection, ...):

```json
{
    "success": false,
    "data": [],
    "error": "Connection timeout"
}
```
