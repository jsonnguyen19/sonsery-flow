"""Cầu nối extension <-> phone: message routing + state.

Server giữ 1 ext connection (WS /ext) và N phone connections (WS /ws).
Relay chịu trách nhiệm:
- forward message từ ext -> mọi phone (snapshot, status, tab_changed, ...)
- route send_prompt từ phone -> ext, kèm early-reject khi ext offline
- theo dõi bridge state (connected / pinnedTabId / tabTitle / tabUrl / processing)
- cache snapshot gần nhất để replay cho phone mới reconnect (README §4.1, §5.4)

Không tự đọc/ghi DOM — chỉ nhận message đã chuẩn hoá từ server.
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
    # Processing = extension đang chuyển payload cho terminal (mirror từ sticky
    # toast 'runctx-progress'). KHÁC với DeepSeek busy — không chặn input mobile.
    processing: bool = False
    processing_message: str = ""
    # Automation on/off — mirror từ chrome.storage.local.enabled của extension.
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
    """Handle mỏng cho 1 phone WS.

    `send` là callable async nhận dict -> serialise JSON -> gửi.
    `id` để log; `alive` set False khi close.
    """

    id: str
    send: Any  # Callable[[dict], Awaitable[None]]
    alive: bool = True


@dataclass
class Relay:
    """Trung tâm routing.

    Không dùng lock toàn cục: mọi thao tác chạy trên event loop của asyncio
    và không await giữa các bước đọc/ghi state (tránh interleave).
    """

    phones: dict[str, PhoneConn] = field(default_factory=dict)
    ext_send: Any | None = None  # Callable[[dict], Awaitable[None]]
    ext_alive: bool = False
    state: BridgeState = field(default_factory=BridgeState)
    last_snapshot: dict[str, Any] | None = None  # payload `data` của ext_snapshot
    last_full_history: dict[str, Any] | None = None  # payload `data` của ext_full_history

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
        """Gửi song song tới mọi phone với timeout per-send.

        Phone mạng yếu (wifi chập chờn) không được phép block các phone khác.
        Timeout 2s; send nào lỗi/timeout -> đánh dấu dead và dọn sau.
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
            if isinstance(r, Exception):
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
        # Nếu truyền `send`, chỉ clear khi đó vẫn là kết nối ext hiện tại
        # (tránh handler của kết nối cũ xoá nhầm kết nối mới khi ext reconnect).
        if send is not None and self.ext_send is not send:
            return
        if not self.ext_alive and not self.state.connected:
            return
        self.ext_send = None
        self.ext_alive = False
        self.state.connected = False
        # Reset processing để phone không bị kẹt ở trạng thái "đang xử lý".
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
        """Parse + dispatch 1 message từ phone. Không raise ra ngoài."""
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
            # Phone yêu cầu bật/tắt automation. Server forward tới ext;
            # ext sẽ set storage + broadcast ext_automation_changed cho mọi phone.
            await self.send_ext({"type": "ext_set_automation"})
            return

        if mtype == "request_more_history":
            # Phone cuộn lên đỉnh -> xin load thêm message cũ.
            # Forward tới ext; ext scroll ngầm chat DeepSeek + scrape batch cũ.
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
            # Replay snapshot cache nếu có; đồng thời nhờ ext refresh.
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

        # Giới hạn độ dài prompt (README §6.3) — chặn ở server, không chỉ UI.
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

        # KHÔNG chặn khi processing — input mobile luôn dùng được (đại ca chốt).
        # Processing chỉ là indicator, không phải lock.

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
        """Xử lý 1 message từ ext.

        Trả về `type` của message (đã parse) hoặc chuỗi rỗng nếu malformed.
        Caller (ws_ext_handler) dùng giá trị này để cập nhật heartbeat:
        BẤT KỲ message nào từ ext đều coi là "còn sống" (README §4.2).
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
            # Giới hạn N message gần nhất (README §4.2) — chốt chặn phía server.
            msgs = data.get("messages")
            if isinstance(msgs, list) and len(msgs) > config.SNAPSHOT_MAX_MESSAGES:
                data = {**data, "messages": msgs[-config.SNAPSHOT_MAX_MESSAGES :], "hasMore": True}
            # Cache + forward — phone mới reconnect nhận bản này.
            self.last_snapshot = data
            # Cập nhật tab info nếu có.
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
            # Push trạng thái tổng hợp cho phone.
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
            # Session mới -> xoá cache full history + snapshot cũ để phone không
            # hiện chat cũ. Chỉ forward, không cache.
            self.last_full_history = None
            self.last_snapshot = None
            await self.broadcast_phone(
                {"type": "session_changed", "data": {"sessionId": data.get("sessionId")}}
            )
            return mtype

        if mtype == "ext_full_history":
            data = msg.get("data") or {}
            # Cache + forward — phone mới reconnect nhận lại.
            self.last_full_history = data
            await self.broadcast_phone({"type": "full_history", "data": data})
            return mtype

        if mtype == "ext_history_batch":
            data = msg.get("data") or {}
            # Forward batch message cũ cho mọi phone (thường chỉ 1 phone active).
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
    # Replay cho phone mới kết nối (README §4.1 reconnect handshake)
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
