helpctx() {
  cat <<'EOF'

# ╔══════════════════════════════════════════════════════╗
# ║                 SONSERY AI WORKFLOW                 ║
# ╚══════════════════════════════════════════════════════╝

CONTEXT COMMANDS

  stagedctx
    Copy staged git diff to clipboard.

  stagedctx --output
    Also generate staged-changes-context.txt

  changesctx
    Copy unstaged working diff to clipboard.

  changesctx --output
    Also generate changes-context.txt

RUNCTX PROTOCOL (NEW TOOL-BASED FORMAT)

  1. Copy JSON payload from AI
  2. Run:

      runctx

  Supported tools:
    - shell: run shell commands
    - read: read files (with optional start/end range)
    - replace: edit files (search and replace)
    - write: create or overwrite files

  Special types:
    - switch: switch between dev/reviewer agents
    - done: mark task as complete

PAYLOAD EXAMPLES

  Shell:
    {
      "id": 1760000000000,
      "tool": "shell",
      "commands": ["ls -la", "git status --short"]
    }

  Read:
    {
      "id": 1760000000001,
      "tool": "read",
      "files": [
        {"path": "package.json"},
        {"path": "src/index.ts", "start": 1, "end": 50}
      ]
    }

  Replace:
    {
      "id": 1760000000002,
      "tool": "replace",
      "files": [
        {"path": "src/config.ts", "search": "old text", "replace": "new text"}
      ]
    }

  Write:
    {
      "id": 1760000000003,
      "tool": "write",
      "files": [
        {"path": "src/new.ts", "content": "export const foo = 'bar';\n"}
      ]
    }

RESPONSE FORMAT

  {
    "success": true/false,
    "data": [...],
    "error": null or error message
  }

RUN COMMAND RULES

  - run accepts a real single-line shell command.
  - run is not an alias system.
  - Do not use fake aliases like typecheck/lint/test/build.
  - Inspect project metadata before choosing commands when needed.
  - Node: read package.json and lockfiles before choosing npm/pnpm/yarn/bun.
  - .NET: read .sln, .csproj, Directory.Build.props, or global.json before choosing dotnet commands.

EXAMPLES

  Batch context:

    type: batch
    items:
      - file: components/layout
      - grep: CircleLoading

  Batch run raw command:

    type: batch
    items:
      - file: package.json
      - run: pnpm i

  Batch verify after reading metadata:

    type: batch
    items:
      - file: package.json
      - run: pnpm typecheck
      - run: pnpm lint
      - changes: true

  Edit:

    {
      "type": "edit",
      "edits": [
        {
          "file": "test.ts",
          "search": "old",
          "replace": "new"
        }
      ]
    }

  Write:

    type: write
    files:
      - file: test.ts
        content: |-
          export const test = true;

UTILITY COMMANDS

  stagechanges
    git add .

  undochanges
    git restore .

  cnctx
    Remove generated context files.

EOF
}
