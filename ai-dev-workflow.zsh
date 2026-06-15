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
  powershell.exe -NoProfile -NonInteractive -Command \
    '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; $text = [Console]::In.ReadToEnd(); Set-Clipboard -Value $text' \
    < "$file"
}

stagedctx() {
  local tmp="/tmp/stagedctx.txt"

  git --no-pager diff --cached --minimal --no-ext-diff > "$tmp"
  _sonsery_copy_utf8_to_clip "$tmp"

  [[ "$1" == "--output" ]] && cp "$tmp" staged-changes-context.txt
  rm -f "$tmp"

  echo "OK: copied staged context"
}

changesctx() {
  local tmp="/tmp/changesctx.txt"

  git --no-pager diff --minimal --no-ext-diff -- . \
    ':(exclude)node_modules' \
    ':(exclude).git' \
    ':(exclude).next' \
    ':(exclude)dist' \
    ':(exclude)build' \
    ':(exclude)coverage' \
    > "$tmp"

  _sonsery_copy_utf8_to_clip "$tmp"

  [[ "$1" == "--output" ]] && cp "$tmp" changes-context.txt
  rm -f "$tmp"

  echo "OK: copied working context"
}

grepctx() {
  local query="$1"
  local context="0"
  local output="false"
  local tmp="/tmp/grepctx.txt"

  shift || true

  while [[ "$#" -gt 0 ]]; do
    case "$1" in
      --context|-C)
        context="${2:-0}"
        shift 2
        ;;
      --output)
        output="true"
        shift
        ;;
      *)
        if [[ "$1" =~ '^[0-9]+$' ]]; then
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

  if [[ "$context" =~ '^[0-9]+$' && "$context" -gt 0 ]]; then
    rg -F -n -C "$context" --hidden \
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
      -- "$query" . | head -n 300 > "$tmp"
  else
    rg -F -n --hidden \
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
      -- "$query" . | head -n 200 > "$tmp"
  fi

  _sonsery_copy_utf8_to_clip "$tmp"

  [[ "$output" == "true" ]] && cp "$tmp" grep-context.txt
  rm -f "$tmp"

  echo "OK: copied grep context"
}

treectx() {
  local target="${1:-.}"
  local depth="${2:-3}"
  local tmp="/tmp/treectx.txt"

  tree "$target" \
    -L "$depth" \
    -I 'node_modules|.git|.next|dist|build|coverage' \
    --dirsfirst \
    --charset ascii \
    > "$tmp"

  _sonsery_copy_utf8_to_clip "$tmp"

  [[ "$3" == "--output" ]] && cp "$tmp" tree-context.txt
  rm -f "$tmp"

  echo "OK: copied tree context"
}

