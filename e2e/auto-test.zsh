#!/bin/zsh
# Automated E2E test runner

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "╔════════════════════════════════════════════╗"
echo "║     RUNCTX E2E TEST SUITE                ║"
echo "╚════════════════════════════════════════════╝"
echo ""

# Check if watchctx is running
if ! pgrep -f "watchctx.py" > /dev/null; then
    echo "⚠️  watchctx is not running. Start it with: watchctx"
    echo ""
fi

# Check if extension is loaded
echo "📋 Manual test instructions:"
echo ""
echo "1. Make sure runctx extension is loaded in browser"
echo "2. Open ChatGPT, Claude, or Gemini"
echo "3. Enable automation in extension popup"
echo "4. Run tests using the helper:"
echo ""
echo "   For each test payload:"
echo "   cat test-payloads/<name>.json | clipcopy"
echo "   Then paste into AI chat"
echo ""
echo "📁 Available test payloads:"
ls -1 test-payloads/*.json | sed 's/^/   - /'
echo ""
echo "📊 Test manifest: test-manifest.json"
echo ""
echo "🔄 To run a specific test manually:"
echo "   ./run-tests.zsh"
echo ""
echo "✅ After each test, check:"
echo "   - Extension toast notifications"
echo "   - watchctx terminal output"
echo "   - Result in chat"
