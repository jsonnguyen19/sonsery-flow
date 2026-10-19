"""Dedicated tests for run_term's timeout + kill path (split file to avoid flakiness).

Uses a real `sleep` with a very short timeout so the `subprocess.TimeoutExpired`
branch is guaranteed to be hit. Skipped when `sh`/`sleep` is not available on the
system.
"""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from runctx import term_runner as tr

pytestmark = pytest.mark.skipif(
    not (shutil.which("sh") and shutil.which("sleep")),
    reason="cần sh + sleep",
)


@pytest.fixture
def workspace(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    ws = tmp_path / "ws"
    ws.mkdir()
    monkeypatch.setattr(tr, "get_root", lambda kind: ws)
    return ws


class TestRunTermTimeout:
    def test_timeout_short(self, workspace: Path):
        # timeout rất ngắn (100ms) cho `sleep 5` -> chắc chắn timeout.
        result = tr.run_term("sleep 5", timeout_ms=100)
        assert result["timed_out"] is True
        assert result["code"] != 0 or result["killed"] is True
