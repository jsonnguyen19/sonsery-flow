#!/usr/bin/env bash
# Chạy Sonsery Flow Mobile server + Cloudflare Quick Tunnel cùng lúc.
#
# Cách dùng:
#   bash mobile/run_with_tunnel.sh
#
# Script sẽ:
#   1. Khởi động cloudflared quick tunnel tới http://localhost:8899
#   2. Parse URL https://xxx.trycloudflare.com từ output cloudflared
#   3. Set MOBILE_PUBLIC_URL + MOBILE_ALLOWED_ORIGINS cho server
#   4. Chạy server mobile (foreground)
#
# Ctrl+C để dừng cả 2.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

PORT="${MOBILE_PORT:-8899}"
PYTHON_BIN="${PYTHON_BIN:-$PROJECT_ROOT/.venv-test/bin/python}"
TUNNEL_LOG="/tmp/sf_cloudflared.$$"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "❌ cloudflared chưa cài. Cài bằng:"
  echo "   curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared"
  echo "   chmod +x /tmp/cloudflared && sudo mv /tmp/cloudflared /usr/local/bin/cloudflared"
  exit 1
fi

if [ ! -x "$PYTHON_BIN" ]; then
  echo "❌ Không tìm thấy $PYTHON_BIN — kiểm tra lại venv."
  exit 1
fi

echo "🚇 Đang khởi động Cloudflare Tunnel tới http://localhost:$PORT ..."
cloudflared tunnel --url "http://localhost:$PORT" --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

cleanup() {
  echo ""
  echo "🛑 Đang dừng..."
  kill "$TUNNEL_PID" 2>/dev/null || true
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

# Chờ URL tunnel xuất hiện (tối đa 30s).
TUNNEL_URL=""
for _ in $(seq 1 60); do
  TUNNEL_URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n1 || true)
  if [ -n "$TUNNEL_URL" ]; then
    break
  fi
  sleep 0.5
done

if [ -z "$TUNNEL_URL" ]; then
  echo "❌ Không lấy được URL tunnel sau 30s. Log cloudflared:"
  cat "$TUNNEL_LOG"
  exit 1
fi

echo "✅ Tunnel: $TUNNEL_URL"
echo "🚀 Chạy server mobile (Ctrl+C để dừng cả tunnel)..."
echo ""

MOBILE_PUBLIC_URL="$TUNNEL_URL" \
MOBILE_ALLOWED_ORIGINS="$TUNNEL_URL" \
MOBILE_PORT="$PORT" \
"$PYTHON_BIN" "$PROJECT_ROOT/mobile/server.py"
