#!/usr/bin/env bash
# ============================================================
# Setup dev environment cho Sonsery Flow
# Tao venv, cai dev dependencies (pytest, ruff, basedpyright)
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VENV=".venv-test"
PYTHON="${PYTHON:-python3}"

if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "❌ Khong tim thay $PYTHON. Cai Python 3.8+ truoc."
  exit 1
fi

if [ ! -d "$VENV" ]; then
  echo "📦 Tao venv tai $VENV..."
  "$PYTHON" -m venv "$VENV"
fi

echo "📥 Cai dev dependencies..."
"$VENV/bin/pip" install -q --upgrade pip
"$VENV/bin/pip" install -q -r requirements-dev.txt

echo ""
echo "✅ Setup xong!"
echo ""
echo "Lenh su dung:"
echo "  pnpm lint        # ruff check"
echo "  pnpm format      # ruff format"
echo "  pnpm typecheck   # basedpyright"
echo "  pnpm test        # pytest"
echo "  pnpm check       # chay tat ca"
echo ""
