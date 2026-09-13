"""Shared constants for runctx package."""

RUNCTX_TOOLS = {"shell", "read", "replace", "write"}
READ_KEYS = {"path", "start", "end"}
SHELL_KEYS = {"commands"}
REPLACE_KEYS = {"path", "search", "replace"}
WRITE_KEYS = {"path", "content"}

CONFIG_DIR_NAME = ".config"
CONFIG_APP_NAME = "sonsery"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 8765

MAX_COMMAND_OUTPUT_CHARS = 30000
MAX_FILE_CHARS = 50000
EXCLUDED_GLOBS = [
    "--glob",
    "!node_modules",
    "--glob",
    "!.git",
    "--glob",
    "!.next",
    "--glob",
    "!dist",
    "--glob",
    "!build",
    "--glob",
    "!coverage",
]
