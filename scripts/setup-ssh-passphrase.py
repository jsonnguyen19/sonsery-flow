#!/usr/bin/env python3
"""
Setup SSH passphrase for the shell tool (git push/fetch/ls-remote...).

When a shell command runs in a background session without a TTY, ssh cannot
prompt for the passphrase. This script stores the passphrase in a location
that the askpass helper can read, so push/fetch run non-interactively.

Usage:
    python3 scripts/setup-ssh-passphrase.py            # save to file (~/.ssh/passphrase)
    python3 scripts/setup-ssh-passphrase.py --keyring  # save to system keyring (if available)
    python3 scripts/setup-ssh-passphrase.py --show     # show where the passphrase is stored
    python3 scripts/setup-ssh-passphrase.py --clear    # remove the stored passphrase

Or via pnpm:
    pnpm ssh:setup
    pnpm ssh:show
    pnpm ssh:clear
"""

from __future__ import annotations

import argparse
import getpass
import platform
import shutil
import subprocess
import sys
from pathlib import Path

SSH_DIR = Path.home() / ".ssh"
PASSPHRASE_FILE = SSH_DIR / "passphrase"
KEYRING_SERVICE = "ssh"
KEYRING_KEY = "github"


def _have_secret_tool() -> bool:
    return platform.system() == "Linux" and shutil.which("secret-tool") is not None


def _have_macos_security() -> bool:
    return platform.system() == "Darwin" and shutil.which("security") is not None


def cmd_show() -> int:
    """Print current status: where the passphrase is stored (if any)."""
    print("Current passphrase status:\n")

    found = False

    # 1. File
    if PASSPHRASE_FILE.exists():
        try:
            content = PASSPHRASE_FILE.read_text(encoding="utf-8").strip()
            masked = "*" * len(content) if content else "(empty)"
            mode = oct(PASSPHRASE_FILE.stat().st_mode & 0o777)
            print(f"  [file]    {PASSPHRASE_FILE}  ({masked}, mode {mode})")
            found = True
        except Exception as e:
            print(f"  [file]    {PASSPHRASE_FILE}  (read error: {e})")
    else:
        print(f"  [file]    {PASSPHRASE_FILE}  (not set)")

    # 2. Keyring
    if _have_secret_tool():
        try:
            r = subprocess.run(
                ["secret-tool", "lookup", "service", KEYRING_SERVICE, "key", KEYRING_KEY],
                capture_output=True,
                text=True,
                timeout=3,
            )
            if r.returncode == 0 and r.stdout.strip():
                print(f"  [keyring] service={KEYRING_SERVICE} key={KEYRING_KEY}  (stored)")
                found = True
            else:
                print(f"  [keyring] service={KEYRING_SERVICE} key={KEYRING_KEY}  (not set)")
        except Exception:
            print("  [keyring] cannot access")
    elif _have_macos_security():
        print("  [keyring] macOS Keychain (check with: security find-generic-password)")
    else:
        print("  [keyring] not available (no secret-tool / security)")

    # 3. Env var
    import os

    if os.environ.get("SONSSH_PASSPHRASE"):
        print("  [env]     SONSSH_PASSPHRASE  (set)")
        found = True
    else:
        print("  [env]     SONSSH_PASSPHRASE  (not set)")

    print()
    if not found:
        print("No passphrase found. Run: pnpm ssh:setup")
        return 1
    print("Passphrase found. git push/fetch will run non-interactively.")
    return 0


def cmd_clear() -> int:
    """Remove the stored passphrase (file + keyring if available)."""
    removed = []

    if PASSPHRASE_FILE.exists():
        try:
            PASSPHRASE_FILE.unlink()
            removed.append(str(PASSPHRASE_FILE))
        except Exception as e:
            print(f"WARN: could not remove {PASSPHRASE_FILE}: {e}")

    if _have_secret_tool():
        try:
            subprocess.run(
                ["secret-tool", "clear", "service", KEYRING_SERVICE, "key", KEYRING_KEY],
                capture_output=True,
                timeout=3,
            )
            removed.append(f"keyring:{KEYRING_SERVICE}/{KEYRING_KEY}")
        except Exception:
            pass

    if removed:
        print("Removed passphrase:")
        for x in removed:
            print(f"  - {x}")
    else:
        print("Nothing to remove.")
    return 0


