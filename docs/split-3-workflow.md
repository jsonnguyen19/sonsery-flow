# 3. Workflow — split & sync Community repo

> **Cụm tài liệu:** `split-*`. File này mô tả quy trình build repo Community
> từ Pro, và cách sync fix mới.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 9. Sync code Pro → Community repo

Vấn đề: fix nhiều commit ở Pro repo, không nhớ file nào thuộc Community,
copy tay mệt.

### Cách sync — dùng script tự động (2 script)

Không cần grep + copy tay. Có 2 script trong `scripts/`:

| Script (pnpm wrapper) | Khi nào dùng |
|---|---|
| `pnpm split:community [DEST]` | **Lần đầu** tạo Community repo, hoặc rebuild toàn bộ từ đầu |
| `pnpm sync:community [COMMUNITY_REPO]` | **Mỗi lần** có fix mới ở Pro repo cần đẩy sang Community repo đã tồn tại |

Chạy trực tiếp bằng `bash scripts/split-community.sh` cũng được — `pnpm
split:community` chỉ là wrapper tiện dụng.

Cả 2 script đều hiểu danh sách file Community/Pro ở `split-1-file-classification.md`
và tự động strip reference Pro ra khỏi các file dùng chung (`popup.html`,
`manifest.json`, `background.js`, `popup/features.js`, `popup/settings.js`,
`popup.js`). Kết quả là Community repo luôn là "Pro repo trừ đi các
file/tham chiếu Pro".

### Split vs Sync khác gì?

| | `split:community` | `sync:community` |
|---|---|---|
| Xử lý `.git` | Giữ nếu target có | Giữ |
| Kết quả file | Copy mới + strip Pro | Copy mới + strip Pro (giống hệt) |
| Tạo tag | Không | Có (`sync-to-community-YYYYMMDD`) |
| Yêu cầu `.git` sẵn | Không | **Có** (fail nếu chưa `git init`) |
| Cảnh báo file Community-only | Không | Có (`COMMUNITY_ONLY_EXCLUDES`) |

Thực tế 2 script làm việc gần như y hệt. `sync` = wrapper gọi `split` + tag +
guard `.git`. Có thể dùng `split:community` cho cả 2 việc — nhưng nên dùng
`sync:community` cho lần cập nhật để có tag tracking.

### Bước 1 — Tạo Community repo (chỉ làm 1 lần)

```bash
# Ở Pro repo
pnpm split:community ../sonsery-flow-community

cd ../sonsery-flow-community
git init
git add -A
git commit -m "community: initial split"
git remote add origin <url-community-repo>
git push -u origin main
```

> `split-community.sh` KHÔNG copy `.git` cũ (history chứa code Pro). Community
> repo khởi đầu với history sạch.

### Bước 2 — Sync fix mới (mỗi khi cần)

```bash
# Ở Pro repo — sau khi đã commit fix
pnpm sync:community ../sonsery-flow-community

cd ../sonsery-flow-community
git add -A
git commit -m "sync: core fixes from Pro ($(date +%Y-%m-%d))"
git push origin main
```

`sync-community.sh` sẽ:

1. Rebuild Community tree từ Pro tree hiện tại (bằng `split-community.sh`)
   vào staging temp.
2. `rsync -a --delete` staging vào Community repo — **giữ nguyên `.git`**
   và `.community-synced-at`.
3. Tự đặt tag `sync-to-community-YYYYMMDD` ở Pro repo để lần sau diff biết mốc.

Nhờ vậy, chỉ cần chạy 1 lệnh, mọi fix Community (backend Python, adapter
chatgpt/claude/gemini/deepseek/fallback, popup Community, utils, transports,
services Community) đều được đẩy sang Community repo — kể cả các fix đụng
vào file dùng chung như `popup/tabs.js` hay `background.js` (script strip lại
phần Pro mỗi lần build).

### Cleanup sau split (optional)

`split-community.sh` strip nhiều block HTML/JS bằng regex nên có thể để lại
1-2 dòng trống ở chỗ vừa strip. Không ảnh hưởng runtime — nếu muốn đẹp:

```bash
cd ../sonsery-flow-community
npx prettier --write "runctx-extension/**/*.{js,css,html}"
```

### Smoke test trước khi push Community repo public

Static grep + `node --check` **không** bắt được:
- Global scope conflict (2 file cùng `const X` → Chrome SyntaxError khi
  inject cùng scope).
- DOM malformed sau strip (depth counter nếu HTML xấu có thể để lại
  `</div>` thừa).
- Chrome cache manifest cũ (`content-marker.js` có thực sự chạy đầu không).

Chạy 5 bước tối thiểu:

1. Load unpacked Community repo vào Chrome.
2. Mở popup → DevTools Console: **KHÔNG** có ReferenceError.
3. Mở `chatgpt.com` → Console: `window.__RUNCTX_IS_CONTENT_SCRIPT__ === true`;
   `window.__RUNCTX__.AdapterRegistry._getVisibleAdapters()` trả **13 adapter**
   (content script bypass plan gate).
4. Settings tab Community: **KHÔNG** có section 'License', 'Diff Preview' và
   'Mobile Remote'.
5. Automation toggle ON → gửi payload → pipeline chạy.

Sau khi pass cả 5 → push Community repo.

### Kiểm tra sync có đúng không

```bash
# Ở Community repo — chỉ nên thấy file Community bị đổi
cd ../sonsery-flow-community
git status --short

# Sanity check: Community repo không còn reference tới Pro
grep -rn 'license-check\|services/license.js\|mention/\|diff-preview\|mobile-bridge' runctx-extension/ 2>/dev/null
grep -n 'license\|mention\|mobile' runctx-extension/manifest.json
```

Cả 2 lệnh `grep` phải KHÔNG ra kết quả nào.

### Đặt sync tag sau mỗi lần sync (tự động)

`sync-community.sh` tự tạo tag `sync-to-community-YYYYMMDD` ở Pro repo sau mỗi
lần chạy. Nếu muốn xem file nào đã đổi kể từ lần sync gần nhất:

```bash
# Ở Pro repo
git diff sync-to-community-20260926..HEAD --name-only
```

### Trường hợp fix ảnh hưởng cả file Pro lẫn Community trong cùng 1 file

Ví dụ: sửa `popup/tabs.js` (Community) nhưng file đó cũng có chỉnh liên quan
logic Pro. **Không cần lo** — `sync-community.sh` rebuild lại `tabs.js` từ Pro
rồi `rsync` đè vào Community repo, giữ nguyên phần logic Pro trong Pro repo.
Miễn là trong `tabs.js` không có **code Pro** (chỉ có reference như
`window.__RUNCTX_PLAN__`), file vẫn 100% Community.

Chỉ cần lo nếu bạn thêm hẳn code Pro (hard dependency vào Pro module) vào
một file được đánh dấu Community ở `split-1-file-classification.md` — lúc đó
phải tách code Pro ra file riêng.

---

## Đọc tiếp

→ `split-4-rules.md` — 10 quy tắc kiến trúc đảm bảo tách sạch.
