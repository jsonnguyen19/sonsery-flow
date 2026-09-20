"""Windows clipboard backend + event-driven listener (PowerShell)."""

import base64
import platform
import queue
import subprocess
import threading

from ..constants import CLIPBOARD_TIMEOUT

clipboard_event_queue: "queue.Queue[str]" = queue.Queue()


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
            timeout=CLIPBOARD_TIMEOUT,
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
            timeout=CLIPBOARD_TIMEOUT,
            check=True,
        )
        return True
    except Exception:
        return False


def start_clipboard_listener():
    """Start clipboard listener - only supported on Windows.

    Tra ve None tren non-Windows (watcher se bao mode polling).
    """
    if platform.system() != "Windows":
        return None

    CLIPBOARD_LISTENER_PS1 = r"""
$ErrorActionPreference = 'Stop'

try {
    Add-Type -AssemblyName System.Windows.Forms
} catch {
    Write-Output "###LISTENER_ERROR### Cannot load System.Windows.Forms: $($_.Exception.Message)"
    exit 1
}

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
            EventHandler handler = ClipboardChanged;
            if (handler != null) {
                handler(this, EventArgs.Empty);
            }
        }
        base.WndProc(ref m);
    }
}
"@ -ReferencedAssemblies System.Windows.Forms

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

try {
    $listener = New-Object RunctxClipboardListener
} catch {
    Write-Output "###LISTENER_ERROR### Cannot create listener form: $($_.Exception.Message)"
    exit 1
}

$listener.add_ClipboardChanged({
    try {
        if ([System.Windows.Forms.Clipboard]::ContainsText()) {
            $text = [System.Windows.Forms.Clipboard]::GetText()
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
            $b64 = [Convert]::ToBase64String($bytes)
            [Console]::Out.WriteLine("###CLIP_START###")
            [Console]::Out.WriteLine($b64)
            [Console]::Out.WriteLine("###CLIP_END###")
            [Console]::Out.Flush()
        }
    } catch {
        [Console]::Error.WriteLine("handler error: $($_.Exception.Message)")
    }
})

Write-Output "###LISTENER_READY###"

try {
    [System.Windows.Forms.Application]::Run($listener)
} catch {
    Write-Output "###LISTENER_ERROR### Run loop failed: $($_.Exception.Message)"
    exit 1
}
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
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
    except Exception as exc:
        print(f"WARN: clipboard listener failed to start: {exc}")
        return None

    ready = threading.Event()
    listener_error: list[str] = []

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

            if line.startswith("###LISTENER_ERROR###"):
                msg = line[len("###LISTENER_ERROR###") :].strip()
                listener_error.append(msg)
                print(f"WARN: clipboard listener error: {msg}")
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

    def read_listener_stderr() -> None:
        if process.stderr is None:
            return
        for line in process.stderr:
            line = line.rstrip("\r\n")
            if line:
                print(f"WARN: clipboard listener stderr: {line}")

    reader_thread = threading.Thread(target=read_listener_output, daemon=True)
    reader_thread.start()
    stderr_thread = threading.Thread(target=read_listener_stderr, daemon=True)
    stderr_thread.start()

    if not ready.wait(timeout=5):
        print("WARN: clipboard listener did not become ready, falling back to polling")
        try:
            process.terminate()
        except Exception:
            pass
        return None

    # Neu PowerShell bao loi tuong minh truoc khi ready -> fallback polling.
    if listener_error:
        print("WARN: clipboard listener exited with error, falling back to polling")
        try:
            process.terminate()
        except Exception:
            pass
        return None

    return process


__all__ = [
    "_get_clipboard_windows",
    "_set_clipboard_windows",
    "clipboard_event_queue",
    "start_clipboard_listener",
]
