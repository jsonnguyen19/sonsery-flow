from __future__ import annotations

import hashlib
import subprocess
import sys
import time
from pathlib import Path

RUNCTX_TYPES = {"batch", "edit", "write"}
BATCH_ACTION_KEYS = {"file", "grep", "staged", "changes", "run"}
ALLOWED_RUNS = {"typecheck", "lint", "test", "build"}
CONFIG_DIR = Path.home() / ".config" / "sonsery"
STATE_DIR = CONFIG_DIR / ".state"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"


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
    subprocess.run(["clip.exe"], input=text, text=True)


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


def parse_runctx_payload(text: str) -> dict | None:
    payload = extract_code_fence(text)
    if not payload or payload.startswith("RUNCTX_RESULT"):
        return None

    try:
        import yaml
        data = yaml.safe_load(payload)
    except Exception:
        return None

    if not isinstance(data, dict):
        return None

    ctx_type = data.get("type")
    if ctx_type not in RUNCTX_TYPES:
        return None

    if ctx_type == "batch":
        items = data.get("items")
        if not isinstance(items, list) or not items:
            return None
        allowed = BATCH_ACTION_KEYS | {"context"}
        for item in items:
            if not isinstance(item, dict):
                return None
            if any(key not in allowed for key in item):
                return None
            actions = [key for key in BATCH_ACTION_KEYS if key in item]
            if len(actions) != 1:
                return None
            if "run" in item and item["run"] not in ALLOWED_RUNS:
                return None
        return data

    if ctx_type == "edit":
        edits = data.get("edits")
        if not isinstance(edits, list) or not edits:
            return None
        for edit in edits:
            if not isinstance(edit, dict):
                return None
            if set(edit.keys()) != {"file", "search", "replace"}:
                return None
            if not isinstance(edit["file"], str) or not isinstance(edit["search"], str) or not isinstance(edit["replace"], str):
                return None
        return data

    if ctx_type == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None
        for item in files:
            if not isinstance(item, dict):
                return None
            if set(item.keys()) != {"file", "content"}:
                return None
            if not isinstance(item["file"], str) or not isinstance(item["content"], str):
                return None
        return data

    return None


def run_runctx(payload: str) -> tuple[int, str]:
    set_clipboard(payload)
    result = subprocess.run(
        "zsh -ic runctx",
        shell=True,
        text=True,
        capture_output=True,
        executable="/bin/bash",
    )

    stdout_stderr = ((result.stdout or "") + (result.stderr or "")).strip()
    clipboard_after_run = get_clipboard()

    if clipboard_after_run and clipboard_after_run.strip() != payload.strip():
        return result.returncode, clipboard_after_run.strip()

    return result.returncode, stdout_stderr or "runctx finished"


def main() -> int:
    print("watchctx started")
    print("Mode: MVP auto-run, no session, no preview, no result file")
    print("Waiting for runctx payload in clipboard...")

    last_input_hash = read_hash(LAST_INPUT_HASH_FILE) or sha(get_clipboard())
    last_output_hash = read_hash(LAST_OUTPUT_HASH_FILE)

    while True:
        try:
            text = get_clipboard()
            current_hash = sha(text)

            if (
                text
                and current_hash != last_input_hash
                and current_hash != last_output_hash
            ):
                parsed_payload = parse_runctx_payload(text)
                if parsed_payload is None:
                    last_input_hash = current_hash
                    write_hash(LAST_INPUT_HASH_FILE, current_hash)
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
                status = "success" if code == 0 else "failed"

                wrapped_output = "\n".join(
                    [
                        "RUNCTX_RESULT",
                        f"status: {status}",
                        "",
                        output,
                    ]
                ).strip()

                set_clipboard(wrapped_output)
                last_output_hash = sha(wrapped_output)
                write_hash(LAST_OUTPUT_HASH_FILE, last_output_hash)

                print(wrapped_output)
                print("OK: copied result to clipboard")

            time.sleep(0.5)

        except KeyboardInterrupt:
            print("\nwatchctx stopped")
            return 0


if __name__ == "__main__":
    raise SystemExit(main())
