# Scripts

## `about.py` — Thong tin tool

In ra thong tin co ban cua tool: ten, version, mo ta, project root, va
**duong dan tuyet doi cua extension** (copy vao `chrome://extensions/` ->
Load unpacked), danh sach port HTTP bridge, va cac lenh co san.

```bash
python3 scripts/about.py
pnpm about
./run --about     # hoac ./run -a
```

## Setup scripts

Hai script setup cho 2 doi tuong khac nhau:

## `setup.py` — End-user setup

Cai dat de **chay tool**:
- Tao `venv/`
- Cai runtime deps tu `requirements.txt` (pyyaml, requests)
- Tao wrapper `run` / `sync` / `run-mobile` o project root
- In **huong dan tu cau hinh alias** `watchctx` / `watchctx-sync` / `watchmobile`
  (setup KHONG tu ghi vao rc file hay tao shim/pointer — user tu chon cach
  cau hinh phu hop)
- In huong dan Chrome extension

```bash
python3 scripts/setup.py
```

Sau do:
```bash
./run          # Chay watchctx (clipboard watcher + HTTP bridge)
./sync         # Dong bo prompts vao extension
./run-mobile   # Mobile remote server
```

Xem huong dan alias chi tiet trong `README.md` (section "Alias (tuỳ chọn)")
va cac file mau trong `examples/`.

## `setup-dev.sh` — Dev setup

Cai dat de **dev/test/lint**:
- Tao `.venv-test/`
- Cai day du dev deps tu `requirements-dev.txt` (pytest, ruff, basedpyright, pyyaml, requests)

```bash
pnpm setup:dev        # hoac
bash scripts/setup-dev.sh
```

**Mirror:** mac dinh dung Aliyun (nhanh hon PyPI goc o VN). Override bang env:
```bash
# Dung PyPI goc
PIP_INDEX_URL=https://pypi.org/simple/ bash scripts/setup-dev.sh

# Tat mirror (tuong duong PyPI goc)
PIP_INDEX_URL="" bash scripts/setup-dev.sh
```

Sau do dung cac lenh trong `package.json`:
```bash
pnpm lint / pnpm format / pnpm typecheck / pnpm test / pnpm check
```

## Khac biet

| | `setup.py` | `setup-dev.sh` |
|---|---|---|
| Doi tuong | End-user | Dev |
| Venv | `venv/` | `.venv-test/` |
| Deps | `requirements.txt` | `requirements-dev.txt` |
| Wrapper `run`/`sync` | Co | Khong |
