#!/bin/zsh
# Helper script to run e2e tests

echo "=== Runctx E2E Test Helper ==="
echo ""
echo "Available test payloads:"
ls -1 e2e/test-payloads/*.json | sed 's/^/  - /'
echo ""
echo "To test a payload:"
echo "  1. Copy content: cat e2e/test-payloads/<file>.json | clipcopy"
echo "  2. Paste into AI chat"
echo "  3. Wait for watchctx to auto-execute"
echo ""
echo "Or manually:"
echo "  cat e2e/test-payloads/<file>.json | pbcopy (macOS)"
echo "  cat e2e/test-payloads/<file>.json | clip.exe (WSL)"
echo "  Get-Clipboard -Set (PowerShell)"
