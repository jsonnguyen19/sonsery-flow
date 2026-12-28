"""End-to-end maxLines: real runctx_core subprocess, nothing stubbed."""

import json
import os
import subprocess
import sys
from pathlib import Path

from runctx.schema import SCHEMA_ENV

CORE = Path(__file__).resolve().parents[2] / "runctx_core.py"
LIMIT = 1800


def _run(cwd: Path, payload: dict) -> dict:
    in_file = cwd / "in.json"
    out_file = cwd / "out.json"
    in_file.write_text(json.dumps(payload), encoding="utf-8")
    # conftest switches to the internal schema; use the real external one here.
    env = {key: value for key, value in os.environ.items() if key != SCHEMA_ENV}
    subprocess.run(
        [sys.executable, str(CORE), str(in_file), str(out_file)],
        cwd=cwd,
        env=env,
        check=True,
        capture_output=True,
        timeout=60,
    )
    return json.loads(out_file.read_text(encoding="utf-8"))


def _read_all(cwd: Path, names: list) -> dict:
    """Follow next_start until every file is complete, like the AI does."""
    got = {name: [] for name in names}
    pending = [{"path": name} for name in names]
    for request_id in range(1, 30):
        result = _run(
            cwd,
            {"id": request_id, "action": "fetch_data", "maxLines": LIMIT, "items": pending},
        )
        assert result["success"], result
        following = []
        shown = 0
        for spec, item in zip(pending, result["data"]):
            lines = item["content"].splitlines()
            shown += len(lines)
            # Ranged reads (follow-up pages) prefix each line with its number.
            if "start" in spec:
                for number, line in enumerate(lines, spec["start"]):
                    assert line.startswith(f"{number}: "), line[:80]
                lines = [line.split(": ", 1)[1] for line in lines]
            got[spec["path"]] += lines
            if "truncated" in item:
                following.append({"path": spec["path"], "start": item["truncated"]["next_start"]})
        assert shown <= LIMIT
        if not following:
            return got
        pending = following
    raise AssertionError("paging never finished")


def _write(path: Path, lines: list) -> None:
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def test_paging_returns_every_line_once(tmp_path: Path):
    lines = [f'row {i} có dấu "quote" \\ slash' for i in range(1, 5001)]
    _write(tmp_path / "big.txt", lines)
    assert _read_all(tmp_path, ["big.txt"])["big.txt"] == lines


def test_paging_with_long_lines_and_several_files(tmp_path: Path):
    files = {
        "small.txt": ["only line"],
        "wide.txt": [f"{i} " + "w" * 700 for i in range(1, 1201)],
        "tall.txt": [f"t{i}" for i in range(1, 4001)],
    }
    for name, lines in files.items():
        _write(tmp_path / name, lines)
    assert _read_all(tmp_path, list(files)) == files


def test_shell_output_is_cut_and_reported(tmp_path: Path):
    command = f'"{sys.executable}" -c "for i in range(1, 3001): print(i)"'
    result = _run(
        tmp_path,
        {"id": 1, "action": "run_step", "maxLines": LIMIT, "tasks": [command]},
    )
    item = result["data"][0]
    assert item["output"].splitlines() == [str(i) for i in range(1, LIMIT + 1)]
    assert item["truncated"] == {
        "shown_lines": LIMIT,
        "total_lines": 3000,
        "remaining_lines": 1200,
    }
    assert result["max_lines"]["limit_lines"] == LIMIT


def test_single_giant_line_is_bounded_and_flagged(tmp_path: Path):
    _write(tmp_path / "min.js", ["x" * 400_000])
    result = _run(
        tmp_path,
        {"id": 1, "action": "fetch_data", "maxLines": LIMIT, "items": [{"path": "min.js"}]},
    )
    item = result["data"][0]
    assert len(item["content"]) == LIMIT * 160
    assert item["truncated"]["shown_lines"] == 0
    assert "next_start" not in item["truncated"]
