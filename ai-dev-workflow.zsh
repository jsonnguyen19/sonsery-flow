# ╔══════════════════════════════════════════════════════════════════╗
# ║                                                                  ║
# ║   ███████╗ ██████╗ ███╗   ██╗███████╗███████╗██████╗ ██╗   ██╗   ║
# ║   ██╔════╝██╔═══██╗████╗  ██║██╔════╝██╔════╝██╔══██╗╚██╗ ██╔╝   ║
# ║   ███████╗██║   ██║██╔██╗ ██║███████╗█████╗  ██████╔╝ ╚████╔╝    ║
# ║   ╚════██║██║   ██║██║╚██╗██║╚════██║██╔══╝  ██╔══██╗  ╚██╔╝     ║
# ║   ███████║╚██████╔╝██║ ╚████║███████║███████╗██║  ██║   ██║      ║
# ║   ╚══════╝ ╚═════╝ ╚═╝  ╚═══╝╚══════╝╚══════╝╚═╝  ╚═╝   ╚═╝      ║
# ║                                                                  ║
# ║             SONSERY AI DEV WORKFLOW · TERMINAL MODE              ║
# ║                                                                  ║
# ╚══════════════════════════════════════════════════════════════════╝

_sonsery_copy_utf8_to_clip() {
  local file="$1"
  if [[ -s "$file" ]]; then
    powershell.exe -NoProfile -NonInteractive -Command \
      '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; $text = [Console]::In.ReadToEnd(); Set-Clipboard -Value $text' \
      < "$file"
    return 0
  else
    echo "WARNING: No content to copy to clipboard"
    return 1
  fi
}

_sonsery_display_output() {
  local file="$1"
  local title="${2:-OUTPUT}"

  if [[ ! -s "$file" ]]; then
    echo ""
    echo "╔══════════════════════════════════════════════════════════════════╗"
    echo "║  $title"
    echo "╚══════════════════════════════════════════════════════════════════╝"
    echo ""
    echo "  (no content)"
    echo ""
    echo "────────────────────────────────────────────────────────────────────"
    return
  fi

  echo ""
  echo "╔══════════════════════════════════════════════════════════════════╗"
  echo "║  $title"
  echo "╚══════════════════════════════════════════════════════════════════╝"
  echo ""
  cat "$file"
  echo ""
  echo "────────────────────────────────────────────────────────────────────"
}

stagedctx() {
  local tmp="/tmp/stagedctx.txt"
  local output_file="staged-changes-context.txt"
  local display=false
  local generate_file=false
  local silent=false

  for arg in "$@"; do
    case "$arg" in
      --display)
        display=true
        ;;
      --output)
        generate_file=true
        ;;
      --silent)
        silent=true
        ;;
    esac
  done

  git --no-pager diff --cached --minimal --no-ext-diff > "$tmp"

  if [[ -s "$tmp" ]]; then
    _sonsery_copy_utf8_to_clip "$tmp"
    [[ "$generate_file" == "true" ]] && cp "$tmp" "$output_file"

    if [[ "$silent" == "true" ]]; then
      echo "OK: copied staged context to clipboard"
      [[ "$generate_file" == "true" ]] && echo "OK: generated $output_file"
    else
      _sonsery_display_output "$tmp" "STAGED CHANGES (copied to clipboard)"
    fi
  else
    if [[ "$silent" == "true" ]]; then
      echo "INFO: No staged changes"
    else
      _sonsery_display_output "$tmp" "STAGED CHANGES (no changes)"
    fi
  fi

  rm -f "$tmp"
}

changesctx() {
  local tmp="/tmp/changesctx.txt"
  local output_file="changes-context.txt"
  local display=false
  local generate_file=false
  local silent=false

  for arg in "$@"; do
    case "$arg" in
      --display)
        display=true
        ;;
      --output)
        generate_file=true
        ;;
      --silent)
        silent=true
        ;;
    esac
  done

  git --no-pager diff --minimal --no-ext-diff -- . \
    ':(exclude)node_modules' \
    ':(exclude).git' \
    ':(exclude).next' \
    ':(exclude)dist' \
    ':(exclude)build' \
    ':(exclude)coverage' \
    > "$tmp"

  if [[ -s "$tmp" ]]; then
    _sonsery_copy_utf8_to_clip "$tmp"
    [[ "$generate_file" == "true" ]] && cp "$tmp" "$output_file"

    if [[ "$silent" == "true" ]]; then
      echo "OK: copied working context to clipboard"
      [[ "$generate_file" == "true" ]] && echo "OK: generated $output_file"
    else
      _sonsery_display_output "$tmp" "UNSTAGED CHANGES (copied to clipboard)"
    fi
  else
    if [[ "$silent" == "true" ]]; then
      echo "INFO: No unstaged changes"
    else
      _sonsery_display_output "$tmp" "UNSTAGED CHANGES (no changes)"
    fi
  fi

  rm -f "$tmp"
}

