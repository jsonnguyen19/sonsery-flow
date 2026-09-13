"""Cross-platform clipboard dispatch."""

import platform

from .linux import _get_clipboard_linux, _set_clipboard_linux
from .macos import _get_clipboard_macos, _set_clipboard_macos
from .windows import (
    _get_clipboard_windows,
    _set_clipboard_windows,
    start_clipboard_listener,
)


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


__all__ = [
    "_get_clipboard_linux",
    "_get_clipboard_macos",
    "_get_clipboard_windows",
    "_set_clipboard_linux",
    "_set_clipboard_macos",
    "_set_clipboard_windows",
    "get_clipboard",
    "set_clipboard",
    "start_clipboard_listener",
]
