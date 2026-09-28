#!/usr/bin/env bash
# ============================================================
# split/10-rebrand-readme.sh — Rebrand README for the Community build.
# ============================================================
# Step 11 of the split pipeline. Rewrites the README title + description
# so it matches the shipped Community feature set (chatgpt/claude/
# gemini/deepseek, no Pro tabs).
#
# Verbatim move from the original monolithic split-community.sh section
# 5b. No logic change.
# ============================================================

# ---------- 5b. Rebrand README for the community build --------------------
# Only chatgpt + claude + gemini + deepseek are shipped in Community; strip
# the other site names from the README description.
if [[ -f "$DEST/README.md" ]]; then
  python3 - "$DEST/README.md" <<'PY'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
src = src.replace(
    "# Sonsery Flow - AI Workflow Automation",
    "# Sonsery Flow Community - AI Workflow Automation",
)
src = re.sub(
    r"Công cụ giúp tự động hóa workflow giữa AI Chat \(ChatGPT, Claude[^)]*\) và terminal\.",
    "Công cụ giúp tự động hóa workflow giữa AI Chat (ChatGPT, Claude, Gemini, DeepSeek) và terminal. Community edition — MIT, open source.",
    src,
)
open(path, "w", encoding="utf-8").write(src)
PY
fi
