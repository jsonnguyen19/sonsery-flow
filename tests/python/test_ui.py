"""Unit tests for runctx/ui.py — ANSI colors, banner, status lines, log hook.

No real TTY: stdout is a pipe under pytest, so colors are disabled and every
print_* function still appends to the state log ring buffer.
"""

from __future__ import annotations

from typing import Any

import pytest

from runctx import ui


@pytest.fixture(autouse=True)
def _capture_log(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    """Replace state.append_log with a list so we can assert on it."""
    captured: list[str] = []
    monkeypatch.setattr(ui, "append_log", lambda line: captured.append(line))
    return captured


class TestPrintBanner:
    def test_prints_banner_and_logs(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_banner()
        out = capsys.readouterr().out
        assert "runctx" in out.lower()
        assert any("watchctx started" in line for line in _capture_log)


class TestPrintStatus:
    def test_default_ok(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_status("Bridge", "http://127.0.0.1:8765")
        out = capsys.readouterr().out
        assert "Bridge" in out
        assert any("Bridge" in line and "8765" in line for line in _capture_log)

    def test_accent(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_status("Ready", "waiting", accent=True)
        out = capsys.readouterr().out
        assert "Ready" in out
        assert any("Ready" in line for line in _capture_log)

    def test_not_ok(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_status("Health", "down", ok=False)
        out = capsys.readouterr().out
        assert "Health" in out


class TestPrintReadyHint:
    def test_hint_text(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_ready_hint()
        out = capsys.readouterr().out
        assert "Copy a runctx payload" in out
        assert "Ctrl+C" in out
        assert any("Ready." in line for line in _capture_log)


class TestPrintPayloadHeaderFooter:
    def test_header(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_payload_header()
        out = capsys.readouterr().out
        assert "RUNCTX PAYLOAD DETECTED" in out
        assert any("RUNCTX PAYLOAD DETECTED" in line for line in _capture_log)

    def test_footer(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_payload_footer()
        out = capsys.readouterr().out
        assert out.strip()


class TestPrintResultHeaderFooter:
    def test_success_header(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_result_header(True)
        out = capsys.readouterr().out
        assert "RESULT [OK]" in out
        assert any("RESULT [OK]" in line for line in _capture_log)

    def test_failure_header(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_result_header(False)
        out = capsys.readouterr().out
        assert "RESULT [FAIL]" in out
        assert any("RESULT [FAIL]" in line for line in _capture_log)

    def test_footer(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_result_footer()
        out = capsys.readouterr().out
        assert out.strip()


class TestPrintWithIconHelpers:
    def test_error_lowercases_prose(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_error("Something failed")
        out = capsys.readouterr().out
        assert "something failed" in out

    def test_warn(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_warn("Be careful")
        out = capsys.readouterr().out
        assert "be careful" in out

    def test_info(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_info("Starting now")
        out = capsys.readouterr().out
        assert "starting now" in out

    def test_success(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_success("All good")
        out = capsys.readouterr().out
        assert "all good" in out

    def test_path_not_lowercased(self, capsys: pytest.CaptureFixture[str], _capture_log):
        ui.print_error("/Home/user")
        out = capsys.readouterr().out
        assert "/Home/user" in out


class TestSupportsColor:
    def test_no_color_env_disables(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setenv("NO_COLOR", "1")
        assert ui._supports_color() is False

    def test_term_dumb_disables(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("NO_COLOR", raising=False)
        monkeypatch.setenv("TERM", "dumb")
        assert ui._supports_color() is False

    def test_no_isatty_attr(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("NO_COLOR", raising=False)
        monkeypatch.delenv("TERM", raising=False)
        monkeypatch.setattr(ui.sys, "stdout", object())
        assert ui._supports_color() is False

    def test_isatty_raises(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("NO_COLOR", raising=False)
        monkeypatch.delenv("TERM", raising=False)

        class Boom:
            def isatty(self):
                raise OSError("no tty")

        monkeypatch.setattr(ui.sys, "stdout", Boom())
        assert ui._supports_color() is False
