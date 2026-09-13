"""Linux clipboard backend (xclip / wl-clipboard)."""

import subprocess


def _get_clipboard_linux() -> str:
    """Get clipboard on Linux using xclip or wl-clipboard."""
    for cmd in ["xclip -selection clipboard -o", "wl-paste"]:
        try:
            result = subprocess.run(cmd, shell=True, text=True, capture_output=True, timeout=2)
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
        except Exception:
            pass
    return ""


def _set_clipboard_linux(text: str) -> bool:
    """Set clipboard on Linux using xclip or wl-clipboard."""
    for cmd in ["xclip -selection clipboard", "wl-copy"]:
        try:
            subprocess.run(cmd, input=text, text=True, shell=True, timeout=2, check=True)
            return True
        except Exception:
            pass
    return False


__all__ = ["_get_clipboard_linux", "_set_clipboard_linux"]
