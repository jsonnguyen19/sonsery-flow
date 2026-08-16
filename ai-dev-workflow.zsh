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

grepctx() {
  local query="$1"
  local context="0"
  local tmp="/tmp/grepctx.txt"
  local output_file="grep-context.txt"
  local display=false
  local generate_file=false
  local silent=false

  shift || true

  while [[ "$#" -gt 0 ]]; do
    case "$1" in
      --context|-C)
        context="${2:-0}"
        shift 2
        ;;
      --output)
        generate_file=true
        shift
        ;;
      --display)
        display=true
        shift
        ;;
      --silent)
        silent=true
        shift
        ;;
      *)
        if [[ "$1" =~ ^[0-9]+$ ]]; then
          context="$1"
        fi
        shift
        ;;
    esac
  done

  if [[ -z "$query" ]]; then
    echo "ERROR: missing grep query"
    return 1
  fi

  local rg_args=(
    -F -n --hidden
    --glob '!node_modules'
    --glob '!.git'
    --glob '!.next'
    --glob '!dist'
    --glob '!build'
    --glob '!coverage'
    --glob '!grep-context.txt'
    --glob '!tree-context.txt'
    --glob '!staged-changes-context.txt'
    --glob '!changes-context.txt'
    --glob '!ai-context.txt'
  )

  if [[ "$context" =~ ^[0-9]+$ && "$context" -gt 0 ]]; then
    rg_args+=(-C "$context")
    rg "${rg_args[@]}" -- "$query" . | head -n 300 > "$tmp"
  else
    rg "${rg_args[@]}" -- "$query" . | head -n 200 > "$tmp"
  fi

  if [[ -s "$tmp" ]]; then
    _sonsery_copy_utf8_to_clip "$tmp"
    [[ "$generate_file" == "true" ]] && cp "$tmp" "$output_file"

    if [[ "$silent" == "true" ]]; then
      echo "OK: copied grep context to clipboard"
      [[ "$generate_file" == "true" ]] && echo "OK: generated $output_file"
    else
      _sonsery_display_output "$tmp" "GREP: $query (copied to clipboard)"
    fi
  else
    echo "No matches found for: $query" > /tmp/no_match.txt
    _sonsery_copy_utf8_to_clip /tmp/no_match.txt
    rm -f /tmp/no_match.txt

    if [[ "$silent" == "true" ]]; then
      echo "INFO: No matches found for: $query (copied to clipboard)"
    else
      _sonsery_display_output "$tmp" "GREP: $query (no matches - copied to clipboard)"
    fi
  fi

  rm -f "$tmp"
}

