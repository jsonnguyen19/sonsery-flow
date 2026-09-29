"""Shell invocation builder (cross-platform).

Tra ve argv cua shell + command theo OS. Caller (shell_runner) spawn
subprocess tu argv nay, khong tu check OS nua.

Pattern: public `build_shell_candidates()` = dispatcher, private
`_shell_candidates_<platform>()`.

Fallback behavior:
- Windows / macOS: 1 candidate duy nhat, khong fallback (giu nguyen hanh vi cu).
- Linux: nhieu candidate (zsh -> bash -> sh), caller fallback khi FileNotFoundError.

Linux con source NVM khi command can Node runtime (npm/pnpm/yarn/node/...).
Tranh overhead ~3s moi lan load NVM cho cac command khong lien quan.
"""

from __future__ import annotations

from .system import current_os


def _shell_candidates_windows(cmd: str, needs_nvm: bool) -> list[list[str]]:
    """Windows: PowerShell, khong can source NVM."""
    return [["powershell.exe", "-NoProfile", "-Command", cmd]]


def _shell_candidates_macos(cmd: str, needs_nvm: bool) -> list[list[str]]:
    """macOS: zsh login (default shell tren macOS hien dai). Khong NVM."""
    return [["zsh", "-ic", cmd]]


def _shell_candidates_linux(cmd: str, needs_nvm: bool) -> list[list[str]]:
    """Linux: zsh -> bash -> sh. Source NVM khi command can Node."""
    if needs_nvm:
        wrapped_zsh = f"source ~/.nvm/nvm.sh && {cmd}"
        wrapped_other = f"source ~/.nvm/nvm.sh 2>/dev/null && {cmd}"
    else:
        wrapped_zsh = cmd
        wrapped_other = cmd
    return [
        ["zsh", "-l", "-c", wrapped_zsh],
        ["bash", "-c", wrapped_other],
        ["sh", "-c", wrapped_other],
    ]


_CANDIDATES_BY_OS = {
    "Windows": _shell_candidates_windows,
    "Darwin": _shell_candidates_macos,
}


def build_shell_candidates(cmd: str, needs_nvm: bool = False) -> list[list[str]]:
    """Tra ve danh sach argv candidate theo thu tu uu tien cho OS hien tai.

    Windows/macOS: 1 phan tu (caller khong fallback).
    Linux: nhieu phan tu (zsh -> bash -> sh).
    OS khac: fallback ve Linux.
    """
    builder = _CANDIDATES_BY_OS.get(current_os(), _shell_candidates_linux)
    return builder(cmd, needs_nvm)
