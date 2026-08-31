from __future__ import annotations

import base64
import hashlib
import json
import os
import platform
import queue
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RUNCTX_TOOLS = {"shell", "read", "replace", "write"}
READ_KEYS = {"path", "start", "end"}
SHELL_KEYS = {"commands"}
REPLACE_KEYS = {"path", "search", "replace"}
WRITE_KEYS = {"path", "content"}

CONFIG_DIR = Path.home() / ".config" / "sonsery"
STATE_DIR = CONFIG_DIR / ".state"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"
PID_FILE = STATE_DIR / "watchctx.pid"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 8765

latest_result = ""
latest_result_hash = ""
latest_result_lock = threading.Lock()

clipboard_event_queue: "queue.Queue[str]" = queue.Queue()


def _get_clipboard_linux() -> str:
    """Get clipboard on Linux using xclip or wl-clipboard."""
    for cmd in ["xclip -selection clipboard -o", "wl-paste"]:
        try:
            result = subprocess.run(
                cmd, shell=True, text=True, capture_output=True, timeout=2
            )
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
        except Exception:
            pass
    return ""


def _set_clipboard_linux(text: str) -> bool:
    """Set clipboard on Linux using xclip or wl-clipboard."""
    for cmd in ["xclip -selection clipboard", "wl-copy"]:
        try:
            subprocess.run(
                cmd, input=text, text=True, shell=True, timeout=2, check=True
            )
            return True
        except Exception:
            pass
    return False


def _get_clipboard_macos() -> str:
    """Get clipboard on macOS using pbpaste."""
    try:
        result = subprocess.run(["pbpaste"], text=True, capture_output=True, timeout=2)
        return result.stdout.strip() if result.returncode == 0 else ""
    except Exception:
        return ""


def _set_clipboard_macos(text: str) -> bool:
    """Set clipboard on macOS using pbcopy."""
    try:
        subprocess.run(["pbcopy"], input=text, text=True, timeout=2, check=True)
        return True
    except Exception:
        return False


def _get_clipboard_windows() -> str:
    """Get clipboard on Windows using PowerShell."""
    try:
        result = subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard",
            ],
            text=True,
            capture_output=True,
            timeout=2,
        )
        return result.stdout.replace("\r", "").strip() if result.returncode == 0 else ""
    except Exception:
        return ""


def _set_clipboard_windows(text: str) -> bool:
    """Set clipboard on Windows using PowerShell."""
    try:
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
            timeout=2,
            check=True,
        )
        return True
    except Exception:
        return False


def get_clipboard() -> str:
    """Cross-platform clipboard getter."""
    system = platform.system()
    if system == "Windows":
        return _get_clipboard_windows()
    elif system == "Darwin":
        return _get_clipboard_macos()
    else:
        return _get_clipboard_linux()


def set_clipboard(text: str) -> None:
    """Cross-platform clipboard setter."""
    system = platform.system()
    if system == "Windows":
        _set_clipboard_windows(text)
    elif system == "Darwin":
        _set_clipboard_macos(text)
    else:
        _set_clipboard_linux(text)


