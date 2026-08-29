"""runctx – cross-platform payload executor.

Runs as a standalone script from any shell (zsh, bash, sh, PowerShell, cmd).

Usage:
    python3 runctx.py                  # reads from clipboard
    python3 runctx.py <input_file>     # reads from file
    python3 runctx.py - <input_file> <output_file>  # legacy zsh heredoc mode
"""
from __future__ import annotations

import json
import os
import platform
import re
import subprocess
import sys
from pathlib import Path

try:
    import yaml
    _HAVE_YAML = True
except ImportError:
    _HAVE_YAML = False


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

MAX_COMMAND_OUTPUT_CHARS = 30_000
MAX_FILE_CHARS = 50_000

_SYSTEM = platform.system()  # 'Windows', 'Darwin', 'Linux'
_IS_WSL = _SYSTEM == "Linux" and "microsoft" in platform.uname().release.lower()
_IS_WINDOWS = _SYSTEM == "Windows"
_IS_MACOS = _SYSTEM == "Darwin"
_USE_POWERSHELL = _IS_WINDOWS or _IS_WSL


# ---------------------------------------------------------------------------
# Clipboard
# ---------------------------------------------------------------------------

def _detect_linux_clip() -> str:
    """Return the available Linux clipboard backend."""
    # Wayland
    if os.environ.get("WAYLAND_DISPLAY"):
        if _which("wl-paste"):
            return "wl"
    # X11
    if os.environ.get("DISPLAY"):
        if _which("xclip"):
            return "xclip"
        if _which("xsel"):
            return "xsel"
    return "none"


def _which(cmd: str) -> bool:
    import shutil
    return shutil.which(cmd) is not None


