#!/usr/bin/env bash
# ============================================================
# BUILD FIREFOX BUNDLE
# ============================================================
# Firefox's "Load Temporary Add-on" requires the manifest file to be named
# exactly `manifest.json`. Pointing it at a Firefox-suffixed file makes some
# Firefox versions read the sibling `manifest.json` (the Chrome one) and fail
# with:
#
#     background.service_worker is currently disabled. Add background.scripts.
#
# This script produces a dedicated folder (`runctx-extension-firefox/`) that
# is a COPY of `runctx-extension/` with `manifest.json` replaced by a Firefox
# manifest GENERATED at build time from the Chrome `manifest.json`.
#
# Why generate instead of shipping a separate manifest.firefox.json:
#   - Single source of truth: hosts/permissions/commands live only in
#     manifest.json. Adding a new AI host only requires editing one file.
#   - No Firefox-specific manifest file in the repo, so the Pro/Community
#     split pipeline has nothing to strip/leak.
#
# Usage:
#   pnpm ext:firefox     (or: bash scripts/build-firefox.sh)
#
# The Chrome folder (`runctx-extension/`) is NEVER touched.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$REPO_ROOT/runctx-extension"
DST="$REPO_ROOT/runctx-extension-firefox"

if [[ ! -f "$SRC/manifest.json" ]]; then
  echo "Missing $SRC/manifest.json" >&2
  exit 1
fi

# Clean previous build (safe: only removes the generated folder).
if [[ -d "$DST" ]]; then
  rm -rf "$DST"
fi

# Copy the whole extension, then replace the manifest below.
cp -R "$SRC" "$DST"

# Generate the Firefox manifest from the Chrome one.
#
# Transformations applied:
#   - service_worker        -> scripts[] (Firefox MV3 background)
#   - side_panel            -> sidebar_action (Firefox sidebar API)
#   - drop the sidePanel permission (Firefox has no Side Panel API)
#   - add browser_specific_settings.gecko
#   - prepend utils/browser-polyfill.js to content_scripts[].js and to
#     background.scripts[]
#   - add utils/firefox-shim.js right after the polyfill in background.scripts
#   - add action.default_title (nicer tooltip on Firefox)
python3 - "$SRC/manifest.json" "$DST/manifest.json" <<'PY'
import json, sys

src_path, dst_path = sys.argv[1], sys.argv[2]
data = json.load(open(src_path, encoding="utf-8"))

# ---- gecko identity ----
data["browser_specific_settings"] = {
    "gecko": {
        "id": "sonsery-flow@jsonnguyen19",
        "strict_min_version": "121.0",
        "strict_max_version": "*",
    }
}

# ---- permissions: drop sidePanel (Chrome-only) ----
perms = data.get("permissions", [])
data["permissions"] = [p for p in perms if p != "sidePanel"]

# ---- content_scripts: prepend the polyfill ----
for cs in data.get("content_scripts", []):
    js = cs.get("js", [])
    if "utils/browser-polyfill.js" not in js:
        cs["js"] = ["utils/browser-polyfill.js"] + js

# ---- background: service_worker -> scripts[] ----
bg = data.get("background", {})
sw = bg.get("service_worker")
if not sw:
    raise SystemExit("manifest.json has no background.service_worker to convert")
scripts = [
    "utils/browser-polyfill.js",
    "utils/firefox-shim.js",
    "utils/speed-config.js",
    "services/role-registry.js",
    "services/role-manager.js",
    sw,
]
data["background"] = {"scripts": scripts}

# ---- side_panel -> sidebar_action ----
side_panel = data.pop("side_panel", None)
action = data.setdefault("action", {})
action.setdefault("default_title", data.get("name", "Extension"))
data["sidebar_action"] = {
    "default_panel": (side_panel or {}).get("default_path", "popup.html"),
    "default_icon": action.get("default_icon", data.get("icons", {}).get("48", "icons/48.png")),
    "default_title": data.get("name", "Extension"),
}

json.dump(data, open(dst_path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
open(dst_path, "a", encoding="utf-8").write("\n")
PY

echo "Built Firefox bundle: $DST"
echo ""
echo "Next steps:"
echo "  1. Open about:debugging#/runtime/this-firefox"
echo "  2. Load Temporary Add-on -> pick: $DST/manifest.json"
