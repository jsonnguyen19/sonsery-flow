#!/usr/bin/env bash
# ============================================================
# split/07b-strip-term.sh — Strip the interactive Terminal (Pro-only).
# ============================================================
# 07b itself removes:
#   - runctx/term_runner.py            (backend exec module)
#   - tests/python/test_term.py        (Pro-only test suite)
#   - popup/term-denylist.js           (UI denylist)
#   - popup/__tests__/term-denylist.test.js
#   - Python # @runctx-pro-block:term blocks (constants/dispatcher/rpc)
#   - JS // @runctx-term-block block in background.js (term proxy)
#   - HTML <!-- @runctx-term-block --> block in popup.html (belt-and-suspenders)
#   - #termConfirmModal div + term-denylist <script> in popup.html
#
# Handled ELSEWHERE (not by 07b):
#   - popup/terminal.js, popup/terminal.css, the #tab-terminal div and the
#     Terminal tab button are removed wholesale by 03-copy-extension.sh +
#     04-strip-popup-html.sh (the whole Terminal tab is Pro-only).
#
# Pro source marks term code with:
#   Python:  # @runctx-pro-block:term begin ... # @runctx-pro-block:term end
#   JS:      // @runctx-term-block begin ... // @runctx-term-block end
# Every rule FAILS LOUD when its anchor is missing (docs/split/4-rules.md #7).
# ============================================================

rm -f "$DEST/runctx/term_runner.py" \
      "$DEST/tests/python/test_term.py" \
      "$EXT/popup/term-denylist.js" \
      "$EXT/popup/__tests__/term-denylist.test.js"

python3 - "$DEST" <<'PY'
import re, sys
from pathlib import Path

dest = Path(sys.argv[1])


def strip_blocks(rel, pattern):
    path = dest / rel
    src = path.read_text(encoding="utf-8")
    out, n = re.subn(pattern, "", src, flags=re.S)
    if n == 0:
        sys.stderr.write(f"07b-strip-term: no term block found in {rel}\n")
        sys.exit(1)
    # Safety net: collapse a 4+ newline run (3+ blank lines) left behind when a
    # block was surrounded by extra blank lines. This does NOT touch legitimate
    # 2-blank-line separators (4 newlines) because those are the common case
    # between top-level sections and must be preserved.
    out = re.sub(r"\n{5,}", "\n\n\n", out)
    path.write_text(out, encoding="utf-8")


# Consume the marker block AND one trailing blank line when present, so a
# block sandwiched between two blank lines collapses to a single blank line
# instead of leaving a double-blank seam (which ruff format would remove).
py_block = (
    r"[ \t]*# @runctx-pro-block:term begin\n"
    r".*?"
    r"# @runctx-pro-block:term end\n"
    r"\n?"
)
for rel in ("runctx/constants.py", "runctx/dispatcher.py", "runctx/rpc.py"):
    strip_blocks(rel, py_block)

# background.js ships in Community (with the term proxy block), so its
# @runctx-term-block must be stripped. popup/terminal.js is deleted wholesale
# by 03-copy-extension.sh (the whole Terminal tab is Pro-only), so there is
# nothing to strip there — and touching it would fail on a missing file.
strip_blocks(
    "runctx-extension/background.js",
    r"[ \t]*// @runctx-term-block begin\n.*?// @runctx-term-block end\n",
)

# popup.html: the #tab-terminal div (which contains the interactive markup)
# is removed wholesale by 04-strip-popup-html.sh (pro_tabs includes
# "terminal").
#
# ORDERING DEPENDENCY: 07b assumes 04 has already removed tab-terminal. To
# avoid relying on that alone, we ALSO strip the HTML @runctx-term-block
# marker block here (belt-and-suspenders) — so the split stays correct even if
# 04 ever stops stripping the tab. After that, a loud assert catches the case
# where neither path removed the interactive markup.
#
# NOTE: in the CURRENT split order this HTML marker strip is dead code — 04
# removes the whole #tab-terminal div (which contains the only HTML marker)
# before 07b runs, so re.subn below always returns n=0. It is defense-in-depth
# only, reachable if 04 ever stops stripping tab-terminal. Not covered by the
# normal split run.
html_path = dest / "runctx-extension/popup.html"
html = html_path.read_text(encoding="utf-8")
html, n = re.subn(
    r"[ \t]*<!-- @runctx-term-block begin -->\n.*?<!-- @runctx-term-block end -->\n?",
    "",
    html,
    flags=re.S,
)
# n==0 is OK: 04 already removed the whole tab (the common case). The assert
# below is the real gate.
if "termInteractive" in html:
    sys.stderr.write(
        "07b-strip-term: termInteractive markup survived both 04 and the HTML "
        "marker strip\n"
    )
    sys.exit(1)

# popup.html: confirm modal (balanced <div>) + denylist <script>.
m = re.search(r'[ \t]*<div id="termConfirmModal"[^>]*>', html)
if not m:
    sys.stderr.write("07b-strip-term: termConfirmModal not found in popup.html\n")
    sys.exit(1)
i, depth = m.end(), 1
while depth > 0:
    o = html.find("<div", i)
    c = html.find("</div>", i)
    if c == -1:
        sys.stderr.write("07b-strip-term: unbalanced termConfirmModal\n")
        sys.exit(1)
    if o != -1 and o < c:
        depth += 1
        i = o + 4
    else:
        depth -= 1
        i = c + 6
end = i + 1 if html[i : i + 1] == "\n" else i
html = html[: m.start()] + html[end:]
html = re.sub(r'[ \t]*<script[^>]*popup/term-denylist\.js[^>]*></script>[ \t]*\n?', "", html)
if "term-denylist" in html:
    sys.stderr.write("07b-strip-term: term-denylist reference survived in popup.html\n")
    sys.exit(1)
html_path.write_text(html, encoding="utf-8")
PY
