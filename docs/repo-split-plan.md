# Repo Split Plan — Tách Free (open source) và Pro (license key)

> Nguồn sự thật duy nhất cho kế hoạch tách repo Free/Pro.
> Ngày tạo: 2026-09-26 · Phiên bản: v1.0 · Trạng thái: CHỐT
>
> **Đọc trước:** [`free-edition.md`](free-edition.md) (ranh giới Free/Pro),
> [`pricing-strategy.md`](pricing-strategy.md) §8 (license key), §9 (roadmap),
> [`business-decisions.md`](business-decisions.md) §2 (license decisions).
> Doc này **không định nghĩa lại** ranh giới — chỉ định nghĩa **cách tách code**
> để thực thi ranh giới đó.

---

## 0. TL;DR

| | Quyết định |
|---|---|
| **Mô hình** | 2 repo: `sonsery-flow-core` (PUBLIC, MIT) + `sonsery-flow-pro` (PRIVATE, proprietary) |
| **Quan hệ** | Pro **overlay** lên Core qua git submodule + build script |
| **KHÔNG làm** | KHÔNG fork toàn bộ, KHÔNG duplicate code, KHÔNG 2 repo độc lập hoàn toàn |
| **Lý do** | 1 nguồn sự thật cho core → bug fix 1 chỗ → không drift |
| **License gate** | Chỉ có ở Pro repo (`services/license.js`) — Free repo không chứa 1 dòng license nào |
| **Build** | `build.js` merge core + pro → `dist/` để load extension |
| **Ước lượng** | 7–10 ngày công |

---

## 1. Bối cảnh — tại sao cần tách

### 1.1 Hiện trạng

Repo hiện tại **monolithic**: 1 repo chứa cả Free + Pro code, không có ranh giới cứng.

- Extension `runctx-extension/` chứa chung tab Free (Flow/Stats/Settings/History)
  và tab Pro (Project/Terminal/Chat/Skills) trong cùng `popup.html`.
- 12 adapters nằm chung `adapters/`, không phân biệt Free/Pro.
- Chưa có 1 dòng code license nào — `features-todo.md` #9 ghi rõ là blocker doanh thu.
- Cơ chế feature flag đã có sẵn: `popup/features.js` với `window.__RUNCTX_FLAGS__`
  (hiện dùng để tắt tab Chat). **Tận dụng được ngay** làm nền cho gate Free/Pro.

### 1.2 Vấn đề nếu giữ monolithic

- **Không thể open source "Free" sạch** — code Pro lẫn trong cùng repo.
- **Không thể bán Pro có license** — không có chỗ để gate.
- **Audit MIT không được** — user hỏi "Free có gì" thì phải tự lọc bằng mắt.
- **Fork Free bị nhiễu** — user fork sẽ thấy luôn code Pro (dù không dùng được).

### 1.3 Nguyên tắc thiết kế

1. **Free là canonical source** cho core (backend + automation flow + 2 adapter).
2. **Pro là overlay mỏng** — chỉ chứa code khác biệt, không fork core.
3. **Ranh giới vật lý** — file nào của bên nào nằm đúng repo bên đó, không lẫn.
4. **Build-time merge** — Pro build ra `dist/` bằng script, không commit code merge.
5. **Gate runtime** — license check ở Pro, Free không có license layer.

---

## 2. Mô hình 2 repo — kiến trúc

### 2.1 Sơ đồ tổng thể

```
sonsery-flow-core/                    (PUBLIC · MIT)
├── LICENSE                           (MIT)
├── README.md                         (dành cho Free user)
├── package.json
├── pyproject.toml
├── requirements.txt
├── requirements-dev.txt
├── .gitignore · .gitattributes · .prettierrc · eslint.config.mjs
├── runctx/                           (Python backend — toàn bộ)
├── runctx_core.py
├── watchctx.py
├── runctx-extension/                 (CHỈ Free)
│   ├── manifest.json                 (chỉ 2 host: chatgpt, claude)
│   ├── background.js
│   ├── content.js
│   ├── popup.html                    (CHỈ tab Flow/Stats/Settings/History)
│   ├── popup/                        (base, flow, stats, settings, history)
│   ├── adapters/                     (chatgpt, claude, fallback, index)
│   ├── services/                     (payload-detector, watchers, rpc-client)
│   ├── transports/
│   ├── utils/
│   └── icons/ · assets/
├── prompts/agentctx.txt
├── scripts/                          (setup.py, setup-dev.sh, about.py)
├── tests/                            (python + js cho core)
└── docs/                             (docs public: faq, free-edition, ...)

sonsery-flow-pro/                     (PRIVATE · proprietary)
├── LICENSE                           (proprietary)
├── README.md                         (dành cho dev nội bộ)
├── core/                             (git submodule → sonsery-flow-core)
├── pro-extension/                    (overlay)
│   ├── manifest.patch.json           (thêm 10 host + 10 adapter)
│   ├── adapters/                     (10 adapter Pro)
│   ├── popup/                        (project.js, terminal.js, chat.js, skills*.js)
│   ├── popup.html.fragment           (markup tab Pro)
│   ├── services/                     (license.js, diff-preview-modal.js)
│   ├── prompts/                      (dev.txt, reviewer.txt, *-skill.txt)
│   └── styles/                       (project.css, terminal.css, skills.css, chat.css)
├── build/
│   ├── build.js                      (merge core + pro → dist/)
│   └── merge-popup.js                (ghép popup.html Free + fragment Pro)
├── dist/                             (output — gitignored)
│   ├── extension/                    (load vào chrome://extensions)
│   └── ...
└── scripts/
    ├── dev.sh                        (build + watch)
    └── release.sh                    (build + zip cho Gumroad)
```

