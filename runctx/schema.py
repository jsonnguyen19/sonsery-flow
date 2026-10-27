"""Payload schema: the ONE place that names payload fields and action values.

The names the AI sees (e.g. {"id": 1, "action": "run_step", "tasks": [...]}) are
configured in payload_schema.json. The backend never reads those names directly:
normalize_payload() maps an incoming payload to the canonical internal form
({"op": "shell", "commands": [...], "files": [...]}) at the parse boundary, so
handlers, validators and tests keep one stable vocabulary.

Strict on purpose: a canonical name that was renamed in the schema (e.g. the old
"op" / "shell") is NOT accepted any more. "id" is not configurable.

To rename anything: edit payload_schema.json, run `python3 sync-prompts.py`
(regenerates the extension schema), update prompts/*.txt, reload the extension.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

__all__ = [
    "OP",
    "SCHEMA_ENV",
    "SCHEMA_FILE",
    "PayloadSchema",
    "SchemaError",
    "ext_key",
    "ext_mode",
    "ext_op",
    "ext_op_key",
    "get_schema",
    "normalize_payload",
    "reset_schema",
    "set_schema",
]

SCHEMA_FILE = Path(__file__).with_name("payload_schema.json")
# Test hook. 'identity' = canonical names (op/shell/commands/files), or a path to another
# schema file. Subprocesses (runctx_core.py) inherit it, which a Python-level override cannot.
SCHEMA_ENV = "RUNCTX_PAYLOAD_SCHEMA"

# Canonical (internal) vocabulary. Never renamed: only the external side changes.
OP = "op"
TOP_KEYS = ("op", "mode", "commands", "files", "maxLines")
ITEM_KEYS = ("path", "start", "end", "search", "replace", "content", "recursive")
OPS = ("shell", "read", "replace", "write", "delete")
MODES = ("sequential", "parallel")
# Extension-only action names (not run by the backend) that the schema may also name.
EXTRA_OPS = ("switch",)


class SchemaError(ValueError):
    """Raised when payload_schema.json is malformed."""


def _identity() -> dict[str, dict[str, str]]:
    return {
        "keys": {k: k for k in TOP_KEYS},
        "item_keys": {k: k for k in ITEM_KEYS},
        "ops": {o: o for o in OPS + EXTRA_OPS},
        "modes": {m: m for m in MODES},
    }


def _reverse(section: str, mapping: dict[str, str]) -> dict[str, str]:
    values = list(mapping.values())
    if len(set(values)) != len(values):
        raise SchemaError(f"schema.{section}: duplicate external names {values}")
    return {ext: canon for canon, ext in mapping.items()}


class PayloadSchema:
    """canonical name -> external name maps plus the derived reverse maps."""

    def __init__(self, raw: Any = None) -> None:
        merged = _identity()
        if raw is not None:
            if not isinstance(raw, dict):
                raise SchemaError("schema root must be an object")
            for section, base in merged.items():
                part = raw.get(section, {})
                if not isinstance(part, dict):
                    raise SchemaError(f"schema.{section} must be an object")
                for canon, ext in part.items():
                    if section != "ops" and canon not in base:
                        raise SchemaError(f"schema.{section}: unknown name {canon!r}")
                    if not isinstance(ext, str) or not ext.strip():
                        raise SchemaError(f"schema.{section}.{canon} must be a non-empty string")
                    base[canon] = ext.strip()
        self.keys = merged["keys"]
        self.item_keys = merged["item_keys"]
        self.ops = merged["ops"]
        self.modes = merged["modes"]
        # Top-level also carries the single-file read form: {"path": "..."}.
        self.top_rev = _reverse("keys", {**self.keys, "path": self.item_keys["path"]})
        self.item_rev = _reverse("item_keys", self.item_keys)
        self.op_rev = _reverse("ops", self.ops)
        self.mode_rev = _reverse("modes", self.modes)
        self.top_dropped = {c for c in (*TOP_KEYS, "path") if c not in self.top_rev}
        self.item_dropped = {c for c in ITEM_KEYS if c not in self.item_rev}


_current: PayloadSchema | None = None


def get_schema() -> PayloadSchema:
    global _current
    if _current is None:
        override = os.environ.get(SCHEMA_ENV, "").strip()
        if override == "identity":
            _current = PayloadSchema(None)
        else:
            path = Path(override) if override else SCHEMA_FILE
            _current = PayloadSchema(json.loads(path.read_text(encoding="utf-8")))
    return _current


def set_schema(raw: dict[str, Any] | None) -> PayloadSchema:
    """Override the schema (tests). None = identity (canonical names)."""
    global _current
    _current = PayloadSchema(raw)
    return _current


def reset_schema() -> None:
    """Forget the override; the next get_schema() reloads payload_schema.json."""
    global _current
    _current = None


def ext_op_key() -> str:
    """External name of the key that carries the action (e.g. "action")."""
    return get_schema().keys[OP]


def ext_key(canonical: str) -> str:
    """External name of a top-level payload key (e.g. "commands" -> "tasks")."""
    return get_schema().keys.get(canonical, canonical)


def ext_mode(canonical: str) -> str:
    """External name of a shell mode (e.g. "sequential" -> "sequence")."""
    return get_schema().modes.get(canonical, canonical)


def ext_op(canonical: str) -> str:
    """External name of an action (e.g. "shell" -> "run_step")."""
    return get_schema().ops.get(canonical, canonical)


def _rename(data: dict[Any, Any], rev: dict[str, str], dropped: set) -> dict[Any, Any]:
    out: dict[Any, Any] = {}
    for key, value in data.items():
        if key in rev:
            out[rev[key]] = value
        elif key not in dropped:
            out[key] = value
    return out


def normalize_payload(data: Any) -> Any:
    """External payload -> canonical payload. Non-dicts are returned untouched.

    - keys / item keys are renamed to canonical names;
    - an unknown action value becomes None (=> "Unsupported or missing action");
    - mode values are mapped when known, otherwise left for the validator.
    """
    if not isinstance(data, dict):
        return data
    s = get_schema()
    out = _rename(data, s.top_rev, s.top_dropped)
    if OP in out:
        raw_op = out[OP]
        out[OP] = s.op_rev.get(raw_op) if isinstance(raw_op, str) else None
    mode = out.get("mode")
    if isinstance(mode, str):
        out["mode"] = s.mode_rev.get(mode, mode)
    files = out.get("files")
    if isinstance(files, list):
        out["files"] = [
            _rename(item, s.item_rev, s.item_dropped) if isinstance(item, dict) else item
            for item in files
        ]
    return out
