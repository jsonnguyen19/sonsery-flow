"""run_runctx: execute runctx_core as subprocess with progress bar.

Giu nguyen hanh vi (progress bar, temp file, queue).
Chi khac: base path tro ve project root (chua runctx_core.py facade) thay vi
package dir, de khong doi CLI contract.

Moi line stdout doc tu subprocess duoc append vao terminal log ring buffer
(sau khi filter \\r va skip progress bar), de popup/side panel xem duoc.
"""

import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Tuple

import yaml

from .platform.clipboard import set_clipboard
from .state import append_log
from .utils import askpass
from .utils.fence import extract_code_fence

# Project root = parent cua package `runctx/`
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_RUNCTX_CORE_FACADE = _PROJECT_ROOT / "runctx_core.py"


def _unlink_quiet(path: str) -> None:
    """Xoa file, bo qua moi loi (file co the da bi xoa hoac khong ton tai)."""
    try:
        os.unlink(path)
    except OSError:
        pass


def _will_need_tty(payload: str) -> bool:
    """True neu payload se chay shell auth command ma KHONG co passphrase
    available -> process con se chay voi TTY (interactive_tty=True).

    Khi do, ssh se chiem /dev/tty de prompt passphrase truc tiep. Progress bar
    cua runner phai tat de tranh ghi de \\r len prompt cua ssh (khong di qua
    stdout pipe nen runner khong the detect tu output).
    """
    try:
        parsed = yaml.safe_load(extract_code_fence(payload))
    except Exception:
        return False
    if not isinstance(parsed, dict):
        return False
    if parsed.get("tool") != "shell":
        return False
    commands = parsed.get("commands")
    if not isinstance(commands, list):
        return False
    if not any(isinstance(c, str) and askpass.is_auth_command(c) for c in commands):
        return False
    # Chi can TTY khi KHONG co passphrase tu dong (env/file/keyring).
    return askpass.get_passphrase() is None


def run_runctx(payload: str) -> Tuple[int, str]:
    set_clipboard(payload)

    # Khi payload la auth command va chua co passphrase tu dong -> process con
    # se chay voi TTY (xem shell_runner.run_shell). ssh se prompt truc tiep
    # tren /dev/tty; progress bar cua runner phai tat de khong de len prompt.
    suppress_progress = _will_need_tty(payload)

    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    env["PYTHONUNBUFFERED"] = "1"

    # Write payload to temp file
    with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False, encoding="utf-8") as f:
        f.write(payload)
        input_file = f.name

    output_file = tempfile.NamedTemporaryFile(
        mode="w", suffix=".txt", delete=False, encoding="utf-8"
    )
    output_file.close()

    try:
        # Call runctx_core facade (project root) as subprocess
        runctx_core_path = str(_RUNCTX_CORE_FACADE)
        process = subprocess.Popen(
            [sys.executable, runctx_core_path, input_file, output_file.name],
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
                # Terminal log: tach theo \\r, append TAT CA segment khong rong
                # (khong chi segment cuoi) de tranh mat output xen giua progress bar.
                # Skip segment khop prefix progress bar.
                # Known limitation: neu subprocess ghi de len chinh dong do bang \\r
                # (vd progress bar redraw), segment cu bi mat la dung y do.
                try:
                    segments = [s.strip() for s in line.split("\r")]
                    for seg in segments:
                        if not seg:
                            continue
                        if seg.startswith("running runctx ["):
                            continue
                        append_log(seg)
                except Exception:
                    pass
                output_queue.put(line)

        output_thread = threading.Thread(target=read_output, daemon=True)
        output_thread.start()

        # Khi suppress_progress: khong in progress bar (tranh de len prompt
        # passphrase cua ssh). Chi stream output binh thuong.
        if suppress_progress:
            print("running runctx (interactive auth, waiting for input)...", flush=True)

        while process.poll() is None:
            now = time.time()
            elapsed = int(now - started_at)

            # Clear progress bar line before printing output
            if output_queue.qsize() > 0:
                # Clear the entire line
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
            # VA khong phai auth command (tranh de len ssh prompt).
            if not suppress_progress and now - last_update > 0.2 and output_queue.qsize() == 0:
                # Progress bar: [████████░░░░░░] 10s
                filled = int((elapsed % 60) / 60 * bar_length)
                bar = "█" * filled + "░" * (bar_length - filled)
                print(f"\rrunning runctx [{bar}] {elapsed}s", end="", flush=True)
                last_update = now

            time.sleep(0.05)

        # Clear progress bar line before final output (skip khi suppress vi
        # khong co progress bar nao de clear, va tranh xoa dong prompt cuoi cua
        # ssh neu user vua nhap xong).
        if not suppress_progress:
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
        print(f"\rrunning runctx done ({elapsed}s, exit={process.returncode}).")
        print()
        append_log(f"running runctx done ({elapsed}s, exit={process.returncode}).")

        # Read output from the output file
        try:
            with open(output_file.name, encoding="utf-8") as f:
                output_content = f.read().strip()
            return process.returncode, output_content
        except Exception as e:
            print(f"ERROR: Failed to read output: {e}")
            return process.returncode, f"ERROR: Failed to read output: {e}"
    finally:
        # Cleanup temp files
        _unlink_quiet(input_file)
        _unlink_quiet(output_file.name)