### 2.2 Luồng build Pro

```
core/ (submodule)  ──┐
                     ├──►  build.js  ──►  dist/extension/  ──►  load unpacked
pro-extension/     ──┘
```

1. `build.js` copy `core/runctx-extension/` → `dist/extension/`.
2. Overlay `pro-extension/adapters/*` → `dist/extension/adapters/`.
3. Overlay `pro-extension/popup/*` → `dist/extension/popup/`.
4. Overlay `pro-extension/services/*` → `dist/extension/services/`.
5. Merge `manifest.json` (core) + `manifest.patch.json` (pro) → `dist/extension/manifest.json`.
6. Merge `popup.html` (core) + `popup.html.fragment` (pro) → `dist/extension/popup.html`.
7. Inject `plan.js` (ghi `window.__RUNCTX_PLAN__ = 'pro'`) vào đầu popup.

### 2.3 Luồng build Free

Free repo **không cần build** — dùng trực tiếp `runctx-extension/` làm extension folder.
Đơn giản, đúng tinh thần "cài 3 bước, 3 phút" trong `free-edition.md` §8.

---

## 3. Phân loại file — cái gì đi đâu

### 3.1 Backend Python — TOÀN BỘ đi Core

> Backend **không có logic Pro nào**. Toàn bộ `runctx/` là MIT.

| File / thư mục | Repo | Ghi chú |
|---|---|---|
| `runctx/__init__.py` | Core | |
| `runctx/analytics.py` | Core | Backend thu thập, UI là Pro |
| `runctx/bridge.py` | Core | Bridge RPC server |
| `runctx/constants.py` | Core | |
| `runctx/core_main.py` | Core | |
| `runctx/dispatcher.py` | Core | |
| `runctx/handlers.py` | Core | 4 tool cơ bản |
| `runctx/history.py` | Core | |
| `runctx/payload.py` | Core | |
| `runctx/readonly.py` | Core | 10 RPC tool đọc |
| `runctx/root.py` | Core | |
| `runctx/rpc.py` | Core | |
| `runctx/runner.py` | Core | |
| `runctx/shell_runner.py` | Core | |
| `runctx/state.py` | Core | |
| `runctx/subruns.py` | Core | |
| `runctx/ui.py` | Core | CLI UI, không phải extension |
| `runctx/watcher.py` | Core | |
| `runctx/clipboard/` | Core | |
| `runctx/utils/` | Core | |
| `runctx_core.py` | Core | |
| `watchctx.py` | Core | |
| `scripts/setup.py` | Core | |
| `scripts/setup-dev.sh` | Core | |
| `scripts/about.py` | Core | |
| `scripts/*` | Core | Toàn bộ scripts |
| `tests/python/` | Core | |
| `tests/js/` | Core | Nếu test core |
| `prompts/agentctx.txt` | Core | Prompt nền |

### 3.2 Adapters — tách 2 nhóm

| Adapter | Repo | Lý do |
|---|---|---|
| `chatgpt.js` | Core | Free (2 adapter) |
| `claude.js` | Core | Free (2 adapter) |
| `fallback.js` | Core | Cần cho cả 2 |
| `index.js` | Core | Registry — Free filter còn 3 cái |
| `gemini.js` | **Pro** | Maintain cost cao |
| `deepseek.js` | **Pro** | Maintain cost cao |
| `qwen.js` | **Pro** | |
| `zai.js` | **Pro** | |
| `kimi.js` | **Pro** | |
| `huggingface.js` | **Pro** | |
| `ptero.js` | **Pro** | |
| `duck.js` | **Pro** | |
| `arena.js` | **Pro** | |
| `aistudio.js` | **Pro** | |