def get_clipboard() -> str:
    """Read text from system clipboard."""
    if _USE_POWERSHELL:
        result = subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard",
            ],
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.stdout.replace("\r", "").strip()

    if _IS_MACOS:
        result = subprocess.run(
            ["pbpaste"],
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.stdout.strip()

    backend = _detect_linux_clip()
    if backend == "wl":
        result = subprocess.run(
            ["wl-paste", "--no-newline"],
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.stdout.strip()
    if backend == "xclip":
        result = subprocess.run(
            ["xclip", "-selection", "clipboard", "-o"],
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.stdout.strip()
    if backend == "xsel":
        result = subprocess.run(
            ["xsel", "--clipboard", "--output"],
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.stdout.strip()

    return ""


def set_clipboard(text: str) -> None:
    """Write text to system clipboard."""
    if _USE_POWERSHELL:
        subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; "
                "$text = [Console]::In.ReadToEnd(); Set-Clipboard -Value $text",
            ],
            input=text,
            text=True,
            encoding="utf-8",
        )
        return

    if _IS_MACOS:
        subprocess.run(
            ["pbcopy"],
            input=text,
            text=True,
            encoding="utf-8",
        )
        return

    backend = _detect_linux_clip()
    if backend == "wl":
        subprocess.run(
            ["wl-copy"],
            input=text,
            text=True,
            encoding="utf-8",
        )
        return
    if backend == "xclip":
        subprocess.run(
            ["xclip", "-selection", "clipboard"],
            input=text,
            text=True,
            encoding="utf-8",
        )
        return
    if backend == "xsel":
        subprocess.run(
            ["xsel", "--clipboard", "--input"],
            input=text,
            text=True,
            encoding="utf-8",
        )
        return


# ---------------------------------------------------------------------------
# Shell detection
# ---------------------------------------------------------------------------

def _find_shell() -> list[str]:
    """Return [shell, interactive_flag, command_flag] for run_shell()."""
    import shutil
    for sh in ("zsh", "bash", "sh"):
        if shutil.which(sh):
            return [sh, "-ic"]
    # Windows fallback
    if _IS_WINDOWS:
        return ["cmd", "/c"]
    return ["sh", "-c"]


_SHELL_CMD = _find_shell()


# ---------------------------------------------------------------------------
# Payload parsing
# ---------------------------------------------------------------------------

def strip_code_fence(raw: str) -> str:
    text = raw.strip()
    if text.startswith("RUNCTX_RESULT"):
        print("ERROR: Clipboard contains RUNCTX_RESULT, not a runctx payload.")
        sys.exit(1)

    match = re.search(
        r"```(?:json|yaml|yml|zsh|bash|sh)?\s*\n([\s\S]*?)\n```",
        text,
        flags=re.IGNORECASE,
    )
    if match:
        return match.group(1).strip()
    return text


# Alias used by watchctx.py
extract_code_fence = strip_code_fence


RUNCTX_TYPES = {"batch", "edit", "write"}
BATCH_ACTION_KEYS = {"status", "tree", "smart", "file", "file_range", "grep", "staged", "changes", "run"}


def invalid_result(reason: str, *, hint: str = "") -> str:
    lines = [
        "RUNCTX_RESULT",
        "status: ignored",
        "",
        f"Reason: {reason}",
    ]
    if hint:
        lines.extend(["", f"Hint: {hint}"])
    return "\n".join(lines).strip()


def parse_runctx_payload(text: str) -> tuple[dict | None, str]:
    payload = strip_code_fence(text)
    if not payload:
        return None, "Clipboard is empty after extracting code fence"

    if payload.startswith("RUNCTX_RESULT"):
        return None, "Clipboard contains a previous RUNCTX_RESULT"

    try:
        if _HAVE_YAML:
            import yaml as _yaml
            data = _yaml.safe_load(payload)
        else:
            data = json.loads(payload)
    except Exception as exc:
        return None, f"YAML/JSON parse failed: {exc}"

    if not isinstance(data, dict):
        return None, "Payload root must be an object"

    ctx_type = data.get("type")
    if ctx_type not in RUNCTX_TYPES:
        return None, f"Unsupported or missing type: {ctx_type!r}"

    if ctx_type == "batch":
        items = data.get("items")
        if not isinstance(items, list) or not items:
            return None, "Batch payload must include a non-empty items array"
        allowed = BATCH_ACTION_KEYS | {"context", "depth", "start", "end"}
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                return None, f"Batch item #{index + 1} must be an object"
            unsupported = [key for key in item if key not in allowed]
            if unsupported:
                return None, f"Batch item #{index + 1} contains unsupported keys: {', '.join(unsupported)}"
            actions = [key for key in BATCH_ACTION_KEYS if key in item]
            if len(actions) != 1:
                return None, f"Batch item #{index + 1} must contain exactly one action key: {', '.join(sorted(BATCH_ACTION_KEYS))}"
            if "run" in item:
                if not isinstance(item["run"], str) or not item["run"].strip():
                    return None, "Run command must be a non-empty string"
                if "\n" in item["run"] or "\r" in item["run"]:
                    return None, "Run command must be a single-line command"
        return data, ""

    if ctx_type == "edit":
        edits = data.get("edits")
        if not isinstance(edits, list) or not edits:
            return None, "Edit payload must include a non-empty edits array"
        for index, edit in enumerate(edits):
            if not isinstance(edit, dict):
                return None, f"Edit item #{index + 1} must be an object"
            if set(edit.keys()) != {"file", "search", "replace"}:
                return None, f"Edit item #{index + 1} must contain only file, search, replace"
            if not all(isinstance(edit[k], str) for k in ("file", "search", "replace")):
                return None, f"Edit item #{index + 1} fields must be strings"
        return data, ""

    if ctx_type == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Write payload must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Write item #{index + 1} must be an object"
            if set(item.keys()) != {"file", "content"}:
                return None, f"Write item #{index + 1} must contain only file and content"
            if not all(isinstance(item[k], str) for k in ("file", "content")):
                return None, f"Write item #{index + 1} fields must be strings"
        return data, ""

    return None, "Unknown runctx payload error"


def load_payload(raw: str) -> dict:
    text = strip_code_fence(raw)
    if _HAVE_YAML:
        try:
            result = yaml.safe_load(text)
            if isinstance(result, dict):
                return result
        except Exception as yaml_exc:
            try:
                return json.loads(text)
            except Exception:
                print(f"ERROR: Invalid runctx payload: {yaml_exc}")
                sys.exit(1)
    else:
        try:
            return json.loads(text)
        except Exception as exc:
            print(f"ERROR: Invalid runctx payload (yaml not installed): {exc}")
            sys.exit(1)
    print("ERROR: Payload must be a JSON/YAML object")
    sys.exit(1)


# ---------------------------------------------------------------------------
# Path safety
# ---------------------------------------------------------------------------

def safe_path(value: str) -> Path:
    path = Path(value)
    if path.is_absolute():
        print(f"ERROR: absolute paths are not allowed: {value}")
        sys.exit(1)
    if ".." in path.parts:
        print(f"ERROR: parent traversal is not allowed: {value}")
        sys.exit(1)
    return path


# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------

def normalize_output(text: str, limit: int = MAX_COMMAND_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    return "\n".join([
        f"... output truncated to last {limit} chars ...",
        text[-limit:],
    ])


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def read_file_range(path: Path, start: int | None, end: int | None) -> str:
    lines = read_text(path).splitlines()
    start_line = max(1, int(start or 1))
    end_line = min(len(lines), int(end or len(lines)))
    if start_line > end_line:
        return ""
    selected = lines[start_line - 1:end_line]
    return "\n".join(
        f"{idx}: {line}"
        for idx, line in enumerate(selected, start=start_line)
    )


# ---------------------------------------------------------------------------
# Process runner
# ---------------------------------------------------------------------------

def _stream_process(process: subprocess.Popen) -> tuple[int, str]:
    chunks: list[str] = []
    assert process.stdout is not None
    for line in process.stdout:
        print(line, end="", flush=True)
        chunks.append(line)
    code = process.wait()
    return code, normalize_output("".join(chunks))


def run_shell(cmd: str) -> tuple[int, str]:
    """Run a shell command via the detected interactive shell."""
    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"

    process = subprocess.Popen(
        _SHELL_CMD + [cmd],
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
        env=env,
    )
    return _stream_process(process)


def run_args(args: list[str]) -> tuple[int, str]:
    """Run a command with explicit args list (no shell expansion)."""
    process = subprocess.Popen(
        args,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
    )
    return _stream_process(process)


# ---------------------------------------------------------------------------
# Batch executor
# ---------------------------------------------------------------------------

def write_batch(data: dict, out_path: Path) -> None:
    with out_path.open("w", encoding="utf-8", newline="\n") as out:
        for item in data.get("items", []):
            if not isinstance(item, dict):
                out.write(f"===== INVALID ITEM =====\n{item!r}\n\n")
                continue

            if item.get("status"):
                out.write("===== GIT STATUS =====\n")
                _code, output = run_shell("git status --short")
                out.write(output)
                out.write("\n")

            elif "tree" in item:
                target = str(item.get("tree") or ".")
                depth = int(item.get("depth", 3))
                out.write(f"===== TREE: {target} depth={depth} =====\n")
                _code, output = run_args([
                    "tree", target,
                    "-L", str(depth),
                    "-I", "node_modules|.git|.next|dist|build|coverage",
                    "--dirsfirst",
                    "--charset", "ascii",
                ])
                out.write(output)
                out.write("\n")

            elif "smart" in item:
                query = str(item["smart"])
                out.write(f"===== SMART: {query} =====\n")

                out.write("===== GIT STATUS =====\n")
                _code, output = run_shell("git status --short")
                out.write(output)
                out.write("\n")

                out.write("===== MATCHING FILE PATHS =====\n")
                _code, output = run_shell(
                    "rg --files --glob '!node_modules' --glob '!.git' "
                    "--glob '!.next' --glob '!dist' --glob '!build' --glob '!coverage' "
                    f"| rg -i {query!r} | head -n 80"
                )
                out.write(output)
                out.write("\n")

                out.write("===== GREP QUERY =====\n")
                _code, output = run_shell(
                    "rg -n --hidden --glob '!node_modules' --glob '!.git' "
                    "--glob '!.next' --glob '!dist' --glob '!build' --glob '!coverage' "
                    f"{query!r} . | head -n 200"
                )
                out.write(output)
                out.write("\n")

                out.write("===== WORKING DIFF =====\n")
                _code, output = run_shell(
                    "git --no-pager diff --minimal --no-ext-diff -- . "
                    "':(exclude)node_modules' ':(exclude).git' ':(exclude).next' "
                    "':(exclude)dist' ':(exclude)build' ':(exclude)coverage'"
                )
                out.write(output)
                out.write("\n")

            elif "file" in item:
                path = safe_path(str(item["file"]))
                out.write(f"===== FILE: {path} =====\n")
                if not path.exists():
                    out.write(f"SKIPPED: missing {path}\n\n")
                    continue
                content = read_text(path)
                out.write(normalize_output(content, MAX_FILE_CHARS))
                out.write("\n\n")

            elif "file_range" in item:
                spec = item["file_range"]
                if isinstance(spec, str):
                    path = safe_path(spec)
                    start = item.get("start")
                    end = item.get("end")
                else:
                    path = safe_path(str(spec["file"]))
                    start = spec.get("start")
                    end = spec.get("end")

                out.write(f"===== FILE RANGE: {path} {start or 1}-{end or 'EOF'} =====\n")
                if not path.exists():
                    out.write(f"SKIPPED: missing {path}\n\n")
                    continue
                out.write(read_file_range(path, start, end))
                out.write("\n\n")

            elif "grep" in item:
                query = str(item["grep"])
                context = int(item.get("context", 0))
                out.write(f"===== GREP: {query} =====\n")
                args = ["rg", "-F", "-n"]
                if context > 0:
                    args.extend(["-C", str(context)])
                args.extend([
                    "--hidden",
                    "--glob", "!node_modules",
                    "--glob", "!.git",
                    "--glob", "!.next",
                    "--glob", "!dist",
                    "--glob", "!build",
                    "--glob", "!coverage",
                    "--glob", "!grep-context.txt",
                    "--glob", "!tree-context.txt",
                    "--glob", "!staged-changes-context.txt",
                    "--glob", "!changes-context.txt",
                    "--glob", "!ai-context.txt",
                    "--", query, ".",
                ])
                _code, output = run_args(args)
                limit = 300 if context > 0 else 200
                out.write("\n".join(output.splitlines()[:limit]))
                out.write("\n")

            elif item.get("staged"):
                out.write("===== STAGED DIFF =====\n")
                _code, output = run_shell(
                    "git --no-pager diff --cached --minimal --no-ext-diff"
                )
                out.write(output)
                out.write("\n")

            elif item.get("changes"):
                out.write("===== WORKING DIFF =====\n")
                _code, output = run_shell(
                    "git --no-pager diff --minimal --no-ext-diff -- . "
                    "':(exclude)node_modules' ':(exclude).git' ':(exclude).next' "
                    "':(exclude)dist' ':(exclude)build' ':(exclude)coverage'"
                )
                out.write(output)
                out.write("\n")

            elif "run" in item:
                cmd = str(item["run"]).strip()
                out.write(f"===== RUN: {cmd} =====\n")
                out.write(f"COMMAND: {cmd}\n")
                code, output = run_shell(cmd)
                out.write(f"EXIT_CODE: {code}\n")
                out.write("===== OUTPUT =====\n")
                out.write(output)
                out.write("\n")

            else:
                out.write(f"===== UNKNOWN ITEM =====\n{item!r}\n\n")

    print("BATCH_DONE")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> int:
    """
    Modes:
      runctx.py                        – read clipboard, write result to clipboard
      runctx.py <input_file>           – read file, write result to clipboard
      runctx.py - <input_file> <out>   – legacy heredoc mode (zsh compat)
    """
    import tempfile

    # Legacy heredoc mode: python3 runctx.py - input_path output_path
    legacy_mode = len(sys.argv) >= 4 and sys.argv[1] == "-"
    file_mode = len(sys.argv) == 2 and sys.argv[1] != "-"

    if legacy_mode:
        input_path = Path(sys.argv[2])
        output_path = Path(sys.argv[3])
        raw = input_path.read_text(encoding="utf-8", errors="replace").strip()
    elif file_mode:
        input_path = Path(sys.argv[1])
        raw = input_path.read_text(encoding="utf-8", errors="replace").strip()
        output_path = None
    else:
        # Clipboard mode
        raw = get_clipboard()
        output_path = None

    if not raw:
        print("ERROR: No input (clipboard empty or file missing)")
        return 1

    data = load_payload(raw)
    ctx_type = data.get("type")

    with tempfile.NamedTemporaryFile(
        mode="w",
        suffix=".txt",
        delete=False,
        encoding="utf-8",
        newline="\n",
    ) as tmp_f:
        tmp_path = Path(tmp_f.name)

    try:
        if ctx_type == "batch":
            if output_path:
                write_batch(data, output_path)
            else:
                write_batch(data, tmp_path)
                result = tmp_path.read_text(encoding="utf-8")
                print(result)
                set_clipboard(result)
                print("OK: copied runctx output")

        elif ctx_type == "edit":
            lines: list[str] = []
            for edit in data.get("edits", []):
                path = safe_path(str(edit["file"]))
                old = edit["search"]
                new = edit["replace"]

                if not path.exists():
                    print(f"ERROR: missing file: {path}")
                    return 1

                content = read_text(path)
                count = content.count(old)

                if count != 1:
                    print(f"ERROR: {path} search matched {count} times")
                    print(f"SEARCH: {old!r}")
                    return 1

                write_text(path, content.replace(old, new))
                msg = f"OK: updated {path}"
                print(msg)
                lines.append(msg)

            if not output_path:
                result = "\n".join(lines)
                set_clipboard(result)
                print("OK: copied runctx output")

        elif ctx_type == "write":
            lines = []
            for item in data.get("files", []):
                path = safe_path(str(item["file"]))
                content = str(item.get("content", "")).rstrip() + "\n"
                write_text(path, content)
                msg = f"OK: wrote {path}"
                print(msg)
                lines.append(msg)

            if not output_path:
                result = "\n".join(lines)
                set_clipboard(result)
                print("OK: copied runctx output")

        else:
            print(f"ERROR: Unknown type: {ctx_type}")
            return 1

    finally:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            pass

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
