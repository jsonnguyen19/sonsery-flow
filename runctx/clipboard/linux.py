"""Linux clipboard backend (xclip / wl-clipboard)."""

import subprocess

from ..constants import CLIPBOARD_TIMEOUT

_GET_COMMANDS = ["xclip -selection clipboard -o", "wl-paste"]
_SET_COMMANDS = ["xclip -selection clipboard", "wl-copy"]


def _get_clipboard_linux() -> str:
    """Get clipboard on Linux using xclip or wl-clipboard."""
    for cmd in _GET_COMMANDS:
        try:
            result = subprocess.run(
                cmd, shell=True, text=True, capture_output=True, timeout=CLIPBOARD_TIMEOUT
            )
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
        except Exception:
            pass
    return ""


def _set_clipboard_linux(text: str) -> bool:
    """Set clipboard on Linux using xclip or wl-clipboard."""
    for cmd in _SET_COMMANDS:
        try:
            subprocess.run(
                cmd, input=text, text=True, shell=True, timeout=CLIPBOARD_TIMEOUT, check=True
            )
            return True
        except Exception:
            pass
    return False


__all__ = ["_get_clipboard_linux", "_set_clipboard_linux"]
