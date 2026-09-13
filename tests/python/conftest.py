"""Shared fixtures + sys.path setup cho test Python core."""

import sys
from pathlib import Path

import pytest

# Đảm bảo import được runctx_core.py và watchctx.py ở project root
PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


@pytest.fixture
def tmp_project(tmp_path, monkeypatch):
    """Chdir vào tmp_path để mọi path tương đối an toàn."""
    monkeypatch.chdir(tmp_path)
    return tmp_path


@pytest.fixture
def sample_file(tmp_project):
    """Tạo file mẫu 5 dòng để test read range."""
    p = tmp_project / "sample.txt"
    p.write_text("line1\nline2\nline3\nline4\nline5\n", encoding="utf-8")
    return p