def start_clipboard_listener() -> subprocess.Popen | None:
    """Start clipboard listener - only supported on Windows."""
    if platform.system() != "Windows":
        print("INFO: Clipboard listener only supported on Windows, using polling")
        return None

    CLIPBOARD_LISTENER_PS1 = r"""
Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class RunctxClipboardListener : Form {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool AddClipboardFormatListener(IntPtr hwnd);

    public const int WM_CLIPBOARDUPDATE = 0x031D;
    public event EventHandler ClipboardChanged;

    public RunctxClipboardListener() {
        this.ShowInTaskbar = false;
        this.WindowState = FormWindowState.Minimized;
        this.Load += (s, e) => { AddClipboardFormatListener(this.Handle); };
    }

    protected override void WndProc(ref Message m) {
        if (m.Msg == WM_CLIPBOARDUPDATE) {
            ClipboardChanged?.Invoke(this, EventArgs.Empty);
        }
        base.WndProc(ref m);
    }
}
"@ -ReferencedAssemblies System.Windows.Forms

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

$listener = New-Object RunctxClipboardListener
$listener.add_ClipboardChanged({
    try {
        if ([System.Windows.Forms.Clipboard]::ContainsText()) {
            $text = [System.Windows.Forms.Clipboard]::GetText()
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
            $b64 = [Convert]::ToBase64String($bytes)
            Write-Output "###CLIP_START###"
            Write-Output $b64
            Write-Output "###CLIP_END###"
        }
    } catch {}
})

Write-Output "###LISTENER_READY###"
[System.Windows.Forms.Application]::Run($listener)
"""

    try:
        process = subprocess.Popen(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Sta",
                "-Command",
                CLIPBOARD_LISTENER_PS1,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
    except Exception as exc:
        print(f"WARN: clipboard listener failed to start: {exc}")
        return None

    ready = threading.Event()

    def read_listener_output() -> None:
        if process.stdout is None:
            return

        buffer: list[str] = []
        capturing = False

        for line in process.stdout:
            line = line.rstrip("\r\n")

            if line == "###LISTENER_READY###":
                ready.set()
                continue

            if line == "###CLIP_START###":
                capturing = True
                buffer = []
                continue

            if line == "###CLIP_END###":
                capturing = False
                b64_data = "".join(buffer)
                try:
                    text = base64.b64decode(b64_data).decode("utf-8", errors="replace")
                    clipboard_event_queue.put(text)
                except Exception:
                    pass
                continue

            if capturing:
                buffer.append(line)

    reader_thread = threading.Thread(target=read_listener_output, daemon=True)
    reader_thread.start()

    if not ready.wait(timeout=5):
        print("WARN: clipboard listener did not become ready, falling back to polling")
        try:
            process.terminate()
        except Exception:
            pass
        return None

    return process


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
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = text
        latest_result_hash = sha(text)


def get_latest_result_payload() -> dict[str, str | bool]:
    with latest_result_lock:
        return {
            "ok": True,
            "hash": latest_result_hash,
            "result": latest_result,
        }


def consume_latest_result() -> None:
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = ""
        latest_result_hash = ""


class BridgeHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path.startswith("/result"):
            self.send_json(get_latest_result_payload())
            return

        self.send_response(404)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def do_POST(self) -> None:
        if self.path.startswith("/result/consume"):
            consume_latest_result()
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.end_headers()
            return

        self.send_response(404)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def send_json(self, data: dict[str, str | bool]) -> None:
        payload = json.dumps(data).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, _format: str, *_args: object) -> None:
        return


def start_bridge_server() -> ThreadingHTTPServer | None:
    try:
        server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), BridgeHandler)
    except OSError as exc:
        print(
            f"WARN: bridge server unavailable on http://{BRIDGE_HOST}:{BRIDGE_PORT}: {exc}"
        )
        return None

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print(f"Bridge: http://{BRIDGE_HOST}:{BRIDGE_PORT}/result")
    print(f"Bridge consume: POST http://{BRIDGE_HOST}:{BRIDGE_PORT}/result/consume")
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


def invalid_result(reason: str, *, hint: str = "", payload_id=None) -> str:
    error_data = {"success": False, "data": [], "error": reason}

    # Add id if provided
    if payload_id is not None:
        error_data["id"] = payload_id

    # Add hint if provided
    if hint:
        error_data["hint"] = hint

    return json.dumps(error_data, ensure_ascii=False)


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

    # Check for required id field
    if "id" not in data:
        return None, "Payload must include an 'id' field"
    if not isinstance(data["id"], int):
        return None, "Payload 'id' must be an integer"

    tool = data.get("tool")
    if tool not in RUNCTX_TOOLS:
        return None, f"Unsupported or missing tool: {tool!r}"

    if tool == "shell":
        commands = data.get("commands")
        if not isinstance(commands, list) or not commands:
            return None, "Shell tool must include a non-empty commands array"
        for index, cmd in enumerate(commands):
            if not isinstance(cmd, str) or not cmd.strip():
                return None, f"Shell command #{index + 1} must be a non-empty string"
            if "\n" in cmd or "\r" in cmd:
                return None, f"Shell command #{index + 1} must be a single-line command"
        return data, ""

    if tool == "read":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Read tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Read item #{index + 1} must be an object"
            if "path" not in item:
                return None, f"Read item #{index + 1} must include 'path'"
            if not isinstance(item["path"], str) or not item["path"].strip():
                return None, f"Read item #{index + 1} 'path' must be a non-empty string"
            if "start" in item and not isinstance(item["start"], int):
                return None, f"Read item #{index + 1} 'start' must be an integer"
            if "end" in item and not isinstance(item["end"], int):
                return None, f"Read item #{index + 1} 'end' must be an integer"
            if "start" in item and "end" in item and item["start"] > item["end"]:
                return None, f"Read item #{index + 1} 'start' must be <= 'end'"
        return data, ""

    if tool == "replace":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Replace tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Replace item #{index + 1} must be an object"
            if set(item.keys()) != {"path", "search", "replace"}:
                return (
                    None,
                    f"Replace item #{index + 1} must contain only path, search, replace",
                )
            if not isinstance(item["path"], str) or not item["path"].strip():
                return (
                    None,
                    f"Replace item #{index + 1} 'path' must be a non-empty string",
                )
            if not isinstance(item["search"], str):
                return None, f"Replace item #{index + 1} 'search' must be a string"
            if not isinstance(item["replace"], str):
                return None, f"Replace item #{index + 1} 'replace' must be a string"
        return data, ""

    if tool == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Write tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Write item #{index + 1} must be an object"
            if set(item.keys()) != {"path", "content"}:
                return (
                    None,
                    f"Write item #{index + 1} must contain only path and content",
                )
            if not isinstance(item["path"], str) or not item["path"].strip():
                return (
                    None,
                    f"Write item #{index + 1} 'path' must be a non-empty string",
                )
            if not isinstance(item["content"], str):
                return None, f"Write item #{index + 1} 'content' must be a string"
        return data, ""

    return None, "Unknown runctx payload error"


