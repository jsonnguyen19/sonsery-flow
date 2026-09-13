"""Output normalization helpers."""

from ..constants import MAX_COMMAND_OUTPUT_CHARS


def normalize_output(text: str, limit: int = MAX_COMMAND_OUTPUT_CHARS) -> str:
    """Truncate output if too long, keeping last N chars."""
    if len(text) <= limit:
        return text
    return "\n".join(
        [
            f"... output truncated to last {limit} chars ...",
            text[-limit:],
        ]
    )
