#!/usr/bin/env bash
# ============================================================
# split/11-features-plan.sh — Flip the default plan value to 'community'.
# ============================================================
# Step 12 of the split pipeline. Flips the build-time default plan
# value in the Community repo from 'pro' to 'community', plus a safety
# net renaming any leftover legacy 'free' string in the shared runtime
# files. popup/plan-init.js is deliberately excluded — it must keep the
# 'free' literal so the legacy-value migration works.
#
# Verbatim move from the original monolithic split-community.sh section
# 5b-bis tail (Community-facing plan value passes). No logic change.
# ============================================================

# Community-facing plan value: rename 'free' -> 'community' in the
# files that survive into the Community build. NOTE: popup/plan-init.js is
# deliberately NOT in this list — it must keep the 'free' literal so its
# legacy-value migration works. The Pro source already uses 'community' as
# the canonical value; this pass is a safety net for any leftover 'free'
# string in the shared files.
python3 - "$EXT/popup/features.js" "$EXT/adapters/index.js" "$EXT/popup/tabs.js" <<'PY'
import os, sys
for path in sys.argv[1:]:
    if not os.path.exists(path):
        continue
    src = open(path, encoding="utf-8").read()
    src = src.replace('"free"', '"community"')
    src = src.replace("'free'", "'community'")
    open(path, "w", encoding="utf-8").write(src)
PY

# popup/features.js — flip the build-time default plan from 'pro' to
# 'community' for the public repo. This is the ONLY place that rewrites
# the default value; the earlier "default plan for the public repo" pass
# (section 5) deliberately leaves it alone.
#
# Use a whitespace-tolerant regex (not an exact string match) so prettier
# reformatting of the `|| "pro"` line cannot silently break the flip.
python3 - "$EXT/popup/features.js" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
# Match the plan-default assignment regardless of quote style or whitespace:
#   window.__RUNCTX_PLAN__ = window.__RUNCTX_PLAN__ || "pro";
pattern = re.compile(
    r'(window\.__RUNCTX_PLAN__\s*=\s*window\.__RUNCTX_PLAN__\s*\|\|\s*)'
    r'(["\'])(pro)(["\'])(\s*;)'
)
new_src, n = pattern.subn(
    lambda m: m.group(1) + m.group(2) + 'community' + m.group(4) + m.group(5),
    src,
    count=1,
)
if n == 0:
    sys.stderr.write(
        "features.js: __RUNCTX_PLAN__ default assignment pattern not found\n"
    )
    sys.exit(1)
src = new_src
open(path, "w", encoding="utf-8").write(src)
PY
