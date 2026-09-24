#!/usr/bin/env bash
# ============================================================
# Setup dev environment cho Sonsery Flow
# Tao venv, cai dev dependencies (pytest, ruff, basedpyright)
#
# Mac dinh dung mirror Aliyun (nhanh hon PyPI goc o VN).
# Override bang env: PIP_INDEX_URL=https://pypi.org/simple/ bash scripts/setup-dev.sh
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VENV=".venv-test"
PYTHON="${PYTHON:-python3}"

# Mirror: uu tien env PIP_INDEX_URL, mac dinh Aliyun cho toc do o VN.
# Set PIP_INDEX_URL="" de quay ve PyPI goc.
DEFAULT_MIRROR="https://mirrors.aliyun.com/pypi/simple/"
INDEX_URL="${PIP_INDEX_URL-$DEFAULT_MIRROR}"

PIP_ARGS=(--timeout 30 --retries 3)
if [ -n "$INDEX_URL" ]; then
  PIP_ARGS+=(-i "$INDEX_URL")
fi

if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "❌ Khong tim thay $PYTHON. Cai Python 3.8+ truoc."
  exit 1
fi

if [ ! -d "$VENV" ]; then
  echo "📦 Tao venv tai $VENV..."
  "$PYTHON" -m venv "$VENV"
fi

if [ -n "$INDEX_URL" ]; then
  echo "📥 Cai dev dependencies (mirror: $INDEX_URL)..."
else
  echo "📥 Cai dev dependencies (PyPI goc)..."
fi

# Khong dung -q: de thay progress bar, tranh cam giac "treo".
"$VENV/bin/pip" install --upgrade pip "${PIP_ARGS[@]}"
"$VENV/bin/pip" install -r requirements-dev.txt "${PIP_ARGS[@]}"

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
