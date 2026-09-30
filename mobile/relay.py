"""Bridge extension <-> phone: message routing + state.

The server holds one extension connection (WS /ext) and N phone connections (WS /ws).
The relay is responsible for:
- forwarding messages from extension -> every phone (snapshot, status, tab_changed, ...)
- routing send_prompt from phone -> extension, with early-reject when the extension is offline
- tracking bridge state (connected / pinnedTabId / tabTitle / tabUrl / processing)
- caching the latest snapshot to replay for a newly reconnected phone (README §4.1, §5.4)

Does not read/write the DOM — only receives normalized messages from the server.
"""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import Any

from . import config

log = logging.getLogger("mobile.relay")


@dataclass
class BridgeState:
    connected: bool = False
    pinned_tab_id: int | None = None
    tab_title: str = ""
    tab_url: str = ""
    # Processing = the extension is handing a payload to the terminal (mirrored from the
    # sticky toast 'runctx-progress'). DIFFERENT from DeepSeek busy — does not block mobile input.
    processing: bool = False
    processing_message: str = ""
    # Automation on/off — mirrored from the extension's chrome.storage.local.enabled.
    automation: bool = False

    def to_bridge_status(self) -> dict[str, Any]:
        return {
            "connected": self.connected,
            "tabTitle": self.tab_title,
            "tabUrl": self.tab_url,
        }

    def to_tab_changed(self) -> dict[str, Any]:
        return {
            "pinnedTabId": self.pinned_tab_id,
            "tabTitle": self.tab_title,
            "tabUrl": self.tab_url,
        }


@dataclass
class PhoneConn:
    """Thin handle for one phone WS.

    `send` is an async callable taking a dict -> serialize to JSON -> send.
    `id` is for logging; `alive` is set to False on close.
    """

    id: str
    send: Any  # Callable[[dict], Awaitable[None]]
    alive: bool = True


