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

EXAMPLES

  Batch:

    type: batch

    items:
      - file: components/layout
      - grep: CircleLoading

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