treectx() {
  local target="${1:-.}"
  local depth="${2:-3}"
  local tmp="/tmp/treectx.txt"
  local output_file="tree-context.txt"
  local display=false
  local generate_file=false
  local silent=false

  # Parse flags
  local args=()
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
      *)
        args+=("$arg")
        ;;
    esac
  done

  # Rebuild target and depth from args
  if [[ ${#args[@]} -gt 0 ]]; then
    target="${args[0]}"
  fi
  if [[ ${#args[@]} -gt 1 ]]; then
    depth="${args[1]}"
  fi

  tree "$target" \
    -L "$depth" \
    -I 'node_modules|.git|.next|dist|build|coverage' \
    --dirsfirst \
    --charset ascii \
    > "$tmp" 2>/dev/null

  if [[ -s "$tmp" ]]; then
    _sonsery_copy_utf8_to_clip "$tmp"
    [[ "$generate_file" == "true" ]] && cp "$tmp" "$output_file"

    if [[ "$silent" == "true" ]]; then
      echo "OK: copied tree context to clipboard"
      [[ "$generate_file" == "true" ]] && echo "OK: generated $output_file"
    else
      _sonsery_display_output "$tmp" "TREE: $target depth=$depth (copied to clipboard)"
    fi
  else
    if [[ "$silent" == "true" ]]; then
      echo "INFO: No tree output for: $target"
    else
      _sonsery_display_output "$tmp" "TREE: $target depth=$depth (no output)"
    fi
  fi

  rm -f "$tmp"
}

smartctx() {
  local query="$*"
  local tmp="/tmp/smartctx.txt"
  local output_file="smart-context.txt"
  local display=false
  local generate_file=false
  local silent=false
  local basename_query=""

  # Parse flags
  local args=()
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
      *)
        args+=("$arg")
        ;;
    esac
  done

  # Rebuild query from args
  query="${args[*]}"

  if [[ -n "$query" ]]; then
    basename_query="$(basename "$query")"
    basename_query="${basename_query%.*}"
  fi

  : > "$tmp"

  echo "===== QUERY =====" >> "$tmp"
  echo "$query" >> "$tmp"
  echo >> "$tmp"

  echo "===== GIT STATUS =====" >> "$tmp"
  git status --short >> "$tmp"
  echo >> "$tmp"

  echo "===== MATCHING FILE PATHS =====" >> "$tmp"
  rg --files \
    --glob '!node_modules' \
    --glob '!.git' \
    --glob '!.next' \
    --glob '!dist' \
    --glob '!build' \
    --glob '!coverage' \
    --glob '!grep-context.txt' \
    --glob '!tree-context.txt' \
    --glob '!staged-changes-context.txt' \
    --glob '!changes-context.txt' \
    --glob '!ai-context.txt' \
    2>/dev/null | rg -i -- "$query" | head -n 80 >> "$tmp"
  echo >> "$tmp"

  echo "===== GREP QUERY =====" >> "$tmp"
  rg -n --hidden \
    --glob '!node_modules' \
    --glob '!.git' \
    --glob '!.next' \
    --glob '!dist' \
    --glob '!build' \
    --glob '!coverage' \
    --glob '!grep-context.txt' \
    --glob '!tree-context.txt' \
    --glob '!staged-changes-context.txt' \
    --glob '!changes-context.txt' \
    --glob '!ai-context.txt' \
    2>/dev/null -- "$query" . | head -n 200 >> "$tmp"
  echo >> "$tmp"

  if [[ -n "$basename_query" && "$basename_query" != "$query" ]]; then
    echo "===== GREP BASENAME: $basename_query =====" >> "$tmp"
    rg -n --hidden \
      --glob '!node_modules' \
      --glob '!.git' \
      --glob '!.next' \
      --glob '!dist' \
      --glob '!build' \
      --glob '!coverage' \
      2>/dev/null "$basename_query" . | head -n 200 >> "$tmp"
    echo >> "$tmp"
  fi

  echo "===== WORKING DIFF =====" >> "$tmp"
  git --no-pager diff --minimal --no-ext-diff -- . \
    ':(exclude)node_modules' \
    ':(exclude).git' \
    ':(exclude).next' \
    ':(exclude)dist' \
    ':(exclude)build' \
    ':(exclude)coverage' \
    >> "$tmp"

  if [[ -s "$tmp" ]]; then
    _sonsery_copy_utf8_to_clip "$tmp"
    [[ "$generate_file" == "true" ]] && cp "$tmp" "$output_file"

    if [[ "$silent" == "true" ]]; then
      echo "OK: copied smart context to clipboard"
      [[ "$generate_file" == "true" ]] && echo "OK: generated $output_file"
    else
      _sonsery_display_output "$tmp" "SMART CONTEXT: $query (copied to clipboard)"
    fi
  else
    if [[ "$silent" == "true" ]]; then
      echo "INFO: No smart context output"
    else
      _sonsery_display_output "$tmp" "SMART CONTEXT: $query (no output)"
    fi
  fi

  rm -f "$tmp"
}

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

            if item.get("status"):
                out.write("===== GIT STATUS =====\n")
                code, output = run_shell("git status --short")
                out.write(output)
                out.write("\n")

            elif "tree" in item:
                target = str(item.get("tree") or ".")
                depth = int(item.get("depth", 3))
                out.write(f"===== TREE: {target} depth={depth} =====\n")

                code, output = run_args([
                    "tree",
                    target,
                    "-L",
                    str(depth),
                    "-I",
                    "node_modules|.git|.next|dist|build|coverage",
                    "--dirsfirst",
                    "--charset",
                    "ascii",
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
                    "rg --files --glob '!node_modules' --glob '!.git' --glob '!.next' --glob '!dist' --glob '!build' --glob '!coverage' "
                    f"| rg -i {query!r} | head -n 80"
                )
                out.write(output)
                out.write("\n")

                out.write("===== GREP QUERY =====\n")
                _code, output = run_shell(
                    "rg -n --hidden --glob '!node_modules' --glob '!.git' --glob '!.next' --glob '!dist' --glob '!build' --glob '!coverage' "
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
                    "--",
                    query,
                    ".",
                ])

                _code, output = run_args(args)
                limit = 300 if context > 0 else 200
                out.write("\n".join(output.splitlines()[:limit]))
                out.write("\n")

            elif item.get("staged"):
                out.write("===== STAGED DIFF =====\n")
                _code, output = run_shell("git --no-pager diff --cached --minimal --no-ext-diff")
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


raw = input_path.read_text(encoding="utf-8", errors="replace").strip()
data = load_payload(raw)
ctx_type = data.get("type")

if ctx_type == "batch":
    write_batch(data)

elif ctx_type == "edit":
    for edit in data.get("edits", []):
        path = safe_path(str(edit["file"]))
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
        path = safe_path(str(item["file"]))
        content = str(item.get("content", "")).rstrip() + "\n"

        write_text(path, content)
        print(f"OK: wrote {path}")


else:
    print(f"ERROR: Unknown type: {ctx_type}")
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
    tree-context.txt
    smart-context.txt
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