def _save_to_file(passphrase: str) -> bool:
    try:
        SSH_DIR.mkdir(parents=True, exist_ok=True)
        PASSPHRASE_FILE.write_text(passphrase + "\n", encoding="utf-8", newline="\n")
        if platform.system() != "Windows":
            PASSPHRASE_FILE.chmod(0o600)
        return True
    except Exception as e:
        print(f"ERROR: could not write {PASSPHRASE_FILE}: {e}")
        return False


def _save_to_keyring(passphrase: str) -> bool:
    if _have_secret_tool():
        try:
            r = subprocess.run(
                [
                    "secret-tool",
                    "store",
                    "--label=ssh passphrase",
                    "service",
                    KEYRING_SERVICE,
                    "key",
                    KEYRING_KEY,
                ],
                input=passphrase,
                text=True,
                timeout=5,
            )
            return r.returncode == 0
        except Exception:
            return False
    if _have_macos_security():
        try:
            r = subprocess.run(
                [
                    "security",
                    "add-generic-password",
                    "-U",
                    "-s",
                    KEYRING_SERVICE,
                    "-a",
                    KEYRING_KEY,
                    "-w",
                    passphrase,
                ],
                capture_output=True,
                text=True,
                timeout=5,
            )
            return r.returncode == 0
        except Exception:
            return False
    return False


def cmd_setup(use_keyring: bool) -> int:
    """Prompt for the passphrase and store it in a file or the keyring."""
    print("Setup SSH passphrase for the shell tool\n")
    print("This is the passphrase for the key ~/.ssh/id_ed25519_github.")
    print("It will be stored so ssh can unlock the key automatically when")
    print("the shell tool runs git push/fetch.\n")

    backend = "file"
    if use_keyring:
        if _have_secret_tool() or _have_macos_security():
            backend = "keyring"
        else:
            print("WARN: --keyring requested but no secret-tool/security available.")
            print("Falling back to file.\n")

    try:
        pw1 = getpass.getpass("Enter passphrase: ")
        pw2 = getpass.getpass("Confirm passphrase: ")
    except (KeyboardInterrupt, EOFError):
        print("\nCancelled.")
        return 1

    if not pw1:
        print("ERROR: passphrase is empty.")
        return 1
    if pw1 != pw2:
        print("ERROR: passphrases do not match.")
        return 1

    print()
    if backend == "keyring":
        if _save_to_keyring(pw1):
            print(f"OK: stored in keyring (service={KEYRING_SERVICE}, key={KEYRING_KEY}).")
        else:
            print("ERROR: could not store in keyring. Retry without --keyring to use a file.")
            return 1
    else:
        if _save_to_file(pw1):
            print(f"OK: stored in {PASSPHRASE_FILE} (mode 600).")
        else:
            return 1

    print()
    print("Quick test:")
    print("  pnpm ssh:show     # show where the passphrase is stored")
    print("  git push          # run via the shell tool -> no passphrase prompt")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Setup SSH passphrase for the shell tool (auto git push).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--keyring", action="store_true", help="Store in the system keyring instead of a file"
    )
    group.add_argument("--show", action="store_true", help="Show where the passphrase is stored")
    group.add_argument("--clear", action="store_true", help="Remove the stored passphrase")
    args = parser.parse_args()

    if args.show:
        return cmd_show()
    if args.clear:
        return cmd_clear()
    return cmd_setup(use_keyring=args.keyring)


if __name__ == "__main__":
    sys.exit(main())
