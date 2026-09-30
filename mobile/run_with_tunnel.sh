#!/usr/bin/env bash
# Run the Sonsery Flow Mobile server together with a Cloudflare Quick Tunnel.
#
# Usage:
#   bash mobile/run_with_tunnel.sh           # tunnel + server
#   bash mobile/run_with_tunnel.sh --local   # server only (LAN), no tunnel
#
# The script will:
#   1. (Unless --local) start a cloudflared quick tunnel to localhost
#   2. Parse the https://xxx.trycloudflare.com URL from cloudflared output
#   3. Set MOBILE_PUBLIC_URL + MOBILE_ALLOWED_ORIGINS for the server
#   4. Run the mobile server (foreground)
#
# Ctrl+C stops both.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

PORT="${MOBILE_PORT:-8899}"
LOCAL_ONLY=0

# Parse args
for arg in "$@"; do
  case "$arg" in
    --local|--no-tunnel) LOCAL_ONLY=1 ;;
    *) echo "Unknown arg: $arg" >&2; exit 2 ;;
  esac
done

# Pick python: prefer venv/ (end-user), fallback .venv-test/ (dev)
if [ -n "${PYTHON_BIN:-}" ]; then
  : # already set via env
elif [ -x "$PROJECT_ROOT/venv/bin/python" ]; then
  PYTHON_BIN="$PROJECT_ROOT/venv/bin/python"
elif [ -x "$PROJECT_ROOT/.venv-test/bin/python" ]; then
  PYTHON_BIN="$PROJECT_ROOT/.venv-test/bin/python"
else
  echo "❌ No venv found. Run 'python3 scripts/setup.py' first."
  exit 1
fi

if [ ! -x "$PYTHON_BIN" ]; then
  echo "❌ $PYTHON_BIN not found — check the venv."
  exit 1
fi

# --local: run the server directly, no tunnel
if [ "$LOCAL_ONLY" -eq 1 ]; then
  echo "🏠 LAN-only mode (no tunnel). Open on a phone on the same WiFi."
  echo ""
  MOBILE_PORT="$PORT" "$PYTHON_BIN" "$PROJECT_ROOT/mobile/server.py"
  exit 0
fi

# ---- Tunnel mode ----
# Find cloudflared: PATH first, then the shim dir ~/.config/sonsery/bin
CLOUDFLARED_BIN=""
if command -v cloudflared >/dev/null 2>&1; then
  CLOUDFLARED_BIN="$(command -v cloudflared)"
elif [ -x "$HOME/.config/sonsery/bin/cloudflared" ]; then
  CLOUDFLARED_BIN="$HOME/.config/sonsery/bin/cloudflared"
fi

if [ -z "$CLOUDFLARED_BIN" ]; then
  echo "❌ cloudflared is not installed. Install it one of two ways:"
  echo ""
  echo "   Option 1 — automatic (script downloads to ~/.config/sonsery/bin/):"
  echo "     bash mobile/install_cloudflared.sh"
  echo ""
  echo "   Option 2 — manual:"
  echo "     # Linux:"
  echo "     curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared"
  echo "     chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared"
  echo "     # macOS:"
  echo "     brew install cloudflared"
  echo ""
  echo "   Or run LAN-only: bash mobile/run_with_tunnel.sh --local"
  exit 1
fi

TUNNEL_LOG="$(mktemp -t sf_cloudflared.XXXXXX)"

echo "🚇 Starting Cloudflare Tunnel to http://localhost:$PORT ..."
"$CLOUDFLARED_BIN" tunnel --url "http://localhost:$PORT" --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

cleanup() {
  echo ""
  echo "🛑 Stopping..."
  kill "$TUNNEL_PID" 2>/dev/null || true
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

# Wait for the tunnel URL to appear (up to 30s).
TUNNEL_URL=""
for _ in $(seq 1 60); do
  TUNNEL_URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n1 || true)
  if [ -n "$TUNNEL_URL" ]; then
    break
  fi
  sleep 0.5
done

if [ -z "$TUNNEL_URL" ]; then
  echo "❌ Failed to obtain the tunnel URL within 30s. cloudflared log:"
  cat "$TUNNEL_LOG"
  exit 1
fi

echo "✅ Tunnel: $TUNNEL_URL"
echo "🚀 Starting mobile server (Ctrl+C to stop both tunnel and server)..."
echo ""

MOBILE_PUBLIC_URL="$TUNNEL_URL" \
MOBILE_ALLOWED_ORIGINS="$TUNNEL_URL" \
MOBILE_PORT="$PORT" \
"$PYTHON_BIN" "$PROJECT_ROOT/mobile/server.py"
