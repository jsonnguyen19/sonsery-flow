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
# Repoint every Pro repo URL (badges, links, CI badge) at the Community repo.
src = src.replace(
    "github.com/jsonnguyen19/sonsery-flow",
    "github.com/jsonnguyen19/sonsery-flow-community",
)
# The Pro repo link is the one exception: keep it discoverable under a
# distinct name so readers know where the Pro edition lives.
src = src.replace(
    "github.com/jsonnguyen19/sonsery-flow-community-community",
    "github.com/jsonnguyen19/sonsery-flow-community",
)
# Drop the closing reference to the Pro-only features list when it survives.
for _line in (
    "Project/Terminal/Chat/Skills tabs",
    "diff preview",
    "multi-agent switch",
):
    src = src.replace(_line, "")
# Drop the whole "## Pro & Community" block (intro + comparison table +
# "### License (Pro)"). It runs from the "## Pro & Community" heading to
# the closing "---" that precedes "## Firefox (Pro)".
src, n_pc = re.subn(
    r"\n## Pro & Community\n.*?\n---\n",
    "\n",
    src,
    count=1,
    flags=re.DOTALL,
)
if n_pc == 0:
    sys.stderr.write("README.md: '## Pro & Community' section not found\n")
    sys.exit(1)

# Drop the "## Firefox (Pro)" section (ends right before the next "---").
src, n_ff = re.subn(
    r"\n## Firefox \(Pro\)\n.*?\n---\n",
    "\n",
    src,
    count=1,
    flags=re.DOTALL,
)
if n_ff == 0:
    sys.stderr.write("README.md: '## Firefox (Pro)' section not found\n")
    sys.exit(1)

# Scattered Pro references that survive the section removal.
src = src.replace(
    "| `./run-mobile` | Mobile remote server (Pro only; `0.0.0.0:8899`) |\n",
    "",
)
src = src.replace(
    "| `pnpm ext:firefox` | Build the Firefox folder |\n",
    "",
)
src = src.replace(
    "- Chrome 100+ / Edge 100+ (Manifest V3), or Firefox (Pro build)",
    "- Chrome 100+ / Edge 100+ (Manifest V3)",
)
src = src.replace(
    "- `runctx-extension/` — Chrome/Edge extension (Pro build)",
    "- `runctx-extension/` — Chrome/Edge extension",
)
src = src.replace(
    "- `runctx-extension-firefox/` — Firefox build output (`pnpm ext:firefox`)\n",
    "",
)
src = src.replace(
    "- `mobile/` — mobile remote server (Pro)\n",
    "",
)
# Pro-internal build tooling referenced from the "Repo layout" list in the
# Contributing section. Community readers must never see these — the files
# and the `docs/split/` folder they point at do not exist in the Community
# repo.
src = src.replace(
    "- `scripts/split-community.sh` / `scripts/sync-community.sh` — Community repo\n  build + sync (see [`docs/split/3-workflow.md`](docs/split/3-workflow.md))\n",
    "",
)

# Replace the Pro "## Documentation" section with a Community-only one. The
# Pro section links to `docs/architecture/`, `docs/features/`, `docs/adapters/`,
# `docs/dev/`, `docs/split/` — none of which ship in the Community repo. The
# Community build keeps only `docs/community/*`.
COMMUNITY_DOCS_SECTION = """## Documentation

Full docs live in [`docs/community/`](docs/community/).

| Doc | What it covers |
|---|---|
| [`README.md`](README.md) | This file — overview + setup |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contribution guide |
| [`CHANGELOG.md`](CHANGELOG.md) | Release notes |
| [`SECURITY.md`](SECURITY.md) | Security policy |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | Community code of conduct |
| [`scripts/README.md`](scripts/README.md) | Every script in `scripts/` |
| [`docs/community/getting-started.md`](docs/community/getting-started.md) | Install the backend + extension, run the first automation loop, day-to-day usage |
| [`docs/community/tools.md`](docs/community/tools.md) | Payload & response format for `shell` / `read` / `replace` / `write` |
| [`docs/community/tabs.md`](docs/community/tabs.md) | The 4 side-panel tabs and what each one does |
| [`docs/community/adapters.md`](docs/community/adapters.md) | The 5 Community AI adapters + how to debug/add one |
| [`docs/community/architecture.md`](docs/community/architecture.md) | How the content script, watcher, and bridge fit together |

"""
src, n_docs = re.subn(
    r"\n## Documentation\n.*?\n---\n\n## Links\n",
    "\n" + COMMUNITY_DOCS_SECTION + "---\n\n## Links\n",
    src,
    count=1,
    flags=re.DOTALL,
)
if n_docs == 0:
    sys.stderr.write("README.md: '## Documentation' section not found\n")
    sys.exit(1)

# The Contributing section points at `docs/dev/setup.md`, which does not exist
# in the Community repo (docs/dev/ is Pro-only). Repoint it at CONTRIBUTING.md.
src = src.replace(
    "Contributor / dev setup (dev venv, lint, format, typecheck, tests) lives in\n[`docs/dev/setup.md`](docs/dev/setup.md). End-users never need it.",
    "Contributor / dev setup (dev venv, lint, format, typecheck, tests) lives in\n[`CONTRIBUTING.md`](CONTRIBUTING.md). End-users never need it.",
)

# Strip any dangling whitespace created by the removals above.
src = re.sub(r"[ \t]+\n", "\n", src)
src = re.sub(r"\n{3,}", "\n\n", src)
# Safety net: drop any leftover Pro adapter name in the README body.
for _pro in ("Qwen", "Z\\.ai", "Kimi", "HuggingFace", "Pterodactyl", "Duck\\.ai", "Arena\\.ai", "AI Studio"):
    src = re.sub(r"[^\n]*\\b" + _pro + r"\\b[^\n]*\\n", "", src)
open(path, "w", encoding="utf-8").write(src)
PY
fi
