# 6. Workflow — cập nhật code chung & verify Community

> **Cụm tài liệu:** `split-*`. File này mô tả workflow hằng ngày khi có cập nhật
> code chung giữa Pro (`sonsery-flow`) và Community (`sonsery-flow-community`).
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## Khi nào dùng

Khi sửa code **thuộc Community** ở Pro repo (backend Python, adapter
chatgpt/claude/gemini/deepseek/fallback, popup Community, services, transports,
utils, tests...) và cần đẩy sang Community repo.

---

## Workflow

### 1. Fix ở Pro repo (chưa commit)

Sửa code + test ở Pro repo. Đây là nguồn sự thật duy nhất.
**Chưa commit** — để nguyên working tree cho bước sync.

### 2. Chạy split/sync sang Community

```bash
pnpm sync:community ../sonsery-flow-community
```

Script sẽ rebuild Community tree từ Pro working tree (strip code Pro), rsync
đè sang Community repo. Nhờ vậy Community nhận đúng bản Pro đang sửa dở.

### 3. Qua Community repo — check changes

```bash
cd ../sonsery-flow-community
git status --short
git diff
```

Đọc kỹ từng file thay đổi, đảm bảo:

- File thay đổi **đúng như mong đợi** (chỉ file Community liên quan fix).
- Không có file/dòng nào của Pro lọt vào (analytics, tools, mention,
  adapters pro, license, mobile, diff-preview, terminal, skills...).
- Nội dung sau strip đọc hợp lý, không vỡ cú pháp.

### 4. Chạy check ở Community repo

```bash
pnpm check
```

Pass hết (ruff, pytest, basedpyright, eslint, prettier, vitest) mới coi là xong.

### 5. Community OK → commit cả 2 repo

Chỉ khi Community pass hết mới commit:

```bash
# Ở Community repo
cd ../sonsery-flow-community
git add -A
git commit -m "..."

# Ở Pro repo
cd ../sonsery-flow
git add -A
git commit -m "..."
```

Commit Pro **sau cùng** — để nếu Community fail thì sửa ở Pro rồi sync lại,
không bị commit dở.

### 6. Báo cáo

Báo cáo lại: file nào đã đổi ở cả 2 repo, check pass chưa, có gì bất thường không.

---

## Lưu ý

- **Không sửa trực tiếp Community repo.** `sync-community.sh` dùng
  `rsync --delete` → mọi fix tay sẽ bị ghi đè lần sync sau. Fix ở Pro rồi sync lại.
- **Commit Pro sau cùng.** Chỉ commit Pro khi Community đã verify xong.
- **Community = Pro trừ Pro files.** File chung phải giống hệt Pro (trừ block Pro
  đã strip có chủ đích: `bridge.py`, `constants.py`, `manifest.json`, `popup.html`,
  `background.js`, `payload-detector.js`, `payload-watcher.js`, `rpc-client.js`,
  `actions*.js`, `content.js`, `adapters/gemini.js`, `adapters/deepseek.js`).
- **Warning unused-var sau strip** là dấu vết cần dọn — fix ở Pro repo, không
  sửa Community.