@dataclass
class Relay:
    """Routing hub.

    No global lock: every operation runs on the asyncio event loop and never awaits
    between reading/writing state (avoiding interleaving).
    """

    phones: dict[str, PhoneConn] = field(default_factory=dict)
    ext_send: Any | None = None  # Callable[[dict], Awaitable[None]]
    ext_alive: bool = False
    state: BridgeState = field(default_factory=BridgeState)
    last_snapshot: dict[str, Any] | None = None  # `data` payload of ext_snapshot
    last_full_history: dict[str, Any] | None = None  # `data` payload of ext_full_history

    # ------------------------------------------------------------------
    # Phone lifecycle
    # ------------------------------------------------------------------
    def add_phone(self, conn: PhoneConn) -> None:
        self.phones[conn.id] = conn
        log.info("phone connected id=%s (total=%d)", conn.id, len(self.phones))

    def remove_phone(self, conn_id: str) -> None:
        if self.phones.pop(conn_id, None):
            log.info("phone disconnected id=%s (total=%d)", conn_id, len(self.phones))

    async def broadcast_phone(self, msg: dict[str, Any]) -> None:
        """Send in parallel to every phone with a per-send timeout.

        A weak-network phone (flaky wifi) must not block the other phones.
        Timeout 2s; any send that errors/times out -> mark dead and clean up later.
        """
        if not self.phones:
            return
        items = list(self.phones.items())

        async def _one(pid: str, conn: PhoneConn) -> tuple[str, bool]:
            try:
                await asyncio.wait_for(conn.send(msg), timeout=2.0)
                return pid, True
            except Exception as e:
                log.debug("phone send failed id=%s: %s", pid, e)
                return pid, False

        results = await asyncio.gather(*(_one(pid, c) for pid, c in items), return_exceptions=True)
        dead: list[str] = []
        for r in results:
            if isinstance(r, BaseException):
                continue
            pid, ok = r
            if not ok:
                conn = self.phones.get(pid)
                if conn is not None:
                    conn.alive = False
                dead.append(pid)
        for pid in dead:
            self.phones.pop(pid, None)

    async def send_phone(self, conn: PhoneConn, msg: dict[str, Any]) -> None:
        try:
            await asyncio.wait_for(conn.send(msg), timeout=2.0)
        except Exception as e:
            log.debug("phone send failed id=%s: %s", conn.id, e)
            conn.alive = False

    # ------------------------------------------------------------------
    # Extension lifecycle
    # ------------------------------------------------------------------
    def set_ext(self, send: Any) -> None:
        self.ext_send = send
        self.ext_alive = True
        self.state.connected = True
        log.info("extension connected")

    def clear_ext(self, send: Any | None = None) -> None:
        # If `send` is provided, only clear when it is still the current ext connection
        # (prevents the old connection's handler from clearing the new one on ext reconnect).
        if send is not None and self.ext_send is not send:
            return
        if not self.ext_alive and not self.state.connected:
            return
        self.ext_send = None
        self.ext_alive = False
        self.state.connected = False
        # Reset processing so a phone does not get stuck in a "processing" state.
        self.state.processing = False
        self.state.processing_message = ""
        log.info("extension disconnected")

    async def send_ext(self, msg: dict[str, Any]) -> bool:
        if not self.ext_alive or self.ext_send is None:
            return False
        try:
            await self.ext_send(msg)
            return True
        except Exception as e:
            log.warning("ext send failed: %s", e)
            self.clear_ext()
            return False

    # ------------------------------------------------------------------
    # Phone -> Server handling
    # ------------------------------------------------------------------
    async def handle_phone_message(self, conn: PhoneConn, raw: str) -> None:
        """Parse + dispatch one message from a phone. Never raises outward."""
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            await self.send_phone(
                conn,
                {"type": "error", "data": {"code": "bad_message", "message": "malformed JSON"}},
            )
            return

        if not isinstance(msg, dict) or "type" not in msg:
            await self.send_phone(
                conn, {"type": "error", "data": {"code": "bad_message", "message": "missing type"}}
            )
            return

        mtype = msg.get("type")

        if mtype == "ping":
            await self.send_phone(conn, {"type": "pong"})
            return

        if mtype == "toggle_automation":
            # Phone requests toggling automation. Server forwards to ext;
            # ext will set storage + broadcast ext_automation_changed to every phone.
            await self.send_ext({"type": "ext_set_automation"})
            return

        if mtype == "request_more_history":
            # Phone scrolled to the top -> requests loading older messages.
            # Forward to ext; ext scrolls the DeepSeek chat in the background + scrapes an older batch.
            data = msg.get("data", {}) or {}
            batch_size = data.get("batchSize", 10)
            oldest_key = data.get("oldestKey")
            await self.send_ext(
                {
                    "type": "ext_load_more_history",
                    "data": {"batchSize": batch_size, "oldestKey": oldest_key},
                }
            )
            return

        if mtype == "request_snapshot":
            # Replay the cached snapshot if available; also ask ext to refresh.
            if self.last_snapshot is not None:
                await self.send_phone(conn, {"type": "chat_snapshot", "data": self.last_snapshot})
            await self.send_ext({"type": "ext_request_snapshot"})
            return

        if mtype == "send_prompt":
            await self._handle_send_prompt(conn, msg)
            return

        await self.send_phone(
            conn,
            {"type": "error", "data": {"code": "bad_message", "message": f"unknown type: {mtype}"}},
        )

    async def _handle_send_prompt(self, conn: PhoneConn, msg: dict[str, Any]) -> None:
        data = msg.get("data") or {}
        prompt_id = data.get("id")
        text = data.get("text") or ""

        if not isinstance(prompt_id, str) or not prompt_id:
            await self.send_phone(
                conn,
                {
                    "type": "prompt_ack",
                    "data": {"id": str(prompt_id or ""), "ok": False, "reason": "bad_message"},
                },
            )
            return

        if not isinstance(text, str) or not text.strip():
            await self.send_phone(
                conn,
                {"type": "prompt_ack", "data": {"id": prompt_id, "ok": False, "reason": "empty"}},
            )
            return

        # Prompt length limit (README §6.3) — enforced server-side, not just UI.
        if len(text) > config.PROMPT_MAX_CHARS:
            await self.send_phone(
                conn,
                {
                    "type": "prompt_ack",
                    "data": {"id": prompt_id, "ok": False, "reason": "too_long"},
                },
            )
            return

        # ---- Early reject (README §5.2) ----
        if not self.ext_alive or not self.state.connected:
            await self.send_phone(
                conn,
                {
                    "type": "prompt_ack",
                    "data": {"id": prompt_id, "ok": False, "reason": "ext_offline"},
                },
            )
            return

        # Do NOT block when processing — mobile input must always work (per spec).
        # Processing is only an indicator, not a lock.

        sent = await self.send_ext(
            {"type": "ext_send_prompt", "data": {"id": prompt_id, "text": text}}
        )
        if not sent:
            await self.send_phone(
                conn,
                {
                    "type": "prompt_ack",
                    "data": {"id": prompt_id, "ok": False, "reason": "ext_offline"},
                },
            )

    # ------------------------------------------------------------------
    # Extension -> Phone handling
    # ------------------------------------------------------------------
    async def handle_ext_message(self, raw: str) -> str:
        """Handle one message from the extension.

        Returns the parsed `type` of the message, or an empty string if malformed.
        The caller (ws_ext_handler) uses this value to update the heartbeat:
        ANY message from the extension counts as "still alive" (README §4.2).
        """
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            log.warning("ext sent malformed JSON")
            return ""
        if not isinstance(msg, dict):
            return ""

        mtype = msg.get("type") or ""

        if mtype == "ext_pong":
            return mtype

        if mtype == "ext_snapshot":
            data = msg.get("data") or {}
            if not isinstance(data, dict):
                return mtype
            # Limit to the last N messages (README §4.2) — server-side guard.
            msgs = data.get("messages")
            if isinstance(msgs, list) and len(msgs) > config.SNAPSHOT_MAX_MESSAGES:
                data = {**data, "messages": msgs[-config.SNAPSHOT_MAX_MESSAGES :], "hasMore": True}
            # Cache + forward — a newly reconnected phone gets this version.
            self.last_snapshot = data
            # Update tab info if present.
            if "tabTitle" in data:
                self.state.tab_title = data.get("tabTitle") or ""
            if "tabUrl" in data:
                self.state.tab_url = data.get("tabUrl") or ""
            await self.broadcast_phone({"type": "chat_snapshot", "data": data})
            return mtype

        if mtype == "ext_status":
            data = msg.get("data") or {}
            self.state.pinned_tab_id = data.get("pinnedTabId")
            self.state.processing = bool(data.get("processing", False))
            self.state.processing_message = data.get("processingMessage") or ""
            self.state.automation = bool(data.get("automation", False))
            self.state.connected = True
            # Push the aggregate state to phones.
            await self.broadcast_phone(
                {"type": "bridge_status", "data": self.state.to_bridge_status()}
            )
            await self.broadcast_phone({"type": "tab_changed", "data": self.state.to_tab_changed()})
            await self.broadcast_phone(
                {
                    "type": "ext_processing_changed",
                    "data": {
                        "processing": self.state.processing,
                        "message": self.state.processing_message,
                    },
                }
            )
            await self.broadcast_phone(
                {"type": "ext_automation_changed", "data": {"enabled": self.state.automation}}
            )
            return mtype

        if mtype == "ext_automation_changed":
            data = msg.get("data") or {}
            self.state.automation = bool(data.get("enabled", False))
            await self.broadcast_phone(
                {"type": "ext_automation_changed", "data": {"enabled": self.state.automation}}
            )
            return mtype

        if mtype == "ext_session_changed":
            data = msg.get("data") or {}
            # New session -> clear the cached full history + old snapshot so the phone
            # does not show the old chat. Forward only, no cache.
            self.last_full_history = None
            self.last_snapshot = None
            await self.broadcast_phone(
                {"type": "session_changed", "data": {"sessionId": data.get("sessionId")}}
            )
            return mtype

        if mtype == "ext_full_history":
            data = msg.get("data") or {}
            # Cache + forward — a newly reconnected phone gets this.
            self.last_full_history = data
            await self.broadcast_phone({"type": "full_history", "data": data})
            return mtype

        if mtype == "ext_history_batch":
            data = msg.get("data") or {}
            # Forward the batch of older messages to every phone (usually only one phone active).
            await self.broadcast_phone(
                {
                    "type": "history_batch",
                    "data": {
                        "messages": data.get("messages", []),
                        "hasMore": bool(data.get("hasMore", False)),
                    },
                }
            )
            return mtype

        if mtype == "ext_tab_changed":
            data = msg.get("data") or {}
            self.state.pinned_tab_id = data.get("pinnedTabId")
            self.state.tab_title = data.get("tabTitle") or ""
            self.state.tab_url = data.get("tabUrl") or ""
            await self.broadcast_phone({"type": "tab_changed", "data": self.state.to_tab_changed()})
            await self.broadcast_phone(
                {"type": "bridge_status", "data": self.state.to_bridge_status()}
            )
            return mtype

        if mtype == "ext_processing_changed":
            data = msg.get("data") or {}
            self.state.processing = bool(data.get("processing", False))
            self.state.processing_message = data.get("message") or ""
            await self.broadcast_phone(
                {
                    "type": "ext_processing_changed",
                    "data": {
                        "processing": self.state.processing,
                        "message": self.state.processing_message,
                    },
                }
            )
            return mtype

        if mtype == "ext_prompt_result":
            data = msg.get("data") or {}
            await self.broadcast_phone(
                {
                    "type": "prompt_ack",
                    "data": {
                        "id": data.get("id"),
                        "ok": bool(data.get("ok", False)),
                        "reason": data.get("error") or None,
                    },
                }
            )
            return mtype

        log.debug("ext message ignored type=%s", mtype)
        return mtype

    # ------------------------------------------------------------------
    # Replay for a newly connected phone (README §4.1 reconnect handshake)
    # ------------------------------------------------------------------
    async def replay_to(self, conn: PhoneConn) -> None:
        await self.send_phone(
            conn, {"type": "bridge_status", "data": self.state.to_bridge_status()}
        )
        if self.state.pinned_tab_id is not None or self.state.tab_title or self.state.tab_url:
            await self.send_phone(
                conn, {"type": "tab_changed", "data": self.state.to_tab_changed()}
            )
        await self.send_phone(
            conn,
            {
                "type": "ext_processing_changed",
                "data": {
                    "processing": self.state.processing,
                    "message": self.state.processing_message,
                },
            },
        )
        await self.send_phone(
            conn,
            {"type": "ext_automation_changed", "data": {"enabled": self.state.automation}},
        )
        if self.last_snapshot is not None:
            await self.send_phone(conn, {"type": "chat_snapshot", "data": self.last_snapshot})
        if self.last_full_history is not None:
            await self.send_phone(conn, {"type": "full_history", "data": self.last_full_history})
