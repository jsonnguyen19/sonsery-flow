#!/usr/bin/env bash
# Chay Sonsery Flow Mobile server + Cloudflare Quick Tunnel cung luc.
#
# Cach dung:
#   bash mobile/run_with_tunnel.sh           # tunnel + server
#   bash mobile/run_with_tunnel.sh --local   # chi server (LAN), khong tunnel
#
# Script se:
#   1. (Neu khong --local) khoi dong cloudflared quick tunnel toi localhost
#   2. Parse URL https://xxx.trycloudflare.com tu output cloudflared
#   3. Set MOBILE_PUBLIC_URL + MOBILE_ALLOWED_ORIGINS cho server
#   4. Chay server mobile (foreground)
#
# Ctrl+C de dung ca 2.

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

# Chon python: uu tien venv/ (end-user), fallback .venv-test/ (dev)
if [ -n "${PYTHON_BIN:-}" ]; then
  : # da set tu env
elif [ -x "$PROJECT_ROOT/venv/bin/python" ]; then
  PYTHON_BIN="$PROJECT_ROOT/venv/bin/python"
elif [ -x "$PROJECT_ROOT/.venv-test/bin/python" ]; then
  PYTHON_BIN="$PROJECT_ROOT/.venv-test/bin/python"
else
  echo "❌ Khong tim thay venv. Chay 'python3 scripts/setup.py' truoc."
  exit 1
fi

if [ ! -x "$PYTHON_BIN" ]; then
  echo "❌ Khong tim thay $PYTHON_BIN — kiem tra lai venv."
  exit 1
fi

# --local: chay server truc tiep, khong tunnel
if [ "$LOCAL_ONLY" -eq 1 ]; then
  echo "🏠 Che do LAN-only (khong tunnel). Mo tren dien thoai cung WiFi."
  echo ""
  MOBILE_PORT="$PORT" "$PYTHON_BIN" "$PROJECT_ROOT/mobile/server.py"
  exit 0
fi

# ---- Tunnel mode ----
# Tim cloudflared: PATH truoc, roi thu muc shim ~/.config/sonsery/bin
CLOUDFLARED_BIN=""
if command -v cloudflared >/dev/null 2>&1; then
  CLOUDFLARED_BIN="$(command -v cloudflared)"
elif [ -x "$HOME/.config/sonsery/bin/cloudflared" ]; then
  CLOUDFLARED_BIN="$HOME/.config/sonsery/bin/cloudflared"
fi

if [ -z "$CLOUDFLARED_BIN" ]; then
  echo "❌ cloudflared chua cai. Cai bang 1 trong 2 cach:"
  echo ""
  echo "   Cach 1 — tu dong (script se tai ve ~/.config/sonsery/bin/):"
  echo "     bash mobile/install_cloudflared.sh"
  echo ""
  echo "   Cach 2 — thu cong:"
  echo "     # Linux:"
  echo "     curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared"
  echo "     chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared"
  echo "     # macOS:"
  echo "     brew install cloudflared"
  echo ""
  echo "   Hoac chay LAN-only: bash mobile/run_with_tunnel.sh --local"
  exit 1
fi

TUNNEL_LOG="$(mktemp -t sf_cloudflared.XXXXXX)"

echo "🚇 Dang khoi dong Cloudflare Tunnel toi http://localhost:$PORT ..."
"$CLOUDFLARED_BIN" tunnel --url "http://localhost:$PORT" --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

cleanup() {
  echo ""
  echo "🛑 Dang dung..."
  kill "$TUNNEL_PID" 2>/dev/null || true
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

# Cho URL tunnel xuat hien (toi da 30s).
TUNNEL_URL=""
for _ in $(seq 1 60); do
  TUNNEL_URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n1 || true)
  if [ -n "$TUNNEL_URL" ]; then
    break
  fi
  sleep 0.5
done

if [ -z "$TUNNEL_URL" ]; then
  echo "❌ Khong lay duoc URL tunnel sau 30s. Log cloudflared:"
  cat "$TUNNEL_LOG"
  exit 1
fi

echo "✅ Tunnel: $TUNNEL_URL"
echo "🚀 Chay server mobile (Ctrl+C de dung ca tunnel)..."
echo ""

MOBILE_PUBLIC_URL="$TUNNEL_URL" \
MOBILE_ALLOWED_ORIGINS="$TUNNEL_URL" \
MOBILE_PORT="$PORT" \
"$PYTHON_BIN" "$PROJECT_ROOT/mobile/server.py"
