"""Unit tests for small utility modules without a dedicated test file.

Covers: runctx/utils/fence.py, runctx/utils/fs.py, runctx/utils/hash.py,
runctx/utils/process.py.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from runctx.utils import fence as fence_mod
from runctx.utils import fs as fs_mod
from runctx.utils import hash as hash_mod
from runctx.utils import process as process_mod

# ============================================================
# runctx/utils/fence.py
# ============================================================


class TestExtractCodeFence:
    def test_plain_text_unchanged(self):
        assert fence_mod.extract_code_fence("hello") == "hello"

    def test_strips_leading_trailing_whitespace(self):
        assert fence_mod.extract_code_fence("  hello  ") == "hello"

    def test_fenced_json(self):
        text = '```json\n{"a": 1}\n```'
        assert fence_mod.extract_code_fence(text) == '{"a": 1}'

    def test_fenced_no_language(self):
        text = "```\nfoo\nbar\n```"
        assert fence_mod.extract_code_fence(text) == "foo\nbar"

    def test_single_line_starting_with_fence_unchanged(self):
        # Only one line -> less than 2 lines after startswith check
        assert fence_mod.extract_code_fence("```") == "```"

    def test_fence_without_closing_preserved(self):
        text = '```json\n{"a": 1}'
        # First line dropped, closing fence not present -> content stays.
        assert fence_mod.extract_code_fence(text) == '{"a": 1}'


class TestStripCodeFence:
    def test_plain_text_unchanged(self):
        assert fence_mod.strip_code_fence("hello") == "hello"

    def test_fenced_json(self):
        text = '```json\n{"a": 1}\n```'
        assert fence_mod.strip_code_fence(text) == '{"a": 1}'

    def test_fenced_yaml(self):
        text = "```yaml\nid: 1\ntool: shell\n```"
        assert fence_mod.strip_code_fence(text) == "id: 1\ntool: shell"

    def test_fenced_bash(self):
        text = "```bash\necho hi\n```"
        assert fence_mod.strip_code_fence(text) == "echo hi"

    def test_fenced_case_insensitive(self):
        text = '```JSON\n{"a": 1}\n```'
        assert fence_mod.strip_code_fence(text) == '{"a": 1}'

    def test_runctx_result_exits(self, capsys: pytest.CaptureFixture[str]):
        with pytest.raises(SystemExit) as exc_info:
            fence_mod.strip_code_fence("RUNCTX_RESULT {}")
        assert exc_info.value.code == 1
        assert "RUNCTX_RESULT" in capsys.readouterr().out

    def test_unfenced_multiline_preserved(self):
        text = "line1\nline2"
        assert fence_mod.strip_code_fence(text) == "line1\nline2"


# ============================================================
# runctx/utils/fs.py
# ============================================================


class TestSafePath:
    def test_empty_rejected(self):
        with pytest.raises(SystemExit):
            fs_mod.safe_path("")

    def test_non_str_rejected(self):
        with pytest.raises(SystemExit):
            fs_mod.safe_path(123)  # type: ignore[arg-type]

    def test_relative_kept(self):
        assert fs_mod.safe_path("a/b.txt") == Path("a/b.txt")

    def test_absolute_kept(self):
        assert fs_mod.safe_path("/etc/hosts") == Path("/etc/hosts")

    def test_home_expanded(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        fake_home = tmp_path / "home"
        fake_home.mkdir()
        monkeypatch.setattr("os.path.expanduser", lambda p: str(p).replace("~", str(fake_home), 1))
        got = fs_mod.safe_path("~/x.txt")
        assert got == fake_home / "x.txt"

    def test_home_alone_expanded(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        fake_home = tmp_path / "home"
        fake_home.mkdir()
        monkeypatch.setattr("os.path.expanduser", lambda p: str(fake_home) if p == "~" else p)
        assert fs_mod.safe_path("~") == fake_home

    def test_blocklist_rejects(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
        from runctx import constants as C

        monkeypatch.setattr(C, "PATH_BLOCKLIST", ["secret"])
        with pytest.raises(SystemExit):
            fs_mod.safe_path(str(tmp_path / "secret" / "x"))


class TestReadWriteText:
    def test_read_text(self, tmp_path: Path):
        p = tmp_path / "f.txt"
        p.write_text("hello", encoding="utf-8")
        assert fs_mod.read_text(p) == "hello"

    def test_write_text_creates_parents(self, tmp_path: Path):
        p = tmp_path / "a" / "b" / "f.txt"
        fs_mod.write_text(p, "hi")
        assert p.read_text(encoding="utf-8") == "hi"

    def test_write_text_lf_newline(self, tmp_path: Path):
        p = tmp_path / "f.txt"
        fs_mod.write_text(p, "a\nb\n")
        assert p.read_bytes() == b"a\nb\n"


class TestReadFileRange:
    @pytest.fixture
    def sample(self, tmp_path: Path) -> Path:
        p = tmp_path / "s.txt"
        p.write_text("line1\nline2\nline3\nline4\n", encoding="utf-8")
        return p

    def test_full_range(self, sample: Path):
        out = fs_mod.read_file_range(sample, None, None)
        assert "1: line1" in out and "4: line4" in out

    def test_start_only(self, sample: Path):
        out = fs_mod.read_file_range(sample, 2, None)
        assert "1: line1" not in out
        assert "2: line2" in out

    def test_end_only(self, sample: Path):
        out = fs_mod.read_file_range(sample, None, 2)
        assert "2: line2" in out and "3: line3" not in out

    def test_start_end(self, sample: Path):
        out = fs_mod.read_file_range(sample, 2, 3)
        assert "2: line2" in out and "3: line3" in out and "1: line1" not in out

    def test_start_gt_end_returns_empty(self, sample: Path):
        assert fs_mod.read_file_range(sample, 4, 2) == ""

    def test_start_zero_clamped_to_1(self, sample: Path):
        out = fs_mod.read_file_range(sample, 0, 2)
        assert "1: line1" in out

    def test_end_beyond_eof_clamped(self, sample: Path):
        out = fs_mod.read_file_range(sample, 1, 999)
        assert "4: line4" in out


# ============================================================
# runctx/utils/hash.py
# ============================================================


class TestSha:
    def test_stable(self):
        assert hash_mod.sha("abc") == hash_mod.sha("abc")

    def test_different(self):
        assert hash_mod.sha("abc") != hash_mod.sha("abd")

    def test_empty(self):
        assert hash_mod.sha("") == hash_mod.sha("")

    def test_handles_unicode(self):
        # Must not raise on UTF-8 text
        assert isinstance(hash_mod.sha("xin chào"), str)


class TestReadWriteHash:
    def test_read_missing_returns_empty(self, tmp_path: Path):
        assert hash_mod.read_hash(tmp_path / "missing") == ""

    def test_roundtrip(self, tmp_path: Path):
        p = tmp_path / "h.txt"
        hash_mod.write_hash(p, "deadbeef")
        assert hash_mod.read_hash(p) == "deadbeef"

    def test_write_creates_parents(self, tmp_path: Path):
        p = tmp_path / "a" / "b" / "h.txt"
        hash_mod.write_hash(p, "x")
        assert p.read_text(encoding="utf-8") == "x"

    def test_read_strips_whitespace(self, tmp_path: Path):
        p = tmp_path / "h.txt"
        p.write_text("  deadbeef\n", encoding="utf-8")
        assert hash_mod.read_hash(p) == "deadbeef"


# ============================================================
# runctx/utils/process.py
# ============================================================


class TestShutdownOldWatchctx:
    def test_missing_pid_file_noop(self, tmp_path: Path):
        # Should not raise when the file is missing.
        process_mod.shutdown_old_watchctx(tmp_path / "missing.pid")

    def test_invalid_pid_file_prints_warn(self, tmp_path: Path, capsys: pytest.CaptureFixture[str]):
        p = tmp_path / "pid"
        p.write_text("not-a-number", encoding="utf-8")
        process_mod.shutdown_old_watchctx(p)
        assert "WARN" in capsys.readouterr().out
        # File still cleaned up
        assert not p.exists()

    def test_dead_pid_just_cleans_up(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        p = tmp_path / "pid"
        p.write_text("999999", encoding="utf-8")
        monkeypatch.setattr(process_mod, "is_pid_alive", lambda pid: False)
        process_mod.shutdown_old_watchctx(p)
        assert not p.exists()

    def test_live_pid_calls_shutdown(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        p = tmp_path / "pid"
        p.write_text("1234", encoding="utf-8")
        called: list[int] = []
        monkeypatch.setattr(process_mod, "is_pid_alive", lambda pid: True)
        monkeypatch.setattr(process_mod, "shutdown_pid", lambda pid: called.append(pid))
        process_mod.shutdown_old_watchctx(p)
        assert called == [1234]
        assert not p.exists()
