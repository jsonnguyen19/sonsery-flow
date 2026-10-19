"""Unit tests cho runctx/platform/askpass.py.

Test dispatcher + helper content + warn_file_permission + chmod_executable.
Khong goi keyring that (secret-tool / security).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

from runctx.platform import askpass as ap

# ============ helper_content ============


class TestHelperContent:
    def test_posix_content_contains_exec_line(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "is_windows", lambda: False)
        content = ap.helper_content("/usr/bin/python3")
        assert content.startswith("#!/bin/sh")
        assert "/usr/bin/python3" in content
        assert "-m runctx.utils.askpass" in content

    def test_windows_content_echo_off(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "is_windows", lambda: True)
        content = ap.helper_content("C:/Python/python.exe")
        assert content.startswith("@echo off")
        assert "C:/Python/python.exe" in content

    def test_default_python_uses_sys_executable(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "is_windows", lambda: False)
        content = ap.helper_content()
        assert (sys.executable or "python3") in content


# ============ chmod_executable ============


class TestChmodExecutable:
    def test_posix_sets_700(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "is_windows", lambda: False)
        p = tmp_path / "helper.sh"
        p.write_text("#!/bin/sh\n", encoding="utf-8")
        ap.chmod_executable(p)
        mode = p.stat().st_mode & 0o777
        assert mode == 0o700

    def test_windows_noop(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "is_windows", lambda: True)
        p = tmp_path / "helper.bat"
        p.write_text("@echo off\n", encoding="utf-8")
        before = p.stat().st_mode
        ap.chmod_executable(p)
        assert p.stat().st_mode == before


# ============ warn_file_permission ============


class TestWarnFilePermission:
    def test_posix_warns_when_group_or_other_readable(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(ap, "is_windows", lambda: False)
        p = tmp_path / "secret"
        p.write_text("x", encoding="utf-8")
        os.chmod(p, 0o644)
        ap.warn_file_permission(p)
        err = capsys.readouterr().err
        assert "WARN" in err
        assert "chmod 600" in err

    def test_posix_no_warn_when_600(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(ap, "is_windows", lambda: False)
        p = tmp_path / "secret"
        p.write_text("x", encoding="utf-8")
        os.chmod(p, 0o600)
        ap.warn_file_permission(p)
        assert capsys.readouterr().err == ""

    def test_windows_noop(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(ap, "is_windows", lambda: True)
        p = tmp_path / "secret"
        p.write_text("x", encoding="utf-8")
        ap.warn_file_permission(p)
        assert capsys.readouterr().err == ""


# ============ get_keyring (dispatcher + private backends) ============


class TestGetKeyring:
    def test_unknown_os_returns_none(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "current_os", lambda: "Solaris")
        assert ap.get_keyring() is None

    def test_windows_backend_returns_none(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "current_os", lambda: "Windows")
        assert ap.get_keyring() is None

    def test_linux_without_secret_tool(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "current_os", lambda: "Linux")
        monkeypatch.setattr(ap.shutil, "which", lambda _name: None)
        assert ap._get_keyring_linux() is None

    def test_macos_without_security(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "current_os", lambda: "Darwin")
        monkeypatch.setattr(ap.shutil, "which", lambda _name: None)
        assert ap._get_keyring_macos() is None

    def test_linux_secret_tool_success(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap.shutil, "which", lambda _name: "/usr/bin/secret-tool")

        class _P:
            returncode = 0
            stdout = "hunter2\n"

        monkeypatch.setattr(ap.subprocess, "run", lambda *a, **k: _P())
        assert ap._get_keyring_linux() == "hunter2"

    def test_linux_secret_tool_nonzero(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap.shutil, "which", lambda _name: "/usr/bin/secret-tool")

        class _P:
            returncode = 1
            stdout = ""

        monkeypatch.setattr(ap.subprocess, "run", lambda *a, **k: _P())
        assert ap._get_keyring_linux() is None

    def test_linux_secret_tool_exception(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap.shutil, "which", lambda _name: "/usr/bin/secret-tool")

        def boom(*a, **k):
            raise RuntimeError("nope")

        monkeypatch.setattr(ap.subprocess, "run", boom)
        assert ap._get_keyring_linux() is None

    def test_macos_security_success(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap.shutil, "which", lambda _name: "/usr/bin/security")

        class _P:
            returncode = 0
            stdout = "pw\n"

        monkeypatch.setattr(ap.subprocess, "run", lambda *a, **k: _P())
        assert ap._get_keyring_macos() == "pw"

    def test_macos_security_empty_output(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap.shutil, "which", lambda _name: "/usr/bin/security")

        class _P:
            returncode = 0
            stdout = "   \n"

        monkeypatch.setattr(ap.subprocess, "run", lambda *a, **k: _P())
        assert ap._get_keyring_macos() is None