> **Lưu ý:** `index.js` (registry) nằm ở Core nhưng cần **đọc được** danh sách
> adapter Pro khi build Pro. Giải pháp: Core `index.js` tự dò `window.__RUNCTX__.AppAdapters`
> — Pro build sẽ inject thêm 10 adapter vào object này trước khi `index.js` chạy.
> Free build không inject → chỉ thấy 3 adapter (chatgpt, claude, fallback).

### 3.3 Extension UI — tách tab

| File | Repo | Tab |
|---|---|---|
| `popup.html` | Core (base) + Pro (fragment) | Tất cả |
| `popup/base.css` | Core | |
| `popup/common.css` | Core | |
| `popup/tabs.css` | Core | |
| `popup/tokens.js` | Core | |
| `popup/theme-init.js` | Core | |
| `popup/tabs.js` | Core | Setup tab bar |
| `popup/features.js` | Core | Feature flags (mở rộng cho plan) |
| `popup/buttons.css` | Core | |
| `popup/actions.js` | Core | |
| `popup/actions-manual.js` | Core | |
| `popup/actions-inject.js` | Core | |
| `popup/helpers.js` | Core | |
| `popup/roles.js` + `roles.css` | Core | Role binding (set được, switch là Pro) |
| `popup/speed.js` | Core | |
| `popup/stats.js` + `stats.css` + `stats-analytics.css` | Core | Tab Stats là Free |
| `popup/history.js` + `history.css` | Core | Tab History là Free |
| `popup/settings.js` | Core | Tab Settings là Free |
| `popup/mobile-token.js` + `.css` | Core | Mobile token |
| `popup/project.js` + `project.css` | **Pro** | Tab Project — 127KB, lớn nhất |
| `popup/terminal.js` + `terminal.css` | **Pro** | Tab Terminal — 33KB |
| `popup/chat.js` + `chat.css` | **Pro** | Tab Chat — hiện đang flag off |
| `popup/skills.js` + `skills.css` | **Pro** | Tab Skills |
| `popup/skill-editor.js` | **Pro** | Custom Skills |
| `popup/skill-store.js` | **Pro** | Skill store |
| `popup/skills-io.js` | **Pro** | Import/export skill |
| `popup/prompts.js` + `prompts.js.bak` | **Pro** | Prompt skills — 25KB |

### 3.4 Services

| File | Repo | Lý do |
|---|---|---|
| `services/payload-detector.js` | Core | Automation core |
| `services/payload-stability.js` | Core | Automation core |
| `services/payload-watcher.js` | Core | Automation core |
| `services/result-watcher.js` | Core | Automation core |
| `services/rpc-client.js` | Core | Bridge RPC |
| `services/diff-preview-modal.js` | **Pro** | 56KB — Pro feature |
| `services/license.js` | **Pro** | MỚI — chưa có, cần viết |
| `services/license-check.js` | **Pro** | MỚI — alarm 7 ngày, offline grace |

### 3.5 Transports + Utils + Mention

| File | Repo | Lý do |
|---|---|---|
| `transports/clipboard.js` | Core | |
| `transports/dom.js` | Core | |
| `transports/http-bridge.js` | Core | |
| `utils/*` | Core | Toàn bộ utils dùng chung |
| `mention/` | **Pro** | @mention file là Pro |
| `mention/__tests__/` | **Pro** | |

### 3.6 Prompts

| File | Repo |
|---|---|
| `prompts/agentctx.txt` | Core |
| `prompts/dev.txt` | **Pro** |
| `prompts/reviewer.txt` | **Pro** |
| `prompts/*-skill.txt` | **Pro** |
| `prompts/payload.txt` · `test.txt` · `refactor.txt` · `debug.txt` · `project-check.txt` | **Pro** |

### 3.7 Manifest — 2 version

**Core manifest** (Free):

```json
{
  "host_permissions": [
    "https://chatgpt.com/*",
    "https://claude.ai/*",
    "http://127.0.0.1:8765/*",
    "... 8766-8785 + 8899 ..."
  ],
  "content_scripts": [{
    "matches": ["https://chatgpt.com/*", "https://claude.ai/*"],
    "js": [
      "utils/*",
      "transports/*",
      "adapters/chatgpt.js",
      "adapters/claude.js",
      "adapters/fallback.js",
      "adapters/index.js",
      "services/payload-detector.js",
      "services/payload-stability.js",
      "services/payload-watcher.js",
      "services/result-watcher.js",
      "services/rpc-client.js",
      "content.js"
    ]
  }]
}
```

