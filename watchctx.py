from __future__ import annotations

import hashlib
import json
import os
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RUNCTX_TYPES = {"batch", "edit", "write", "patch"}
BATCH_ACTION_KEYS = {"status", "tree", "smart", "file", "file_range", "grep", "staged", "changes", "run"}

CONFIG_DIR = Path.home() / ".config" / "sonsery"
STATE_DIR = CONFIG_DIR / ".state"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 8765

latest_result = ""
latest_result_hash = ""
latest_result_consumed = True
latest_result_lock = threading.Lock()
bridge_logs = []
bridge_logs_lock = threading.Lock()


def get_clipboard() -> str:
    result = subprocess.run(
        [
            "powershell.exe",
            "-NoProfile",
            "-Command",
            "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard",
        ],
        text=True,
        capture_output=True,
    )
    return result.stdout.replace("\r", "").strip()


def set_clipboard(text: str) -> None:
    subprocess.run(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; $text = [Console]::In.ReadToEnd(); Set-Clipboard -Value $text",
        ],
        input=text,
        text=True,
        encoding="utf-8",
    )


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()


def read_hash(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return ""


def write_hash(path: Path, value: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value, encoding="utf-8")


def set_latest_result(text: str) -> None:
    global latest_result, latest_result_hash, latest_result_consumed
    with latest_result_lock:
        latest_result = text
        latest_result_hash = sha(text)
        latest_result_consumed = False


def get_latest_result_payload(*, consume: bool) -> dict[str, str | bool]:
    global latest_result_consumed
    with latest_result_lock:
        if consume and latest_result_consumed:
            return {"ok": True, "hash": "", "result": "", "consumed": True}

        payload = {
            "ok": True,
            "hash": latest_result_hash,
            "result": latest_result,
            "consumed": latest_result_consumed,
        }

        if consume and latest_result:
            latest_result_consumed = True
            payload["consumed"] = False

        return payload


def add_bridge_log(event: str, **data) -> None:
    with bridge_logs_lock:
        bridge_logs.append({
            "ts": round(time.time() * 1000),
            "event": event,
            **data,
        })

        if len(bridge_logs) > 500:
            del bridge_logs[:-500]


def get_agent_prompt() -> str:
    local_path = Path("prompts/agentctx.prompt")
    if local_path.is_file():
        try:
            return local_path.read_text(encoding="utf-8")
        except Exception:
            pass

    global_path = Path.home() / ".config" / "sonsery" / "prompts" / "agentctx.prompt"
    if global_path.is_file():
        try:
            return global_path.read_text(encoding="utf-8")
        except Exception:
            pass

    return "Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.\nVui lòng gửi lại payload chính xác sử dụng các lệnh: batch, edit, write."


class BridgeHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path.startswith("/next-result"):
            self.send_json(get_latest_result_payload(consume=True))
            return

        if self.path.startswith("/result"):
            self.send_json(get_latest_result_payload(consume=False))
            return

        if self.path.startswith("/logs"):
            with bridge_logs_lock:
                self.send_json({"ok": True, "logs": bridge_logs[-200:]})
            return

        self.send_response(404)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()

    def do_POST(self) -> None:
        if self.path.startswith("/log"):
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
                payload = self.rfile.read(content_length).decode("utf-8")
                data = json.loads(payload) if payload else {}

                add_bridge_log(
                    str(data.get("event", "UNKNOWN")),
                    source="extension",
                    data=data,
                )

                self.send_json({"ok": True})
                return
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)})
                return

        self.send_response(404)
        self.end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def send_json(self, data: dict[str, str | bool]) -> None:
        payload = json.dumps(data).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, _format: str, *_args: object) -> None:
        return


