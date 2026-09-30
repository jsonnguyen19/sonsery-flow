"""Unit tests for mobile/ — no network required, pure logic only.

Cover:
- AuthFailTracker (rate limit block)
- Relay early-reject (ext_offline, busy, empty, too_long)
- Relay.handle_ext_message returns the type
- Relay.replay_to sends all required messages
- server._check_origin + _read_static (path traversal)
- config defaults
"""

from __future__ import annotations

import asyncio
import json

import pytest

from mobile import config
from mobile.relay import BridgeState, PhoneConn, Relay
from mobile.session import AuthFailTracker, SessionManager, generate_token


# ======================================================================
# AuthFailTracker
# ======================================================================
class TestAuthFailTracker:
    def test_not_blocked_initially(self):
        t = AuthFailTracker()
        assert t.is_blocked("1.2.3.4") is False

    def test_block_after_max_fails(self):
        t = AuthFailTracker()
        for _ in range(config.AUTH_FAIL_MAX):
            t.record_fail("1.2.3.4")
        assert t.is_blocked("1.2.3.4") is True

    def test_not_blocked_below_max(self):
        t = AuthFailTracker()
        for _ in range(config.AUTH_FAIL_MAX - 1):
            t.record_fail("1.2.3.4")
        assert t.is_blocked("1.2.3.4") is False

    def test_success_clears_fails(self):
        t = AuthFailTracker()
        for _ in range(config.AUTH_FAIL_MAX - 1):
            t.record_fail("1.2.3.4")
        t.record_success("1.2.3.4")
        # After success, one more fail is not enough to block.
        t.record_fail("1.2.3.4")
        assert t.is_blocked("1.2.3.4") is False

    def test_block_per_ip(self):
        t = AuthFailTracker()
        for _ in range(config.AUTH_FAIL_MAX):
            t.record_fail("1.2.3.4")
        assert t.is_blocked("1.2.3.4") is True
        assert t.is_blocked("5.6.7.8") is False


# ======================================================================
# SessionManager
# ======================================================================
class TestSessionManager:
    def test_tokens_are_32_hex(self):
        s = SessionManager()
        assert len(s.phone_token) == 32
        assert len(s.ext_token) == 32
        assert s.phone_token != s.ext_token

    def test_generate_token_unique(self):
        assert generate_token() != generate_token()

    def test_check_phone_token_ok(self):
        s = SessionManager()
        assert s.check_phone_token(s.phone_token, "1.1.1.1") is True

    def test_check_phone_token_wrong(self):
        s = SessionManager()
        assert s.check_phone_token("nope", "1.1.1.1") is False

    def test_check_phone_token_none(self):
        s = SessionManager()
        assert s.check_phone_token(None, "1.1.1.1") is False

    def test_phone_and_ext_tokens_independent(self):
        s = SessionManager()
        # ext-token cannot be used on the phone channel.
        assert s.check_phone_token(s.ext_token, "1.1.1.1") is False
        assert s.check_ext_token(s.phone_token) is False


# ======================================================================
# Relay — fake phone conn
# ======================================================================
class FakePhone:
    """PhoneConn whose send() records messages into a list."""

    def __init__(self):
        self.sent: list[dict] = []
        self.conn = PhoneConn(id="fake", send=self._send)

    async def _send(self, msg: dict) -> None:
        self.sent.append(msg)

    def types(self) -> list[str]:
        # m["type"] is always str in the relay protocol; tests only need membership.
        return [t for m in self.sent if isinstance((t := m.get("type")), str)]


def _make_relay() -> Relay:
    return Relay()


