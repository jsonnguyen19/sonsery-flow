#!/usr/bin/env bash
# Run the Ask API relay server.
#
# Usage:
#   bash ask-api/run.sh                 # loopback only
#   bash ask-api/run.sh --tunnel        # + cloudflared quick tunnel (public URL)
#
# Env:
#   ASK_API_HTTP_PORT   HTTP listener port, default 8790
#   ASK_API_WS_PORT     WS listener port, default 8791
#   ASK_API_EXT_TOKEN   optional; generated if empty
#
# Note: the /ask bearer token has a SINGLE source — ask-api/.state/api-token
# (auto-generated on first run). ASK_API_TOKEN in the env or .env is ignored.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

HTTP_PORT="${ASK_API_HTTP_PORT:-8790}"
WS_PORT="${ASK_API_WS_PORT:-8791}"
TUNNEL=0
for arg in "$@"; do
  case "$arg" in
    --tunnel) TUNNEL=1 ;;
    *) echo "Unknown arg: $arg" >&2; exit 2 ;;
  esac
done

# Pick python: PYTHON_BIN override > venv/ (end-user) > .venv-test/ (dev) > system.
if [ -x "$PROJECT_ROOT/venv/bin/python" ] && [ -z "${PYTHON_BIN:-}" ]; then
  PYTHON_BIN="$PROJECT_ROOT/venv/bin/python"
elif [ -x "$PROJECT_ROOT/.venv-test/bin/python" ]; then
  PYTHON_BIN="$PROJECT_ROOT/.venv-test/bin/python"
else
  PYTHON_BIN="$(command -v python3 || command -v python)"
fi

if [ -z "$PYTHON_BIN" ]; then
  echo "❌ No python found. Install python3 or run scripts/setup.py first." >&2
  exit 1
fi

if [ "$TUNNEL" -eq 0 ]; then
  exec "$PYTHON_BIN" "$SCRIPT_DIR/server.py"
fi

CLOUDFLARED_BIN=""
if command -v cloudflared >/dev/null 2>&1; then
  CLOUDFLARED_BIN="$(command -v cloudflared)"
elif [ -x "$HOME/.config/sonsery/bin/cloudflared" ]; then
  CLOUDFLARED_BIN="$HOME/.config/sonsery/bin/cloudflared"
fi
if [ -z "$CLOUDFLARED_BIN" ]; then
  echo "❌ cloudflared not installed. See mobile/install_cloudflared.sh." >&2
  exit 1
fi

TUNNEL_LOG="$(mktemp -t sf_askapi.XXXXXX)"
echo "🚇 Starting Cloudflare Tunnel to http://localhost:$HTTP_PORT ..."
"$CLOUDFLARED_BIN" tunnel --url "http://localhost:$HTTP_PORT" --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!
cleanup() { kill "$TUNNEL_PID" 2>/dev/null || true; rm -f "$TUNNEL_LOG"; }
trap cleanup EXIT INT TERM

TUNNEL_URL=""
for _ in $(seq 1 60); do
  TUNNEL_URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n1 || true)
  if [ -n "$TUNNEL_URL" ]; then break; fi
  sleep 0.5
done
if [ -z "$TUNNEL_URL" ]; then
  echo "❌ Failed to obtain tunnel URL within 30s" >&2
  cat "$TUNNEL_LOG" >&2
  exit 1
fi
echo "✅ Tunnel: $TUNNEL_URL"

ASK_API_PUBLIC_URL="$TUNNEL_URL" ASK_API_HTTP_PORT="$HTTP_PORT" ASK_API_WS_PORT="$WS_PORT" exec "$PYTHON_BIN" "$SCRIPT_DIR/server.py"
