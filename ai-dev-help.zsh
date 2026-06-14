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

  grepctx <query>
    Search project using ripgrep.

    Example:
      grepctx CircleLoading

  grepctx <query> --output
    Also generate grep-context.txt

  treectx
    Copy tree of current directory.

  treectx <path>
    Copy tree of path.

  treectx <path> <depth>
    Custom tree depth.

    Examples:
      treectx
      treectx components
      treectx modules 5

  smartctx <query>
    Smart context gathering:
      - git status
      - matching paths
      - grep query
      - basename grep
      - working diff

    Examples:
      smartctx components/ui
      smartctx ImageZoomDialog
      smartctx EndUserClientLayout footer

RUNCTX PROTOCOL

  1. Copy YAML/JSON payload from AI
  2. Run:

      runctx

  Supported types:
    - batch
    - edit
    - write

BATCH ACTIONS

  Context:
    - status
    - tree
    - smart
    - file
    - file_range
    - grep
    - staged
    - changes

  Command:
    - run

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