def start_bridge_server() -> ThreadingHTTPServer | None:
    try:
        server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), BridgeHandler)
    except OSError as exc:
        print(f"WARN: bridge server unavailable on http://{BRIDGE_HOST}:{BRIDGE_PORT}: {exc}")
        return None

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print(f"Bridge: http://{BRIDGE_HOST}:{BRIDGE_PORT}/result")
    print(f"Bridge next: http://{BRIDGE_HOST}:{BRIDGE_PORT}/next-result")
    return server


def extract_code_fence(text: str) -> str:
    trimmed = text.strip()
    if not trimmed.startswith("```"):
        return trimmed

    lines = trimmed.splitlines()
    if len(lines) < 2:
        return trimmed

    lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]

    return "\n".join(lines).strip()


def is_likely_ai_payload(text: str) -> bool:
    """Detect if text looks like an attempted runctx payload from AI."""
    stripped = text.strip()
    
    # AI thường gửi payload trong code block
    if stripped.startswith('```'):
        return True
    
    # Hoặc có dấu hiệu của JSON structure
    if '{' in stripped and ('"type"' in stripped or "'type'" in stripped):
        return True
    
    # Hoặc có keywords đặc trưng của runctx
    keywords = ['"batch"', "'batch'", '"edit"', "'edit'", '"write"', "'write'",
                '"patch"', "'patch'", '"items"', "'items'", '"edits"', "'edits'",
                '"files"', "'files'", '"run"', "'run'", '"grep"', "'grep'"]
    if any(kw in stripped for kw in keywords):
        return True
    
    return False


def is_valid_runctx_payload(text: str) -> tuple[bool, str]:
    """Quick validation before full parsing. Returns (is_valid, reason_if_invalid)."""
    stripped = text.strip()
    
    if not (stripped.startswith('{') or stripped.startswith('```')):
        return False, "Not a JSON object or code block"
    
    payload = extract_code_fence(text)
    if not payload or len(payload) < 10:
        return False, "Payload too short after extraction"
    
    if not payload.strip().startswith('{'):
        return False, "Payload does not start with {"
    
    try:
        import yaml
        data = yaml.safe_load(payload)
    except Exception as exc:
        return False, f"YAML/JSON parse failed: {exc}"
    
    if not isinstance(data, dict):
        return False, "Payload root must be an object"
    
    ctx_type = data.get("type")
    if ctx_type not in RUNCTX_TYPES:
        return False, f"Unsupported or missing type: {ctx_type!r}"
    
    if ctx_type == "batch":
        items = data.get("items")
        if not isinstance(items, list) or not items:
            return False, "Batch needs non-empty items array"
    elif ctx_type == "edit":
        edits = data.get("edits")
        if not isinstance(edits, list) or not edits:
            return False, "Edit needs non-empty edits array"
    elif ctx_type == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return False, "Write needs non-empty files array"
    
    return True, ""


