"""Test read-only RPC tools: git, stat, list/tree, search/grep."""

import pytest

import watchctx


@pytest.fixture(autouse=True)
def _force_global_access_off(tmp_path, monkeypatch):
    """Co lap moi state file cua runctx.root ve tmp_path.

    Ly do: neu chi patch GLOBAL_ACCESS_FILE ma khong patch PWD_FILE /
    ACTIVE_ROOT_FILE, developer co the co ~/.config/sonsery/.state/watchctx.pwd
    (hoac .active-root) tro sai cho -> get_project_root() tra ve root sai ->
    7 test trong module nay fail oan (not found: runctx).

    PWD_FILE duoc ghi = PACKAGE_ROOT (repo root that su) de cac test van
    kiem tra duoc path that nhu "runctx", "runctx/utils", "package.json".
    """
    from runctx import root as root_module

    pwd_file = tmp_path / "watchctx.pwd"
    active_file = tmp_path / "watchctx.active-root"
    global_file = tmp_path / "watchctx.global-access"
    pwd_file.write_text(str(root_module.PACKAGE_ROOT), encoding="utf-8")
    monkeypatch.setattr(root_module, "PWD_FILE", pwd_file)
    monkeypatch.setattr(root_module, "ACTIVE_ROOT_FILE", active_file)
    monkeypatch.setattr(root_module, "GLOBAL_ACCESS_FILE", global_file)


# ============ Helper ============


def _rpc(tool, params=None, req_id=1):
    req = {"id": req_id, "tool": tool}
    if params is not None:
        req["params"] = params
    return watchctx.handle_rpc_request(req)


def _first_data(body):
    assert body.get("success") is True, body
    data = body.get("data")
    assert isinstance(data, list) and data, body
    return data[0]


# ============ GIT ============


@pytest.mark.parametrize("action", ["status", "diff", "log", "branch"])
def test_git_actions(action):
    status, body = _rpc("git", {"action": action})
    assert status == 200
    item = _first_data(body)
    assert item["action"] == action
    assert item["success"] is True
    assert "output" in item


def test_git_unknown_action():
    status, body = _rpc("git", {"action": "nope"})
    assert status == 200
    assert body["success"] is False
    assert "unknown git action" in body["data"][0]["error"]


def test_git_log_limit_clamped():
    status, body = _rpc("git", {"action": "log", "limit": 9999})
    assert status == 200
    assert body["success"] is True


def test_git_show_head():
    status, body = _rpc("git", {"action": "show", "ref": "HEAD"})
    assert status == 200
    item = _first_data(body)
    assert item["action"] == "show"
    assert item["success"] is True
    assert "commit " in item["output"]


@pytest.mark.parametrize(
    "bad_ref",
    ["", "-bad", "../etc", "foo..bar", "a;rm -rf /", "a b"],
)
def test_git_show_rejects_bad_ref(bad_ref):
    status, body = _rpc("git", {"action": "show", "ref": bad_ref})
    assert status == 200
    assert body["success"] is False
    assert "invalid or missing 'ref'" in body["data"][0]["error"]


# ============ STAT ============


def test_stat_file():
    status, body = _rpc("stat", {"path": "package.json"})
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert item["type"] == "file"
    assert item["size"] > 0


def test_stat_dir():
    status, body = _rpc("stat", {"path": "runctx"})
    assert status == 200
    item = _first_data(body)
    assert item["type"] == "dir"


def test_stat_missing():
    status, body = _rpc("stat", {"path": "nope_missing_xyz"})
    assert status == 200
    assert body["success"] is False
    assert "not found" in body["data"][0]["error"]


# ============ LIST / TREE ============


def test_list_shallow():
    status, body = _rpc("list", {"path": "runctx/utils"})
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert any(e.endswith("fs.py") for e in item["entries"])


def test_tree_recursive():
    status, body = _rpc("tree", {"path": "runctx/utils"})
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert len(item["entries"]) > 0
    assert "truncated" in item


def test_list_not_a_dir():
    status, body = _rpc("list", {"path": "package.json"})
    assert status == 200
    assert body["success"] is False
    assert "not a directory" in body["data"][0]["error"]


def test_list_excludes_vendor_dirs():
    status, body = _rpc("list", {"path": "."})
    assert status == 200
    item = _first_data(body)
    assert "node_modules/" not in item["entries"]
    assert ".venv/" not in item["entries"]


# ============ SEARCH / GREP ============


def test_search_by_name():
    status, body = _rpc("search", {"query": "bridge", "mode": "name", "path": "runctx"})
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert any("bridge.py" in m for m in item["matches"])


def test_search_by_content():
    status, body = _rpc(
        "search", {"query": "handle_rpc_request", "mode": "content", "path": "runctx"}
    )
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert any("bridge.py" in m for m in item["matches"])


def test_grep_alias_maps_to_content():
    status, body = _rpc("grep", {"query": "handle_rpc_request", "path": "runctx"})
    assert status == 200
    item = _first_data(body)
    assert item["mode"] == "content"
    assert any("bridge.py" in m for m in item["matches"])


def test_search_missing_query():
    status, body = _rpc("search", {"mode": "content"})
    assert status == 200
    assert body["success"] is False
    assert "query" in body["data"][0]["error"]


def test_search_empty_query():
    status, body = _rpc("search", {"query": "", "mode": "content"})
    assert status == 200
    assert body["success"] is False


def test_search_unknown_mode():
    status, body = _rpc("search", {"query": "x", "mode": "weird"})
    assert status == 200
    assert body["success"] is False
    assert "unknown search mode" in body["data"][0]["error"]


def test_search_no_match_ok():
    status, body = _rpc(
        "search", {"query": "zzz_no_such_string_xyz", "mode": "content", "path": "runctx"}
    )
    assert status == 200
    item = _first_data(body)
    assert item["success"] is True
    assert item["matches"] == []


# ============ PATH BOUNDARY (qua RPC, khong qua tool) ============


@pytest.mark.parametrize(
    "tool,params",
    [
        ("stat", {"path": "/etc/passwd"}),
        ("list", {"path": "../"}),
        ("tree", {"path": "/tmp"}),
        ("search", {"query": "x", "path": "../.."}),
        ("git", {"path": "/etc"}),
    ],
)
def test_path_traversal_rejected_at_rpc(tool, params):
    status, _body = _rpc(tool, params)
    assert status == 400


# ============ ID / SHAPE ============


def test_all_rpc_tools_return_id():
    for tool, params in [
        ("git", {"action": "status"}),
        ("stat", {"path": "package.json"}),
        ("list", {"path": "runctx"}),
        ("tree", {"path": "runctx/utils"}),
        ("search", {"query": "rpc", "mode": "name", "path": "runctx"}),
        ("grep", {"query": "rpc", "path": "runctx"}),
        ("read", {"path": "package.json"}),
    ]:
        status, body = _rpc(tool, params, req_id=777)
        assert status == 200, (tool, body)
        assert body["id"] == 777, (tool, body)
        assert "success" in body
        assert "data" in body