**Pro manifest patch** (`manifest.patch.json`):

```json
{
  "host_permissions_add": [
    "https://gemini.google.com/*",
    "https://chat.deepseek.com/*",
    "https://chat.qwen.ai/*",
    "https://chat.z.ai/*",
    "https://www.kimi.ai/*",
    "https://kimi.ai/*",
    "https://www.kimi.com/*",
    "https://kimi.com/*",
    "https://huggingface.co/*",
    "https://ptero.pro/*",
    "https://duck.ai/*",
    "https://arena.ai/*",
    "https://aistudio.google.com/*"
  ],
  "content_scripts_js_add": [
    "adapters/gemini.js",
    "adapters/deepseek.js",
    "adapters/qwen.js",
    "adapters/zai.js",
    "adapters/kimi.js",
    "adapters/huggingface.js",
    "adapters/ptero.js",
    "adapters/duck.js",
    "adapters/arena.js",
    "adapters/aistudio.js",
    "services/license.js",
    "services/license-check.js",
    "services/diff-preview-modal.js",
    "mention/rpc-bridge.js",
    "mention/id-injector.js",
    "mention/core.js"
  ],
  "content_scripts_matches_add": [
    "https://gemini.google.com/*",
    "https://chat.deepseek.com/*",
    "https://chat.qwen.ai/*",
    "https://chat.z.ai/*",
    "https://www.kimi.ai/*",
    "https://kimi.ai/*",
    "https://www.kimi.com/*",
    "https://kimi.com/*",
    "https://huggingface.co/*",
    "https://ptero.pro/*",
    "https://duck.ai/*",
    "https://arena.ai/*",
    "https://aistudio.google.com/*"
  ]
}
```

---

## 4. Cơ chế license gate

### 4.1 Tận dụng feature flag có sẵn

Hiện tại `popup/features.js`:

```js
window.__RUNCTX_FLAGS__ = {
  chatTab: false,
};
```

**Mở rộng thành plan:**

```js
// popup/features.js (Core) — default cho Free
window.__RUNCTX_FLAGS__ = window.__RUNCTX_FLAGS__ || {};
window.__RUNCTX_PLAN__ = window.__RUNCTX_PLAN__ || 'free';
```

Pro build inject file `plan.js` **trước** `features.js`:

```js
// dist/extension/popup/plan.js (do build.js sinh)
window.__RUNCTX_PLAN__ = 'pro';
```

### 4.2 Gate UI — xoá tab Pro khi plan=free

Mở rộng `popup/tabs.js` (đã có `_applyChatFeatureFlag`):

```js
const FREE_TABS = new Set(['flow', 'stats', 'history', 'settings']);

function _applyPlanGate() {
  if (window.__RUNCTX_PLAN__ === 'pro') return;
  // Xoá mọi tab không thuộc Free
  document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
    if (!FREE_TABS.has(btn.dataset.tab)) btn.remove();
  });
  document.querySelectorAll('.tab-content').forEach((el) => {
    const name = el.id.replace(/^tab-/, '');
    if (!FREE_TABS.has(name)) el.remove();
  });
}
```

> **Nguyên tắc:** Free không cần biết Pro có gì. Chỉ cần biết "tab nào là của mình".
> Pro overlay cắm thêm tab, `_applyPlanGate` không xoá vì plan=pro.

### 4.3 Gate adapter — whitelist khi plan=free

Sửa `adapters/index.js`:

```js
const FREE_ADAPTERS = new Set(['chatgpt', 'claude', 'fallback']);

function _visibleAdapters() {
  const all = window.__RUNCTX__.AppAdapters || {};
  if (window.__RUNCTX_PLAN__ === 'pro') return all;
  return Object.fromEntries(
    Object.entries(all).filter(([k]) => FREE_ADAPTERS.has(k))
  );
}
```

> Free build **không bundle** 10 adapter Pro → tự nhiên không match được.
> Pro build bundle đủ 13 → `getCurrentAdapter` chạy bình thường.
> Whitelist này chỉ là lớp bảo hiểm thứ 2 (nếu vì lý do nào đó adapter Pro lọt vào Free build).

### 4.4 License check — CHỈ ở Pro

**Free repo KHÔNG chứa `services/license.js`.** Toàn bộ logic check nằm ở Pro.

Pro flow (theo `pricing-strategy.md` §8):