# treectx and smartctx removed - no longer used (replaced by tool-based payloads)

runctx() {
  local input="/tmp/runctx-input.txt"
  local tmp="/tmp/runctx-output.txt"

  powershell.exe -NoProfile -Command \
    "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard" \
    | tr -d '\r' > "$input"

  python3 - "$input" "$tmp" <<'PY'
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import yaml

input_path = Path(sys.argv[1])
tmp_path = Path(sys.argv[2])

EXCLUDED_GLOBS = [
    "--glob", "!node_modules",
    "--glob", "!.git",
    "--glob", "!.next",
    "--glob", "!dist",
    "--glob", "!build",
    "--glob", "!coverage",
]


MAX_COMMAND_OUTPUT_CHARS = 30000
MAX_FILE_CHARS = 50000


def normalize_output(text: str, limit: int = MAX_COMMAND_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    return "\n".join([
        f"... output truncated to last {limit} chars ...",
        text[-limit:],
    ])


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


def load_payload(raw: str):
    text = strip_code_fence(raw)

    try:
        return yaml.safe_load(text) or {}
    except Exception as yaml_exc:
        try:
            return json.loads(text)
        except Exception:
            print(f"ERROR: Invalid runctx payload: {yaml_exc}")
            sys.exit(1)


def safe_path(value: str) -> Path:
    path = Path(value)

    if path.is_absolute():
        print(f"ERROR: absolute paths are not allowed: {value}")
        sys.exit(1)

    if ".." in path.parts:
        print(f"ERROR: parent traversal is not allowed: {value}")
        sys.exit(1)

    return path


def run_shell(cmd: str):
    env = os.environ.copy()
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"

    process = subprocess.Popen(
        ["zsh", "-ic", cmd],
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
        env=env,
    )

    chunks = []
    assert process.stdout is not None

    for line in process.stdout:
        print(line, end="")
        chunks.append(line)

    code = process.wait()
    return code, normalize_output("".join(chunks))


def run_args(args):
    process = subprocess.Popen(
        args,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
    )

    chunks = []
    assert process.stdout is not None

    for line in process.stdout:
        print(line, end="")
        chunks.append(line)

    code = process.wait()
    return code, normalize_output("".join(chunks))


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def write_text(path: Path, content: str):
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


def write_batch(data):
    with tmp_path.open("w", encoding="utf-8", newline="\n") as out:
        for item in data.get("items", []):
            if not isinstance(item, dict):
                out.write(f"===== INVALID ITEM =====\n{item!r}\n\n")
                continue

            if "run" in item:
                cmd = str(item["run"]).strip()

                out.write(f"===== RUN: {cmd} =====\n")
                out.write(f"COMMAND: {cmd}\n")
                code, output = run_shell(cmd)
                out.write(f"EXIT_CODE: {code}\n")
                out.write("===== OUTPUT =====\n")
                out.write(output)
                out.write("\n")

            elif "file_range" in item:
                spec = item["file_range"]
                if isinstance(spec, str):
                    path = safe_path(spec)
                    start = item.get("start")
                    end = item.get("end")
                else:
                    path = safe_path(str(spec.get("file", "")))
                    start = spec.get("start")
                    end = spec.get("end")

                out.write(f"===== FILE RANGE: {path} {start or 1}-{end or 'EOF'} =====\n")
                if not path.exists():
                    out.write(f"SKIPPED: missing {path}\n\n")
                else:
                    lines = read_text(path).splitlines()
                    start_line = max(1, int(start or 1))
                    end_line = min(len(lines), int(end or len(lines)))
                    if start_line > end_line:
                        out.write("SKIPPED: start > end\n\n")
                    else:
                        selected = lines[start_line - 1:end_line]
                        out.write("\n".join(f"{idx}: {line}" for idx, line in enumerate(selected, start=start_line)))
                        out.write("\n\n")

            elif "shell" in item:
                commands = item["shell"]
                if isinstance(commands, str):
                    commands = [commands]
                for cmd in commands:
                    out.write(f"===== SHELL: {cmd} =====\n")
                    out.write(f"COMMAND: {cmd}\n")
                    code, output = run_shell(cmd)
                    out.write(f"EXIT_CODE: {code}\n")
                    out.write("===== OUTPUT =====\n")
                    out.write(output)
                    out.write("\n")

            elif "read" in item:
                read_spec = item["read"]
                if isinstance(read_spec, str):
                    path = safe_path(read_spec)
                    start = item.get("start")
                    end = item.get("end")
                else:
                    path = safe_path(str(read_spec.get("path", "")))
                    start = read_spec.get("start")
                    end = read_spec.get("end")

                out.write(f"===== READ: {path} {start or 1}-{end or 'EOF'} =====\n")
                if not path.exists():
                    out.write(f"SKIPPED: missing {path}\n\n")
                else:
                    content = read_text(path)
                    out.write(normalize_output(content, MAX_FILE_CHARS))
                    out.write("\n\n")

            elif "replace" in item:
                replace_spec = item["replace"]
                path = safe_path(str(replace_spec.get("path", "")))
                search = replace_spec.get("search", "")
                replace = replace_spec.get("replace", "")

                out.write(f"===== REPLACE: {path} =====\n")
                if not path.exists():
                    out.write(f"SKIPPED: missing {path}\n\n")
                else:
                    content = read_text(path)
                    count = content.count(search)
                    if count != 1:
                        out.write(f"ERROR: search matched {count} times\n")
                        out.write(f"SEARCH: {search!r}\n\n")
                    else:
                        write_text(path, content.replace(search, replace))
                        out.write(f"OK: updated {path}\n\n")

            elif "write" in item:
                write_spec = item["write"]
                path = safe_path(str(write_spec.get("path", "")))
                content = str(write_spec.get("content", "")).rstrip() + "\n"

                out.write(f"===== WRITE: {path} =====\n")
                write_text(path, content)
                out.write(f"OK: wrote {path}\n\n")

            else:
                out.write(f"===== UNKNOWN ITEM =====\n{item!r}\n\n")

    print("BATCH_DONE")


raw = input_path.read_text(encoding="utf-8", errors="replace").strip()
data = load_payload(raw)

# Check for new tool-based format first
if "tool" in data and data["tool"] in ["shell", "read", "replace", "write"]:
    tool = data["tool"]

    if tool == "shell":
        commands = data.get("commands", [])
        for cmd in commands:
            print(f"===== SHELL: {cmd} =====")
            code, output = run_shell(cmd)
            print(output)

    elif tool == "read":
        files = data.get("files", [])
        for item in files:
            path = safe_path(str(item["path"]))
            start = item.get("start")
            end = item.get("end")

            print(f"===== READ: {path} {start or 1}-{end or 'EOF'} =====")
            if not path.exists():
                print(f"SKIPPED: missing {path}")
            else:
                if start is not None or end is not None:
                    output = read_file_range(path, start, end)
                    print(output)
                else:
                    content = read_text(path)
                    print(normalize_output(content, MAX_FILE_CHARS))

    elif tool == "replace":
        files = data.get("files", [])
        for item in files:
            path = safe_path(str(item["path"]))
            search = item["search"]
            replace = item["replace"]

            print(f"===== REPLACE: {path} =====")
            if not path.exists():
                print(f"ERROR: missing file: {path}")
                sys.exit(1)

            content = read_text(path)
            count = content.count(search)

            if count != 1:
                print(f"ERROR: {path} search matched {count} times")
                print(f"SEARCH: {search!r}")
                sys.exit(1)

            write_text(path, content.replace(search, replace))
            print(f"OK: updated {path}")

    elif tool == "write":
        files = data.get("files", [])
        for item in files:
            path = safe_path(str(item["path"]))
            content = str(item.get("content", "")).rstrip() + "\n"

            print(f"===== WRITE: {path} =====")
            write_text(path, content)
            print(f"OK: wrote {path}")

# Check for old format (batch/edit/write)
elif "type" in data and data["type"] in ["batch", "edit", "write"]:
    ctx_type = data["type"]

    if ctx_type == "batch":
        write_batch(data)

    elif ctx_type == "edit":
        for edit in data.get("edits", []):
            # Support both old (file) and new (path) format
            path_key = "path" if "path" in edit else "file"
            path = safe_path(str(edit[path_key]))
            old = edit["search"]
            new = edit["replace"]

            if not path.exists():
                print(f"ERROR: missing file: {path}")
                sys.exit(1)

            content = read_text(path)
            count = content.count(old)

            if count != 1:
                print(f"ERROR: {path} search matched {count} times")
                print(f"SEARCH: {old!r}")
                sys.exit(1)

            write_text(path, content.replace(old, new))
            print(f"OK: updated {path}")

    elif ctx_type == "write":
        for item in data.get("files", []):
            # Support both old (file) and new (path) format
            path_key = "path" if "path" in item else "file"
            path = safe_path(str(item[path_key]))
            content = str(item.get("content", "")).rstrip() + "\n"

            write_text(path, content)
            print(f"OK: wrote {path}")

else:
    print(f"ERROR: Unknown payload format. Missing 'tool' or 'type' field.")
    sys.exit(1)
PY

  if [[ -s "$tmp" ]]; then
    cat "$tmp"
    _sonsery_copy_utf8_to_clip "$tmp"
    echo "OK: copied runctx output"
  fi

  rm -f "$input" "$tmp"
}

cnctx() {
  local display=false
  local silent=false
  local files=(
    staged-changes-context.txt
    changes-context.txt
    grep-context.txt
    ai-context.txt
  )

  for arg in "$@"; do
    case "$arg" in
      --display)
        display=true
        ;;
      --silent)
        silent=true
        ;;
    esac
  done

  if [[ "$silent" == "true" ]]; then
    rm -f "${files[@]}"
    echo "OK: cleaned generated context files"
  else
    echo ""
    echo "╔══════════════════════════════════════════════════════════════════╗"
    echo "║  CLEANING CONTEXT FILES"
    echo "╚══════════════════════════════════════════════════════════════════╝"
    echo ""
    for file in "${files[@]}"; do
      if [[ -f "$file" ]]; then
        echo "  ✓ removed: $file"
        rm -f "$file"
      fi
    done
    echo ""
    echo "────────────────────────────────────────────────────────────────────"
    echo "OK: cleaned generated context files"
  fi
}

