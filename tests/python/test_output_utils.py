"""Unit tests cho runctx/utils/output.py.

Coverage: normalize_output + lowercase_first (prose / path / acronym / ANSI /
box-drawing / empty).

File hien tai chua co test rieng (test_utils.py chi test runctx_core facade).
"""

from __future__ import annotations

from runctx.utils import output as out_mod

# ============ normalize_output ============


class TestNormalizeOutput:
    def test_none_limit_returns_unchanged(self):
        text = "a" * 500
        assert out_mod.normalize_output(text) == text

    def test_short_under_limit_unchanged(self):
        assert out_mod.normalize_output("abc", limit=10) == "abc"

    def test_exact_limit_unchanged(self):
        assert out_mod.normalize_output("abcde", limit=5) == "abcde"

    def test_over_limit_truncated_last_chars(self):
        text = "0123456789"
        got = out_mod.normalize_output(text, limit=3)
        assert got.endswith("789")
        assert "truncated" in got

    def test_empty(self):
        assert out_mod.normalize_output("", limit=5) == ""


# ============ lowercase_first ============


class TestLowercaseFirst:
    def test_empty(self):
        assert out_mod.lowercase_first("") == ""

    def test_simple_prose(self):
        assert out_mod.lowercase_first("Hello world") == "hello world"

    def test_already_lower_unchanged(self):
        assert out_mod.lowercase_first("hello") == "hello"

    def test_acronym_untouched(self):
        assert out_mod.lowercase_first("README file") == "README file"

    def test_single_uppercase_letter_untouched(self):
        # Chi co 1 chu cai -> khong du 2 alpha, giu nguyen.
        assert out_mod.lowercase_first("A") == "A"

    def test_path_untouched(self):
        assert out_mod.lowercase_first("/Home/user") == "/Home/user"

    def test_path_glued_untouched(self):
        assert out_mod.lowercase_first("/Home") == "/Home"

    def test_leading_space_prose(self):
        assert out_mod.lowercase_first("  Hello") == "  hello"

    def test_leading_dash_space_prose(self):
        # Dash + space -> van la prose.
        assert out_mod.lowercase_first("- Hello") == "- hello"

    def test_url_untouched(self):
        assert out_mod.lowercase_first("https://Example.com") == "https://Example.com"

    def test_ansi_prefix_skipped(self):
        # ANSI escape sau do la prose.
        text = "\x1b[31mHello\x1b[0m"
        assert out_mod.lowercase_first(text).startswith("\x1b[31mhello")

    def test_ansi_path_untouched(self):
        text = "\x1b[31m/Home\x1b[0m"
        got = out_mod.lowercase_first(text)
        assert "/Home" in got

    def test_unicode_icon_prefix_prose(self):
        # Emoji/icon unicode khong phai non-prose -> van lowercase.
        assert out_mod.lowercase_first("\u2705 Done") == "\u2705 done"
