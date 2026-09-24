# Shell Dry-run — Preview & confirm lệnh nguy hiểm

> Chặn payload `shell` có command nguy hiểm trước khi spawn, hiện modal confirm cho user duyệt. Ngày tạo: 2026-09-24 · Trạng thái: DESIGN (chưa code)

---

## 1. Vấn đề

AI (đặc biệt là model yếu hoặc bị hallucination) có thể sinh payload `shell` chứa command phá hoại:

- `rm -rf /`, `rm -rf ~`, `rm -rf ./*`
- `git push --force`, `git reset --hard`, `git clean -fdx`
- `sudo ...`, `su ...`
- `dd if=... of=/dev/sd...`, `mkfs...`
- Fork bomb `:(){:|:&};:`
- `curl ... | sh`, `wget ... | sh`
- `chmod -R 777 /`, `chown -R ... /`

Hiện tại `handle_shell` chạy thẳng → hậu quả không thể undo. Tab Terminal chỉ log **sau khi chạy**.

---

## 2. Mục tiêu

1. **Phát hiện** command match blacklist pattern cố định trước khi spawn.
2. **Chặn** command đó, publish result fail với lý do rõ ràng.
3. **Cho user confirm** qua extension → nếu OK, chạy lại với token xác nhận.
4. **Không phá** payload `shell` bình thường — behavior cũ giữ 100%.

---

## 3. Nguyên tắc thiết kế

1. **Opt-out được** — setting `shellDryRunMode` = `off | warn | block` (mặc định `block`).
2. **Additive** — không sửa `handle_shell` cũ; thêm lớp check trước khi gọi `run_shell`.
3. **Stateless** — không lưu state confirm lâu dài; token TTL 60s trong `state.py`.
4. **Backend là gate cuối** — kể cả extension bị bypass, backend vẫn chặn nếu không có token hợp lệ.
5. **Không phải sandbox** — chỉ là safety net cho pattern rõ ràng. Ghi rõ limitation.

---

## 4. Thiết kế

### 4.1 Blacklist pattern — `runctx/safety.py` (mới)

Regex đơn giản, case-insensitive, không parse shell AST:

```python
DANGEROUS_PATTERNS = [
    # Destructive filesystem
    (
        r"\brm\s+(-[a-z]*[rf][a-z]*\s+)+(/|~|/\*|\.\./|\./\*)",
        "rm targeting root/home/current recursively",
    ),
    (r"\bmkfs(\.\w+)?\s+/dev/", "mkfs on block device"),
    (r"\bdd\s+.*if=.*of=/dev/(sd|nvme|hd)", "dd writing to raw disk"),
    (r">\s*/dev/(sd|nvme|hd)", "redirect to raw disk"),
    # Git destructive
    (r"\bgit\s+push\s+.*(--force\b|-f\b)", "git push --force"),
    (r"\bgit\s+reset\s+--hard\b", "git reset --hard"),
    (r"\bgit\s+clean\s+.*-[a-z]*[fdx]", "git clean -fdx"),
    (r"\bgit\s+branch\s+-D\s+", "git branch -D"),
    # Privilege
    (r"(^|[\s;&|])sudo\s+", "sudo escalation"),
    (r"(^|[\s;&|])su\s+", "su escalation"),
    # Permission
    (r"\bchmod\s+-R\s+777\s+/", "chmod -R 777 /"),
    (r"\bchown\s+-R\s+.*\s+/", "chown -R to /"),
    # Remote code exec
    (r"\b(curl|wget)\b.*\|\s*(sh|bash|zsh)\b", "pipe remote script to shell"),
    # Fork bomb variants
    (r":\(\)\s*\{\s*:\|:&\s*\}\s*;\s*:", "fork bomb"),
    # Windows destructive
    (r"\bformat\s+[a-z]:", "format drive"),
    (r"\brd\s+/s\s+/q\s+[a-z]:\\\\", "rd /s /q on drive root"),
    (r"\bdel\s+/f\s+/s\s+/q\s+[a-z]:\\\\", "del /f /s /q on drive root"),
]


def check_command(cmd: str) -> Optional[str]:
    """Tra ve reason neu command match pattern, None neu OK."""
    for pattern, reason in DANGEROUS_PATTERNS:
        if re.search(pattern, cmd, re.IGNORECASE):
            return reason
    return None
```

**Lưu ý:**
- Regex là **heuristic**, không phải parser. Obfuscation (`r''m`, base64 pipe, `$IFS`, `eval`) sẽ bypass.
- Windows path dùng `\\` cho backslash.
- Không match command `rm file.txt` (chỉ match khi target là root/home/recursive wildcard).

### 4.2 Hook vào `handle_shell`

Trong `runctx/handlers.py::_run_one_shell` (hoặc wrapper trước `handle_shell`):

```python
from . import safety, state


def _run_one_shell(cmd, index, payload_id, mode, confirm_token=None):
    reason = safety.check_command(cmd)
    if reason:
        # Neu mode=warn: log warning, van chay.
        # Neu mode=block: chan, tra fail.
        if state.get_shell_dryrun_mode() == "block":
            if not state.consume_confirm_token(confirm_token, cmd, payload_id):
                return {
                    "command": cmd,
                    "exit_code": None,
                    "output": "",
                    "blocked": True,
                    "reason": reason,
                    "hint": "resubmit with 'confirm: true' and matching 'confirm_token'",
                }
    # ... chay nhu cu
```

### 4.3 Confirm flow

**Backend (khi block):**
1. Sinh `confirm_token` = `sha256(cmd + id + secret_session)[:16]`.
2. Lưu `{token, cmd, payload_id, expires_at: now+60s}` trong `state.pending_confirms` (dict in-memory).
3. Publish result fail với `blocked: true`, `reason`, `confirm_token` (để extension dùng).