smartctx() {
  local query="$*"
  local tmp="/tmp/smartctx.txt"
  local basename_query=""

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
    | rg -i -- "$query" | head -n 80 >> "$tmp"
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
    -- "$query" . | head -n 200 >> "$tmp"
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
      "$basename_query" . | head -n 200 >> "$tmp"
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

  _sonsery_copy_utf8_to_clip "$tmp"
  rm -f "$tmp"

  echo "OK: copied smart context"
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


DANGEROUS_PATTERNS = [
    "git commit",
    "git push",
    "git reset --hard",
    "git clean",
    "git rebase",
    "git merge",
    "rm ",
    "delete",
    "drop",
    "truncate",
    "format",
    ":!"
]

def is_dangerous(cmd: str) -> bool:
    cmd_lower = cmd.lower()
    for pattern in DANGEROUS_PATTERNS:
        if pattern in cmd_lower:
            return True
    return False

def require_confirm(cmd: str) -> bool:
    if not is_dangerous(cmd):
        return True
    
    # Try to detect if we're in an interactive terminal
    is_interactive = False
    try:
        import sys
        if sys.stdin.isatty():
            is_interactive = True
        else:
            # Try to open /dev/tty as a fallback
            with open('/dev/tty', 'r') as tty:
                is_interactive = True
    except Exception:
        is_interactive = False
    
    if not is_interactive:
        print(f"\n⚠️  DANGEROUS COMMAND BLOCKED: {cmd}")
        print("This command cannot be auto-executed via watchctx.")
        print("Please copy the payload and run 'runctx' manually in an interactive terminal.")
        return False
    
    print(f"\n⚠️  DANGEROUS COMMAND: {cmd}")
    print("This may modify repository, delete files, or cause irreversible changes.")
    
    try:
        with open('/dev/tty', 'r') as tty:
            print("Confirm? (y/N): ", end='', flush=True)
            response = tty.readline().strip().lower()
    except Exception:
        response = input("Confirm? (y/N): ").strip().lower()
    
    return response in ("y", "yes")

def run_shell(cmd: str):
    if not require_confirm(cmd):
        print(f"SKIPPED: {cmd} (not confirmed)")
        return 1, "Command skipped by user"
    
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
    results = []
    for edit in data.get("edits", []):
        path = safe_path(str(edit["file"]))
        old = edit["search"]
        new = edit["replace"]

        if not path.exists():
            results.append(f"ERROR: missing file: {path}")
            break

        content = read_text(path)
        count = content.count(old)

        if count != 1:
            results.append(f"ERROR: {path} search matched {count} times")
            results.append(f"SEARCH: {old!r}")
            break

        write_text(path, content.replace(old, new))
        results.append(f"OK: updated {path}")
    
    if any(r.startswith("ERROR") for r in results):
        output = "RUNCTX_RESULT\nstatus: failed\n\n" + "\n".join(results)
    else:
        output = "RUNCTX_RESULT\nstatus: success\n\n" + "\n".join(results)
    
    with tmp_path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(output)
    print("\n".join(results))

elif ctx_type == "write":
    results = []
    for item in data.get("files", []):
        path = safe_path(str(item["file"]))
        content = str(item.get("content", "")).rstrip() + "\n"

        write_text(path, content)
        results.append(f"OK: wrote {path}")
    
    output = "RUNCTX_RESULT\nstatus: success\n\n" + "\n".join(results)
    with tmp_path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(output)
    print("\n".join(results))

elif ctx_type == "patch":
    results = []
    for change in data.get("changes", []):
        path = safe_path(str(change["file"]))
        action = change.get("action")
        
        if not path.exists():
            results.append(f"ERROR: missing file: {path}")
            continue
        
        content = read_text(path)
        
        if action == "replace":
            search = change.get("search")
            replace = change.get("replace")
            if search not in content:
                results.append(f"ERROR: {path} search not found: {search[:50]}")
                continue
            new_content = content.replace(search, replace)
            write_text(path, new_content)
            results.append(f"OK: replaced in {path}")
        
        elif action == "append":
            append_content = change.get("content", "").rstrip() + "\n"
            write_text(path, content + append_content)
            results.append(f"OK: appended to {path}")
        
        elif action == "prepend":
            prepend_content = change.get("content", "").rstrip() + "\n"
            write_text(path, prepend_content + content)
            results.append(f"OK: prepended to {path}")
        
        elif action == "insert_before":
            match = change.get("match")
            insert_content = change.get("content", "").rstrip() + "\n"
            if match not in content:
                results.append(f"ERROR: {path} match not found: {match[:50]}")
                continue
            new_content = content.replace(match, insert_content + match)
            write_text(path, new_content)
            results.append(f"OK: inserted before in {path}")
        
        elif action == "insert_after":
            match = change.get("match")
            insert_content = change.get("content", "").rstrip() + "\n"
            if match not in content:
                results.append(f"ERROR: {path} match not found: {match[:50]}")
                continue
            new_content = content.replace(match, match + "\n" + insert_content)
            write_text(path, new_content)
            results.append(f"OK: inserted after in {path}")
        
        elif action == "delete_lines":
            import re
            pattern = change.get("match")
            lines = content.splitlines(keepends=True)
            new_lines = [line for line in lines if not re.search(pattern, line)]
            if len(new_lines) == len(lines):
                results.append(f"ERROR: {path} no lines matched pattern: {pattern[:50]}")
                continue
            write_text(path, "".join(new_lines))
            results.append(f"OK: deleted matching lines from {path}")
        
        else:
            results.append(f"ERROR: unknown action {action} for {path}")
    
    if any(r.startswith("ERROR") for r in results):
        output = "RUNCTX_RESULT\nstatus: failed\n\n" + "\n".join(results)
    else:
        output = "RUNCTX_RESULT\nstatus: success\n\n" + "\n".join(results)
    
    with tmp_path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(output)
    print("\n".join(results))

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
  rm -f \
    staged-changes-context.txt \
    changes-context.txt \
    grep-context.txt \
    tree-context.txt \
    ai-context.txt

  echo "OK: cleaned generated context files"
}

undochanges() {
  git restore .
  echo "OK: reverted unstaged changes"
}

source ~/.config/sonsery/ai-dev-help.zsh
source ~/.config/sonsery/ai-dev-agent.zsh