1. `background.js` (Pro) khi `onStartup` + `onInstalled`: đọc `storage.license`.
2. Nếu chưa có key → `plan = 'free'` → `__RUNCTX_PLAN__ = 'free'` → gate UI ẩn tab Pro.
3. Nếu có key → gọi LemonSqueezy `activate`/`validate`.
4. Alarm `license-check` 7 ngày → re-validate.
5. Offline grace 14 ngày → vẫn Pro, hiện banner warning.
6. Expired (maintenance hết hạn) → **vẫn Pro**, chỉ disable auto-update.
7. Invalid (key sai/revoke) → downgrade Free, ẩn tab Pro.

**KHÔNG gate core automation** — dù license invalid, payload/shell/read/write vẫn chạy.

### 4.5 Bảo vệ core — vì sao không gate

Nguyên tắc từ `free-edition.md` §1:

> **Free không gate luồng cốt lõi.**

Hệ quả kỹ thuật:

- `content.js`, `payload-watcher.js`, `result-watcher.js` — **luôn chạy**, không check plan.
- Backend Python — **luôn chạy**, không check plan.
- Chỉ **UI tab** + **adapter list** + **prompt skills** bị gate.

Nếu user crack license → chỉ mở được UI Pro, **không phá hệ thống**. Chấp nhận rủi ro (self-host).

---

## 5. Chiến thuật tách — Squash gốc sạch (repo mới tinh)

### 5.0 Quyết định chiến thuật

**CHỐT:** Tạo **repo Core mới tinh** (không copy `.git`), copy thủ công từng nhóm file,
review code luôn khi copy. Repo cũ đổi tên thành archive (private, read-only).

**Lý do chọn:**

- Repo Core sẽ **public (MIT)** — nếu giữ git history cũ, ai cũng `git log` →
  `git checkout <commit cũ>` → lấy được **toàn bộ code Pro** trước khi bị xoá.
  **Tự sát.** Repo mới tinh = không bao giờ có file Pro trong history.
- Tránh bug `git filter-repo` (dễ sót path, file rename, file untracked).
- Có dịp **review lại code cũ** — cơ hội dọn nợ kỹ thuật trước khi open source.
- Dự án chưa có contributor ngoài, chưa ai fork → mất history không ảnh hưởng.
- Tags cũ `v1.0.0` / `v1.1.0` là tag nội bộ → tạo lại trên repo mới không sao.

**KHÔNG dùng:**

- ❌ `git filter-repo` / `filter-branch` — phức tạp, rủi ro sót file Pro trong history.
- ❌ Rename repo cũ thành Core — history cũ lộ code Pro.
- ❌ Monorepo 2 folder — không thể vừa public vừa private.

**Trade-off chấp nhận:**

- Mất git history của Free (không blame/bisect được code cũ).
- Không giữ được tags cũ (tạo lại `v1.0.0` trên repo Core).
- Bù lại: repo public sạch tuyệt đối từ commit đầu tiên.

**Giữ history cho nội bộ:** repo cũ đổi tên `sonsery-flow-archive` (private) → dev
nội bộ vào tra cứu khi cần. Repo Core public không cần history cũ.

### 5.1 Quy trình — 6 pha

#### Pha 1 — Backup + archive repo cũ (0.5 ngày)

- [ ] Xác nhận repo `sonsery-flow` hiện tại private hay public.
- [ ] Backup mirror: `git clone --mirror git@github.com:jsonnguyen19/sonsery-flow.git sonsery-flow-archive.git`.
- [ ] Đổi tên repo trên GitHub: `sonsery-flow` → `sonsery-flow-archive`.
- [ ] Set archive repo thành **private** + **read-only** (archive mode trên GitHub).
- [ ] Update local remote cũ trỏ về archive (để tra cứu).

#### Pha 2 — Tạo repo Core mới tinh + copy code (2–3 ngày)