class TestRelayHandlePhoneMessage:
    def test_bad_json_returns_error(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(r.handle_phone_message(fp.conn, "not json"))
        assert "error" in fp.types()
        err = next(m for m in fp.sent if m["type"] == "error")
        assert err["data"]["code"] == "bad_message"

    def test_missing_type_returns_error(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(r.handle_phone_message(fp.conn, json.dumps({"foo": 1})))
        assert "error" in fp.types()

    def test_unknown_type_returns_error(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(r.handle_phone_message(fp.conn, json.dumps({"type": "zzz"})))
        errs = [m for m in fp.sent if m["type"] == "error"]
        assert errs and errs[0]["data"]["code"] == "bad_message"

    def test_ping_returns_pong(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(r.handle_phone_message(fp.conn, json.dumps({"type": "ping"})))
        assert "pong" in fp.types()


class TestRelaySendPrompt:
    def test_reject_empty_text(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"id": "x", "text": "  "}})
            )
        )
        acks = [m for m in fp.sent if m["type"] == "prompt_ack"]
        assert acks and acks[0]["data"]["reason"] == "empty"

    def test_reject_missing_id(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"text": "hi"}})
            )
        )
        acks = [m for m in fp.sent if m["type"] == "prompt_ack"]
        assert acks and acks[0]["data"]["ok"] is False

    def test_reject_too_long(self):
        r = _make_relay()
        # Fake ext alive to bypass the ext_offline check.
        r.ext_alive = True
        r.state.connected = True

        async def _noop(_msg):
            return None

        r.ext_send = _noop
        fp = FakePhone()
        r.add_phone(fp.conn)
        big = "x" * (config.PROMPT_MAX_CHARS + 1)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"id": "x", "text": big}})
            )
        )
        acks = [m for m in fp.sent if m["type"] == "prompt_ack"]
        assert acks and acks[0]["data"]["reason"] == "too_long"

    def test_reject_ext_offline(self):
        r = _make_relay()
        r.ext_alive = False
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"id": "x", "text": "hi"}})
            )
        )
        acks = [m for m in fp.sent if m["type"] == "prompt_ack"]
        assert acks and acks[0]["data"]["reason"] == "ext_offline"

    def test_processing_does_not_block_prompt(self):
        # Processing is an indicator, it does NOT block mobile input.
        r = _make_relay()
        r.ext_alive = True
        r.state.connected = True
        r.state.processing = True
        forwarded: list[dict] = []

        async def _capture(msg):
            forwarded.append(msg)

        r.ext_send = _capture
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"id": "x", "text": "hi"}})
            )
        )
        # No prompt_ack rejection; it must forward to the ext.
        assert not [m for m in fp.sent if m["type"] == "prompt_ack"]
        assert forwarded and forwarded[0]["type"] == "ext_send_prompt"

    def test_forward_when_ok(self):
        r = _make_relay()
        r.ext_alive = True
        r.state.connected = True
        forwarded: list[dict] = []

        async def _capture(msg):
            forwarded.append(msg)

        r.ext_send = _capture
        fp = FakePhone()
        r.add_phone(fp.conn)
        asyncio.run(
            r.handle_phone_message(
                fp.conn, json.dumps({"type": "send_prompt", "data": {"id": "abc", "text": "hi"}})
            )
        )
        assert forwarded and forwarded[0]["type"] == "ext_send_prompt"
        assert forwarded[0]["data"] == {"id": "abc", "text": "hi"}