def run_runctx(payload: str) -> tuple[int, str]:
    set_clipboard(payload)

    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    env["PYTHONUNBUFFERED"] = "1"

    # Use pure Python runctx_core instead of zsh
    import tempfile

    # Write payload to temp file
    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".txt", delete=False, encoding="utf-8"
    ) as f:
        f.write(payload)
        input_file = f.name

    output_file = tempfile.NamedTemporaryFile(
        mode="w", suffix=".txt", delete=False, encoding="utf-8"
    )
    output_file.close()

    # Call runctx_core as subprocess - use absolute path to runctx_core.py
    runctx_core_path = os.path.join(os.path.dirname(__file__), "runctx_core.py")
    process = subprocess.Popen(
        ["python3", runctx_core_path, input_file, output_file.name],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        bufsize=1,
    )

    output_chunks: list[str] = []
    started_at = time.time()
    last_update = 0
    bar_length = 30

    # Use a queue to pass output from thread to main
    output_queue: queue.Queue[str] = queue.Queue()

    def read_output() -> None:
        if process.stdout is None:
            return

        for line in process.stdout:
            output_queue.put(line)

    output_thread = threading.Thread(target=read_output, daemon=True)
    output_thread.start()

    while process.poll() is None:
        now = time.time()
        elapsed = int(now - started_at)

        # Clear progress bar line before printing output
        if output_queue.qsize() > 0:
            # Clear the entire line (50 spaces should be enough)
            print("\r" + " " * 80 + "\r", end="", flush=True)

        # Read all available lines from queue
        try:
            while True:
                line = output_queue.get_nowait()
                print(line, end="", flush=True)
                output_chunks.append(line)
        except queue.Empty:
            pass

        # Update progress bar every 0.2s, but only if no output in queue
        if now - last_update > 0.2 and output_queue.qsize() == 0:
            # Progress bar: [████████░░░░░░] 10s
            filled = int((elapsed % 60) / 60 * bar_length)
            bar = "█" * filled + "░" * (bar_length - filled)
            print(f"\rRunning runctx [{bar}] {elapsed}s", end="", flush=True)
            last_update = now

        time.sleep(0.05)

    # Clear progress bar line before final output
    print("\r" + " " * 80 + "\r", end="", flush=True)

    # Read any remaining output
    try:
        while True:
            line = output_queue.get_nowait()
            print(line, end="", flush=True)
            output_chunks.append(line)
    except queue.Empty:
        pass

    output_thread.join(timeout=2)

    elapsed = int(time.time() - started_at)
    print(f"\rRunning runctx done ({elapsed}s, exit={process.returncode}).")
    print()

    # Read output from the output file
    try:
        with open(output_file.name, "r", encoding="utf-8") as f:
            output_content = f.read().strip()
        # Clean up temp files
        try:
            os.unlink(input_file)
            os.unlink(output_file.name)
        except:
            pass

        return process.returncode, output_content
    except Exception as e:
        print(f"ERROR: Failed to read output: {e}")
        # Clean up temp files
        try:
            os.unlink(input_file)
            os.unlink(output_file.name)
        except:
            pass
        return process.returncode, f"ERROR: Failed to read output: {e}"

    stdout_stderr = "".join(output_chunks).strip()
    # Always return the actual output from runctx process
    # The runctx command may modify clipboard, but we want its stdout/stderr
    return process.returncode, stdout_stderr or "runctx finished"


def is_process_running(pid: int) -> bool:
    """Check if a process with given PID is running."""
    if platform.system() == "Windows":
        try:
            import ctypes
            from ctypes import wintypes

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if handle:
                kernel32.CloseHandle(handle)
                return True
            return False
        except Exception:
            return False
    else:
        try:
            import signal

            os.kill(pid, 0)
            return True
        except OSError:
            return False
        except Exception:
            return False