- [ ] Tạo GitHub repo `sonsery-flow-core` (public, MIT).
- [ ] Local: `git init` (KHÔNG copy `.git` từ repo cũ).
- [ ] Copy **từng nhóm file** từ repo cũ sang, **review luôn khi copy**:

  **Nhóm 1 — Backend Python (toàn bộ, §3.1):**
  - [ ] `runctx/` (21 file) — review từng file, đảm bảo không có logic Pro lẫn.
  - [ ] `runctx_core.py`, `watchctx.py`.
  - [ ] `scripts/` (setup.py, setup-dev.sh, about.py).
  - [ ] `tests/python/`, `tests/js/`.
  - [ ] Config: `pyproject.toml`, `requirements.txt`, `requirements-dev.txt`.

  **Nhóm 2 — Extension Free (§3.3, §3.4, §3.5):**
  - [ ] `runctx-extension/manifest.json` — **viết lại** chỉ 2 host + 3 adapter.
  - [ ] `background.js`, `content.js`, `mobile-bridge.js`.
  - [ ] `popup.html` — **xoá markup tab Pro** (project, terminal, chat, skills).
  - [ ] `popup/` — chỉ copy file Free (base, common, tabs, tokens, features,
    helpers, roles, speed, stats*, history*, settings, actions*, mobile-token,
    buttons.css).
  - [ ] `popup/features.js` — mở rộng `window.__RUNCTX_PLAN__ = 'free'`.
  - [ ] `popup/tabs.js` — thêm `_applyPlanGate` (xoá tab Pro nếu plan=free).
  - [ ] `adapters/` — chỉ `chatgpt.js`, `claude.js`, `fallback.js`, `index.js`.
  - [ ] `adapters/index.js` — thêm whitelist `FREE_ADAPTERS`.
  - [ ] `services/` — chỉ `payload-detector.js`, `payload-stability.js`,
    `payload-watcher.js`, `result-watcher.js`, `rpc-client.js`.
  - [ ] `transports/`, `utils/`, `icons/`, `assets/`.

  **Nhóm 3 — Prompts + docs + config:**
  - [ ] `prompts/agentctx.txt` (chỉ file này, KHÔNG copy skill prompts).
  - [ ] `docs/` — chỉ docs public: `faq.md`, `free-edition.md`,
    `competitive-positioning.md`, `landing-page.md`, `ai-web-adapters.md`,
    `adapter-debugging.md`, `server-payload-response.md`, `ui-*.md`,
    `features-*.md` (feature Free).
  - [ ] Docs internal (`business-decisions.md`, `pricing-strategy.md`,
    `repo-split-plan.md`, `features-todo.md`) → **KHÔNG copy vào Core**,
    để lại Pro repo hoặc repo docs riêng.
  - [ ] `examples/`, `landing/` (public marketing), `mobile/`.
  - [ ] `README.md` — **viết lại** bản Free (3 bước cài, không nhắc Pro).
  - [ ] `LICENSE` — tạo mới MIT.
  - [ ] `package.json` — sửa name → `sonsery-flow-core`, version `1.0.0`.
  - [ ] Config: `.gitignore`, `.gitattributes`, `.prettierrc`, `.prettierignore`,
    `eslint.config.mjs`, `vitest.config.js`, `vercel.json`, `pnpm-workspace.yaml`.
  - [ ] `run`, `run-mobile`, `run.bat`, `sync`, `sync-prompts.py`.

- [ ] Test load extension Free → chỉ 4 tab (Flow/Stats/History/Settings),
  chỉ ChatGPT + Claude hoạt động.
- [ ] Chạy `pnpm check` → pass.
- [ ] Commit gốc: `Initial release v1.0.0 — Free edition (MIT)`.
- [ ] Tag `v1.0.0`, push `main` + tags.

#### Pha 3 — Tạo repo Pro (1–2 ngày)

- [ ] Tạo GitHub repo `sonsery-flow-pro` (private, proprietary).
- [ ] Local: `git init` (repo mới tinh, KHÔNG copy history cũ).
- [ ] `git submodule add git@github.com:jsonnguyen19/sonsery-flow-core.git core`.
- [ ] Tạo `pro-extension/` (cấu trúc §2.1).
- [ ] Copy file Pro **từ archive repo** (`sonsery-flow-archive`) sang `pro-extension/`:
  - [ ] 10 adapter Pro: `gemini.js`, `deepseek.js`, `qwen.js`, `zai.js`,
    `kimi.js`, `huggingface.js`, `ptero.js`, `duck.js`, `arena.js`, `aistudio.js`.
  - [ ] 4 tab UI: `project.js` + `project.css`, `terminal.js` + `terminal.css`,
    `chat.js` + `chat.css`, `skills*.js` + `skills.css`.
  - [ ] `services/diff-preview-modal.js`.
  - [ ] `mention/` (toàn bộ).
  - [ ] Prompts skill: `dev.txt`, `reviewer.txt`, `payload.txt`, `test.txt`,
    `refactor.txt`, `debug.txt`, `project-check.txt`, `*-skill.txt`.
  - [ ] `popup/prompts.js` (25KB), `popup/prompts.js.bak`.
- [ ] Viết `manifest.patch.json` (10 host + 10 adapter + services Pro).
- [ ] Viết `popup.html.fragment` (markup tab Pro).
- [ ] Commit gốc: `Initial Pro release v1.0.0`.

#### Pha 4 — Viết build script + license layer (3–5 ngày)

