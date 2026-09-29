# scripts/split/ — Community build pipeline modules

Thư mục này chứa các module con của `scripts/split-community.sh`. Mỗi file là
một **cụm feature độc lập**, có thể đọc riêng để hiểu nó strip/copy cái gì mà
không cần đọc toàn bộ pipeline.

## Env contract (do `lib.sh` thiết lập)

| Biến | Ý nghĩa |
|---|---|
| `SRC` | Đường dẫn tuyệt đối tới Pro repo root |
| `DEST` | Staging dir (tmp) — nơi build ghi vào |
| `FINAL_DEST` | Đường dẫn Community repo đích cuối cùng |
| `EXT` | `$DEST/runctx-extension` (tiện dụng) |
| `STAGE` | Alias của `$DEST` |

Mọi module chạy dưới `set -euo pipefail` kế thừa từ orchestrator, và **không
được** khai báo lại các biến trên.

## Thứ tự module

| # | Module | Cụm feature |
|---|---|---|
| 00 | `00-skeleton.sh` | Tạo staging dir sạch |
| 01 | `01-copy-backend.sh` | Copy backend Python + patch test suite (`test_rpc`, `test_root`) + patch `sync-prompts.py` |
| 02 | `02-strip-backend-pro.sh` | Strip `analytics.py`, package `runctx/tools/` (Pro RPC handlers), section ANALYTICS trong constants, và wiring dispatcher/bridge/rpc/root/watcher |
| 03 | `03-copy-extension.sh` | Copy repo meta + extension tree, xoá file Pro, regen `prompts.js`, strip mobile remote khỏi `scripts/setup.py` / `about.py` / `README.md` / `vitest.config.js` |
| 04 | `04-strip-popup-html.sh` | Strip Pro blocks khỏi `popup.html` (tab, Stats analytics, License, Mobile, Diff Preview) |
| 05 | `05-strip-actions.sh` | Strip Pro wiring khỏi `actions-inject.js`, `popup.js`, `settings.js` |
| 06 | `06-strip-manifest-and-adapters.sh` | Strip Pro hosts/adapters/mention khỏi `manifest.json` + `helpers.js` |
| 07 | `07-strip-background.sh` | Strip Pro subsystem khỏi `background.js` (analytics, subruns, chat-fetch DeepSeek, switch-tab, mobile) + strip chat-scrape + IndexedDB reader khỏi `content.js` + `payload-watcher.js` |
| 08 | `08-strip-content-and-plan.sh` | Strip `@MENTION` khỏi `content.js`, dev/reviewer branch, license importScripts, plan comments, neutral hóa comment "Pro repo / split tooling" trong shared files |
| 09 | `09-strip-tab-role.sh` | Strip Tab Role (switch multi-agent) khỏi popup + background + content + services |
| 10 | `10-rebrand-readme.sh` | Rebrand README cho Community |
| 11 | `11-format.sh` | Chạy prettier --write trên ext tree Community |
| 12 | `12-verify.sh` | Verify không còn Pro reference nào (identifier, RPC tool, ANALYTICS const, mobile trong ext + setup scripts, tab count) |
| 13 | `13-prune-cache.sh` | Prune `__pycache__` / `.pyc` |
| 14 | `14-swap-and-report.sh` | Swap staging vào đích + marker + report |

## Debug một module

Có thể source `lib.sh` + một module trực tiếp để chạy riêng:

```bash
SRC="$(pwd)" bash -c 'source scripts/split/lib.sh; DEST=$STAGE EXT=$DEST/runctx-extension source scripts/split/00-skeleton.sh'
```

## Khi thêm Pro feature mới

1. Xác định feature đó thuộc cụm nào (backend / popup / background / role ...).
2. Thêm block strip vào đúng module (`02`, `04`...`09`) — **không** tạo module mới trừ khi feature là một cụm độc lập.
3. Thêm identifier vào `pro_identifiers` trong `12-verify.sh` để build fail nếu strip miss.
4. Cập nhật `docs/split-1-file-classification.md` nếu có file mới.
