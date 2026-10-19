"""Unit tests for runctx/core_main.py (entrypoint runctx_core).

Coverage: usage error (<3 argv), input file read error, happy path write of
the output JSON, maxLines passthrough (from apply_max_lines), BATCH_DONE print.

Stub load_payload / process_payload / apply_max_lines to test orchestration
without spawning a process.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest

from runctx import core_main as cm

# ============ helpers ============


def _run_main(monkeypatch: pytest.MonkeyPatch, argv: list[str]) -> None:
    monkeypatch.setattr(sys, "argv", argv)
    cm.main()


# ============ tests ============


class TestMain:
    def test_usage_error_too_few_args(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(sys, "argv", ["runctx_core.py"])
        with pytest.raises(SystemExit) as exc_info:
            cm.main()
        assert exc_info.value.code == 1
        assert "Usage" in capsys.readouterr().out

    def test_input_read_error(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        missing = tmp_path / "missing.json"
        out = tmp_path / "out.json"
        monkeypatch.setattr(sys, "argv", ["runctx_core.py", str(missing), str(out)])
        with pytest.raises(SystemExit) as exc_info:
            cm.main()
        assert exc_info.value.code == 1
        assert "ERROR" in capsys.readouterr().out

    def test_happy_path(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        inp = tmp_path / "in.json"
        out = tmp_path / "out.json"
        inp.write_text("id: 1\ntool: shell\ncommands: [ls]\n", encoding="utf-8")

        monkeypatch.setattr(cm, "load_payload", lambda raw: {"id": 1, "tool": "shell"})
        monkeypatch.setattr(cm, "process_payload", lambda data: (True, [{"ok": True}], None))
        monkeypatch.setattr(cm, "apply_max_lines", lambda data, items: (items, None))

        _run_main(monkeypatch, ["runctx_core.py", str(inp), str(out)])
        payload = json.loads(out.read_text(encoding="utf-8"))
        assert payload["success"] is True
        assert payload["data"] == [{"ok": True}]
        assert payload["error"] is None
        assert "max_lines" not in payload
        assert "BATCH_DONE" in capsys.readouterr().out

    def test_happy_path_with_max_lines(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        inp = tmp_path / "in.json"
        out = tmp_path / "out.json"
        inp.write_text("id: 1\ntool: shell\n", encoding="utf-8")

        notice: dict[str, Any] = {"shown_lines": 10, "total_lines": 100}
        monkeypatch.setattr(cm, "load_payload", lambda raw: {"id": 1})
        monkeypatch.setattr(cm, "process_payload", lambda data: (False, [], "err"))
        monkeypatch.setattr(cm, "apply_max_lines", lambda data, items: (items, notice))

        _run_main(monkeypatch, ["runctx_core.py", str(inp), str(out)])
        payload = json.loads(out.read_text(encoding="utf-8"))
        assert payload["success"] is False
        assert payload["error"] == "err"
        assert payload["max_lines"] == notice
