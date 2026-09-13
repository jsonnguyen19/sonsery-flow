"""Shared constants for runctx package."""

RUNCTX_TOOLS = {"shell", "read", "replace", "write"}

CONFIG_DIR_NAME = ".config"
CONFIG_APP_NAME = "sonsery"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 8765

MAX_COMMAND_OUTPUT_CHARS = 30000
MAX_FILE_CHARS = 50000

# Timeout (giay) cho subprocess clipboard operations
CLIPBOARD_TIMEOUT = 2
