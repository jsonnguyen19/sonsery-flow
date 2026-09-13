"""macOS clipboard backend (pbcopy / pbpaste)."""

import subprocess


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


__all__ = ["_get_clipboard_macos", "_set_clipboard_macos"]