def parse_runctx_payload(text: str) -> tuple[dict | None, str]:
    payload = extract_code_fence(text)
    if not payload:
        return None, "Clipboard is empty after extracting code fence"

    if payload.startswith("RUNCTX_RESULT"):
        return None, "Clipboard contains a previous RUNCTX_RESULT"

    try:
        import yaml
        data = yaml.safe_load(payload)
    except Exception as exc:
        return None, f"YAML/JSON parse failed: {exc}"

    if not isinstance(data, dict):
        return None, "Payload root must be an object"

    ctx_type = data.get("type")
    if ctx_type not in RUNCTX_TYPES:
        return None, f"Unsupported or missing type: {ctx_type!r}"

    if ctx_type == "batch":
        items = data.get("items")
        if not isinstance(items, list) or not items:
            return None, "Batch payload must include a non-empty items array"
        allowed = BATCH_ACTION_KEYS | {"context", "depth", "start", "end"}
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                return None, f"Batch item #{index + 1} must be an object"
            unsupported = [key for key in item if key not in allowed]
            if unsupported:
                return None, f"Batch item #{index + 1} contains unsupported keys: {', '.join(unsupported)}"
            actions = [key for key in BATCH_ACTION_KEYS if key in item]
            if len(actions) != 1:
                return None, f"Batch item #{index + 1} must contain exactly one action key: {', '.join(sorted(BATCH_ACTION_KEYS))}"
            if "run" in item:
                if not isinstance(item["run"], str) or not item["run"].strip():
                    return None, "Run command must be a non-empty string"
                if "\n" in item["run"] or "\r" in item["run"]:
                    return None, "Run command must be a single-line command"
        return data, ""

    if ctx_type == "edit":
        edits = data.get("edits")
        if not isinstance(edits, list) or not edits:
            return None, "Edit payload must include a non-empty edits array"
        for index, edit in enumerate(edits):
            if not isinstance(edit, dict):
                return None, f"Edit item #{index + 1} must be an object"
            if set(edit.keys()) != {"file", "search", "replace"}:
                return None, f"Edit item #{index + 1} must contain only file, search, replace"
            if not isinstance(edit["file"], str) or not isinstance(edit["search"], str) or not isinstance(edit["replace"], str):
                return None, f"Edit item #{index + 1} fields must be strings"
        return data, ""

    if ctx_type == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Write payload must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Write item #{index + 1} must be an object"
            if set(item.keys()) != {"file", "content"}:
                return None, f"Write item #{index + 1} must contain only file and content"
            if not isinstance(item["file"], str) or not isinstance(item["content"], str):
                return None, f"Write item #{index + 1} fields must be strings"
        return data, ""

    return None, "Unknown runctx payload error"


def run_runctx(payload: str) -> tuple[int, str]:
    set_clipboard(payload)

    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"

    process = subprocess.Popen(
        "zsh -ic runctx",
        shell=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        executable="/bin/bash",
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )

    output_chunks: list[str] = []

    def read_output() -> None:
        if process.stdout is None:
            return

        for line in process.stdout:
            output_chunks.append(line)

    output_thread = threading.Thread(target=read_output, daemon=True)
    output_thread.start()

    spinner = "|/-\\"
    started_at = time.time()
    index = 0

    while process.poll() is None:
        elapsed = int(time.time() - started_at)
        print(f"\rRunning runctx {spinner[index % len(spinner)]} {elapsed}s", end="", flush=True)
        index += 1
        time.sleep(0.2)

    output_thread.join(timeout=2)

    elapsed = int(time.time() - started_at)
    print(f"\rRunning runctx done ({elapsed}s, exit={process.returncode}).          ")

    stdout_stderr = "".join(output_chunks).strip()
    clipboard_after_run = get_clipboard()

    if clipboard_after_run and clipboard_after_run.strip() != payload.strip():
        return process.returncode, clipboard_after_run.strip()

    return process.returncode, stdout_stderr or "runctx finished"


