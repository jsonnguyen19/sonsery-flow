#!/usr/bin/env bash
# Serve landing page locally.
# Usage: ./serve.sh [port]
# Default port: 8000, bind: localhost only.
set -e
PORT="${1:-8000}"
cd "$(dirname "$0")"
echo "→ http://localhost:$PORT"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
