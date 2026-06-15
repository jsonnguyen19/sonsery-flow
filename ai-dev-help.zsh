helpctx() {
  cat <<'EOF'

# ╔══════════════════════════════════════════════════════╗
# ║                 SONSERY AI WORKFLOW                 ║
# ╚══════════════════════════════════════════════════════╝

## PROMPT COMMANDS (copy workflow to clipboard)

  agentctx       # Main workflow: investigate first, execute disciplined
  testctx        # Smart testing: don't run all tests, fix only failing
  reviewctx      # Code review: scope, clean, no dead code, security
  refactorctx    # Refactor: safe, clean structure, follow project pattern
  debugctx       # Debug: full logs, trace important actions
  archctx        # Architecture: follow project structure, no guessing
  seccontext     # Security: checklist for secrets, injection, XSS, auth

## RUNCTX TYPES

  batch          # Run multiple commands/context gathering
  edit           # Exact string replacement (must match once)
  write          # Create or overwrite entire file
  patch          # Advanced file operations: replace/append/prepend/insert/delete

  agentctx       # Main workflow: investigate first, execute disciplined
  testctx        # Smart testing: don't run all tests, fix only failing
  reviewctx      # Code review: scope, clean, no dead code, security
  refactorctx    # Refactor: safe, clean structure, follow project pattern
  debugctx       # Debug: full logs, trace important actions
  archctx        # Architecture: follow project structure, no guessing
  seccontext     # Security: checklist for secrets, injection, XSS, auth

## CONTEXT COMMANDS (copy project context to clipboard)

  stagedctx      # Copy staged git diff
  changesctx     # Copy unstaged working diff
  grepctx <q>    # Search project with ripgrep
  treectx [path] [depth]  # Copy directory tree (default depth 3)
  smartctx <q>   # Smart context: status + paths + grep + diff

## UTILITY COMMANDS

  runctx         # Execute runctx payload from clipboard
  cnctx          # Clean generated context files
  stagechanges   # git add .
  undochanges    # git restore .
  commitctx <msg> # git add -A && git commit -m <msg>
  pushctx        # git push

## EXAMPLES

  # Copy agent workflow
  agentctx

  # Copy test workflow
  testctx

  # Copy staged changes
  stagedctx

  # Search code
  grepctx Button

  # View project structure
  treectx src 2

  # Smart context gathering
  smartctx UserProfile

  # Execute payload
  runctx

EOF
}
