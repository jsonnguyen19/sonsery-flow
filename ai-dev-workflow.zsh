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

stagedctx() {
  local tmp="/tmp/stagedctx.txt"

  git --no-pager diff --cached \
    --minimal \
    --no-ext-diff \
    > "$tmp"

  clip.exe < "$tmp"

  [[ "$1" == "--output" ]] && cp "$tmp" staged-changes-context.txt

  rm -f "$tmp"

  echo "OK: copied staged context"
}

changesctx() {
  local tmp="/tmp/changesctx.txt"

  git --no-pager diff \
    --minimal \
    --no-ext-diff \
    -- . \
    ':(exclude)node_modules' \
    ':(exclude).next' \
    ':(exclude)dist' \
    ':(exclude)build' \
    > "$tmp"

  clip.exe < "$tmp"

  [[ "$1" == "--output" ]] && cp "$tmp" changes-context.txt

  rm -f "$tmp"

  echo "OK: copied working context"
}

grepctx() {
  local tmp="/tmp/grepctx.txt"

  rg -F -n --hidden --glob '!node_modules' --glob '!.git' --glob '!.next' --glob '!dist' --glob '!build' "$1" . | head -n 200 > "$tmp"

  iconv -f UTF-8 -t UTF-16LE "$tmp" | clip.exe

  [[ "$2" == "--output" ]] && cp "$tmp" grep-context.txt

  rm -f "$tmp"

  echo "OK: copied grep context"
}

runctx() {
  local input="/tmp/runctx.yaml"
  local tmp="/tmp/runctx-output.txt"

  powershell.exe -NoProfile -Command "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); Get-Clipboard" | tr -d '\r' > "$input"

  python3 - "$input" "$tmp" <<'PY'
from pathlib import Path
import subprocess
import sys
import yaml

input_path = Path(sys.argv[1])
tmp_path = Path(sys.argv[2])

raw = input_path.read_text().strip()

if raw.startswith("RUNCTX_RESULT"):
    print("ERROR: Clipboard contains RUNCTX_RESULT, not a runctx payload.")
    sys.exit(1)

try:
    data = yaml.safe_load(raw) or {}
except Exception as exc:
    print(f"ERROR: Invalid runctx payload: {exc}")
    sys.exit(1)

ctx_type = data.get("type")

ALLOWED_RUNS = {
    "typecheck": "pnpm typecheck",
    "lint": "pnpm lint",
    "test": "pnpm test",
    "build": "pnpm build",
}

MAX_COMMAND_OUTPUT_CHARS = 30000


def normalize_output(text):
    if len(text) <= MAX_COMMAND_OUTPUT_CHARS:
        return text
    return "\n".join([
        f"... output truncated to last {MAX_COMMAND_OUTPUT_CHARS} chars ...",
        text[-MAX_COMMAND_OUTPUT_CHARS:],
    ])


def run(cmd):
    process = subprocess.Popen(
        ["zsh", "-ic", cmd],
        text=True,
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

if ctx_type == "batch":
    with tmp_path.open("w") as out:
        for item in data.get("items", []):
            if "file" in item:
                p = Path(item["file"])
                out.write(f"===== FILE: {p} =====\n")
                out.write(p.read_text(errors="replace") if p.exists() else f"SKIPPED: missing {p}")
                out.write("\n\n")

            elif "grep" in item:
                q = item["grep"]
                out.write(f"===== GREP: {q} =====\n")
                _code, output = run(f"rg -F -n --hidden --glob '!node_modules' --glob '!.git' --glob '!.next' --glob '!dist' --glob '!build' {q!r} . | head -n 200")
                out.write(output)
                out.write("\n")

            elif item.get("staged"):
                out.write("===== STAGED DIFF =====\n")
                _code, output = run("git --no-pager diff --cached --minimal --no-ext-diff")
                out.write(output)
                out.write("\n")

            elif item.get("changes"):
                out.write("===== WORKING DIFF =====\n")
                _code, output = run("git --no-pager diff --minimal --no-ext-diff -- . ':(exclude)node_modules' ':(exclude).next' ':(exclude)dist' ':(exclude)build'")
                out.write(output)
                out.write("\n")

            elif "run" in item:
                run_name = item["run"]
                cmd = ALLOWED_RUNS.get(run_name)
                if not cmd:
                    out.write(f"===== RUN: {run_name} =====\n")
                    out.write(f"ERROR: run target is not allowed: {run_name}\n")
                    continue

                out.write(f"===== RUN: {run_name} =====\n")
                out.write(f"COMMAND: {cmd}\n")
                code, output = run(cmd)
                out.write(f"EXIT_CODE: {code}\n")
                out.write("===== OUTPUT =====\n")
                out.write(output)
                out.write("\n")

    print("BATCH_DONE")

elif ctx_type == "edit":
    for edit in data.get("edits", []):
        path = Path(edit["file"])
        old = edit["search"]
        new = edit["replace"]
        content = path.read_text()

        count = content.count(old)
        if count != 1:
            print(f"ERROR: {path} search matched {count} times")
            print(f"SEARCH: {old!r}")
            sys.exit(1)

        path.write_text(content.replace(old, new))
        print(f"OK: updated {path}")

elif ctx_type == "write":
    for item in data.get("files", []):
        path = Path(item["file"])
        content = item["content"].rstrip() + "\n"

        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

        print(f"OK: wrote {path}")

else:
    print(f"ERROR: Unknown type: {ctx_type}")
    sys.exit(1)
PY

  if [[ -s "$tmp" ]]; then
    cat "$tmp"
    iconv -f UTF-8 -t UTF-16LE "$tmp" | clip.exe
    echo "OK: copied runctx output"
  fi

  rm -f "$input" "$tmp"
}

cnctx() {
  rm -f \
    staged-changes-context.txt \
    changes-context.txt \
    grep-context.txt \
    ai-context.txt

  echo "OK: cleaned generated context files"
}

undochanges() {
  git restore .

  echo "OK: reverted unstaged changes"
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

  clip.exe < "$tmp"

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
  rg --files | rg -i "$query" | head -n 80 >> "$tmp"
  echo >> "$tmp"

  echo "===== GREP QUERY =====" >> "$tmp"
  rg -n --hidden \
    --glob '!node_modules' \
    --glob '!.git' \
    --glob '!.next' \
    --glob '!dist' \
    --glob '!build' \
    --glob '!coverage' \
    "$query" . \
    | head -n 200 >> "$tmp"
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
      "$basename_query" . \
      | head -n 200 >> "$tmp"
    echo >> "$tmp"
  fi

  echo "===== WORKING DIFF =====" >> "$tmp"
  git --no-pager diff --minimal --no-ext-diff \
    -- . \
    ':(exclude)node_modules' \
    ':(exclude).next' \
    ':(exclude)dist' \
    ':(exclude)build' \
    >> "$tmp"

  iconv -f UTF-8 -t UTF-16LE "$tmp" | clip.exe

  rm -f "$tmp"

  echo "OK: copied smart context"
}

source ~/.config/sonsery/ai-dev-help.zsh
source ~/.config/sonsery/ai-dev-agent.zsh
