#!/usr/bin/env bash
# Auto-download the cloudflared binary to ~/.config/sonsery/bin/ (no sudo required).
#
# Supported: Linux (x86_64, arm64), macOS (x86_64, arm64)
#
# Usage:
#   bash mobile/install_cloudflared.sh

set -euo pipefail

DEST_DIR="${HOME}/.config/sonsery/bin"
DEST="$DEST_DIR/cloudflared"

mkdir -p "$DEST_DIR"

# Skip if already available in PATH
if command -v cloudflared >/dev/null 2>&1; then
  echo "✅ cloudflared already available: $(command -v cloudflared)"
  exit 0
fi

if [ -x "$DEST" ]; then
  echo "✅ cloudflared already available: $DEST"
  exit 0
fi

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Linux)
    case "$ARCH" in
      x86_64|amd64) ASSET="cloudflared-linux-amd64" ;;
      aarch64|arm64) ASSET="cloudflared-linux-arm64" ;;
      *) echo "❌ Unsupported Linux architecture: $ARCH"; exit 1 ;;
    esac
    ;;
  Darwin)
    case "$ARCH" in
      x86_64) ASSET="cloudflared-darwin-amd64.tgz" ;;
      arm64) ASSET="cloudflared-darwin-arm64.tgz" ;;
      *) echo "❌ Unsupported macOS architecture: $ARCH"; exit 1 ;;
    esac
    ;;
  *)
    echo "❌ Unsupported OS: $OS"
    echo "   Windows: download cloudflared.exe from https://github.com/cloudflare/cloudflared/releases"
    exit 1
    ;;
esac

URL="https://github.com/cloudflare/cloudflared/releases/latest/download/$ASSET"
echo "⬇️  Downloading cloudflared ($ASSET)..."
echo "   $URL"

echo "   -> $DEST"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ "$ASSET" == *.tgz ]]; then
  curl -fL "$URL" -o "$TMP/cloudflared.tgz"
  tar -xzf "$TMP/cloudflared.tgz" -C "$TMP"
  mv "$TMP/cloudflared" "$DEST"
else
  curl -fL "$URL" -o "$DEST"
fi

chmod +x "$DEST"

echo ""
echo "✅ Installed: $DEST"
echo ""
echo "Add the directory to PATH (if not already):"
echo "  export PATH=\"$DEST_DIR:\$PATH\""
echo ""
echo "Or run directly:"
echo "  $DEST --version"
