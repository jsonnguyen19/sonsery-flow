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


__all__ = [
    "_get_clipboard_windows",
    "_set_clipboard_windows",
    "clipboard_event_queue",
    "start_clipboard_listener",
]
