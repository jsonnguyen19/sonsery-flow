"""Unit tests cho runctx/subruns.py — registry + cleanup helpers.

Phan lon logic da duoc test giap tiep qua test_term.py (spawn that), nhung
nhung ham thuan tuy nhu make_sub_id / read_registry / write_registry /
prune_stale / cleanup_all chua co test rieng. File nay phu phan do.

Khong spawn process — chi test file IO + shape tra ve.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from runctx import subruns


@pytest.fixture(autouse=True)
def _isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Moi test co registry rieng."""
    monkeypatch.setattr(subruns, "SUBUNS_FILE", tmp_path / "subruns.json")
    monkeypatch.setattr(subruns, "SUBUNS_LOCK_FILE", tmp_path / "subruns.lock")
    monkeypatch.setattr(subruns, "SUBUNS_TMP_FILE", tmp_path / "subruns.json.tmp")
    yield


# ============ make_sub_id ============


class TestMakeSubId:
    def test_with_payload_id(self):
        assert subruns.make_sub_id(42, 0) == "42:0"
        assert subruns.make_sub_id(42, 3) == "42:3"

    def test_without_payload_id(self):
        assert subruns.make_sub_id(None, 0) == "x:0"
        assert subruns.make_sub_id(None, 5) == "x:5"


# ============ registry IO ============


class TestRegistryIO:
    def test_empty_registry_shape(self):
        reg = subruns._empty_registry()
        assert isinstance(reg, dict)
        assert "runs" in reg or "subruns" in reg or reg == {}

    def test_read_missing_file(self):
        reg = subruns.read_registry()
        assert isinstance(reg, dict)

    def test_write_then_read(self):
        data = subruns._empty_registry()
        subruns.write_registry(data)
        got = subruns.read_registry()
        assert isinstance(got, dict)

    def test_read_corrupt_file(self):
        subruns.SUBUNS_FILE.write_text("{not json", encoding="utf-8")
        reg = subruns.read_registry()
        assert isinstance(reg, dict)

    def test_read_legacy_list(self):
        subruns.SUBUNS_FILE.write_text(json.dumps([]), encoding="utf-8")
        reg = subruns.read_registry()
        assert isinstance(reg, dict)


# ============ list / get ============


class TestListGet:
    def test_list_all_empty(self):
        assert subruns.list_all() == []

    def test_get_one_missing(self):
        assert subruns.get_one("nope") is None


# ============ cleanup_all / prune_stale (khong co entry live) ============


class TestCleanup:
    def test_cleanup_all_no_file_is_noop(self):
        # Khong co file -> khong raise.
        subruns.cleanup_all(timeout=0.01)
        assert not subruns.SUBUNS_FILE.exists()

    def test_cleanup_all_deletes_files(self):
        subruns.SUBUNS_FILE.write_text("{}", encoding="utf-8")
        subruns.SUBUNS_TMP_FILE.write_text("{}", encoding="utf-8")
        subruns.cleanup_all(timeout=0.01)
        assert not subruns.SUBUNS_FILE.exists()
        assert not subruns.SUBUNS_TMP_FILE.exists()

    def test_prune_stale_no_file(self):
        res = subruns.prune_stale()
        assert isinstance(res, dict)
        assert "killed" in res
        assert "pruned" in res
        assert res["pruned"] == 0

    def test_prune_stale_deletes_file(self):
        subruns.SUBUNS_FILE.write_text("{}", encoding="utf-8")
        subruns.prune_stale()
        assert not subruns.SUBUNS_FILE.exists()