**Extension (khi nhận result blocked):**
1. `result-watcher.js` phát hiện `data[].blocked === true`.
2. Mở modal confirm (tái dùng `diff-preview-modal.js`, chế độ `shell-confirm`).
3. Modal hiện: command gốc + reason + warning icon.
4. Nếu user OK → build payload mới:
   ```json
   {
     "id": <new_unix_ms>,
     "tool": "shell",
     "commands": ["<cmd gốc>"],
     "confirm": true,
     "confirm_token": "<token>"
   }
   ```
5. Copy payload vào clipboard → watcher (terminal) xử lý như bình thường.
6. Backend verify token + cmd khớp + chưa expire + chưa dùng → chạy.

**Reject:** user bấm Reject → modal đóng, mark payload processed, không gửi lại. Feedback cho AI (tùy chọn, dùng pattern diff-preview reject).

### 4.4 Payload schema mới

```json
{
  "id": 1790208053903,
  "tool": "shell",
  "commands": ["git push --force"],
  "confirm": true,
  "confirm_token": "a1b2c3d4e5f60718"
}
```

- `confirm` + `confirm_token` là optional. Không có → apply check bình thường (block nếu match).
- Validator trong `runctx/payload.py` chấp nhận 2 field mới cho tool `shell`.
- **`confirm_token` chỉ dùng 1 lần** — backend pop khỏi `pending_confirms` sau khi consume.

### 4.5 Setting `shellDryRunMode`

Tab Settings → section General:

| Value | Hành vi |
|---|---|
| `off` | Không check, chạy như cũ |
| `warn` | Check, log warning + vẫn chạy |
| `block` (default) | Check, block, yêu cầu confirm |

Storage key: `shellDryRunMode` + mirror `envSettings.shellDryRunMode`.

### 4.6 Bất biến

- Payload `shell` bình thường (không match blacklist) → behavior 100% như cũ.
- `mode: parallel` + 1 command bị block → command đó fail, các command khác vẫn chạy (index-based result giữ nguyên).
- Token expire → block lại, không tự chạy.
- Không log command bị block vào History như "đã chạy" — chỉ log như "blocked".

---

## 5. Giới hạn (quan trọng — ghi rõ trong doc + UI warning)

- **Không phải sandbox.** Đây chỉ là safety net cho pattern rõ ràng.
- **Bypass được** bằng obfuscation:
  - `r''m -rf /`
  - `$(echo cm0gLXJmIC8= | base64 -d | sh)`
  - `eval "rm -rf /"`
  - `bash -c "$cmd"`
  - Alias, function, heredoc.
- **Không cover Windows PowerShell alias** (`Remove-Item -Recurse -Force C:\`).
- Giới hạn là **chấp nhận có chủ ý** — mục tiêu là bắt hallucination của AI, không phải attacker có ý thức.

---

## 6. File sẽ chạm

| File | Thay đổi |
|---|---|
| `runctx/safety.py` | **Mới** — pattern + `check_command` |
| `runctx/handlers.py` | Sửa `_run_one_shell` để check trước khi chạy |
| `runctx/payload.py` | Chấp nhận field `confirm`, `confirm_token` |
| `runctx/state.py` | `pending_confirms` dict + `consume_confirm_token()` |
| `runctx/bridge.py` | (không đổi) |
| `runctx-extension/services/result-watcher.js` | Phát hiện `blocked` → gọi modal |
| `runctx-extension/services/shell-confirm-modal.js` | **Mới** hoặc mở rộng `diff-preview-modal.js` |
| `runctx-extension/popup.html` | Thêm toggle `#shellDryRunToggle` |
| `runctx-extension/popup/actions-inject.js` | Wire toggle |
| `runctx-extension/manifest.json` | Load `shell-confirm-modal.js` nếu tách file |

---

## 7. Test plan

**Unit:**
- `check_command`:
  - Match: `rm -rf /`, `git push --force`, `sudo apt install`, `curl x | sh`, fork bomb.
  - Không match: `rm file.txt`, `git push`, `sudo` (không space sau), `ls -la`.
- Token:
  - Sinh token với cùng input → cùng output (deterministic trong session).
  - Consume token 1 lần → lần 2 fail.
  - Token expire sau 60s → consume fail.

**Integration:**
- Payload `shell` có `rm -rf /` → result `blocked: true`, không spawn.
- Payload `shell` + `confirm: true` + token hợp lệ → chạy.
- Payload `shell` + token của command khác → block.
- Mode `off` → bỏ qua check hoàn toàn.
- Mode `warn` → log warning nhưng vẫn chạy.

**E2E:**
- AI sinh payload shell nguy hiểm → extension hiện modal → user OK → chạy.
- User Reject → feedback gửi AI → AI revise.

---

## 8. Việc cần làm

- [ ] `runctx/safety.py` + test
- [ ] Hook `handle_shell`
- [ ] Schema payload + validator
- [ ] Token trong `state.py`
- [ ] Modal confirm ở extension
- [ ] Toggle Settings
- [ ] Docs cập nhật `features-todo.md`

---

## 9. Không nằm trong scope

- Sandbox thật (namespace, seccomp).
- Parse shell AST (dùng `bashlex`, `tree-sitter-bash`).
- Whitelist command thay vì blacklist.
- Rollback command đã chạy.
- Windows PowerShell pattern đầy đủ.

---

## 10. Link chéo

- `features-diff-preview.md` — pattern modal + reject feedback.
- `features-subrun-manager.md` — spawn + kill sub-process.
- `ui-5-settings.md` — thêm toggle.
