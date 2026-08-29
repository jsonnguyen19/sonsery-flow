"""install.py – cross-platform setup for sonsery AI dev workflow.

Supports: Windows (PowerShell/cmd), WSL, macOS, Linux.

What it does:
  1. Determines the install directory ($HOME/.config/sonsery or custom via --dir)
  2. Detects the user's shell config file (.zshrc / .bashrc / .bash_profile)
  3. Appends the source block if not already present
  4. Prints next steps

Usage:
    python3 install.py
    python3 install.py --dir /custom/path
    python3 install.py --shell bash
    python3 install.py --dry-run
"""
from __future__ import annotations

import argparse
import os
import platform
import shutil
import sys
from pathlib import Path


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

DEFAULT_CONFIG_DIR = Path.home() / ".config" / "sonsery"

SOURCE_BLOCK_MARKER = "# sonsery AI dev workflow"

SOURCE_BLOCK_TEMPLATE = """
# sonsery AI dev workflow
export SONSERY_CONFIG_DIR="{config_dir}"

if [[ -d "$SONSERY_CONFIG_DIR" ]]; then
  source "$SONSERY_CONFIG_DIR/ai-dev-agent.zsh"
  source "$SONSERY_CONFIG_DIR/ai-dev-help.zsh"
  source "$SONSERY_CONFIG_DIR/ai-dev-workflow.zsh"
  source "$SONSERY_CONFIG_DIR/watchctx.zsh"
fi
"""

_SYSTEM = platform.system()
_IS_WINDOWS = _SYSTEM == "Windows"
_IS_WSL = _SYSTEM == "Linux" and "microsoft" in platform.uname().release.lower()
_IS_MACOS = _SYSTEM == "Darwin"


# ---------------------------------------------------------------------------
# Shell detection
# ---------------------------------------------------------------------------

def detect_shell() -> str:
    """Return 'zsh', 'bash', or 'unknown'."""
    shell_env = os.environ.get("SHELL", "")
    if "zsh" in shell_env:
        return "zsh"
    if "bash" in shell_env:
        return "bash"
    if shutil.which("zsh"):
        return "zsh"
    if shutil.which("bash"):
        return "bash"
    return "unknown"


def get_rc_file(shell: str) -> Path | None:
    home = Path.home()
    if shell == "zsh":
        return home / ".zshrc"
    if shell == "bash":
        # macOS uses .bash_profile for login shells
        if _IS_MACOS:
            bp = home / ".bash_profile"
            if bp.exists():
                return bp
        return home / ".bashrc"
    return None


# ---------------------------------------------------------------------------
# Dependency check
# ---------------------------------------------------------------------------

def check_dependencies() -> list[str]:
    """Return list of missing recommended tools."""
    missing = []
    for tool in ("python3", "git", "rg", "tree"):
        if not shutil.which(tool):
            missing.append(tool)
    return missing


# ---------------------------------------------------------------------------
# Install
# ---------------------------------------------------------------------------

def install(
    config_dir: Path,
    shell: str,
    rc_file: Path | None,
    dry_run: bool,
) -> None:
    print(f"\n{'=' * 60}")
    print("  sonsery AI dev workflow – installer")
    print(f"{'=' * 60}")
    print(f"  Platform : {_SYSTEM}{'  (WSL)' if _IS_WSL else ''}")
    print(f"  Shell    : {shell}")
    print(f"  Config   : {config_dir}")
    if rc_file:
        print(f"  RC file  : {rc_file}")
    print(f"  Dry run  : {dry_run}")
    print()

    # 1. Check config dir exists
    if not config_dir.exists():
        print(f"ERROR: config directory does not exist: {config_dir}")
        print("Clone the repo first:")
        print(f"  git clone <repo-url> {config_dir}")
        sys.exit(1)

    # 2. Check dependencies
    missing = check_dependencies()
    if missing:
        print(f"WARN: missing recommended tools: {', '.join(missing)}")
        if "rg" in missing:
            print("  rg (ripgrep): https://github.com/BurntSushi/ripgrep")
        if "tree" in missing:
            print("  tree: install via your package manager")
        print()

    # 3. Patch shell RC file
    if rc_file is None:
        print("WARN: could not detect shell RC file — skipping auto-patch")
        print("Add this to your shell config manually:")
        print(SOURCE_BLOCK_TEMPLATE.format(config_dir=config_dir))
    else:
        block = SOURCE_BLOCK_TEMPLATE.format(config_dir=config_dir)

        if rc_file.exists():
            existing = rc_file.read_text(encoding="utf-8", errors="replace")
        else:
            existing = ""

        if SOURCE_BLOCK_MARKER in existing:
            print(f"OK: source block already present in {rc_file}")
        else:
            print(f"Patching {rc_file} ...")
            if not dry_run:
                with rc_file.open("a", encoding="utf-8", newline="\n") as f:
                    f.write(block)
            print(f"OK: added source block to {rc_file}")

    # 4. Next steps
    print()
    print("Next steps:")
    if rc_file:
        print(f"  1. Reload your shell:  source {rc_file}")
    print("  2. Start agent loop:   watchctx")
    print("  3. Run a payload:      runctx")
    print("  4. See help:           helpctx")
    print()

    if _IS_WINDOWS and not _IS_WSL:
        print("Windows (native) note:")
        print("  Run watchctx.py and runctx.py directly with Python:")
        print(f"    python {config_dir / 'watchctx.py'}")
        print(f"    python {config_dir / 'runctx.py'}")
        print()


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(description="Install sonsery AI dev workflow")
    parser.add_argument(
        "--dir",
        type=Path,
        default=DEFAULT_CONFIG_DIR,
        help=f"Config directory (default: {DEFAULT_CONFIG_DIR})",
    )
    parser.add_argument(
        "--shell",
        choices=["zsh", "bash"],
        default=None,
        help="Force shell (default: auto-detect)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print what would be done without making changes",
    )
    args = parser.parse_args()

    shell = args.shell or detect_shell()
    rc_file = get_rc_file(shell)

    install(
        config_dir=args.dir,
        shell=shell,
        rc_file=rc_file,
        dry_run=args.dry_run,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
