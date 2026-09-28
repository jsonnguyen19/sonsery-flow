"""Bridge RPC handler: validate request -> flatten params -> dispatch.

Khong dung luong clipboard. Khong dung state.py. Tra ket qua ngay.

Tach khoi bridge.py de de test doc lap va giu bridge.py mong.
"""

from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from .constants import RPC_TOOLS
from .dispatcher import process_payload
from .root import get_base_root as _get_base_root
from .root import get_package_root as _get_package_root
from .root import get_project_root as _get_project_root
from .root import is_global_access_enabled as _is_global_access_enabled
from .utils.fs import EXCLUDED_DIRS


class RpcError(Exception):
    """Loi RPC co HTTP status ro rang."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


# ============ PATH VALIDATION ============


def _resolve_within_root(value: str, base_root: Optional[Path] = None) -> Path:
    # (base_root duoc caller truyen theo root_kind: package -> PACKAGE_ROOT)
    """Validate + resolve path trong root. Trả ABSOLUTE path đã resolve.

    base_root: root de resolve (mac dinh = _get_project_root(), tuc active root).
    Voi tool git_root thi caller truyen base_root=_get_base_root() vi path duoc
    chon TRUOC khi active-root duoc set.

    Validate:
    - relative (khong absolute).
    - khong co '..' trong path parts.
    - sau resolve (bao gom symlink) phai nam trong root.
    - khong chua EXCLUDED_DIRS.

    Trả về path đã resolve (tuyệt đối, symlink đã follow) để caller dùng
    nhất quán — tránh việc caller tự ghép root + raw rồi lệch nhau.

    Khac safe_path() cua utils/fs.py (ham do sys.exit, khong dung cho server).
    Raise RpcError(400) khi invalid.
    """
    if not isinstance(value, str) or not value:
        raise RpcError(400, "'path' must be a non-empty string")

    # base_root duoc caller chi dinh ro (vd: root="package" -> PACKAGE_ROOT,
    # git_root -> base_root). Day la contract cua caller — KHONG duoc de
    # global access override, vi neu khong se resolve theo CWD process,
    # sai voi root_kind ma caller da chon.
    if base_root is not None:
        raw = Path(value)
        if raw.is_absolute():
            raise RpcError(400, f"absolute paths are not allowed: {value}")
        if ".." in raw.parts:
            raise RpcError(400, f"parent traversal is not allowed: {value}")
        try:
            resolved = (base_root / raw).resolve()
        except OSError as exc:
            raise RpcError(400, f"cannot resolve path: {exc}") from exc
        if not resolved.is_relative_to(base_root):
            raise RpcError(400, f"path escapes root: {value}")
        if any(part in EXCLUDED_DIRS for part in raw.parts):
            excluded = next(part for part in raw.parts if part in EXCLUDED_DIRS)
            raise RpcError(400, f"path contains excluded directory '{excluded}': {value}")
        return resolved

    # Global Access: cho phep absolute + '..' + '~' + excluded dirs.
    # Chi con validate kieu du lieu va resolve (khong check root boundary).
    if _is_global_access_enabled():
        raw = Path(value).expanduser()
        try:
            # Relative path van neo vao project root (ton trong active-root
            # user da chon tu Root Bar). Chi absolute moi resolve tu do —
            # neu resolve relative theo CWD se lech voi resolve_tool_path
            # (security hole: validate root X nhung execute root Y).
            if raw.is_absolute():
                return raw.resolve()
            return (_get_project_root() / raw).resolve()
        except OSError as exc:
            raise RpcError(400, f"cannot resolve path: {exc}") from exc

    raw = Path(value)
    if raw.is_absolute():
        raise RpcError(400, f"absolute paths are not allowed: {value}")
    if ".." in raw.parts:
        raise RpcError(400, f"parent traversal is not allowed: {value}")

    root = _get_project_root()
    try:
        resolved = (raw if raw.is_absolute() else root / raw).resolve()
    except OSError as exc:
        raise RpcError(400, f"cannot resolve path: {exc}") from exc

    if not resolved.is_relative_to(root):
        raise RpcError(400, f"path escapes project root: {value}")

    # Chan excluded dirs (giong safe_path) — tru khi caller cho phep
    if any(part in EXCLUDED_DIRS for part in raw.parts):
        excluded = next(part for part in raw.parts if part in EXCLUDED_DIRS)
        raise RpcError(400, f"path contains excluded directory '{excluded}': {value}")

    return resolved


def _validate_params_paths(tool: str, params: Dict[str, Any]) -> None:
    """Validate moi truong 'path' trong params theo tool.

    root="package": validate boundary theo PACKAGE_ROOT (tool root), dung cho
    tai nguyen cua tool nhu prompts/. Cac tool doc (read/list/tree/stat/search)
    deu ho tro param nay; git/git_write/roots/git_root thi khong (luon project).
    """
    if tool == "git_root":
        # git_root chon sub-root TRONG base root (chua ap active-root),
        # nen validate phai resolve theo base root, khong theo active root.
        if "path" in params:
            _resolve_within_root(params["path"], base_root=_get_base_root())
        return
    # Cac tool khac dung truong 'path' — resolve theo active root (mac dinh),
    # tru khi params['root'] == 'package' thi resolve theo PACKAGE_ROOT.
    if "path" in params:
        if params.get("root") == "package":
            _resolve_within_root(params["path"], base_root=_get_package_root())
        else:
            _resolve_within_root(params["path"])
    # write/replace nhan mang 'files': [{path, content|search/replace}].
    # Validate tung path trong mang theo active root.
    if tool in ("write", "replace"):
        files = params.get("files")
        if not isinstance(files, list):
            raise RpcError(400, "'files' must be an array")
        for idx, item in enumerate(files):
            if not isinstance(item, dict):
                raise RpcError(400, f"files[{idx}] must be an object")
            if "path" not in item:
                raise RpcError(400, f"files[{idx}] missing 'path'")
            _resolve_within_root(item["path"])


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
