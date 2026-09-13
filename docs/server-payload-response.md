# Server Payload Response Format

Tài liệu mô tả format response trả về từ `watchctx` cho mọi tool.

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
        {
            "path": "config.js",
            "content": "export const API = '...'",
            "line_count": 45,
            "error": null
        },
        {
            "path": "package.json",
            "content": "{...}",
            "line_count": 30,
            "error": null
        }
    ],
    "error": null
}
```

---

## 3. Replace response

```json
{
    "success": true,
    "data": [
        { "path": "file1.js", "status": "updated", "error": null },
        {
            "path": "file2.js",
            "status": "error",
            "error": "Search string not found"
        }
    ],
    "error": null
}
```

---

## 4. Write response

```json
{
    "success": true,
    "data": [
        { "path": "file1.js", "status": "created", "error": null },
        { "path": "file2.js", "status": "updated", "error": null }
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
