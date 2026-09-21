"""Test các handler: read / replace / write / shell."""

import runctx_core as core


class TestHandleRead:
    def test_read_full_file(self, sample_file):
        results = core.handle_read([{"path": str(sample_file.name)}])
        assert len(results) == 1
        assert results[0]["success"] is True
        assert "line1" in results[0]["content"]

    def test_read_range(self, sample_file):
        results = core.handle_read([{"path": str(sample_file.name), "start": 2, "end": 3}])
        assert results[0]["success"] is True
        assert "2: line2" in results[0]["content"]

    def test_read_missing_file(self):
        results = core.handle_read([{"path": "nope.txt"}])
        assert results[0]["success"] is False
        assert "not found" in results[0]["error"].lower()

    def test_read_multiple_files(self, tmp_project):
        (tmp_project / "a.txt").write_text("AAA", encoding="utf-8")
        (tmp_project / "b.txt").write_text("BBB", encoding="utf-8")
        results = core.handle_read([{"path": "a.txt"}, {"path": "b.txt"}])
        assert len(results) == 2
        assert all(r["success"] for r in results)


class TestHandleReplace:
    def test_replace_single_match_ok(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("hello world\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "world", "replace": "there"}])
        assert results[0]["success"] is True
        assert p.read_text(encoding="utf-8") == "hello there\n"

    def test_replace_zero_match_fails(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("hello\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "xyz", "replace": "abc"}])
        assert results[0]["success"] is False
        assert "0 times" in results[0]["error"]
        assert p.read_text(encoding="utf-8") == "hello\n"

    def test_replace_multiple_match_fails(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("aa aa aa\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "aa", "replace": "bb"}])
        assert results[0]["success"] is False
        assert "3 times" in results[0]["error"]

    def test_replace_missing_file(self):
        results = core.handle_replace([{"path": "nope.txt", "search": "a", "replace": "b"}])
        assert results[0]["success"] is False

    def test_replace_empty_search_matches_many(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("abc\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "", "replace": "X"}])
        # search rỗng match nhiều lần -> phải fail
        assert results[0]["success"] is False


class TestHandleWrite:
    def test_write_new_file(self, tmp_project):
        results = core.handle_write([{"path": "new.txt", "content": "hello"}])
        assert results[0]["success"] is True
        assert (tmp_project / "new.txt").read_text(encoding="utf-8") == "hello\n"

    def test_write_overwrites_existing(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("old\n", encoding="utf-8")
        core.handle_write([{"path": "f.txt", "content": "new"}])
        assert p.read_text(encoding="utf-8") == "new\n"

    def test_write_creates_parent_dirs(self, tmp_project):
        core.handle_write([{"path": "a/b/c.txt", "content": "deep"}])
        assert (tmp_project / "a/b/c.txt").read_text(encoding="utf-8") == "deep\n"

    def test_write_empty_content_ok(self, tmp_project):
        results = core.handle_write([{"path": "empty.txt", "content": ""}])
        assert results[0]["success"] is True


class TestHandleReplaceEdgeCases:
    """Non-blocker tests theo gợi ý Reviewer: multiline, empty search, non-str."""

    def test_replace_multiline_search_and_replace(self, tmp_project):
        p = tmp_project / "f.txt"
        original = "alpha\nbeta\ngamma\n"
        p.write_text(original, encoding="utf-8")
        results = core.handle_replace(
            [
                {
                    "path": "f.txt",
                    "search": "alpha\nbeta",
                    "replace": "ALPHA\nBETA",
                }
            ]
        )
        assert results[0]["success"] is True
        assert p.read_text(encoding="utf-8") == "ALPHA\nBETA\ngamma\n"

    def test_replace_multiline_no_partial_match(self, tmp_project):
        # search multiline phải match chính xác cả khối
        p = tmp_project / "f.txt"
        p.write_text("alpha\nbeta\ngamma\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "alpha\nGAMMA", "replace": "X"}])
        assert results[0]["success"] is False
        assert "0 times" in results[0]["error"]

    def test_replace_empty_search_rejected(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("abc\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "", "replace": "X"}])
        assert results[0]["success"] is False
        assert "empty" in results[0]["error"].lower()

    def test_replace_non_str_search_rejected(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("abc\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": None, "replace": "X"}])
        assert results[0]["success"] is False
        assert "must be a string" in results[0]["error"]

    def test_replace_non_str_replace_rejected(self, tmp_project):
        p = tmp_project / "f.txt"
        p.write_text("abc\n", encoding="utf-8")
        results = core.handle_replace([{"path": "f.txt", "search": "abc", "replace": 123}])
        assert results[0]["success"] is False
        assert "must be a string" in results[0]["error"]

    def test_replace_path_is_directory(self, tmp_project):
        (tmp_project / "adir").mkdir()
        results = core.handle_replace([{"path": "adir", "search": "a", "replace": "b"}])
        assert results[0]["success"] is False
        assert "directory" in results[0]["error"].lower()


class TestHandleWriteEdgeCases:
    """Non-blocker tests theo gợi ý Reviewer: content variants + trim path."""

    def test_write_preserves_trailing_spaces(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": "keep me   "}])
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "keep me   \n"

    def test_write_preserves_multiple_trailing_newlines(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": "a\n\n\n"}])
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "a\n\n\n"

    def test_write_single_newline_at_end_not_doubled(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": "abc\n"}])
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "abc\n"

    def test_write_empty_content_zero_bytes(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": ""}])
        assert (tmp_project / "f.txt").read_bytes() == b""

    def test_write_multiline_content(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": "l1\nl2\nl3"}])
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "l1\nl2\nl3\n"

    def test_write_path_trailing_space_trimmed(self, tmp_project):
        results = core.handle_write([{"path": "f.txt ", "content": "x"}])
        assert results[0]["success"] is True
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "x\n"
        # KHONG tao file ten co space
        assert not (tmp_project / "f.txt ").exists()

    def test_write_path_leading_space_trimmed(self, tmp_project):
        results = core.handle_write([{"path": " f.txt", "content": "x"}])
        assert results[0]["success"] is True
        assert (tmp_project / "f.txt").exists()

    def test_write_path_inner_space_preserved(self, tmp_project):
        core.handle_write([{"path": "my folder/f.txt", "content": "x"}])
        assert (tmp_project / "my folder" / "f.txt").exists()

    def test_write_non_str_content_rejected(self, tmp_project):
        results = core.handle_write([{"path": "f.txt", "content": None}])
        assert results[0]["success"] is False
        assert "must be a string" in results[0]["error"]

    def test_write_dict_content_rejected(self, tmp_project):
        results = core.handle_write([{"path": "f.txt", "content": {"a": 1}}])
        assert results[0]["success"] is False
        assert "must be a string" in results[0]["error"]

    def test_write_unicode_content(self, tmp_project):
        core.handle_write([{"path": "f.txt", "content": "xin chào 🚀 日本語"}])
        assert (tmp_project / "f.txt").read_text(encoding="utf-8") == "xin chào 🚀 日本語\n"

    def test_write_non_dict_item_rejected(self, tmp_project):
        results = core.handle_write(["not-a-dict"])
        assert results[0]["success"] is False
        assert "must be an object" in results[0]["error"]


class TestHandleShell:
    def test_shell_echo(self):
        results = core.handle_shell(["echo hello_test"])
        assert len(results) == 1
        assert results[0]["exit_code"] == 0
        assert "hello_test" in results[0]["output"]

    def test_shell_nonzero_exit(self):
        results = core.handle_shell(["exit 3"])
        assert results[0]["exit_code"] == 3

    def test_shell_multiple_commands(self):
        results = core.handle_shell(["echo a", "echo b"])
        assert len(results) == 2
        assert "a" in results[0]["output"]
        assert "b" in results[1]["output"]
