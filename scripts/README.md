# Scripts

Hai script setup cho 2 doi tuong khac nhau:

## `setup.py` — End-user setup

Cai dat de **chay tool**:
- Tao `venv/`
- Cai runtime deps tu `requirements.txt` (pyyaml, requests)
- Tao wrapper `run` / `sync` o project root
- **Tu dong cau hinh lenh `watchctx` / `watchctx-sync`** cho shell dang dung:
  - Linux/macOS/WSL (bash/zsh/git-bash): ghi alias vao `~/.bashrc`, `~/.zshrc`,
    `~/.bash_profile`
  - Windows: tao shim `.bat` trong `~\.config\sonsery\bin\` va them thu muc
    do vao User PATH (qua registry) -> ca cmd lan PowerShell deu goi duoc
  - Tu dong comment alias thu cong cu (neu co) de tranh trung lap
- In huong dan Chrome extension

```bash
python3 scripts/setup.py
```

Sau do:
```bash
./run          # Chay watchctx (clipboard watcher + HTTP bridge)
./sync         # Dong bo prompts vao extension
```

## `setup-dev.sh` — Dev setup

Cai dat de **dev/test/lint**:
- Tao `.venv-test/`
- Cai day du dev deps tu `requirements-dev.txt` (pytest, ruff, basedpyright, pyyaml, requests)

```bash
pnpm setup            # hoac
bash scripts/setup-dev.sh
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