def shutdown_old_watchctx() -> None:
    """Shutdown previous watchctx process if exists. Cross-platform."""
    pid_file = PID_FILE
    if not pid_file.exists():
        return

    try:
        old_pid = int(pid_file.read_text(encoding="utf-8").strip())
        if is_process_running(old_pid):
            print(f"Shutting down old watchctx process (PID: {old_pid})...")

            if platform.system() == "Windows":
                # Use Windows API to terminate process
                try:
                    import ctypes
                    from ctypes import wintypes

                    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
                    PROCESS_TERMINATE = 0x0001
                    handle = kernel32.OpenProcess(PROCESS_TERMINATE, False, old_pid)
                    if handle:
                        # Send WM_CLOSE first for graceful shutdown
                        try:
                            import ctypes

                            user32 = ctypes.WinDLL("user32", use_last_error=True)
                            # Enumerate windows to find and close the process
                            # Simple approach: just terminate after small delay
                            time.sleep(0.5)
                        except Exception:
                            pass
                        # Terminate process
                        kernel32.TerminateProcess(handle, 0)
                        kernel32.CloseHandle(handle)
                        time.sleep(0.5)
                        if is_process_running(old_pid):
                            # Try harder - use taskkill
                            subprocess.run(
                                ["taskkill", "/F", "/PID", str(old_pid)],
                                capture_output=True,
                                timeout=5,
                            )
                        print(f"Successfully shut down old process (PID: {old_pid})")
                    else:
                        # Fallback to taskkill
                        subprocess.run(
                            ["taskkill", "/F", "/PID", str(old_pid)],
                            capture_output=True,
                            timeout=5,
                        )
                except Exception as e:
                    print(f"WARN: Failed to terminate process: {e}")
                    # Last resort
                    try:
                        subprocess.run(
                            ["taskkill", "/F", "/PID", str(old_pid)],
                            capture_output=True,
                            timeout=5,
                        )
                    except Exception:
                        pass
            else:
                # UNIX/Linux/macOS
                import signal

                try:
                    os.kill(old_pid, signal.SIGTERM)
                    time.sleep(0.5)
                    if is_process_running(old_pid):
                        os.kill(old_pid, signal.SIGKILL)
                        print(f"Force killed old process (PID: {old_pid})")
                    else:
                        print(f"Successfully shut down old process (PID: {old_pid})")
                except OSError:
                    pass
    except (ValueError, FileNotFoundError) as e:
        print(f"WARN: Failed to read PID file: {e}")

    # Remove stale PID file
    try:
        pid_file.unlink(missing_ok=True)
    except Exception:
        pass


def main() -> int:
    # Shutdown any previous watchctx process
    shutdown_old_watchctx()

    # Write current PID
    PID_FILE.parent.mkdir(parents=True, exist_ok=True)
    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")

    server = start_bridge_server()

    print("watchctx started")

    listener_process = start_clipboard_listener()
    event_driven = listener_process is not None

    if event_driven:
        print(
            "Mode: event-driven clipboard listener (no polling) + localhost result bridge"
        )
    else:
        print(
            "Mode: polling fallback (clipboard listener unavailable) + localhost result bridge"
        )

    print("Waiting for runctx payload in clipboard...")

    last_input_hash = read_hash(LAST_INPUT_HASH_FILE) or sha(get_clipboard())
    last_output_hash = read_hash(LAST_OUTPUT_HASH_FILE)

    try:
        while True:
            try:
                if event_driven:
                    if listener_process.poll() is not None:
                        print(
                            "WARN: clipboard listener process died, falling back to polling"
                        )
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

                if (
                    text
                    and current_hash != last_input_hash
                    and current_hash != last_output_hash
                ):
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

                        if (
                            invalid_reason
                            == "Clipboard contains a previous RUNCTX_RESULT"
                        ):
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
                            if output.strip().startswith(
                                "["
                            ) or output.strip().startswith("{"):
                                parsed = json.loads(output)
                                data_items = (
                                    parsed if isinstance(parsed, list) else [parsed]
                                )
                            else:
                                # Split by newlines for shell commands
                                lines = [
                                    line.strip()
                                    for line in output.strip().split("\n")
                                    if line.strip()
                                ]
                                data_items = (
                                    lines
                                    if lines
                                    else [output]
                                    if output.strip()
                                    else []
                                )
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


if __name__ == "__main__":
    raise SystemExit(main())
