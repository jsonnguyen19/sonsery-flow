"""Test safe_path - chống directory traversal."""

from pathlib import Path

import pytest

import runctx_core as core


class TestSafePath:
    def test_relative_path_ok(self):
        assert core.safe_path("foo/bar.txt") == Path("foo/bar.txt")

    def test_simple_filename_ok(self):
        assert core.safe_path("a.txt") == Path("a.txt")

    def test_absolute_path_rejected(self):
        with pytest.raises(SystemExit):
            core.safe_path("/etc/passwd")

    def test_parent_traversal_rejected(self):
        with pytest.raises(SystemExit):
            core.safe_path("../../etc/passwd")

    def test_nested_parent_traversal_rejected(self):
        with pytest.raises(SystemExit):
            core.safe_path("foo/../../etc/passwd")

    def test_dotdot_alone_rejected(self):
        with pytest.raises(SystemExit):
            core.safe_path("..")

    def test_path_with_dotdot_in_name_ok(self):
        # "..foo" không phải là ".." nên OK
        assert core.safe_path("..foo") == Path("..foo")
