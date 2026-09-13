"""In-memory latest result state (thread-safe).

Giu module-level mutable globals de dong bo voi hanh vi cu cua watchctx.
"""

import threading

from .utils.hash import sha

latest_result = ""
latest_result_hash = ""
latest_result_lock = threading.Lock()


def set_latest_result(text: str) -> None:
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = text
        latest_result_hash = sha(text)


def get_latest_result_payload() -> dict:
    with latest_result_lock:
        return {
            "ok": True,
            "hash": latest_result_hash,
            "result": latest_result,
        }


def consume_latest_result() -> None:
    global latest_result, latest_result_hash
    with latest_result_lock:
        latest_result = ""
        latest_result_hash = ""
