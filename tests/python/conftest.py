"""Shared fixtures + sys.path setup for Python core tests."""

import sys
from pathlib import Path

import pytest

# Ensure runctx_core.py and watchctx.py at project root are importable
PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


@pytest.fixture
def tmp_project(tmp_path, monkeypatch):
    """Chdir into tmp_path so all relative paths are safe."""
    monkeypatch.chdir(tmp_path)
    return tmp_path


@pytest.fixture
def sample_file(tmp_project):
    """Create a 5-line sample file to test read ranges."""
    p = tmp_project / "sample.txt"
    p.write_text("line1\nline2\nline3\nline4\nline5\n", encoding="utf-8")
    return p


@pytest.fixture
def isolated_state(tmp_path, monkeypatch):
    """Point all runctx.root state files into tmp_path.

    Includes: watchctx.pwd, watchctx.active-root.
    Ensures tests never read/write the user's real state (~/.config/sonsery).
    """
    from runctx import root as root_module

    pwd_file = tmp_path / "watchctx.pwd"
    active_file = tmp_path / "watchctx.active-root"
    monkeypatch.setattr(root_module, "PWD_FILE", pwd_file)
    monkeypatch.setattr(root_module, "ACTIVE_ROOT_FILE", active_file)
    monkeypatch.setattr(root_module, "STATE_DIR", tmp_path)
    return {
        "pwd": pwd_file,
        "active": active_file,
        "dir": tmp_path,
    }


import pytest as _pytest


@_pytest.fixture(autouse=True)
def _isolated_subruns_registry(tmp_path, monkeypatch):
    """Never let tests touch the user's real subrun registry (~/.config/sonsery).

    Some tests call run_shell/run_term (real registry writes) or monkeypatch
    register/mark_status to fail, which leaves 'running' entries stuck forever
    in the real registry. Redirect all subrun files into tmp_path.
    """
    from runctx import subruns

    monkeypatch.setattr(subruns, "SUBUNS_FILE", tmp_path / "subruns.json")
    monkeypatch.setattr(subruns, "SUBUNS_LOCK_FILE", tmp_path / "subruns.lock")
    monkeypatch.setattr(subruns, "SUBUNS_TMP_FILE", tmp_path / "subruns.json.tmp")
    yield


@_pytest.fixture(autouse=True)
def _identity_payload_schema(monkeypatch):
    # Backend tests build payloads with the canonical names (op/shell/commands/files). Use the
    # identity schema so they test backend logic, not the configured names. The env var is also
    # inherited by subprocesses (runctx_core.py). test_payload_schema.py covers the real file.
    from runctx import schema

    monkeypatch.setenv(schema.SCHEMA_ENV, "identity")
    schema.reset_schema()
    yield
    schema.reset_schema()
