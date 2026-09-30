# Shell Dry-run — Preview & confirm dangerous commands

> Block `shell` payloads containing dangerous commands before spawning, show a confirm modal for the user to approve. Created: 2026-09-24 · Status: DESIGN (not coded yet)

---

## 1. Problem

The AI (especially weak or hallucinating models) may produce `shell` payloads containing destructive commands:

- `rm -rf /`, `rm -rf ~`, `rm -rf ./*`
- `git push --force`, `git reset --hard`, `git clean -fdx`
- `sudo ...`, `su ...`
- `dd if=... of=/dev/sd...`, `mkfs...`
- Fork bomb `:(){:|:&};:`
- `curl ... | sh`, `wget ... | sh`
- `chmod -R 777 /`, `chown -R ... /`

Currently `handle_shell` runs it directly → the consequence is irreversible. The Terminal tab only logs **after** running.

---

## 2. Goals

1. **Detect** commands matching a fixed blacklist pattern before spawning.
2. **Block** those commands, publish a fail result with a clear reason.
3. **Let the user confirm** via the extension → if OK, re-run with a confirmation token.
4. **Don't break** normal `shell` payloads — old behavior stays 100%.

---

## 3. Design principles

1. **Opt-out** — setting `shellDryRunMode` = `off | warn | block` (default `block`).
2. **Additive** — don't modify the old `handle_shell`; add a check layer before calling `run_shell`.
3. **Stateless** — don't store confirm state long-term; token TTL 60s in `state.py`.
4. **Backend is the final gate** — even if the extension is bypassed, the backend still blocks without a valid token.
5. **Not a sandbox** — only a safety net for obvious patterns. Document the limitation clearly.

---

## 4. Design

### 4.1 Blacklist pattern — `runctx/safety.py` (new)

Simple regex, case-insensitive, no shell AST parsing:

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
    """Return the reason if the command matches a pattern, None if OK."""
    for pattern, reason in DANGEROUS_PATTERNS:
        if re.search(pattern, cmd, re.IGNORECASE):
            return reason
    return None
```

**Notes:**
- Regex is a **heuristic**, not a parser. Obfuscation (`r''m`, base64 pipe, `$IFS`, `eval`) will bypass.
- Windows paths use `\\` for backslash.
- Doesn't match `rm file.txt` (only matches when the target is root/home/recursive wildcard).

### 4.2 Hook into `handle_shell`

In `runctx/handlers.py::_run_one_shell` (or a wrapper before `handle_shell`):

```python
from . import safety, state


def _run_one_shell(cmd, index, payload_id, mode, confirm_token=None):
    reason = safety.check_command(cmd)
    if reason:
        # If mode=warn: log a warning, still run.
        # If mode=block: block, return fail.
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
    # ... run as before
