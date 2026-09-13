"""Payload parsing helpers.

Chua 2 nhom ham KHAC NHAU ve hanh vi, giu nguyen:
- `parse_runctx_payload` (tu watchctx): strict, return (data, err).
- `load_payload` (tu runctx_core): sys.exit khi loi, return dict.
- `invalid_result`: build error JSON.
"""

import json
import sys
from typing import Any, Dict, Optional, Tuple

from .constants import RUNCTX_TOOLS
from .utils.fence import extract_code_fence, strip_code_fence


# ==== Watchctx variant ====
def invalid_result(reason: str, *, hint: str = "", payload_id=None) -> str:
    error_data = {"success": False, "data": [], "error": reason}

    # Add id if provided
    if payload_id is not None:
        error_data["id"] = payload_id

    # Add hint if provided
    if hint:
        error_data["hint"] = hint

    return json.dumps(error_data, ensure_ascii=False)


def parse_runctx_payload(text: str) -> Tuple[Optional[Dict], str]:
    payload = extract_code_fence(text)
    if not payload:
        return None, "Clipboard is empty after extracting code fence"

    if payload.startswith("RUNCTX_RESULT"):
        return None, "Clipboard contains a previous RUNCTX_RESULT"

    try:
        import yaml

        data = yaml.safe_load(payload)
    except Exception as exc:
        return None, f"YAML/JSON parse failed: {exc}"

    if not isinstance(data, dict):
        return None, "Payload root must be an object"

    # Check for required id field
    if "id" not in data:
        return None, "Payload must include an 'id' field"
    if not isinstance(data["id"], int):
        return None, "Payload 'id' must be an integer"

    tool = data.get("tool")
    if tool not in RUNCTX_TOOLS:
        return None, f"Unsupported or missing tool: {tool!r}"

    if tool == "shell":
        commands = data.get("commands")
        if not isinstance(commands, list) or not commands:
            return None, "Shell tool must include a non-empty commands array"
        for index, cmd in enumerate(commands):
            if not isinstance(cmd, str) or not cmd.strip():
                return None, f"Shell command #{index + 1} must be a non-empty string"
            if "\n" in cmd or "\r" in cmd:
                return None, f"Shell command #{index + 1} must be a single-line command"
        return data, ""

    if tool == "read":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Read tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Read item #{index + 1} must be an object"
            if "path" not in item:
                return None, f"Read item #{index + 1} must include 'path'"
            if not isinstance(item["path"], str) or not item["path"].strip():
                return None, f"Read item #{index + 1} 'path' must be a non-empty string"
            if "start" in item and not isinstance(item["start"], int):
                return None, f"Read item #{index + 1} 'start' must be an integer"
            if "end" in item and not isinstance(item["end"], int):
                return None, f"Read item #{index + 1} 'end' must be an integer"
            if "start" in item and "end" in item and item["start"] > item["end"]:
                return None, f"Read item #{index + 1} 'start' must be <= 'end'"
        return data, ""

    if tool == "replace":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Replace tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Replace item #{index + 1} must be an object"
            if set(item.keys()) != {"path", "search", "replace"}:
                return (
                    None,
                    f"Replace item #{index + 1} must contain only path, search, replace",
                )
            if not isinstance(item["path"], str) or not item["path"].strip():
                return (
                    None,
                    f"Replace item #{index + 1} 'path' must be a non-empty string",
                )
            if not isinstance(item["search"], str):
                return None, f"Replace item #{index + 1} 'search' must be a string"
            if not isinstance(item["replace"], str):
                return None, f"Replace item #{index + 1} 'replace' must be a string"
        return data, ""

    if tool == "write":
        files = data.get("files")
        if not isinstance(files, list) or not files:
            return None, "Write tool must include a non-empty files array"
        for index, item in enumerate(files):
            if not isinstance(item, dict):
                return None, f"Write item #{index + 1} must be an object"
            if set(item.keys()) != {"path", "content"}:
                return (
                    None,
                    f"Write item #{index + 1} must contain only path and content",
                )
            if not isinstance(item["path"], str) or not item["path"].strip():
                return (
                    None,
                    f"Write item #{index + 1} 'path' must be a non-empty string",
                )
            if not isinstance(item["content"], str):
                return None, f"Write item #{index + 1} 'content' must be a string"
        return data, ""

    return None, "Unknown runctx payload error"


# ==== Runctx_core variant ====
def load_payload(raw: str) -> Dict[str, Any]:
    """Parse YAML/JSON payload from clipboard."""
    text = strip_code_fence(raw)
    try:
        import yaml

        return yaml.safe_load(text) or {}
    except Exception as yaml_exc:
        try:
            return json.loads(text)
        except Exception:
            print(f"ERROR: Invalid runctx payload: {yaml_exc}")
            sys.exit(1)
