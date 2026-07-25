#!/bin/zsh
# Clean up generated files from e2e tests

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "🧹 Cleaning up e2e test artifacts..."

# Remove output directory from write tests
if [ -d "output" ]; then
    rm -rf output
    echo "  ✓ Removed output/"
fi

# Restore sample.txt to original state
cat > sample.txt << 'EOF'
hello world
this is a test file
EOF
echo "  ✓ Restored sample.txt"

# Remove any stray files
rm -f changes-context.txt staged-changes-context.txt grep-context.txt tree-context.txt 2>/dev/null

echo "✅ Cleanup complete"
echo ""
echo "To run tests again, use: ./auto-test.zsh"
