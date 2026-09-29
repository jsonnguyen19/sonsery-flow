"""Shared constants for runctx package.

Chi chua constants THAT SU: gia tri cau hinh toan cuc, dung o nhieu noi,
hoac thuoc ve hanh vi cua tool. Bien scope noi bo module (vd _lock, _cache,
regex rieng cua 1 module) KHONG dat o day.
"""

from __future__ import annotations

from pathlib import Path

# ============ TOOLS ============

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
    # Payload history (MVP: list/get/clear + set cap)
    "get_history",
    "get_history_detail",
    "clear_history",
    "set_history_cap",
}

# ============ CONFIG / STATE DIRS ============

CONFIG_DIR_NAME = ".config"
CONFIG_APP_NAME = "sonsery"

CONFIG_DIR = Path.home() / CONFIG_DIR_NAME / CONFIG_APP_NAME
STATE_DIR = CONFIG_DIR / ".state"

# ============ BRIDGE ============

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

# ============ STATE FILES (shared) ============

# PWD cua watchctx luc khoi dong. Bridge RPC doc file nay lam project root
# thay vi hardcode parent cua package (giong logic clipboard flow).
PWD_FILE = STATE_DIR / "watchctx.pwd"

# Active root do user chon tu Root Bar (phai nam trong base root).
ACTIVE_ROOT_FILE = STATE_DIR / "watchctx.active-root"

# Watchctx process files.
PID_FILE = STATE_DIR / "watchctx.pid"
LAST_INPUT_HASH_FILE = STATE_DIR / "watchctx.last-input.hash"
LAST_OUTPUT_HASH_FILE = STATE_DIR / "watchctx.last-output.hash"

# Bridge port thuc te (co the khac BRIDGE_PORT neu bi chiem).
BRIDGE_PORT_FILE = STATE_DIR / "watchctx.bridge-port"

# ============ WATCHER ============

# So dong dau duoc kiem tra de detect tool declaration (strict check)
TOOL_DECL_PREVIEW_LINES = 3
# So ky tu payload preview in ra console truoc khi chay
PAYLOAD_PREVIEW_CHARS = 1200
# Thoi gian cho giua cac vong poll (giay)
IDLE_SLEEP = 0.5
# Timeout cho clipboard event queue (giay)
QUEUE_TIMEOUT = 0.5

# ============ ANALYTICS ============

ANALYTICS_FILE = STATE_DIR / "analytics.json"
ANALYTICS_VERSION = 1
# Ring buffer cap cung (Phase 2 moi them setting).
ANALYTICS_CAP = 5000

# TTL cho last_origin (giay). Origin cu hon -> unknown.
ORIGIN_TTL_SECONDS = 5

# Uoc luong token: ~4 ky tu / token (dong bo voi estimateTokens extension).
CHARS_PER_TOKEN = 4

KNOWN_AI_ROLES = {
    "chatgpt",
    "claude",
    "deepseek",
    "qwen",
    "gemini",
    "kimi",
    "zai",
    "duck",
    "arena",
    "aistudio",
    "huggingface",
    "ptero",
}

KNOWN_ERROR_TYPES = {
    "replace_no_match",
    "replace_multiple_match",
    "file_not_found",
    "timeout",
    "permission",
}

# ============ HISTORY ============

HISTORY_FILE = STATE_DIR / "payload_history.json"
HISTORY_CAP_FILE = STATE_DIR / "watchctx.history-cap"

DEFAULT_CAP = 100
MIN_CAP = 20
MAX_CAP = 1000

# Preview cat ngan trong list view (tranh response RPC > 100KB).
HISTORY_PREVIEW_CHARS = 300

# Cap toi da cho payload/result luu trong file (tranh file phinh vo han
# khi user chay payload lon). 20KB/field x 100 rows ~ 4MB worst case.
HISTORY_FULL_CHARS = 20_000

# ============ SUBRUNS ============

SUBUNS_FILE = STATE_DIR / "watchctx.subruns.json"
SUBUNS_LOCK_FILE = STATE_DIR / "watchctx.subruns.lock"
SUBUNS_TMP_FILE = STATE_DIR / "watchctx.subruns.json.tmp"

REGISTRY_VERSION = 1

# Grace period truoc khi SIGKILL.
KILL_GRACE_SECONDS = 5.0
KILL_POLL_INTERVAL = 0.2
# Doi toi da sau SIGKILL truoc khi danh dau 'stuck'.
KILL_FINAL_WAIT = 1.0
# Doi toi da cho cleanup_all (dung trong finally watcher).
CLEANUP_TIMEOUT = 10.0

# ============ ROOT KINDS ============

# 3 loai root, moi loai 1 resolver (xem runctx/root.py).
# - project: pwd/active-root cua watchctx (mac dinh cho moi tool doc/ghi/git).
# - package: tool root (prompts/ mention @@) — KHONG phu thuoc pwd.
# - base:    pwd cua watchctx, bo qua active-root (dung cho Root Bar / git_root).
ROOT_PROJECT = "project"
ROOT_PACKAGE = "package"
ROOT_BASE = "base"