class TestRelayHandleExtMessage:
    def test_returns_type(self):
        r = _make_relay()
        got = asyncio.run(r.handle_ext_message(json.dumps({"type": "ext_pong"})))
        assert got == "ext_pong"

    def test_malformed_returns_empty(self):
        r = _make_relay()
        assert asyncio.run(r.handle_ext_message("not json")) == ""

    def test_non_dict_returns_empty(self):
        r = _make_relay()
        assert asyncio.run(r.handle_ext_message(json.dumps([1, 2]))) == ""

    def test_snapshot_updates_state_and_broadcasts(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        payload = {
            "messages": [{"role": "user", "html": "<p>hi</p>"}],
            "hash": "h1",
            "tabTitle": "DeepSeek",
            "tabUrl": "https://chat.deepseek.com/x",
        }
        asyncio.run(r.handle_ext_message(json.dumps({"type": "ext_snapshot", "data": payload})))
        assert "chat_snapshot" in fp.types()
        assert r.last_snapshot == payload
        assert r.state.tab_title == "DeepSeek"

    def test_status_updates_processing(self):
        r = _make_relay()
        fp = FakePhone()
        r.add_phone(fp.conn)
        data = {
            "pinned": True,
            "pinnedTabId": 42,
            "processing": True,
            "processingMessage": "Processing...",
        }
        asyncio.run(r.handle_ext_message(json.dumps({"type": "ext_status", "data": data})))
        assert r.state.pinned_tab_id == 42
        assert r.state.processing is True
        assert "bridge_status" in fp.types()
        assert "ext_processing_changed" in fp.types()


class TestRelayReplay:
    def test_replay_sends_bridge_status(self):
        r = _make_relay()
        fp = FakePhone()
        asyncio.run(r.replay_to(fp.conn))
        assert "bridge_status" in fp.types()

    def test_replay_includes_snapshot_when_cached(self):
        r = _make_relay()
        r.last_snapshot = {"messages": [], "hash": "h"}
        fp = FakePhone()
        asyncio.run(r.replay_to(fp.conn))
        assert "chat_snapshot" in fp.types()


# ======================================================================
# server — pure helpers
# ======================================================================
class TestCheckOrigin:
    def test_missing_origin_rejected(self):
        from mobile import server as srv

        assert srv._check_origin(None, "127.0.0.1:8899", "tok") is False

    def test_matching_host_accepted(self):
        from mobile import server as srv

        assert srv._check_origin("http://192.168.1.5:8899", "192.168.1.5:8899", "tok") is True

    def test_localhost_accepted(self):
        from mobile import server as srv

        assert srv._check_origin("http://127.0.0.1:8899", "x:8899", "tok") is True

    def test_wrong_netloc_rejected(self):
        from mobile import server as srv

        assert srv._check_origin("http://evil.com", "192.168.1.5:8899", "tok") is False

    def test_non_http_scheme_rejected(self):
        from mobile import server as srv

        assert srv._check_origin("ftp://192.168.1.5:8899", "192.168.1.5:8899", "tok") is False

    def test_public_url_accepted(self, monkeypatch):
        from mobile import config
        from mobile import server as srv

        monkeypatch.setattr(config, "PUBLIC_URL", "https://abc.trycloudflare.com")
        monkeypatch.setattr(config, "ALLOWED_ORIGINS", set())
        assert srv._check_origin("https://abc.trycloudflare.com", "localhost:8899", "tok") is True

    def test_allowed_origins_accepted(self, monkeypatch):
        from mobile import config
        from mobile import server as srv

        monkeypatch.setattr(config, "PUBLIC_URL", "")
        monkeypatch.setattr(config, "ALLOWED_ORIGINS", {"https://x.trycloudflare.com"})
        assert srv._check_origin("https://x.trycloudflare.com", "localhost:8899", "tok") is True

    def test_unknown_tunnel_origin_rejected(self, monkeypatch):
        from mobile import config
        from mobile import server as srv

        monkeypatch.setattr(config, "PUBLIC_URL", "https://real.trycloudflare.com")
        monkeypatch.setattr(config, "ALLOWED_ORIGINS", set())
        assert srv._check_origin("https://evil.trycloudflare.com", "localhost:8899", "tok") is False


class TestReadStatic:
    def test_read_index(self):
        from mobile import server as srv

        body = srv._read_static("index.html")
        assert body is not None
        assert b"Sonsery Flow" in body

    def test_path_traversal_blocked(self):
        from mobile import server as srv

        assert srv._read_static("../server.py") is None
        assert srv._read_static("../../etc/passwd") is None

    def test_missing_file_returns_none(self):
        from mobile import server as srv

        assert srv._read_static("nope.css") is None


# ======================================================================
# BridgeState
# ======================================================================
class TestBridgeState:
    def test_to_bridge_status(self):
        s = BridgeState(connected=True, tab_title="DS", tab_url="https://x")
        d = s.to_bridge_status()
        assert d == {"connected": True, "tabTitle": "DS", "tabUrl": "https://x"}

    def test_to_tab_changed(self):
        s = BridgeState(pinned_tab_id=7, tab_title="DS", tab_url="https://x")
        d = s.to_tab_changed()
        assert d == {"pinnedTabId": 7, "tabTitle": "DS", "tabUrl": "https://x"}


# ======================================================================
# config sanity
# ======================================================================
class TestConfig:
    def test_prompt_limit_positive(self):
        assert config.PROMPT_MAX_CHARS > 0

    def test_ws_max_size_1mb(self):
        assert config.WS_MAX_SIZE == 1024 * 1024

    def test_heartbeat_positive(self):
        assert config.EXT_PING_INTERVAL_S > 0
        assert config.EXT_PING_MISS_LIMIT >= 1


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
