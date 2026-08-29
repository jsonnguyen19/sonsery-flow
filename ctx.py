#!/usr/bin/env python3
"""
Cross-platform context commands for Sonsery AI workflow.
Works on Windows (CMD/PowerShell) and WSL/Linux/Mac.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any


def get_project_root() -> Path:
    """Get project root (current working directory)."""
    return Path.cwd()


def run_git(args: list[str], check: bool = False) -> subprocess.CompletedProcess:
    """Run git command with proper encoding."""
    cmd = ["git"] + args
    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        check=check,
    )


def get_clipboard_text() -> str:
    """Get text from clipboard (cross-platform)."""
    if sys.platform == "win32":
        try:
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-Command", 
                 "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="ignore",
            )
            return result.stdout.replace("\r", "").strip()
        except Exception:
            return ""
    elif sys.platform == "darwin":
        result = subprocess.run(["pbpaste"], capture_output=True, text=True, encoding="utf-8")
        return result.stdout.strip()
    else:  # Linux/WSL
        # Try xclip, then xsel
        for cmd in [["xclip", "-selection", "clipboard", "-o"], ["xsel", "-b", "-o"]]:
            try:
                result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
                if result.returncode == 0 and result.stdout:
                    return result.stdout.strip()
            except FileNotFoundError:
                continue
        return ""


def set_clipboard_text(text: str) -> None:
    """Set text to clipboard (cross-platform)."""
    if sys.platform == "win32":
        # Use a here-string with proper escaping
        escaped = text.replace("'", "''")
        # Write to temp file to avoid command line length limits and escaping issues
        import tempfile
        with tempfile.NamedTemporaryFile(mode='w', suffix='.txt', delete=False, encoding='utf-8') as f:
            f.write(text)
            temp_file = f.name
        try:
            subprocess.run(
                ["powershell.exe", "-NoProfile", "-Command",
                 f"Get-Content -Path '{temp_file}' -Raw | Set-Clipboard"],
                check=False,
                capture_output=True,
            )
        finally:
            try:
                Path(temp_file).unlink()
            except Exception:
                pass
    elif sys.platform == "darwin":
        subprocess.run(["pbcopy"], input=text, text=True, encoding="utf-8", check=False)
    else:  # Linux/WSL
        for cmd in [["xclip", "-selection", "clipboard"], ["xsel", "-b"]]:
            try:
                subprocess.run(cmd, input=text, text=True, encoding="utf-8", check=False)
                break
            except FileNotFoundError:
                continue


def cmd_stagedctx(args: list[str]) -> None:
    """Copy staged git diff to clipboard."""
    parser = argparse.ArgumentParser(prog="stagedctx")
    parser.add_argument("--output", action="store_true", help="Save to staged-changes-context.txt")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    result = run_git(["--no-pager", "diff", "--cached", "--minimal", "--no-ext-diff"])
    content = result.stdout
    
    if content.strip():
        set_clipboard_text(content)
        if parsed.output:
            Path("staged-changes-context.txt").write_text(content, encoding="utf-8")
        if not parsed.silent:
            print(f"OK: copied staged context to clipboard ({len(content)} chars)")
            if parsed.output:
                print("OK: generated staged-changes-context.txt")
    else:
        if not parsed.silent:
            print("INFO: No staged changes")


def cmd_changesctx(args: list[str]) -> None:
    """Copy unstaged working diff to clipboard."""
    parser = argparse.ArgumentParser(prog="changesctx")
    parser.add_argument("--output", action="store_true", help="Save to changes-context.txt")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    exclude = ["node_modules", ".git", ".next", "dist", "build", "coverage"]
    git_args = ["--no-pager", "diff", "--minimal", "--no-ext-diff", "--", "."]
    for e in exclude:
        git_args.append(f":(exclude){e}")
    
    result = run_git(git_args)
    content = result.stdout
    
    if content.strip():
        set_clipboard_text(content)
        if parsed.output:
            Path("changes-context.txt").write_text(content, encoding="utf-8")
        if not parsed.silent:
            print(f"OK: copied working context to clipboard ({len(content)} chars)")
            if parsed.output:
                print("OK: generated changes-context.txt")
    else:
        if not parsed.silent:
            print("INFO: No unstaged changes")


def cmd_treectx(args: list[str]) -> None:
    """Copy directory tree to clipboard."""
    parser = argparse.ArgumentParser(prog="treectx")
    parser.add_argument("path", nargs="?", default=".", help="Directory path")
    parser.add_argument("depth", nargs="?", type=int, default=3, help="Tree depth")
    parser.add_argument("--output", action="store_true", help="Save to tree-context.txt")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    # Try tree command first
    exclude = "node_modules|.git|.next|dist|build|coverage"
    
    try:
        result = subprocess.run(
            ["tree", parsed.path, "-L", str(parsed.depth), "-I", exclude, "--dirsfirst", "--charset", "ascii"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        content = result.stdout
    except FileNotFoundError:
        # Fallback: use find/du on Linux, or dir on Windows
        if sys.platform == "win32":
            result = subprocess.run(
                ["cmd", "/c", f"dir /s /b {parsed.path}"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            content = result.stdout
        else:
            # Use find with maxdepth
            result = subprocess.run(
                ["find", parsed.path, "-maxdepth", str(parsed.depth), "-type", "d", "-o", "-type", "f"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            content = result.stdout
    
    if content.strip():
        set_clipboard_text(content)
        if parsed.output:
            Path("tree-context.txt").write_text(content, encoding="utf-8")
        if not parsed.silent:
            print(f"OK: copied tree context to clipboard ({len(content)} chars)")
            if parsed.output:
                print("OK: generated tree-context.txt")
    else:
        if not parsed.silent:
            print(f"INFO: No tree output for: {parsed.path}")


def cmd_smartctx(args: list[str]) -> None:
    """Smart context gathering."""
    parser = argparse.ArgumentParser(prog="smartctx")
    parser.add_argument("query", help="Search query")
    parser.add_argument("--output", action="store_true", help="Save to smart-context.txt")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    output_parts: list[str] = []
    
    # 1. Query
    output_parts.append(f"===== QUERY =====\n{parsed.query}\n")
    
    # 2. Git status
    status = run_git(["status", "--short"])
    output_parts.append(f"===== GIT STATUS =====\n{status.stdout}\n")
    
    # 3. Matching file paths (using find or dir)
    output_parts.append("===== MATCHING FILE PATHS =====\n")
    try:
        if sys.platform == "win32":
            # Use dir /s
            result = subprocess.run(
                ["cmd", "/c", f"dir /s /b | findstr /i {parsed.query}"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            output_parts.append(result.stdout[:5000])
        else:
            # Use find with grep
            result = subprocess.run(
                ["find", ".", "-type", "f"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            # Filter with grep if available
            if result.stdout:
                grep_result = subprocess.run(
                    ["grep", "-i", parsed.query],
                    input=result.stdout,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                )
                output_parts.append(grep_result.stdout[:5000])
    except Exception:
        output_parts.append("  (no file search available)\n")
    output_parts.append("\n")
    
    # 4. Working diff
    exclude = ["node_modules", ".git", ".next", "dist", "build", "coverage"]
    git_args = ["--no-pager", "diff", "--minimal", "--no-ext-diff", "--", "."]
    for e in exclude:
        git_args.append(f":(exclude){e}")
    diff = run_git(git_args)
    output_parts.append(f"===== WORKING DIFF =====\n{diff.stdout}\n")
    
    content = "".join(output_parts)
    if content.strip():
        set_clipboard_text(content)
        if parsed.output:
            Path("smart-context.txt").write_text(content, encoding="utf-8")
        if not parsed.silent:
            print(f"OK: copied smart context to clipboard ({len(content)} chars)")
            if parsed.output:
                print("OK: generated smart-context.txt")
    else:
        if not parsed.silent:
            print("INFO: No smart context output")


def cmd_cnctx(args: list[str]) -> None:
    """Clean generated context files."""
    parser = argparse.ArgumentParser(prog="cnctx")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    files = [
        "staged-changes-context.txt",
        "changes-context.txt",
        "grep-context.txt",
        "tree-context.txt",
        "smart-context.txt",
        "ai-context.txt",
    ]
    
    removed = []
    for f in files:
        path = Path(f)
        if path.exists():
            path.unlink()
            removed.append(f)
    
    if not parsed.silent:
        for f in removed:
            print(f"  ✓ removed: {f}")
        if removed:
            print(f"OK: cleaned {len(removed)} context files")
        else:
            print("INFO: No context files to clean")


def cmd_stagechanges(args: list[str]) -> None:
    """Stage all changes."""
    parser = argparse.ArgumentParser(prog="stagechanges")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    result = run_git(["add", "."])
    if not parsed.silent:
        print("OK: staged all changes")
        if result.stdout:
            print(result.stdout)


def cmd_undochanges(args: list[str]) -> None:
    """Revert unstaged changes."""
    parser = argparse.ArgumentParser(prog="undochanges")
    parser.add_argument("--silent", action="store_true", help="Silent mode")
    parsed = parser.parse_args(args)
    
    result = run_git(["restore", "."])
    if not parsed.silent:
        print("OK: reverted unstaged changes")
        if result.stdout:
            print(result.stdout)


def cmd_runctx(args: list[str]) -> None:
    """Execute runctx payload from clipboard."""
    # Get clipboard content
    content = get_clipboard_text()
    if not content:
        print("ERROR: Clipboard is empty")
        sys.exit(1)
    
    # Parse payload
    try:
        import yaml
        data = yaml.safe_load(content)
    except Exception as e:
        print(f"ERROR: Failed to parse payload: {e}")
        sys.exit(1)
    
    ctx_type = data.get("type")
    if ctx_type == "batch":
        # Process batch items
        for item in data.get("items", []):
            if "tree" in item:
                # Call treectx
                depth = item.get("depth", 3)
                path = item.get("tree", ".")
                cmd_treectx([str(path), str(depth), "--silent"])
            elif "run" in item:
                # Execute shell command
                cmd = item["run"]
                print(f"Running: {cmd}")
                result = subprocess.run(
                    cmd,
                    shell=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    capture_output=True,
                )
                print(result.stdout)
                if result.stderr:
                    print(result.stderr)
            elif "file" in item:
                # Read file
                file_path = Path(item["file"])
                if file_path.exists():
                    content = file_path.read_text(encoding="utf-8", errors="replace")
                    print(f"===== FILE: {file_path} =====")
                    print(content[:5000])
                    if len(content) > 5000:
                        print("... truncated ...")
                else:
                    print(f"File not found: {file_path}")
            elif "status" in item:
                result = run_git(["status", "--short"])
                print(result.stdout)
            elif "staged" in item:
                result = run_git(["--no-pager", "diff", "--cached", "--minimal", "--no-ext-diff"])
                print(result.stdout)
            elif "changes" in item:
                exclude = ["node_modules", ".git", ".next", "dist", "build", "coverage"]
                git_args = ["--no-pager", "diff", "--minimal", "--no-ext-diff", "--", "."]
                for e in exclude:
                    git_args.append(f":(exclude){e}")
                result = run_git(git_args)
                print(result.stdout)
            elif "smart" in item:
                # Smart context gathering
                query = item["smart"]
                print(f"===== SMART: {query} =====")
                
                # Git status
                print("===== GIT STATUS =====")
                result = run_git(["status", "--short"])
                print(result.stdout)
                
                # Matching file paths
                print("===== MATCHING FILE PATHS =====")
                try:
                    if sys.platform == "win32":
                        result = subprocess.run(
                            ["cmd", "/c", f"dir /s /b | findstr /i {query}"],
                            capture_output=True,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                        )
                        print(result.stdout[:5000])
                    else:
                        result = subprocess.run(
                            ["find", ".", "-type", "f"],
                            capture_output=True,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                        )
                        if result.stdout:
                            grep_result = subprocess.run(
                                ["grep", "-i", query],
                                input=result.stdout,
                                capture_output=True,
                                text=True,
                                encoding="utf-8",
                                errors="replace",
                            )
                            print(grep_result.stdout[:5000])
                except Exception as e:
                    print(f"  (no file search available: {e})")
                
                # Grep query
                print("===== GREP QUERY =====")
                try:
                    if sys.platform == "win32":
                        result = subprocess.run(
                            ["cmd", "/c", f"findstr /s /i {query} *.*"],
                            capture_output=True,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                        )
                        print(result.stdout[:5000])
                    else:
                        # Use grep
                        grep_cmd = f"grep -r -n --color=never -i {query} ."
                        result = subprocess.run(
                            grep_cmd,
                            shell=True,
                            capture_output=True,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                        )
                        print(result.stdout[:5000])
                except Exception as e:
                    print(f"  (no grep available: {e})")
                
                # Working diff
                print("===== WORKING DIFF =====")
                exclude = ["node_modules", ".git", ".next", "dist", "build", "coverage"]
                git_args = ["--no-pager", "diff", "--minimal", "--no-ext-diff", "--", "."]
                for e in exclude:
                    git_args.append(f":(exclude){e}")
                result = run_git(git_args)
                print(result.stdout)
            else:
                print(f"Unsupported item: {item}")
    elif ctx_type == "edit":
        for edit in data.get("edits", []):
            file_path = Path(edit["file"])
            if not file_path.exists():
                print(f"ERROR: File not found: {file_path}")
                continue
            content = file_path.read_text(encoding="utf-8", errors="replace")
            search = edit["search"]
            replace = edit["replace"]
            count = content.count(search)
            if count != 1:
                print(f"ERROR: {file_path} search matched {count} times")
                continue
            new_content = content.replace(search, replace)
            file_path.write_text(new_content, encoding="utf-8", newline="\n")
            print(f"OK: updated {file_path}")
    elif ctx_type == "write":
        for item in data.get("files", []):
            file_path = Path(item["file"])
            file_path.parent.mkdir(parents=True, exist_ok=True)
            file_path.write_text(item["content"], encoding="utf-8", newline="\n")
            print(f"OK: wrote {file_path}")
    else:
        print(f"ERROR: Unknown type: {ctx_type}")


def cmd_helpctx(args: list[str]) -> None:
    """Display help."""
    help_text = """
