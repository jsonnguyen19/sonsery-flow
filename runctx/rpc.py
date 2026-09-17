"""Bridge RPC handler: validate request -> flatten params -> dispatch.

Khong dung luong clipboard. Khong dung state.py. Tra ket qua ngay.

Tach khoi bridge.py de de test doc lap va giu bridge.py mong.
"""

from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME, RPC_TOOLS
from .dispatcher import process_payload
from .utils.fs import EXCLUDED_DIRS

# Fallback: parent cua package `runctx/` khi watchctx chua ghi PWD file.
_PACKAGE_ROOT = Path(__file__).resolve().parent.parent
_PWD_FILE = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME / ".state" / "watchctx.pwd"


def _get_project_root() -> Path:
    """Project root cho RPC = PWD cua watchctx dang chay.

    Giong logic clipboard flow (read/write/replace/shell dung cwd process).
    Doc tu _PWD_FILE; fallback ve _PACKAGE_ROOT neu file chua co / invalid.
    """
    try:
        raw = _PWD_FILE.read_text(encoding="utf-8").strip()
        if raw:
            p = Path(raw)
            if p.is_absolute() and p.is_dir():
                return p
    except OSError:
        pass
    return _PACKAGE_ROOT


class RpcError(Exception):
    """Loi RPC co HTTP status ro rang."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


# ============ PATH VALIDATION ============


def _resolve_within_root(value: str) -> Path:
    """Validate path: relative, trong project root, khong symlink escape.

    Khac safe_path() cua utils/fs.py (ham do sys.exit, khong dung cho server).
    Raise RpcError(400) khi invalid.
    """
    if not isinstance(value, str) or not value:
        raise RpcError(400, "'path' must be a non-empty string")

    raw = Path(value)
    if raw.is_absolute():
        raise RpcError(400, f"absolute paths are not allowed: {value}")
    if ".." in raw.parts:
        raise RpcError(400, f"parent traversal is not allowed: {value}")

    # Resolve ca symlink: target phai nam trong project root (PWD cua watchctx)
    project_root = _get_project_root()
    try:
        resolved = (raw if raw.is_absolute() else project_root / raw).resolve()
    except OSError as exc:
        raise RpcError(400, f"cannot resolve path: {exc}") from exc

    if not resolved.is_relative_to(project_root):
        raise RpcError(400, f"path escapes project root: {value}")

    # Chan excluded dirs (giong safe_path) — tru khi caller cho phep
    if any(part in EXCLUDED_DIRS for part in raw.parts):
        excluded = next(part for part in raw.parts if part in EXCLUDED_DIRS)
        raise RpcError(400, f"path contains excluded directory '{excluded}': {value}")

    return raw


def _validate_params_paths(tool: str, params: Dict[str, Any]) -> None:
    """Validate moi truong 'path' trong params theo tool."""
    # Cac tool dung truong 'path'
    if "path" in params:
        _resolve_within_root(params["path"])


# ============ REQUEST VALIDATION ============


def _flatten_request(request: Any) -> Dict[str, Any]:
    """Validate request, flatten params -> payload cho process_payload.

    Payload shape: {id, tool, **params}. Cam params override id/tool.
    Raise RpcError(400) khi invalid.
    """
    if not isinstance(request, dict):
        raise RpcError(400, "request must be a JSON object")

    req_id = request.get("id")
    if not isinstance(req_id, int) or isinstance(req_id, bool):
        raise RpcError(400, "'id' must be an integer")

    tool = request.get("tool")
    if not isinstance(tool, str) or not tool:
        raise RpcError(400, "'tool' must be a non-empty string")

    params = request.get("params", {})
    if params is None:
        params = {}
    if not isinstance(params, dict):
        raise RpcError(400, "'params' must be an object")

    # Cam params override id/tool
    if "id" in params:
        raise RpcError(400, "'params' must not contain 'id'")
    if "tool" in params:
        raise RpcError(400, "'params' must not contain 'tool'")

    # Whitelist check
    if tool not in RPC_TOOLS:
        # Phan biet unknown vs disallowed (tool ghi) neu co the
        raise RpcError(403, f"tool not allowed over RPC: {tool}")

    # Path validation theo tool
    try:
        _validate_params_paths(tool, params)
    except RpcError:
        raise
    except Exception as exc:
        raise RpcError(400, f"invalid params: {exc}") from exc

    payload: Dict[str, Any] = {"id": req_id, "tool": tool}
    payload.update(params)
    return payload


# ============ MAIN ENTRY ============


def handle_rpc_request(request: Any) -> Tuple[int, Dict[str, Any]]:
    """Entry cho bridge.py.

    Tra (http_status, body_dict).
    - 400: malformed / override / invalid path
    - 403: tool khong trong whitelist
    - 200: thanh cong hoac tool fail (success=false)
    """
    try:
        payload = _flatten_request(request)
    except RpcError as exc:
        return exc.status, {"error": exc.message}
    except Exception as exc:
        return 400, {"error": f"invalid request: {exc}"}

    req_id = payload.get("id")

    try:
        success, data, error = process_payload(payload)
    except Exception as exc:
        return 200, {
            "id": req_id,
            "success": False,
            "data": [],
            "error": str(exc),
        }

    return 200, {
        "id": req_id,
        "success": success,
        "data": data,
        "error": error,
    }


def validate_request_only(request: Any) -> Optional[str]:
    """Helper cho test: tra error message hoac None neu request hop le."""
    try:
        _flatten_request(request)
        return None
    except RpcError as exc:
        return exc.message
    except Exception as exc:
        return str(exc)
