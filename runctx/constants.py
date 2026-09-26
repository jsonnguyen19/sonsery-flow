"""Shared constants for runctx package."""

RUNCTX_TOOLS = {"shell", "read", "replace", "write"}

# Whitelist rieng cho Bridge RPC. KHONG dung chung RUNCTX_TOOLS vi RUNCTX_TOOLS
# chua tool ghi/nguy hiem (shell, replace, write). RPC chi cho tool doc.
RPC_TOOLS = {
    "git",
    "git_write",
    "list",
    "tree",
    "search",
    "grep",
    "stat",
    "read",
    "write",
    "roots",
    "git_root",
    "get_global_access",
    "set_global_access",
    # Payload history (MVP: list/get/clear + set cap)
    "get_history",
    "get_history_detail",
    "clear_history",
    "set_history_cap",
}

CONFIG_DIR_NAME = ".config"
CONFIG_APP_NAME = "sonsery"
GLOBAL_ACCESS_FILE_NAME = "watchctx.global-access"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 8765
# So port scan them khi BRIDGE_PORT bi chiem/block (vi du Windows reserved
# port range do Hyper-V/WSL/Docker). Extension cung scan cung dai nay.
BRIDGE_PORT_SCAN_RANGE = 20

# Gioi han cho Bridge RPC
# MAX_RPC_REQUEST_BYTES: chi giu de chan request body khong lo (defense co ban
# chong client gui payload sai lam), khong phai de tiet kiem.
MAX_RPC_REQUEST_BYTES = 10_000_000  # 10 MB request body
RPC_SUBPROCESS_TIMEOUT = 10  # giay, cho git/search subprocess

# Timeout (giay) cho subprocess clipboard operations
CLIPBOARD_TIMEOUT = 2
