agentctx() {
  local tmp="/tmp/agentctx.txt"

  cat > "$tmp" <<'EOF'
Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

NGUYÊN TẮC:
- Investigate trước, implement sau.
- Không được đoán file contents, imports, paths, architecture.
- Nếu thiếu context, hãy yêu cầu context nhỏ nhất cần thiết.
- Giải thích ngắn gọn.
- Khi sửa code, chỉ trả về payload runctx bằng YAML hoặc JSON.
- Với type edit, ưu tiên JSON.
- Chỉ trả đúng 1 code block payload duy nhất.
- Không đặt giải thích bên trong code block payload.
- Sau code block chỉ ghi đúng: runctx

LỆNH:
- smartctx <query>: điều tra nhanh.
- treectx [path] [depth]: xem structure.
- grepctx <query>: search usages.
- stagedctx: copy staged diff.
- changesctx: copy working diff.
- runctx: execute payload trong clipboard.

RUNCTX TYPES:
- batch
- edit
- write

BATCH:
type: batch

items:
  - file: path/to/file.tsx
  - grep: SomeSymbol
  - staged: true
  - changes: true

EDIT:
{
  "type": "edit",
  "edits": [
    {
      "file": "path/to/file.ts",
      "search": "old text",
      "replace": "new text"
    }
  ]
}

WRITE:
type: write

files:
  - file: path/to/file.ts
    content: |-
      full file content

EDIT RULES:
- Luôn lấy exact source text bằng batch + grep + context TRƯỚC KHI EDIT.
- Copy nguyên văn từ output, không tự thay đổi whitespace.
- Với multiline, dùng JSON string có \n (YAML block scalar không được support).
- Nếu không chắc match chính xác, dùng multiple single-line edits.
- Kiểm tra số lần match (phải =1) trước khi gửi payload.
- Không đoán hoặc tự viết search string.
- Khi dùng batch với grep, luôn thêm context: 5-10 để lấy đủ exact text.
EOF

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$tmp"

  rm -f "$tmp"

  echo "OK: copied agent workflow prompt"
}
