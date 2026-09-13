"""Payload dispatcher: process_payload + process_batch.

Giu nguyen hanh vi cu, bao gom `_internal` flag cho old format convert.

`process_batch` delegate read/replace/write cho handlers de tranh duplicate;
wrapper `_tag` them key "type" de giu nguyen output shape cu.
"""

from typing import Any, Dict, List, Optional, Tuple

from .handlers import handle_read, handle_replace, handle_shell, handle_write
from .shell_runner import run_shell
from .utils.fs import read_file_range, safe_path


def process_payload(
    payload: Dict[str, Any], *, _internal: bool = False
) -> Tuple[bool, List[Any], Optional[str]]:
    """
    Process a runctx payload and return structured result.
    Returns: (success, data_items, error_message)

    _internal=True khi duoc goi tu convert format cu -> bo qua check id.
    """
    try:
        tool = payload.get("tool")

        # Validate 'id' for tool-based format (new format requires id)
        if not _internal and tool in ["shell", "read", "replace", "write"]:
            if "id" not in payload:
                return False, [], "Payload must include an 'id' field"
            if not isinstance(payload["id"], int):
                return False, [], "Payload 'id' must be an integer"

        # Tool-based format (new)
        if tool in ["shell", "read", "replace", "write"]:
            if tool == "shell":
                commands = payload.get("commands", [])
                if not commands:
                    return False, [], "Shell tool requires 'commands' array"
                results = handle_shell(commands)
                return True, results, None

            elif tool == "read":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Read tool requires 'files' array"
                results = handle_read(files)
                # Check if any failed
                all_success = all(r.get("success", False) for r in results)
                return all_success, results, None if all_success else "Some files failed to read"

            elif tool == "replace":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Replace tool requires 'files' array"
                results = handle_replace(files)
                all_success = all(r.get("success", False) for r in results)
                return all_success, results, None if all_success else "Some replacements failed"

            elif tool == "write":
                files = payload.get("files", [])
                if not files:
                    return False, [], "Write tool requires 'files' array"
                results = handle_write(files)
                return True, results, None

        # Old format support (type: batch/edit/write)
        elif "type" in payload:
            ctx_type = payload.get("type")

            if ctx_type == "batch":
                # Keep for backward compatibility - convert to new format internally
                items = payload.get("items", [])
                # Convert batch items to appropriate tool calls
                # This is simplified - full batch conversion would be complex
                return process_batch(items)

            elif ctx_type == "edit":
                edits = payload.get("edits", [])
                # Convert to replace format
                replace_items = []
                for edit in edits:
                    path_key = "path" if "path" in edit else "file"
                    replace_items.append(
                        {
                            "path": str(edit[path_key]),
                            "search": edit["search"],
                            "replace": edit["replace"],
                        }
                    )
                # Propagate id if present, bypass id check cho convert noi bo
                converted: Dict[str, Any] = {"tool": "replace", "files": replace_items}
                if "id" in payload:
                    converted["id"] = payload["id"]
                return process_payload(converted, _internal=True)

            elif ctx_type == "write":
                files = payload.get("files", [])
                write_items = []
                for item in files:
                    path_key = "path" if "path" in item else "file"
                    write_items.append(
                        {"path": str(item[path_key]), "content": str(item.get("content", ""))}
                    )
                converted_write: Dict[str, Any] = {"tool": "write", "files": write_items}
                if "id" in payload:
                    converted_write["id"] = payload["id"]
                return process_payload(converted_write, _internal=True)

        return False, [], "Unknown payload format. Missing 'tool' or 'type' field."

    except Exception as e:
        return False, [], str(e)


def _tag(items: List[Dict[str, Any]], tag: str) -> List[Dict[str, Any]]:
    """Them key "type" vao moi result de giu nguyen output shape cu cua batch."""
    return [{**item, "type": tag} for item in items]


def process_batch(items: List[Dict]) -> Tuple[bool, List[Any], Optional[str]]:
    """Process old-format batch items."""
    results = []
    all_success = True

    for item in items:
        if not isinstance(item, dict):
            results.append({"error": f"Invalid item: {item!r}"})
            all_success = False
            continue

        # Handle various batch item types
        if "run" in item:
            cmd = str(item["run"]).strip()
            print(f"===== RUN: {cmd} =====")
            print(f"COMMAND: {cmd}")
            code, output = run_shell(cmd)
            print(f"EXIT_CODE: {code}")
            print("===== OUTPUT =====")
            print(output)
            results.append({"type": "run", "command": cmd, "exit_code": code, "output": output})
            if code != 0:
                all_success = False

        elif "file_range" in item:
            spec = item["file_range"]
            if isinstance(spec, str):
                path = safe_path(spec)
                start = item.get("start")
                end = item.get("end")
            else:
                path = safe_path(str(spec.get("file", "")))
                start = spec.get("start")
                end = spec.get("end")

            print(f"===== FILE RANGE: {path} {start or 1}-{end or 'EOF'} =====")
            if not path.exists():
                print(f"SKIPPED: missing {path}")
                results.append(
                    {
                        "type": "file_range",
                        "path": str(path),
                        "success": False,
                        "error": f"File not found: {path}",
                    }
                )
                all_success = False
            else:
                content = read_file_range(path, start, end)
                print(content)
                results.append(
                    {"type": "file_range", "path": str(path), "success": True, "content": content}
                )

        elif "shell" in item:
            commands = item["shell"]
            if isinstance(commands, str):
                commands = [commands]
            for cmd in commands:
                print(f"===== SHELL: {cmd} =====")
                print(f"COMMAND: {cmd}")
                code, output = run_shell(cmd)
                print(f"EXIT_CODE: {code}")
                print("===== OUTPUT =====")
                print(output)
                results.append(
                    {"type": "shell", "command": cmd, "exit_code": code, "output": output}
                )
                if code != 0:
                    all_success = False

        elif "read" in item:
            read_spec = item["read"]
            if isinstance(read_spec, str):
                read_item = {"path": read_spec}
                if "start" in item:
                    read_item["start"] = item["start"]
                if "end" in item:
                    read_item["end"] = item["end"]
            else:
                read_item = {
                    "path": str(read_spec.get("path", "")),
                    "start": read_spec.get("start"),
                    "end": read_spec.get("end"),
                }
            read_result = _tag(handle_read([read_item]), "read")[0]
            if not read_result.get("success"):
                all_success = False
            results.append(read_result)

        elif "replace" in item:
            replace_spec = item["replace"]
            replace_result = _tag(
                handle_replace(
                    [
                        {
                            "path": str(replace_spec.get("path", "")),
                            "search": replace_spec.get("search", ""),
                            "replace": replace_spec.get("replace", ""),
                        }
                    ]
                ),
                "replace",
            )[0]
            if not replace_result.get("success"):
                all_success = False
            results.append(replace_result)

        elif "write" in item:
            write_spec = item["write"]
            write_result = _tag(
                handle_write(
                    [
                        {
                            "path": str(write_spec.get("path", "")),
                            "content": str(write_spec.get("content", "")),
                        }
                    ]
                ),
                "write",
            )[0]
            results.append(write_result)

        else:
            results.append({"error": f"Unknown item type: {item!r}"})
            all_success = False

    return all_success, results, None if all_success else "Some batch items failed"
