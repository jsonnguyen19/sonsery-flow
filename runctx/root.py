"""Project root resolution — shared giữa rpc.py và runctx.tools.

Lý do tồn tại: trước đây logic đọc watchctx.pwd + active-root bị copy
2 chỗ (rpc.py cho path validation, runctx.tools cho tool execution).
Nếu 2 bên lệch nhau → security hole (rpc validate theo root X nhưng
tool đọc theo root Y).

Module này là single source of truth cho:
- Đường dẫn các state file (pwd, active-root).
- Logic đọc + validate active root (phải nằm trong base root).
- Root factory: get_root(kind) trả về root theo loại (project/package/base).

Caller KHÔNG nên tự đọc PWD_FILE / ACTIVE_ROOT_FILE và KHÔNG tự if/else theo
root kind; luôn dùng get_root(kind) để đảm bảo consistent.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME

# Fallback khi watchctx chưa ghi PWD file (vd: chạy test, chạy lần đầu).
PACKAGE_ROOT = Path(__file__).resolve().parent.parent
STATE_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME / ".state"
PWD_FILE = STATE_DIR / "watchctx.pwd"
ACTIVE_ROOT_FILE = STATE_DIR / "watchctx.active-root"


def _read_root_file(path: Path) -> Path | None:
    """Đọc 1 dòng absolute path từ file. Trả None nếu file thiếu/empty/invalid."""
    try:
        raw = path.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    if not raw:
        return None
    p = Path(raw)
    if p.is_absolute() and p.is_dir():
        return p
    return None


def _resolve_base() -> Path:
    """Root gốc = PWD của watchctx đang chạy (không tính active-root).

    Internal resolver cho ROOT_BASE. Caller ngoài module LUÔN dùng
    get_root(ROOT_BASE) — không import trực tiếp hàm này.

    Fallback về PACKAGE_ROOT nếu watchctx.pwd chưa có / invalid.
    Đây là root mà user thấy khi chọn ". (workspace)" trong Root Bar.
    """
    pwd_root = _read_root_file(PWD_FILE)
    return pwd_root if pwd_root is not None else PACKAGE_ROOT


def _resolve_project() -> Path:
    """Project root hiện hành cho mọi thao tác file/git/tree/search.

    Internal resolver cho ROOT_PROJECT. Caller ngoài module LUÔN dùng
    get_root(ROOT_PROJECT) — không import trực tiếp hàm này.

    Ưu tiên:
    1. active-root (user chọn từ Root Bar) — CHỈ nếu nằm trong base root.
    2. base root (PWD của watchctx).

    Việc check active-root phải nằm trong base root là defense-in-depth:
    dù handle_git_root() đã validate trước khi ghi, nhưng nếu file bị sửa
    tay hoặc base root đổi (watchctx restart ở chỗ khác) thì vẫn không escape.
    """
    base = _resolve_base()
    active = _read_root_file(ACTIVE_ROOT_FILE)
    if active is None:
        return base
    try:
        if active.resolve().is_relative_to(base.resolve()):
            return active
    except OSError:
        pass
    return base


def set_active_root(target: Path | None) -> None:
    """Ghi active-root file. `None` = reset về base root (xoá file).

    Caller phải validate target nằm trong base root TRƯỚC khi gọi.
    Hàm này không validate — chỉ ghi/xoá.
    """
    if target is None:
        ACTIVE_ROOT_FILE.unlink(missing_ok=True)
        return
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    ACTIVE_ROOT_FILE.write_text(str(target), encoding="utf-8")


def clear_active_root() -> None:
    """Xoá active-root file (dùng khi watchctx exit). Best-effort."""
    try:
        ACTIVE_ROOT_FILE.unlink(missing_ok=True)
    except OSError:
        pass


def _resolve_package() -> Path:
    """Root cua chinh package tool (noi chua runctx/, prompts/, ...).

    Internal resolver cho ROOT_PACKAGE. Caller ngoài module LUÔN dùng
    get_root(ROOT_PACKAGE) — không import trực tiếp hàm này.

    Khac project root: KHONG phu thuoc watchctx.pwd hay active-root.
    Dung cho cac tai nguyen thuoc ve ban than tool (vd: prompts/ templates),
    phai luon lay tu tool root du watchctx dang chay o pwd nao.
    """
    return PACKAGE_ROOT


# ============ ROOT FACTORY ============
# 3 loai root, moi loai 1 resolver. Them loai moi = them 1 dong o day, cac noi
# dung (fs_read, rpc, ...) khong can sua if/else.
#
# - project: pwd/active-root cua watchctx (mac dinh cho moi tool doc/ghi/git).
# - package: tool root (prompts/ mention @@) — KHONG phu thuoc pwd.
# - base:    pwd cua watchctx, bo qua active-root (dung cho Root Bar / git_root).
ROOT_PROJECT = "project"
ROOT_PACKAGE = "package"
ROOT_BASE = "base"

_ROOT_RESOLVERS: dict[str, Callable[[], Path]] = {
    ROOT_PROJECT: _resolve_project,
    ROOT_PACKAGE: _resolve_package,
    ROOT_BASE: _resolve_base,
}
ROOT_KINDS = tuple(_ROOT_RESOLVERS)


def normalize_root_kind(value: object) -> str:
    """Chuan hoa param 'root' tu client → 'package' hoac 'project'.

    Chi 'package' duoc chon tu client. Gia tri la (ke ca 'base') → 'project'
    (backward-compat). 'base' la root noi bo, client khong duoc chon.
    """
    return ROOT_PACKAGE if value == ROOT_PACKAGE else ROOT_PROJECT


def get_root(kind: str = ROOT_PROJECT) -> Path:
    """Factory: tra ve root theo loai. Raise ValueError neu kind khong hop le."""
    resolver = _ROOT_RESOLVERS.get(kind)
    if resolver is None:
        raise ValueError(f"unknown root kind: {kind!r}")
    return resolver()


def resolve_tool_path(value: str, root_kind: str = ROOT_PROJECT) -> Path:
    """Resolve path cho tool file (stat/read/list/tree/search).

    root_kind:
    - "project" (mac dinh): resolve theo project root (pwd/active-root).
    - "package": resolve theo PACKAGE_ROOT (tool root), KHONG phu thuoc pwd.
      Dung cho tai nguyen cua tool (vd: prompts/).
    Gia tri la → coi nhu "project".

    Ghep path vao root tuong ung → path relative trong root.
    Absolute/'..' se bi caller (safe_path / _resolve_within_root) chan.

    Luu y ve error handling: ham nay CO THE raise OSError tu resolve() khi
    path invalid hoac permission denied. Caller (handle_stat, handle_read_file,
    handle_list, handle_search) da catch OSError/Exception va tra dict
    {success: False, error: ...} cho client → khong can wrap them o day.
    """
    return get_root(normalize_root_kind(root_kind)) / value