def main() -> int:
    server = start_bridge_server()

    print("watchctx started")
    print("Mode: auto-run with clipboard input and localhost result bridge")
    print("Waiting for runctx payload in clipboard...")

    last_input_hash = read_hash(LAST_INPUT_HASH_FILE) or sha(get_clipboard())
    last_output_hash = read_hash(LAST_OUTPUT_HASH_FILE)

    try:
        while True:
            try:
                text = get_clipboard()
                current_hash = sha(text)

                if (
                    text
                    and current_hash != last_input_hash
                    and current_hash != last_output_hash
                ):
                    add_bridge_log(
                        "CLIPBOARD_CHANGED",
                        hash=current_hash,
                        length=len(text),
                        preview=text[:120],
                    )

                    # Quick validation first
                    is_valid, invalid_reason = is_valid_runctx_payload(text)
                    if not is_valid:
                        # Check if this looks like an AI attempt
                        if is_likely_ai_payload(text):
                            # AI tried but failed → send instruction
                            add_bridge_log(
                                "AI_PAYLOAD_INVALID",
                                reason=invalid_reason,
                                hash=current_hash,
                                length=len(text),
                                preview=text[:120],
                            )
                            # Will be handled by parse_runctx_payload logic below
                        else:
                            # Normal user copy → ignore silently
                            last_input_hash = current_hash
                            write_hash(LAST_INPUT_HASH_FILE, current_hash)
                            add_bridge_log(
                                "CLIPBOARD_IGNORED_NOT_PAYLOAD",
                                reason=invalid_reason,
                                hash=current_hash,
                                length=len(text),
                                preview=text[:120],
                            )
                            continue

                    parsed_payload, invalid_reason = parse_runctx_payload(text)
                    if parsed_payload is None:
                        last_input_hash = current_hash
                        write_hash(LAST_INPUT_HASH_FILE, current_hash)

                        if invalid_reason == "Clipboard contains a previous RUNCTX_RESULT":
                            add_bridge_log(
                                "RUNCTX_RESULT_CLIPBOARD_IGNORED",
                                hash=current_hash,
                                length=len(text),
                                preview=text[:120],
                            )
                            time.sleep(0.5)
                            continue

                        print(f"\n===== INVALID PAYLOAD DETECTED =====")
                        print(f"Reason: {invalid_reason}")
                        print(f"Preview: {text[:200]}")
                        print("===================================")
                        
                        agent_prompt = get_agent_prompt()
                        
                        ignored_output = "\n".join([
                            "RUNCTX_RESULT",
                            f"status: ignored",
                            "",
                            f"Reason: {invalid_reason}",
                            "",
                            "===== HƯỚNG DẪN SỬ DỤNG =====",
                            agent_prompt,
                            "",
                            "Hint: Sử dụng đúng cấu trúc payload như hướng dẫn trên."
                        ]).strip()

                        add_bridge_log(
                            "RUNCTX_PAYLOAD_INVALID",
                            hash=current_hash,
                            length=len(text),
                            reason=invalid_reason,
                            preview=text[:120],
                        )

                        set_latest_result(ignored_output)
                        add_bridge_log(
                            "RESULT_PUBLISHED",
                            hash=sha(ignored_output),
                            length=len(ignored_output),
                            status="ignored",
                        )

                        set_clipboard(ignored_output)
                        last_output_hash = sha(ignored_output)
                        write_hash(LAST_OUTPUT_HASH_FILE, last_output_hash)
                        
                        print(ignored_output)
                        print("OK: copied invalid result to clipboard")
                        
                        time.sleep(0.5)
                        continue

                    payload = extract_code_fence(text)
                    add_bridge_log(
                        "RUNCTX_PAYLOAD_DETECTED",
                        hash=sha(payload),
                        length=len(payload),
                        preview=payload[:120],
                    )

                    last_input_hash = current_hash
                    write_hash(LAST_INPUT_HASH_FILE, current_hash)

                    print("\n===== RUNCTX PAYLOAD DETECTED =====")
                    print(payload[:1200])
                    if len(payload) > 1200:
                        print("\n... truncated preview ...")
                    print("===================================")

                    code, output = run_runctx(payload)
                    status = "success" if code == 0 else "failed"

                    wrapped_output = "\n".join(
                        [
                            "RUNCTX_RESULT",
                            f"status: {status}",
                            "",
                            output,
                        ]
                    ).strip()

                    set_latest_result(wrapped_output)

                    add_bridge_log(
                        "RESULT_PUBLISHED",
                        hash=sha(wrapped_output),
                        length=len(wrapped_output),
                    )

                    set_clipboard(wrapped_output)
                    last_output_hash = sha(wrapped_output)
                    write_hash(LAST_OUTPUT_HASH_FILE, last_output_hash)

                    print(wrapped_output)
                    print("OK: copied result to clipboard")
                    print("OK: published result to bridge")

                time.sleep(0.5)

            except KeyboardInterrupt:
                print("\nwatchctx stopped")
                return 0
    finally:
        if server:
            server.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