stagechanges() {
  local display=false
  local silent=false

  for arg in "$@"; do
    case "$arg" in
      --display)
        display=true
        ;;
      --silent)
        silent=true
        ;;
    esac
  done

  if [[ "$silent" == "true" ]]; then
    git add .
    echo "OK: staged all changes"
  else
    echo ""
    echo "╔══════════════════════════════════════════════════════════════════╗"
    echo "║  STAGING ALL CHANGES"
    echo "╚══════════════════════════════════════════════════════════════════╝"
    echo ""
    git add -v .
    echo ""
    echo "────────────────────────────────────────────────────────────────────"
    echo "OK: staged all changes"
  fi
}

undochanges() {
  local display=false
  local silent=false

  for arg in "$@"; do
    case "$arg" in
      --display)
        display=true
        ;;
      --silent)
        silent=true
        ;;
    esac
  done

  if [[ "$silent" == "true" ]]; then
    git restore .
    echo "OK: reverted unstaged changes"
  else
    echo ""
    echo "╔══════════════════════════════════════════════════════════════════╗"
    echo "║  REVERTING UNSTAGED CHANGES"
    echo "╚══════════════════════════════════════════════════════════════════╝"
    echo ""
    # Fix: git restore không có -v, dùng --verbose hoặc bỏ
    git restore --verbose . 2>/dev/null || git restore .
    echo ""
    echo "────────────────────────────────────────────────────────────────────"
    echo "OK: reverted unstaged changes"
  fi
}

# Source additional configs
source ~/.config/sonsery/ai-dev-help.zsh 2>/dev/null || true
source ~/.config/sonsery/ai-dev-agent.zsh 2>/dev/null || true