╔══════════════════════════════════════════════════════╗
║                 SONSERY AI WORKFLOW                 ║
╚══════════════════════════════════════════════════════╝

CONTEXT COMMANDS

  stagedctx [--output] [--silent]
    Copy staged git diff to clipboard.

  changesctx [--output] [--silent]
    Copy unstaged working diff to clipboard.

  treectx [path] [depth] [--output] [--silent]
    Copy directory tree to clipboard.

  smartctx <query> [--output] [--silent]
    Smart context gathering.

RUNCTX PROTOCOL

  runctx
    Execute runctx payload from clipboard.

UTILITY COMMANDS

  stagechanges [--silent]
    git add .

  undochanges [--silent]
    git restore .

  cnctx [--silent]
    Remove generated context files.

  helpctx
    Show this help.
"""
    print(help_text)


def main() -> int:
    """Main entry point."""
    if len(sys.argv) < 2:
        cmd_helpctx([])
        return 0
    
    command = sys.argv[1]
    args = sys.argv[2:]
    
    commands = {
        "stagedctx": cmd_stagedctx,
        "changesctx": cmd_changesctx,
        "treectx": cmd_treectx,
        "smartctx": cmd_smartctx,
        "cnctx": cmd_cnctx,
        "stagechanges": cmd_stagechanges,
        "undochanges": cmd_undochanges,
        "runctx": cmd_runctx,
        "helpctx": cmd_helpctx,
    }
    
    if command in commands:
        commands[command](args)
        return 0
    else:
        print(f"ERROR: Unknown command: {command}")
        print("Run 'helpctx' for available commands")
        return 1


if __name__ == "__main__":
    sys.exit(main())
