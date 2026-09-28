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

from .constants import CONFIG_APP_NAME, CONFIG_DIR_NAME, GLOBAL_ACCESS_FILE_NAME

# Fallback khi watchctx chưa ghi PWD file (vd: chạy test, chạy lần đầu).
PACKAGE_ROOT = Path(__file__).resolve().parent.parent
STATE_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME / ".state"
PWD_FILE = STATE_DIR / "watchctx.pwd"
ACTIVE_ROOT_FILE = STATE_DIR / "watchctx.active-root"
GLOBAL_ACCESS_FILE = STATE_DIR / GLOBAL_ACCESS_FILE_NAME


def is_global_access_enabled() -> bool:
    """True neu user da bat 'Global Access' trong Settings tab.

    Doc state file watchctx.global-access. Bat ky loi doc nao (file thieu,
    OSError) → coi nhu TAT (mac dinh an toan: chi trong pwd).
    """
    try:
        raw = GLOBAL_ACCESS_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return False
    return raw == "1"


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

    LUON la project context (khong phu thuoc Global Access). Global Access
    chi noi long path validation o tang resolve, khong doi project root.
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


def set_global_access(enabled: bool) -> None:
    """Ghi/xoa state file Global Access. Caller validate `enabled` la bool."""
    if enabled:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        GLOBAL_ACCESS_FILE.write_text("1", encoding="utf-8")
    else:
        GLOBAL_ACCESS_FILE.unlink(missing_ok=True)


def clear_global_access() -> None:
    """Xoa state file Global Access (dung khi watchctx exit). Best-effort."""
    try:
        GLOBAL_ACCESS_FILE.unlink(missing_ok=True)
    except OSError:
        pass


def get_package_root() -> Path:
    """Root cua chinh package tool (noi chua runctx/, prompts/, ...).

    Khac get_project_root(): KHONG phu thuoc watchctx.pwd hay active-root.
    Dung cho cac tai nguyen thuoc ve ban than tool (vd: prompts/ templates),
    phai luon lay tu tool root du watchctx dang chay o pwd nao.
    """
    return PACKAGE_ROOT


def resolve_tool_path(value: str, root_kind: str = "project") -> Path:
    """Resolve path cho tool file (stat/read/list/tree/search).

    root_kind:
    - "project" (mac dinh): resolve theo project root (pwd/active-root).
    - "package": resolve theo PACKAGE_ROOT (tool root), KHONG phu thuoc pwd.
      Dung cho tai nguyen cua tool (vd: prompts/).

    Global Access OFF: ghep vao root tuong ung → path relative trong root.
      Absolute/'..' se bi caller (safe_path / _resolve_within_root) chan.
    Global Access ON: tra Path(value).expanduser().resolve() — ho tro
      ca '~', absolute, '..', va file ngoai pwd.

    Luu y ve error handling: ham nay CO THE raise OSError tu resolve() khi
    path invalid hoac permission denied. Caller (handle_stat, handle_read_file,
    handle_list, handle_search) da catch OSError/Exception va tra dict
    {success: False, error: ...} cho client → khong can wrap them o day.

    Luu y ve '~': expanduser() chi duoc goi khi global ON vi khi OFF moi
    path phai la relative trong pwd (Path('~/x') khi OFF se bi coi la
    literal dirname '~', caller se chan lai).
    """
    # root="package": LUON lay tu PACKAGE_ROOT (tai nguyen cua tool nhu
    # prompts/), BAT KE global access ON/OFF va BAT KE CWD dang o dau.
    # Day la contract cua root_kind="package" — khong duoc de global access
    # override, vi "prompts" phai luon tro ve tool root, khong phai repo
    # ma user dang watch.
    if root_kind == "package":
        return get_package_root() / value

    # Global Access: chi ap dung cho project path.
    if is_global_access_enabled():
        p = Path(value).expanduser()
        # Absolute (hoac '~' da expand thanh absolute): giu nguyen y nghia
        # Global Access — cho phep file ngoai pwd.
        if p.is_absolute():
            return p.resolve()
        # Relative path: van phai neo vao project root (active-root neu user
        # da chon sub-root tu Root Bar). Neu resolve theo CWD se sai khi
        # active-root != base root (vd: stat('.'), tree('.')).
        return (get_project_root() / p).resolve()
    return get_project_root() / value