```

### 4.3 Confirm flow

**Backend (when blocking):**
1. Generate `confirm_token` = `sha256(cmd + id + secret_session)[:16]`.
2. Store `{token, cmd, payload_id, expires_at: now+60s}` in `state.pending_confirms` (in-memory dict).
3. Publish a fail result with `blocked: true`, `reason`, `confirm_token` (for the extension to use).

**Extension (when receiving a blocked result):**
1. `result-watcher.js` detects `data[].blocked === true`.
2. Open the confirm modal (reuse `diff-preview-modal.js`, mode `shell-confirm`).
3. The modal shows: original command + reason + warning icon.
4. If the user OKs → build a new payload:
   ```json
   {
     "id": <new_unix_ms>,
     "tool": "shell",
     "commands": ["<original cmd>"],
     "confirm": true,
     "confirm_token": "<token>"
   }
   ```
5. Copy the payload to the clipboard → the watcher (terminal) handles it as usual.
6. Backend verifies the token + cmd match + not expired + not used → run.

**Reject:** the user clicks Reject → the modal closes, mark the payload processed, don't resend. Feedback to the AI (optional, using the diff-preview reject pattern).

### 4.4 New payload schema

```json
{
  "id": 1790208053903,
  "tool": "shell",
  "commands": ["git push --force"],
  "confirm": true,
  "confirm_token": "a1b2c3d4e5f60718"
}
```

- `confirm` + `confirm_token` are optional. Without them → apply the check normally (block if matched).
- The validator in `runctx/payload.py` accepts 2 new fields for the `shell` tool.
- **`confirm_token` is single-use** — the backend pops it from `pending_confirms` after consuming.

### 4.5 Setting `shellDryRunMode`

Settings tab → General section:

| Value | Behavior |
|---|---|
| `off` | No check, run as before |
| `warn` | Check, log a warning + still run |
| `block` (default) | Check, block, require confirm |

Storage key: `shellDryRunMode` + mirror `envSettings.shellDryRunMode`.

### 4.6 Invariants

- A normal `shell` payload (not matching the blacklist) → behavior 100% as before.
- `mode: parallel` + 1 command blocked → that command fails, the others still run (index-based results preserved).
- Expired token → block again, don't auto-run.
- Don't log blocked commands in History as "already run" — only log as "blocked".

---

## 5. Limitations (important — state clearly in the doc + UI warning)

- **Not a sandbox.** This is only a safety net for obvious patterns.
- **Bypassable** via obfuscation:
  - `r''m -rf /`
  - `$(echo cm0gLXJmIC8= | base64 -d | sh)`
  - `eval "rm -rf /"`
  - `bash -c "$cmd"`
  - Alias, function, heredoc.
- **Doesn't cover Windows PowerShell aliases** (`Remove-Item -Recurse -Force C:\`).
- The limitation is a **deliberate acceptance** — the goal is to catch AI hallucination, not a conscious attacker.

---

## 6. Files to touch

| File | Change |
|---|---|
| `runctx/safety.py` | **New** — pattern + `check_command` |
| `runctx/handlers.py` | Modify `_run_one_shell` to check before running |
| `runctx/payload.py` | Accept the `confirm`, `confirm_token` fields |
| `runctx/state.py` | `pending_confirms` dict + `consume_confirm_token()` |
| `runctx/bridge.py` | (unchanged) |
| `runctx-extension/services/result-watcher.js` | Detect `blocked` → call the modal |
| `runctx-extension/services/shell-confirm-modal.js` | **New** or extend `diff-preview-modal.js` |
| `runctx-extension/popup.html` | Add toggle `#shellDryRunToggle` |
| `runctx-extension/popup/actions-inject.js` | Wire the toggle |
| `runctx-extension/manifest.json` | Load `shell-confirm-modal.js` if split into a separate file |

---

## 7. Test plan

**Unit:**
- `check_command`:
  - Match: `rm -rf /`, `git push --force`, `sudo apt install`, `curl x | sh`, fork bomb.
  - No match: `rm file.txt`, `git push`, `sudo` (no space after), `ls -la`.
- Token:
  - Generate a token with the same input → same output (deterministic within a session).
  - Consume a token once → second time fails.
  - Token expires after 60s → consume fails.

**Integration:**
- A `shell` payload with `rm -rf /` → result `blocked: true`, no spawn.
- A `shell` payload + `confirm: true` + valid token → run.
- A `shell` payload + token from another command → block.
- Mode `off` → skip the check entirely.
- Mode `warn` → log warning but still run.

**E2E:**
- AI produces a dangerous shell payload → extension shows a modal → user OKs → run.
- User Rejects → feedback sent to the AI → AI revises.

---

## 8. To do

- [ ] `runctx/safety.py` + tests
- [ ] Hook `handle_shell`
- [ ] Payload schema + validator
- [ ] Token in `state.py`
- [ ] Confirm modal in the extension
- [ ] Settings toggle
- [ ] Docs update `features-todo.md`

---

## 9. Out of scope

- A real sandbox (namespace, seccomp).
- Parsing the shell AST (use `bashlex`, `tree-sitter-bash`).
- Command whitelist instead of blacklist.
- Rolling back a command already run.
- Full Windows PowerShell patterns.

---

## 10. Cross links

- `features-diff-preview.md` — modal pattern + reject feedback.
- `features-subrun-manager.md` — spawn + kill sub-process.
- `ui-5-settings.md` — add the toggle.
