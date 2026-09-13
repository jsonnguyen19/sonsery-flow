"""Old-format batch processor.

Xu ly payload cu dang `{"type": "batch", "items": [...]}`.
Ho tro cac item type: run / file_range / shell / read / replace / write.

`_tag` them key "type" vao result de giu nguyen output shape cu.
"""

from typing import Any, Dict, List, Optional, Tuple

from .handlers import handle_read, handle_replace, handle_write
from .shell_runner import run_shell
from .utils.fs import read_file_range, safe_path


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


__all__ = ["process_batch"]
