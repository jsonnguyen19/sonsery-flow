#!/usr/bin/env python3
"""
Setup SSH passphrase cho tool shell (git push/fetch/ls-remote...).

Mac dinh tool chay non-interactive (stdin=DEVNULL, khong TTY) nen ssh khong
hoi duoc passphrase -> push fail. Script nay luu passphrase vao 1 noi ma
askpass helper doc duoc, de push chay tu dong.

Cach dung:
    python3 scripts/setup-ssh-passphrase.py            # luu vao file (~/.ssh/passphrase)
    python3 scripts/setup-ssh-passphrase.py --keyring  # luu vao keyring (neu co)
    python3 scripts/setup-ssh-passphrase.py --show     # xem dang luu o dau
    python3 scripts/setup-ssh-passphrase.py --clear    # xoa passphrase da luu

Hoac qua pnpm:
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
    """In trang thai hien tai: passphrase dang luu o dau (neu co)."""
    print("Trang thai passphrase hien tai:\n")

    found = False

    # 1. File
    if PASSPHRASE_FILE.exists():
        try:
            content = PASSPHRASE_FILE.read_text(encoding="utf-8").strip()
            masked = "*" * len(content) if content else "(empty)"
            mode = oct(PASSPHRASE_FILE.stat().st_mode & 0o777)
            print(f"  [file]    {PASSPHRASE_FILE}  ({masked}, quyen {mode})")
            found = True
        except Exception as e:
            print(f"  [file]    {PASSPHRASE_FILE}  (loi doc: {e})")
    else:
        print(f"  [file]    {PASSPHRASE_FILE}  (chua co)")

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
                print(f"  [keyring] service={KEYRING_SERVICE} key={KEYRING_KEY}  (da luu)")
                found = True
            else:
                print(f"  [keyring] service={KEYRING_SERVICE} key={KEYRING_KEY}  (chua co)")
        except Exception:
            print("  [keyring] khong truy cap duoc")
    elif _have_macos_security():
        print("  [keyring] macOS Keychain (kiem tra bang: security find-generic-password)")
    else:
        print("  [keyring] khong co san (khong co secret-tool / security)")

    # 3. Env var
    import os

    if os.environ.get("SONSSH_PASSPHRASE"):
        print("  [env]     SONSSH_PASSPHRASE  (dang set)")
        found = True
    else:
        print("  [env]     SONSSH_PASSPHRASE  (chua set)")

    print()
    if not found:
        print("Chua co passphrase. Chay: pnpm ssh:setup")
        return 1
    print("Da co passphrase. git push/fetch se chay tu dong.")
    return 0


def cmd_clear() -> int:
    """Xoa passphrase da luu (file + keyring neu co)."""
    removed = []

    if PASSPHRASE_FILE.exists():
        try:
            PASSPHRASE_FILE.unlink()
            removed.append(str(PASSPHRASE_FILE))
        except Exception as e:
            print(f"WARN: khong xoa duoc {PASSPHRASE_FILE}: {e}")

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
        print("Da xoa passphrase:")
        for x in removed:
            print(f"  - {x}")
    else:
        print("Khong co gi de xoa.")
    return 0


def _save_to_file(passphrase: str) -> bool:
    try:
        SSH_DIR.mkdir(parents=True, exist_ok=True)
        PASSPHRASE_FILE.write_text(passphrase + "\n", encoding="utf-8", newline="\n")
        if platform.system() != "Windows":
            PASSPHRASE_FILE.chmod(0o600)
        return True
    except Exception as e:
        print(f"LOI: khong ghi duoc {PASSPHRASE_FILE}: {e}")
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
    """Prompt nhap passphrase, luu vao file hoac keyring."""
    print("Setup SSH passphrase cho tool shell\n")
    print("Passphrase nay la passphrase cua key ~/.ssh/id_ed25519_github.")
    print("No duoc luu de ssh tu dong mo key khi chay git push/fetch qua tool.\n")

    backend = "file"
    if use_keyring:
        if _have_secret_tool() or _have_macos_security():
            backend = "keyring"
        else:
            print("WARN: --keyring duoc yeu cau nhung may khong co secret-tool/security.")
            print("Fallback sang file.\n")

    try:
        pw1 = getpass.getpass("Nhap passphrase: ")
        pw2 = getpass.getpass("Nhap lai de xac nhan: ")
    except (KeyboardInterrupt, EOFError):
        print("\nHuy.")
        return 1

    if not pw1:
        print("LOI: passphrase rong.")
        return 1
    if pw1 != pw2:
        print("LOI: hai lan nhap khong khop.")
        return 1

    print()
    if backend == "keyring":
        if _save_to_keyring(pw1):
            print(f"OK: da luu vao keyring (service={KEYRING_SERVICE}, key={KEYRING_KEY}).")
        else:
            print("LOI: khong luu duoc vao keyring. Thu lai voi --file hoac khong co --keyring.")
            return 1
    else:
        if _save_to_file(pw1):
            print(f"OK: da luu vao {PASSPHRASE_FILE} (quyen 600).")
        else:
            return 1

    print()
    print("Test nhanh:")
    print("  pnpm ssh:show     # xem dang luu o dau")
    print("  git push          # chay trong tool shell -> khong hoi passphrase")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Setup SSH passphrase cho tool shell (git push tu dong).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--keyring", action="store_true", help="Luu vao keyring he thong thay vi file"
    )
    group.add_argument("--show", action="store_true", help="Xem passphrase dang luu o dau")
    group.add_argument("--clear", action="store_true", help="Xoa passphrase da luu")
    args = parser.parse_args()

    if args.show:
        return cmd_show()
    if args.clear:
        return cmd_clear()
    return cmd_setup(use_keyring=args.keyring)


if __name__ == "__main__":
    sys.exit(main())