- [ ] `build/build.js`:
  - Copy `core/runctx-extension/` → `dist/extension/`.
  - Overlay `pro-extension/**` → `dist/extension/`.
  - Merge `manifest.json` + `manifest.patch.json`.
  - Merge `popup.html` + `popup.html.fragment` (chèn trước `</div>` đóng tab content).
  - Sinh `popup/plan.js` với `window.__RUNCTX_PLAN__ = 'pro'`.
  - `plan.js` phải load **trước** `features.js` trong `popup.html`.
- [ ] `build/merge-popup.js`: parser HTML nhẹ (regex hoặc cheerio).
- [ ] `scripts/dev.sh`: build + watch (nodemon/chokidar).
- [ ] `scripts/release.sh`: build + zip → `sonsery-flow-pro-vX.Y.Z.zip`.
- [ ] `services/license.js`:
  - `activate(key)` → POST LemonSqueezy `/v1/licenses/activate`.
  - `validate(key)` → POST `/v1/licenses/validate`.
  - `deactivate(key)` → POST `/v1/licenses/deactivate`.
  - `getPlan()` → trả `'free' | 'pro' | 'maintenance' | 'upgrade' | 'poc'`.
  - Abstract provider (Paddle/Gumroad/Stripe) trong 1 interface.
- [ ] `services/license-check.js`:
  - Alarm `chrome.alarms.create('license-check', { periodInMinutes: 7*24*60 })`.
  - Offline grace 14 ngày.
  - Write `storage.license = { key, plan, status, lastCheck, expiresAt, instanceId }`.
- [ ] Hook `background.js` (Pro): `onStartup` + `onInstalled` → `license-check.init()`.
- [ ] UI nhập key trong `popup/settings.js` (Pro override).

#### Pha 5 — Test end-to-end (1 ngày)

- [ ] Free build: load extension → 4 tab → ChatGPT + Claude chạy → loop OK.
- [ ] Free build: kiểm tra `runctx-extension/` không có file Pro.
- [ ] Pro build (chưa key): 4 tab (gate Free) → giống Free.
- [ ] Pro build (key valid): 8 tab → 12 adapter → multi-agent → diff preview OK.
- [ ] Pro build (key invalid): downgrade Free.
- [ ] Pro build (mất mạng 14 ngày): vẫn Pro + banner.
- [ ] Shape `chrome.storage.local.license` đúng spec `pricing-strategy.md` §8.

#### Pha 6 — Release + sync docs (0.5 ngày)

- [ ] Update `free-edition.md` §8: link GitHub repo Core mới.
- [ ] Update `pricing-strategy.md` §9 Phase 1: đánh dấu xong.
- [ ] Update `features-todo.md` #9: ✅ License gate.
- [ ] Update `README.md` (archive repo) → redirect sang repo Core.
- [ ] Release Pro v1.0.0 zip lên Gumroad.

---

## 6. Thứ tự ưu tiên — cái gì làm trước

| Ưu tiên | Việc | Lý do |
|---|---|---|
| **P0** | License gate (Bước 4) | Blocker doanh thu — không có thì không bán được |
| **P0** | Tách repo Core + Pro (Bước 1, 2) | Nền tảng cho mọi thứ |
| **P1** | Build script (Bước 3) | Cần để dev Pro hiệu quả |
| **P1** | Test end-to-end (Bước 5) | Đảm bảo Free sạch, Pro chạy |
| **P2** | Release + migration (Bước 6) | Sau khi 4 bước trên ổn |

---

## 7. Rủi ro + cách giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| **Drift giữa Core và Pro** | Cao | Pro dùng submodule → luôn build từ core version cụ thể. Pin submodule SHA trong `package.json` hoặc tag. |
| **Build script vỡ khi core đổi cấu trúc** | Trung bình | Viết test cho merge-popup (snapshot test HTML output). |
| **License bị bypass** | Thấp | Chấp nhận (self-host). Không gate core. Nếu crack → chỉ mở UI Pro. |
| **LemonSqueezy shutdown** | Thấp | Abstract license layer → đổi provider trong 1 tuần. |
| **User mất mạng lâu >14 ngày** | Trung bình | Vẫn Pro + banner, không downgrade ngay. |
| **Pro build lỡ chứa file Free-only** | Thấp | Build script copy từ core → pro, không ngược lại. |
| **Free build lỡ chứa file Pro** | Trung bình | Review thủ công lần đầu; sau đó thêm CI check (grep tên file Pro trong dist Free). |
| **Submodule gây khó cho contributor Pro** | Thấp | Chỉ dev nội bộ dùng Pro repo; contributor bên ngoài chỉ quan tâm Core. |
| **popup.html merge bị lệch DOM** | Trung bình | Test snapshot; fragment dùng ID duy nhất, không trùng với Core. |
| **Backend Pro sau này cần thêm file** | Thấp | Nếu có (vd license server), thêm vào Pro repo, không đụng Core. |

