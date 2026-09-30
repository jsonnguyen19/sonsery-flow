#!/usr/bin/env bash
# Render SVG marketing assets -> PNG with brand fonts via Chrome headless.
# Reuses <landing-repo>/assets/*.svg (SVG has font-family declared, Chrome loads Google Fonts).
# Landing repo (separate git repo):
#   https://github.com/jsonnguyen19/sonsery-flow-landing
# Override path via LANDING_DIR env if the repo lives elsewhere.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LANDING_DIR="${LANDING_DIR:-$ROOT/../sonsery-flow-landing}"
ASSETS="$LANDING_DIR/assets"
TMP="$ROOT/.state/render-assets"
mkdir -p "$TMP"

CHROME="$(command -v google-chrome || command -v chromium || true)"
if [ -z "$CHROME" ]; then
  echo "ERROR: chrome not found" >&2
  exit 1
fi

# HTML wrapper: loads Google Fonts, embeds the SVG via <img> won't work for remote fonts.
# Instead we inline the SVG source into HTML so that text nodes use page fonts.
render_one() {
  local name="$1" width="$2" height="$3"
  local svg="$ASSETS/$name.svg"
  local html="$TMP/$name.html"
  local png="$ASSETS/$name.png"

  python3 - "$svg" "$html" "$width" "$height" <<'PY'
import sys, html
svg_path, out_path, w, h = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
with open(svg_path, 'r', encoding='utf-8') as f:
    svg = f.read()
# Strip XML declaration if any
svg = svg.lstrip()
if svg.startswith('<?xml'):
    svg = svg.split('?>', 1)[1].lstrip()
template = '''<!doctype html>
<html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<style>
html,body{{margin:0;padding:0;background:#0a0a0b;overflow:hidden;}}
svg{{display:block;width:{w}px;height:{h}px;}}
*{{-webkit-font-smoothing:antialiased;}}
</style>
</head><body>
{svg}
</body></html>'''
with open(out_path, 'w', encoding='utf-8') as f:
    f.write(template.format(w=w, h=h, svg=svg))
PY

  "$CHROME" --headless=new --hide-scrollbars --disable-gpu --no-sandbox \
    --force-device-scale-factor=1 --virtual-time-budget=8000 \
    --window-size="$width,$height" \
    --screenshot="$png" \
    "file://$html" >/dev/null 2>&1
  echo "rendered $name -> $png"
}

render_one blog-cover-hero       1600 900
render_one social-twitter-card   1600 900
render_one social-linkedin       1200 627
render_one flow-diagram          1600 1000
render_one free-vs-pro           1600 1000
render_one commitment-3-years    1600 900

echo "done"
