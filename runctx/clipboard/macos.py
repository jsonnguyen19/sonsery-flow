"""macOS clipboard backend (pbcopy / pbpaste)."""

import subprocess

from ..constants import CLIPBOARD_TIMEOUT


def _get_clipboard_macos() -> str:
    """Get clipboard on macOS using pbpaste."""
    try:
        result = subprocess.run(
            ["pbpaste"], text=True, capture_output=True, timeout=CLIPBOARD_TIMEOUT
        )
        return result.stdout.strip() if result.returncode == 0 else ""
    except Exception:
        return ""


def _set_clipboard_macos(text: str) -> bool:
    """Set clipboard on macOS using pbcopy."""
    try:
        subprocess.run(["pbcopy"], input=text, text=True, timeout=CLIPBOARD_TIMEOUT, check=True)
        return True
    except Exception:
        return False


__all__ = ["_get_clipboard_macos", "_set_clipboard_macos"]
