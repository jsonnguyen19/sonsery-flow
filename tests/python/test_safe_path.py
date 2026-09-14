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

    def test_node_modules_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("node_modules/package/index.js")

    def test_vendor_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("vendor/lib/file.go")

    def test_git_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path(".git/config")

    def test_dist_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("dist/bundle.js")

    def test_build_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("build/output.bin")

    def test_venv_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("venv/bin/python")

    def test_nested_node_modules_excluded(self):
        with pytest.raises(SystemExit):
            core.safe_path("src/node_modules/pkg/main.js")

    def test_normal_path_still_works(self):
        assert core.safe_path("src/index.js") == Path("src/index.js")

    def test_deep_normal_path_works(self):
        assert core.safe_path("a/b/c/d/e.txt") == Path("a/b/c/d/e.txt")
