"""Unit tests for runctx/utils/askpass.py.

Coverage: is_auth_command (regex), _from_env, _from_file (missing/valid/empty/
exception + warn), get_passphrase (priority env > file > keyring), ensure_helper
(mkdir/rewrite/same content/failure), setup_env (skip when helper/DISPLAY already
set or absent), _cli_main (with/without passphrase).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from runctx.utils import askpass as ap

# ============ is_auth_command ============


class TestIsAuthCommand:
    @pytest.mark.parametrize(
        "cmd",
        [
            "git push",
            "git fetch origin",
            "git pull",
            "git clone https://x/y.git",
            "git ls-remote origin",
            "git remote add origin x",
            "git submodule update --init",
            "ssh user@host",
            "scp a b",
            "sftp host",
            "rsync -a host::/path",
            "echo hi && git push",
            "cd x; git pull",
        ],
    )
    def test_matches(self, cmd: str):
        assert ap.is_auth_command(cmd) is True

    @pytest.mark.parametrize(
        "cmd",
        [
            "",
            "git status",
            "git log",
            "git diff",
            "ls -la",
            "echo ssh",
            "python -c 'git push'",
        ],
    )
    def test_no_match(self, cmd: str):
        # Note: 'echo ssh' does not match because 'ssh' must be at the segment start.
        assert ap.is_auth_command(cmd) is False

    def test_non_str(self):
        assert ap.is_auth_command(None) is False  # type: ignore[arg-type]


# ============ _from_env ============


class TestFromEnv:
    def test_set(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setenv("SONSSH_PASSPHRASE", "hunter2")
        assert ap._from_env() == "hunter2"

    def test_missing(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("SONSSH_PASSPHRASE", raising=False)
        assert ap._from_env() is None

    def test_empty(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setenv("SONSSH_PASSPHRASE", "")
        assert ap._from_env() is None


# ============ _from_file ============


class TestFromFile:
    def test_missing(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / "passphrase"
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)
        assert ap._from_file() is None

    def test_valid(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / "passphrase"
        f.write_text("hunter2\nsecond-line\n", encoding="utf-8")
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)
        monkeypatch.setattr(ap._platform_askpass, "warn_file_permission", lambda p: None)
        assert ap._from_file() == "hunter2"

    def test_empty(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / "passphrase"
        f.write_text("   \n", encoding="utf-8")
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)
        monkeypatch.setattr(ap._platform_askpass, "warn_file_permission", lambda p: None)
        assert ap._from_file() is None

    def test_read_raises(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        f = tmp_path / "passphrase"
        f.write_text("x", encoding="utf-8")
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)

        def boom(_p):
            raise OSError()

        monkeypatch.setattr(ap._platform_askpass, "warn_file_permission", boom)
        assert ap._from_file() is None


# ============ get_passphrase ============


class TestGetPassphrase:
    def test_priority_env(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setenv("SONSSH_PASSPHRASE", "env-pass")
        f = tmp_path / "passphrase"
        f.write_text("file-pass\n", encoding="utf-8")
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)
        monkeypatch.setattr(ap._platform_askpass, "get_keyring", lambda: "kr")
        assert ap.get_passphrase() == "env-pass"

    def test_priority_file(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("SONSSH_PASSPHRASE", raising=False)
        f = tmp_path / "passphrase"
        f.write_text("file-pass\n", encoding="utf-8")
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", f)
        monkeypatch.setattr(ap._platform_askpass, "warn_file_permission", lambda p: None)
        monkeypatch.setattr(ap._platform_askpass, "get_keyring", lambda: "kr")
        assert ap.get_passphrase() == "file-pass"

    def test_priority_keyring(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("SONSSH_PASSPHRASE", raising=False)
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", tmp_path / "missing")
        monkeypatch.setattr(ap._platform_askpass, "get_keyring", lambda: "kr-pass")
        assert ap.get_passphrase() == "kr-pass"

    def test_none(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.delenv("SONSSH_PASSPHRASE", raising=False)
        monkeypatch.setattr(ap, "PASSPHRASE_FILE", tmp_path / "missing")
        monkeypatch.setattr(ap._platform_askpass, "get_keyring", lambda: None)
        assert ap.get_passphrase() is None


# ============ ensure_helper ============


class TestEnsureHelper:
    def test_creates_new(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        ssh_dir = tmp_path / ".ssh"
        helper = ssh_dir / "askpass-helper"
        monkeypatch.setattr(ap, "SSH_DIR", ssh_dir)
        monkeypatch.setattr(ap, "HELPER_PATH", helper)
        monkeypatch.setattr(ap._platform_askpass, "helper_content", lambda: "#!/bin/sh\necho hi\n")
        monkeypatch.setattr(ap._platform_askpass, "chmod_executable", lambda p: None)
        path = ap.ensure_helper()
        assert path == helper
        assert helper.read_text(encoding="utf-8") == "#!/bin/sh\necho hi\n"

    def test_idempotent(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        ssh_dir = tmp_path / ".ssh"
        ssh_dir.mkdir()
        helper = ssh_dir / "askpass-helper"
        helper.write_text("#!/bin/sh\necho hi\n", encoding="utf-8")
        monkeypatch.setattr(ap, "SSH_DIR", ssh_dir)
        monkeypatch.setattr(ap, "HELPER_PATH", helper)
        monkeypatch.setattr(ap._platform_askpass, "helper_content", lambda: "#!/bin/sh\necho hi\n")
        monkeypatch.setattr(ap._platform_askpass, "chmod_executable", lambda p: None)
        path = ap.ensure_helper()
        assert path == helper

    def test_rewrites_when_different(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        ssh_dir = tmp_path / ".ssh"
        ssh_dir.mkdir()
        helper = ssh_dir / "askpass-helper"
        helper.write_text("old-content\n", encoding="utf-8")
        monkeypatch.setattr(ap, "SSH_DIR", ssh_dir)
        monkeypatch.setattr(ap, "HELPER_PATH", helper)
        monkeypatch.setattr(ap._platform_askpass, "helper_content", lambda: "new-content\n")
        monkeypatch.setattr(ap._platform_askpass, "chmod_executable", lambda p: None)
        ap.ensure_helper()
        assert helper.read_text(encoding="utf-8") == "new-content\n"

    def test_failure_returns_none(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        ssh_dir = tmp_path / ".ssh"
        monkeypatch.setattr(ap, "SSH_DIR", ssh_dir)
        monkeypatch.setattr(ap, "HELPER_PATH", ssh_dir / "askpass-helper")

        def boom():
            raise OSError()

        monkeypatch.setattr(ap._platform_askpass, "helper_content", boom)
        assert ap.ensure_helper() is None


# ============ setup_env ============


class TestSetupEnv:
    def test_skip_when_already_set(self, monkeypatch: pytest.MonkeyPatch):
        env = {"SSH_ASKPASS": "/custom/path"}
        ap.setup_env(env)
        assert env == {"SSH_ASKPASS": "/custom/path"}

    def test_skip_when_helper_fails(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(ap, "ensure_helper", lambda: None)
        env: dict = {}
        ap.setup_env(env)
        assert env == {}

    def test_sets_askpass_and_display(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        helper = tmp_path / "h.sh"
        monkeypatch.setattr(ap, "ensure_helper", lambda: helper)
        env: dict = {}
        ap.setup_env(env)
        assert env["SSH_ASKPASS"] == str(helper)
        assert env["SSH_ASKPASS_REQUIRE"] == "force"
        assert env["DISPLAY"] == ":0"

    def test_keeps_existing_display(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        helper = tmp_path / "h.sh"
        monkeypatch.setattr(ap, "ensure_helper", lambda: helper)
        env = {"DISPLAY": ":1"}
        ap.setup_env(env)
        assert env["DISPLAY"] == ":1"


# ============ _cli_main ============


class TestCliMain:
    def test_prints_passphrase(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(ap, "get_passphrase", lambda: "secret")
        assert ap._cli_main() == 0
        assert capsys.readouterr().out.strip() == "secret"

    def test_no_passphrase(
        self, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        monkeypatch.setattr(ap, "get_passphrase", lambda: None)
        assert ap._cli_main() == 1
        err = capsys.readouterr().err
        assert "no passphrase" in err
