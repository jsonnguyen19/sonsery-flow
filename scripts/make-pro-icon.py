#!/usr/bin/env python3
"""Overlay a small amber star onto the Pro toolbar icon.

Reads icons/48.png (the original 1024x1024 PNG brand mark), embeds it into
an SVG, draws the star at the top-right corner, and renders the result back
to icons/48-pro.png at 1024x1024 so the Pro icon keeps the exact same
sharpness as the community one.

Usage:  python3 scripts/make-pro-icon.py
"""

from __future__ import annotations

import base64
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "runctx-extension" / "icons"
SRC = ICONS / "48.png"
OUT_PNG = ICONS / "48-pro.png"
TMP_SVG = ICONS / ".icon-pro.generated.svg"

# The star sits in the top-right corner of the 1024x1024 canvas. The
# coordinates below are scaled from the 32x32 viewBox used by logo-pro.svg
# (star centre at ~25.8, 6.5), so the two brand marks line up visually.
STAR_PATH = (
    "M 828.8 96 "
    "L 851.2 172.8 "
    "L 934.4 179.2 "
    "L 870.4 236.8 "
    "L 889.6 320 "
    "L 828.8 275.2 "
    "L 768 320 "
    "L 787.2 236.8 "
    "L 723.2 179.2 "
    "L 806.4 172.8 Z"
)


def main() -> int:
    if not SRC.is_file():
        print(f"error: {SRC} not found", file=sys.stderr)
        return 1

    b64 = base64.b64encode(SRC.read_bytes()).decode("ascii")

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" '
        'xmlns:xlink="http://www.w3.org/1999/xlink" '
        'viewBox="0 0 1024 1024" width="1024" height="1024">\n'
        f'  <image x="0" y="0" width="1024" height="1024" '
        f'xlink:href="data:image/png;base64,{b64}" />\n'
        f'  <path d="{STAR_PATH}" fill="#FBBF24" '
        'stroke="#0a0a0b" stroke-width="16" stroke-linejoin="round" />\n'
        "</svg>\n"
    )

    TMP_SVG.write_text(svg, encoding="utf-8")

    try:
        subprocess.run(
            [
                "rsvg-convert",
                "-w",
                "1024",
                "-h",
                "1024",
                str(TMP_SVG),
                "-o",
                str(OUT_PNG),
            ],
            check=True,
        )
    finally:
        TMP_SVG.unlink(missing_ok=True)

    print(f"wrote {OUT_PNG} ({OUT_PNG.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
