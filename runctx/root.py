"""Project root resolution — shared giữa rpc.py và readonly.py.

Lý do tồn tại: trước đây logic đọc watchctx.pwd + active-root bị copy
2 chỗ (rpc.py cho path validation, readonly.py cho tool execution).
Nếu 2 bên lệch nhau → security hole (rpc validate theo root X nhưng
readonly đọc theo root Y).

Module này là single source of truth cho:
- Đường dẫn các state file (pwd, active-root).
- Logic đọc + validate active root (phải nằm trong base root).

Caller KHÔNG nên tự đọc _PWD_FILE / _ACTIVE_ROOT_FILE; luôn dùng
get_base_root() / get_project_root() để đảm bảo consistent.
"""

from __future__ import annotations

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


def get_base_root() -> Path:
    """Root gốc = PWD của watchctx đang chạy (không tính active-root).

    Fallback về PACKAGE_ROOT nếu watchctx.pwd chưa có / invalid.
    Đây là root mà user thấy khi chọn ". (workspace)" trong Root Bar.
    """
    pwd_root = _read_root_file(PWD_FILE)
    return pwd_root if pwd_root is not None else PACKAGE_ROOT


def get_project_root() -> Path:
    """Project root hiện hành cho mọi thao tác file/git/tree/search.

        Ưu tiên:
        1. active-root (user chọn từ Root Bar) — CHỈ nếu nằm trong base root.
        2. base root (PWD của watchctx).

        Việc check active-root phải nằm trong base root là defense-in-depth:
        dù handle_git_root() đã validate trước khi ghi, nhưng nếu file bị sửa
    tay hoặc base root đổi (watchctx restart ở chỗ khác) thì vẫn không escape.
    """
    base = get_base_root()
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
