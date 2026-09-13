"""Main watcher loop: poll/event clipboard -> parse -> run -> publish."""

import json
import os
import queue
import time
from pathlib import Path

from .bridge import start_bridge_server
from .clipboard import get_clipboard, set_clipboard, start_clipboard_listener
from .clipboard.windows import clipboard_event_queue
from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME, RUNCTX_TOOLS
from .payload import invalid_result, parse_runctx_payload
from .runner import run_runctx
from .state import set_latest_result
from .utils.fence import extract_code_fence
from .utils.hash import read_hash, sha, write_hash
from .utils.process import shutdown_old_watchctx

CONFIG_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME
STATE_DIR = CONFIG_DIR / ".state"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"
PID_FILE = STATE_DIR / "watchctx.pid"


def main() -> int:
    # Shutdown any previous watchctx process
    shutdown_old_watchctx(PID_FILE)

    # Write current PID
    PID_FILE.parent.mkdir(parents=True, exist_ok=True)
    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")

    server = start_bridge_server()

    print("watchctx started")

    listener_process = start_clipboard_listener()
    event_driven = listener_process is not None

    if event_driven:
        print("Mode: event-driven clipboard listener (no polling) + localhost result bridge")
    else:
        print("Mode: polling fallback (clipboard listener unavailable) + localhost result bridge")

    print("Waiting for runctx payload in clipboard...")

    last_input_hash = read_hash(LAST_INPUT_HASH_FILE) or sha(get_clipboard())
    last_output_hash = read_hash(LAST_OUTPUT_HASH_FILE)

    try:
        while True:
            try:
                if event_driven and listener_process is not None:
                    if listener_process.poll() is not None:
                        print("WARN: clipboard listener process died, falling back to polling")
                        event_driven = False
                        text = get_clipboard()
                    else:
                        try:
                            text = clipboard_event_queue.get(timeout=0.5)
                        except queue.Empty:
                            continue
                else:
                    text = get_clipboard()

                current_hash = sha(text)

                if text and current_hash != last_input_hash and current_hash != last_output_hash:
                    # Strict check: valid tool declaration must be at the very beginning lines
                    cleaned_text = extract_code_fence(text)
                    first_lines = "\n".join(cleaned_text.splitlines()[:3])
                    has_valid_tool = any(
                        any(
                            pats in first_lines
                            for pats in [
                                f'"tool": "{t}"',
                                f'"tool":"{t}"',
                                f"tool: {t}",
                                f"tool:  {t}",
                            ]
                        )
                        for t in RUNCTX_TOOLS
                    )
                    if not has_valid_tool:
                        last_input_hash = current_hash
                        write_hash(LAST_INPUT_HASH_FILE, current_hash)
                        time.sleep(0.5)
                        continue

                    parsed_payload, invalid_reason = parse_runctx_payload(text)
                    if parsed_payload is None:
                        last_input_hash = current_hash
                        write_hash(LAST_INPUT_HASH_FILE, current_hash)

                        if invalid_reason == "Clipboard contains a previous RUNCTX_RESULT":
                            time.sleep(0.5)
                            continue

                        print(f"\n⚠️  Invalid payload: {invalid_reason}")

                        # Try to extract id from text for error response
                        payload_id = None
                        try:
                            import yaml

                            tentative = yaml.safe_load(extract_code_fence(text))
                            if isinstance(tentative, dict):
                                payload_id = tentative.get("id")
                        except Exception:
                            pass

                        ignored_output = invalid_result(
                            invalid_reason,
                            hint="Fix the runctx payload, then copy it again.",
                            payload_id=payload_id,
                        )

                        set_latest_result(ignored_output)

                        set_clipboard(ignored_output)
                        print("\n" + ignored_output)
                        print("OK: copied invalid result to clipboard")
                        last_output_hash = sha(ignored_output)
                        write_hash(LAST_OUTPUT_HASH_FILE, last_output_hash)
                        time.sleep(0.5)
                        continue

                    payload = extract_code_fence(text)

                    last_input_hash = current_hash
                    write_hash(LAST_INPUT_HASH_FILE, current_hash)

                    print("\n===== RUNCTX PAYLOAD DETECTED =====")
                    print(payload[:1200])
                    if len(payload) > 1200:
                        print("\n... truncated preview ...")
                    print("===================================")

                    code, output = run_runctx(payload)
                    success = code == 0

                    # Parse output into structured format
                    data_items = []
                    error_msg = None

                    if success:
                        # Parse output as structured data
                        try:
                            # Check if output is already JSON (from batch processing)
                            if output.strip().startswith("[") or output.strip().startswith("{"):
                                parsed = json.loads(output)
                                data_items = parsed if isinstance(parsed, list) else [parsed]
                            else:
                                # Split by newlines for shell commands
                                lines = [
                                    line.strip()
                                    for line in output.strip().split("\n")
                                    if line.strip()
                                ]
                                data_items = lines if lines else [output] if output.strip() else []
                        except Exception:
                            data_items = [output] if output.strip() else []
                    else:
                        error_msg = output or "Command failed"

                    # Include id in output if present
                    output_obj = {
                        "success": success,
                        "data": data_items,
                        "error": error_msg,
                    }
                    if parsed_payload and parsed_payload.get("id") is not None:
                        output_obj["id"] = parsed_payload.get("id")

                    wrapped_output = json.dumps(output_obj, ensure_ascii=False)

                    set_latest_result(wrapped_output)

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
            except Exception as exc:
                print(f"WARN: watchctx loop error: {exc}")
                time.sleep(0.5)
    finally:
        # Remove PID file on exit
        try:
            PID_FILE.unlink(missing_ok=True)
        except Exception:
            pass
        if server:
            server.shutdown()
        if listener_process and listener_process.poll() is None:
            try:
                listener_process.terminate()
            except Exception:
                pass
