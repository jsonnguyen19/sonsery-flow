#!/usr/bin/env bash
# Tu dong tai cloudflared binary ve ~/.config/sonsery/bin/ (khong can sudo).
#
# Ho tro: Linux (x86_64, arm64), macOS (x86_64, arm64)
#
# Cach dung:
#   bash mobile/install_cloudflared.sh

set -euo pipefail

DEST_DIR="${HOME}/.config/sonsery/bin"
DEST="$DEST_DIR/cloudflared"

mkdir -p "$DEST_DIR"

# Neu da co trong PATH thi thoi
if command -v cloudflared >/dev/null 2>&1; then
  echo "✅ cloudflared da co san: $(command -v cloudflared)"
  exit 0
fi

if [ -x "$DEST" ]; then
  echo "✅ cloudflared da co san: $DEST"
  exit 0
fi

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Linux)
    case "$ARCH" in
      x86_64|amd64) ASSET="cloudflared-linux-amd64" ;;
      aarch64|arm64) ASSET="cloudflared-linux-arm64" ;;
      *) echo "❌ Kien truc Linux khong ho tro: $ARCH"; exit 1 ;;
    esac
    ;;
  Darwin)
    case "$ARCH" in
      x86_64) ASSET="cloudflared-darwin-amd64.tgz" ;;
      arm64) ASSET="cloudflared-darwin-arm64.tgz" ;;
      *) echo "❌ Kien truc macOS khong ho tro: $ARCH"; exit 1 ;;
    esac
    ;;
  *)
    echo "❌ He dieu hanh khong ho tro: $OS"
    echo "   Windows: tai cloudflared.exe tu https://github.com/cloudflare/cloudflared/releases"
    exit 1
    ;;
esac

URL="https://github.com/cloudflare/cloudflared/releases/latest/download/$ASSET"
echo "⬇️  Dang tai cloudflared ($ASSET)..."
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
echo "✅ Da cai: $DEST"
echo ""
echo "Them thu muc vao PATH (neu chua co):"
echo "  export PATH=\"$DEST_DIR:\$PATH\""
echo ""
echo "Hoac chay truc tiep:"
echo "  $DEST --version"