---

## 8. Những gì KHÔNG làm

Để tránh scope creep:

- ❌ **KHÔNG** tách repo thành 2 độc lập hoàn toàn (duplicate code, drift).
- ❌ **KHÔNG** gate core automation (payload watcher, backend Python) — trái triết lý `free-edition.md` §1.
- ❌ **KHÔNG** dùng DRM nặng (obfuscation, remote kill switch) — self-host, chấp nhận rủi ro.
- ❌ **KHÔNG** bắt Free user đăng ký / nhập key / kết nối mạng để dùng.
- ❌ **KHÔNG** nhúng secret vào extension (public repo) — chỉ dùng public endpoint.
- ❌ **KHÔNG** commit `dist/` vào git — build-time artifact.
- ❌ **KHÔNG** fork core cho Pro — luôn dùng submodule + overlay.

---

## 9. Câu hỏi mở — cần đại ca quyết

1. **Tên GitHub org?** Repo Core sẽ nằm ở `github.com/<org>/sonsery-flow-core`. Tên org ảnh hưởng URL clone trong README.
2. **Có cần CI cho Core không?** (GitHub Actions chạy `pnpm check` mỗi PR). Đề xuất: có, vì public repo cần quality gate.
3. **Có cần CI cho Pro không?** (GitHub Actions private). Đề xuất: có, nhưng chỉ chạy `build.js` + smoke test.
4. **Submodule hay subtree?** Đề xuất: **submodule** (rõ ràng hơn, pin được SHA). Subtree nếu muốn Pro repo self-contained.
5. **Có tách docs không?** Docs hiện tại chia 2 loại:
   - Public (faq, free-edition, competitive-positioning, landing-page): đi Core repo.
   - Internal (business-decisions, pricing-strategy, repo-split-plan, features-todo): đi Pro repo (hoặc repo riêng `sonsery-docs` private).
   Đề xuất: giữ docs internal trong Pro repo, docs public trong Core repo.
6. **Mobile bridge (`mobile-bridge.js` + `mobile/`) đi đâu?** Đề xuất: **Core** — vì là tính năng Free (remote mobile không gate trong `free-edition.md`).
7. **Landing page (`landing/`) đi đâu?** Đề xuất: **Core repo** (public, marketing cho Free). Landing Pro có thể ở `landing/pro/` sau.
8. **`examples/` đi đâu?** Đề xuất: Core — ví dụ dùng tool Free.
9. **Khi nào bắt đầu?** Sau khi doc này chốt.

---

## 10. Việc cần làm ngay sau khi doc này chốt

- [ ] Đại ca trả lời 9 câu hỏi mở ở §9.
- [ ] Update `free-edition.md` §12: thêm task "Tách repo theo `repo-split-plan.md`".
- [ ] Update `pricing-strategy.md` §9 Phase 1: thay "Tách rõ ranh giới Free vs Pro trong code (feature flag)" → "Tách repo theo `repo-split-plan.md`".
- [ ] Update `features-todo.md`: thêm task "Repo split" vào bảng P0.
- [ ] Tạo checklist chi tiết cho Bước 1 (tạo Core repo).
- [ ] Bắt đầu Bước 1.

---

## 11. Link chéo

| Doc | Nội dung |
|---|---|
| `free-edition.md` | Ranh giới Free/Pro — nguồn sự thật |
| `pricing-strategy.md` §8 | License key implementation chi tiết |
| `pricing-strategy.md` §9 | Roadmap triển khai (Phase 1–4) |
| `business-decisions.md` §2 | Quyết định về license key |
| `competitive-positioning.md` | Positioning (add-on cho Cursor) |
| `features-todo.md` | Trạng thái feature + gói tương ứng |
| `ai-web-adapters.md` | Danh sách 13 adapter |
| `landing-page.md` | Spec landing page (2 card Free/Pro) |

---

## 12. Changelog

- **2026-09-26 (v1.0):** Doc mới. Chốt kế hoạch tách repo:
  - Mô hình 2 repo (Core public MIT + Pro private overlay qua submodule).
  - Phân loại file chi tiết (§3).
  - Cơ chế license gate tận dụng feature flag có sẵn (§4).
  - Quy trình 6 bước, ước lượng 7–10 ngày (§5).
  - 9 câu hỏi mở cần đại ca quyết (§9).
