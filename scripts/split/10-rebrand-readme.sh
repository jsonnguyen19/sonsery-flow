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
# The 2026-09 refactor translated the README description to English, so
# the Vietnamese pattern no longer matches. Handle both languages: rewrite
# the description to the Community feature set (chatgpt/claude/gemini/
# deepseek only — drop Qwen / Z.ai / Kimi / etc.).
src = re.sub(
    r"Công cụ giúp tự động hóa workflow giữa AI Chat \(ChatGPT, Claude[^)]*\) và terminal\.",
    "Công cụ giúp tự động hóa workflow giữa AI Chat (ChatGPT, Claude, Gemini, DeepSeek) và terminal. Community edition — MIT, open source.",
    src,
)
src = re.sub(
    r"A tool that automates the workflow between AI Chat \(ChatGPT, Claude[^)]*\) and the terminal\.",
    "A tool that automates the workflow between AI Chat (ChatGPT, Claude, Gemini, DeepSeek) and the terminal. Community edition — MIT, open source.",
    src,
)
# Safety net: drop any leftover Pro adapter name in the README body.
for _pro in ("Qwen", "Z\\.ai", "Kimi", "HuggingFace", "Pterodactyl", "Duck\\.ai", "Arena\\.ai", "AI Studio"):
    src = re.sub(r"[^\n]*\\b" + _pro + r"\\b[^\n]*\\n", "", src)
open(path, "w", encoding="utf-8").write(src)
PY
fi
