# Free & Pro — Kế hoạch chốt

> Nguồn sự thật duy nhất cho mọi quyết định Free/Pro.
> Ngày tạo: 2026-09-26 · Trạng thái: CHỐT — sẵn sàng implement

---

## 1. Tóm tắt

| | Free (MIT, open source) | Pro ($39 one-time) |
|---|---|---|
| Giá | $0 mãi mãi | $39 một lần, không sub |
| License key | Không cần | Bắt buộc (max 3 máy) |
| Luồng automation cốt lõi | ✅ Đầy đủ | ✅ Đầy đủ |
| Tool shell/read/replace/write | ✅ | ✅ |
| Bridge RPC (10 tool) | ✅ | ✅ |
| Adapter AI | ChatGPT + Claude + fallback | Tất cả 13 adapter |
| Tab Flow | ✅ | ✅ |
| Tab Stats | ✅ | ✅ |
| Tab History | ✅ | ✅ |
| Tab Settings | ✅ | ✅ |
| Tab Project | ❌ | ✅ |
| Tab Terminal | ❌ | ✅ |
| Tab Chat | ❌ (đang flag off cả Pro) | ✅ (khi bật lại) |
| Tab Skills | ❌ | ✅ |
| Multi-agent Dev↔Reviewer (switch) | ❌ | ✅ |
| Diff preview | ❌ | ✅ |
| @mention file | ❌ | ✅ |
| Custom Skills | ❌ | ✅ |
| Prompt skills (dev/reviewer/...) | ❌ | ✅ |
| Support | GitHub Issues | Email priority 1 năm |

**Triết lý:** automation chạy trọn vẹn ở Free, không gate.
Pro = UI đầy đủ + safety + đa AI. Ai thấy hợp → tự nguyện nâng.

---

## 2. Hiện trạng code (repo hiện tại)

Repo hiện tại là **monolithic Pro**: tất cả code Free + Pro nằm chung,
không có ranh giới cứng. Cụ thể:

- `runctx-extension/manifest.json` — chứa **tất cả 13 host** (chatgpt, gemini,
  deepseek, claude, qwen, zai, kimi, huggingface, ptero, duck, arena, aistudio)
  và **tất cả 13 adapter** trong `content_scripts.js`.
- `popup.html` — chứa **tất cả 8 tab** (flow, project, terminal, chat, skills,
  stats, history, settings) trong cùng 1 file HTML.
- `popup/features.js` — có sẵn `window.__RUNCTX_FLAGS__` nhưng chỉ flag `chatTab`
  (hiện `false`). Chưa có concept `plan`.
- `popup/tabs.js` — có `_applyChatFeatureFlag()` xoá tab chat khi flag off.
  Đây là **nền tảng để mở rộng thành plan gate**.
- `adapters/index.js` — `AdapterRegistry` không có whitelist, dùng tất cả adapter
  có trong `window.__RUNCTX__.AppAdapters`.
- `mention/` — tất cả 4 file (@mention Pro) load trong `manifest.json`.
- `services/diff-preview-modal.js` — load trong `manifest.json`.
- Chưa có `services/license.js` và `services/license-check.js`.

---

## 3. Cách tách — 1 repo private + feature flag

### 3.1 Quyết định kiến trúc

**Giữ 1 repo private. Phân biệt Free/Pro bằng `window.__RUNCTX_PLAN__`.**
Không tách 2 repo, không submodule, không build script phức tạp.

Khi muốn public Free (MIT):
- Tạo repo mới tinh `sonsery-flow` (public) — **KHÔNG copy `.git` cũ**
  vì history cũ chứa code Pro.
- Copy thủ công file Free (danh sách §4) sang repo public.
- Fix bug core ở repo private → copy file liên quan sang repo public.
- **Chưa cần làm ngay** — làm khi sắp launch.

### 3.2 Cơ chế hoạt động

Khi `plan = 'free'`:
- Tab Project, Terminal, Chat, Skills bị **xoá khỏi DOM** lúc khởi động.
- Adapter list bị **filter** chỉ còn chatgpt + claude + fallback.
- `mention/`, `diff-preview-modal.js` vẫn load trong content script nhưng
  **không được trigger** (Pro features không có UI để kích hoạt).

Khi `plan = 'pro'` (sau validate license):
- Toàn bộ tab hiển thị bình thường.
- Toàn bộ adapter active.
- `mention/` và diff preview hoạt động đầy đủ.

**Core automation KHÔNG BAO GIỜ bị gate** — `payload-watcher.js`,
`result-watcher.js`, backend Python luôn chạy bất kể plan.

---

## 4. Phân loại file Free / Pro

### 4.1 Backend Python — toàn bộ thuộc Free (MIT)

Tất cả file trong `runctx/` là Free. Không có logic Pro nào ở backend.

| File / thư mục | Ghi chú |
|---|---|
| `runctx/__init__.py` | |
| `runctx/analytics.py` | Backend thu thập — UI analytics là Pro |
| `runctx/bridge.py` | HTTP bridge server |
| `runctx/clipboard/` | Cross-platform clipboard |
| `runctx/constants.py` | |
| `runctx/core_main.py` | |
| `runctx/dispatcher.py` | |
| `runctx/handlers.py` | 4 tool: shell/read/replace/write |
| `runctx/history.py` | Ring buffer lịch sử |
| `runctx/payload.py` | |
| `runctx/readonly.py` | 10 RPC tool đọc |
| `runctx/root.py` | |
| `runctx/rpc.py` | |
| `runctx/runner.py` | |
| `runctx/shell_runner.py` | |
| `runctx/state.py` | |
| `runctx/subruns.py` | |
| `runctx/ui.py` | CLI UI |
| `runctx/utils/` | fence, fs, hash, output, process |
| `runctx/watcher.py` | |
| `runctx_core.py` | Facade entrypoint |
| `watchctx.py` | Facade entrypoint |
| `scripts/` | setup.py, setup-dev.sh, about.py, render-assets.sh |
| `tests/` | Toàn bộ test suite |

### 4.2 Extension — Free

| File | Ghi chú |
|---|---|
| `background.js` | Service worker — toàn bộ thuộc Free |
| `content.js` | Injection entrypoint |
| `mobile-bridge.js` | Mobile remote |
| `popup.js` | Popup entrypoint |
| `popup/features.js` | Feature flags + plan |
| `popup/theme-init.js` | |
| `popup/tokens.js` | |
| `popup/base.css` | |
| `popup/common.css` | |
| `popup/tabs.css` | |
| `popup/buttons.css` | |
| `popup/tabs.js` | Tab bar + gate logic |
| `popup/helpers.js` | |
| `popup/roles.js` + `roles.css` | Role binding (set được; switch là Pro) |
| `popup/speed.js` + `speed-config.js` | |
| `popup/stats.js` + `stats.css` + `stats-analytics.css` | Tab Stats |
| `popup/history.js` + `history.css` | Tab History |
| `popup/settings.js` | Tab Settings |
| `popup/mobile-token.js` + `mobile-token.css` | |
| `popup/actions.js` + `actions-manual.js` + `actions-inject.js` | |
| `adapters/chatgpt.js` | |
| `adapters/claude.js` | |
| `adapters/fallback.js` | |
| `adapters/index.js` | Registry (cần sửa thêm whitelist Free) |
| `services/payload-detector.js` | |
| `services/payload-stability.js` | |
| `services/payload-watcher.js` | |
| `services/result-watcher.js` | |
| `services/rpc-client.js` | |
| `transports/clipboard.js` | |
| `transports/dom.js` | |
| `transports/http-bridge.js` | |
| `utils/` | Toàn bộ (diff, hash, logger, sleep, sound, speed-config, speed, toast) |
| `prompts/agentctx.txt` | |
| `assets/` | |
| `icons/` | |

### 4.3 Extension — Pro (ở trong repo private, không đưa vào Free repo)

| File | Ghi chú |
|---|---|
| `popup/project.js` + `project.css` | Tab Project — git panel, file tree, search, viewer |
| `popup/terminal.js` + `terminal.css` | Tab Terminal — log viewer, sub-run panel |
| `popup/chat.js` + `chat.css` | Tab Chat — mirror DeepSeek |
| `popup/skills.js` + `skills.css` | Tab Skills |
| `popup/skill-editor.js` | Custom Skills editor |
| `popup/skill-store.js` | Skill store |
| `popup/skills-io.js` | Import/export skill |
| `popup/prompts.js` + `prompts.js.bak` | Prompt skills UI |
| `adapters/gemini.js` | |
| `adapters/deepseek.js` | |
| `adapters/qwen.js` | |
| `adapters/zai.js` | |
| `adapters/kimi.js` | |
| `adapters/huggingface.js` | |
| `adapters/ptero.js` | |
| `adapters/duck.js` | |
| `adapters/arena.js` | |
| `adapters/aistudio.js` | |
| `services/diff-preview-modal.js` | Diff preview |
| `services/license.js` | **Cần viết mới** |
| `services/license-check.js` | **Cần viết mới** |
| `mention/core.js` | @mention |
| `mention/id-injector.js` | |
| `mention/rpc-bridge.js` | |
| `mention/mention.css` | |
| `mention/adapters/` | |
| `prompts/dev.txt` | |
| `prompts/reviewer.txt` | |
| `prompts/dev-skill.txt` | |
| `prompts/reviewer-skill.txt` | |
| `prompts/payload-skill.txt` | |
| `prompts/e2e-crud-skill.txt` | |
| `prompts/e2e-switch-agents.txt` | |
| `prompts/todo-task.txt` | |

---

## 5. Implement — các thay đổi cần làm (theo thứ tự)

### P0-1 — Mở rộng `popup/features.js`

Thêm `window.__RUNCTX_PLAN__` vào file hiện có:

```js
// popup/features.js
window.__RUNCTX_PLAN__ = window.__RUNCTX_PLAN__ || 'free';

window.__RUNCTX_FLAGS__ = {
  chatTab: window.__RUNCTX_PLAN__ === 'pro',
};
```

> `window.__RUNCTX_PLAN__` phải được set **trước** khi file này chạy
> (bởi `license-check.js` inject vào `background.js`).
> Mặc định là `'free'` — an toàn nếu license chưa check xong.

### P0-2 — Thêm `_applyPlanGate()` vào `popup/tabs.js`

Hàm hiện có `_applyChatFeatureFlag()` là mẫu — nhân rộng ra cho tất cả tab Pro.
Thêm ngay **trước** `_setupTabsOverflow()` trong hàm `setupTabs()`:

```js
// popup/tabs.js — thêm constant và hàm này
const FREE_TABS = new Set(['flow', 'stats', 'history', 'settings']);

function _applyPlanGate() {
  if (window.__RUNCTX_PLAN__ === 'pro') return;
  // Xoá tab button
  document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
    if (!FREE_TABS.has(btn.dataset.tab)) btn.remove();
  });
  // Xoá tab content
  document.querySelectorAll('.tab-content').forEach((el) => {
    const name = el.id?.replace(/^tab-/, '');
    if (name && !FREE_TABS.has(name)) el.remove();
  });
}
```

Sửa hàm `setupTabs()`: **thay** `_applyChatFeatureFlag()` bằng `_applyPlanGate()`
(vì `_applyPlanGate` đã bao gồm logic xoá chat tab):

```js
function setupTabs() {
  _applyPlanGate(); // thay _applyChatFeatureFlag()
  _setupTabsOverflow();
  // ... phần còn lại giữ nguyên
}
```

Sửa `tabContents` trong `setupTabs()` — bọc các tab Pro bằng điều kiện:

```js
const tabContents = {
  flow: document.getElementById('tab-flow'),
  stats: document.getElementById('tab-stats'),
  history: document.getElementById('tab-history'),
  settings: document.getElementById('tab-settings'),
};
if (window.__RUNCTX_PLAN__ === 'pro') {
  tabContents.project = document.getElementById('tab-project');
  tabContents.terminal = document.getElementById('tab-terminal');
  tabContents.skills = document.getElementById('tab-skills');
  if (window.__RUNCTX_FLAGS__?.chatTab) {
    tabContents.chat = document.getElementById('tab-chat');
  }
}
```

### P0-3 — Thêm whitelist adapter vào `adapters/index.js`

Thêm vào đầu `AdapterRegistry` (trước `getCurrentAdapter`):

```js
// adapters/index.js — thêm vào AdapterRegistry object
const _FREE_ADAPTERS = new Set(['chatgpt', 'claude', 'fallback']);

_getVisibleAdapters() {
  const all = window.__RUNCTX__.AppAdapters || {};
  if (window.__RUNCTX_PLAN__ === 'pro') return all;
  return Object.fromEntries(
    Object.entries(all).filter(([k]) => _FREE_ADAPTERS.has(k))
  );
},
```

Sửa `getCurrentAdapter()` dùng `_getVisibleAdapters()` thay vì trực tiếp
`window.__RUNCTX__.AppAdapters`:

```js
getCurrentAdapter() {
  const adapters = this._getVisibleAdapters();
  return Object.values(adapters).find((adapter) => adapter.matches()) || adapters.fallback;
},

getCurrentRole() {
  const adapters = this._getVisibleAdapters();
  for (const [key, adapter] of Object.entries(adapters)) {
    if (key === 'fallback') continue;
    try {
      if (adapter.matches?.()) return key;
    } catch { /* ignore */ }
  }
  return 'unknown';
},
```

### P0-4 — Viết `services/license.js` (file mới)

File này chạy trong **content script** (load qua `manifest.json`).
Nhiệm vụ: expose API check license, giao tiếp với `background.js` qua
`chrome.runtime.sendMessage`.

```js
// services/license.js
window.__RUNCTX__ = window.__RUNCTX__ || {};

window.__RUNCTX__.License = {
  // Gọi background để lấy plan hiện tại
  async getPlan() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'RUNCTX_GET_PLAN' });
      return resp?.plan || 'free';
    } catch {
      return 'free';
    }
  },

  // Activate key lần đầu
  async activate(key) {
    return chrome.runtime.sendMessage({ type: 'RUNCTX_LICENSE_ACTIVATE', key });
  },

  // Deactivate (logout)
  async deactivate() {
    return chrome.runtime.sendMessage({ type: 'RUNCTX_LICENSE_DEACTIVATE' });
  },
};
```

### P0-5 — Viết `services/license-check.js` (file mới)

File này chạy trong **`background.js` service worker** (import hoặc inline).
Nhiệm vụ: validate license với LemonSqueezy, set plan vào storage,
broadcast plan tới popup và content scripts.

Các hằng số:

```js
const LS_API = 'https://api.lemonsqueezy.com/v1/licenses';
const CHECK_ALARM = 'runctx-license-check';
const CHECK_INTERVAL_DAYS = 7;
const OFFLINE_GRACE_MS = 14 * 24 * 60 * 60 * 1000; // 14 ngày
```

Flow chính trong `background.js`:

```js
// Khi extension khởi động
chrome.runtime.onStartup.addListener(initLicense);
chrome.runtime.onInstalled.addListener(initLicense);

async function initLicense() {
  const { license } = await chrome.storage.local.get('license');
  if (!license?.key) {
    await setPlan('free');
    return;
  }
  await validateLicense(license.key, license.instanceId);
}

// Alarm 7 ngày re-validate
chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_INTERVAL_DAYS * 24 * 60 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM) initLicense();
});

async function validateLicense(key, instanceId) {
  try {
    const resp = await fetch(`${LS_API}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ license_key: key, instance_id: instanceId }),
    });
    const data = await resp.json();

    if (data.valid) {
      await saveLicense(key, instanceId, 'active', data.license_key?.expires_at || null);
      await setPlan('pro');
    } else {
      // Key bị revoke
      await saveLicense(key, instanceId, 'invalid', null);
      await setPlan('free');
    }
  } catch {
    // Offline — check grace period
    const { license } = await chrome.storage.local.get('license');
    const lastCheck = license?.lastCheck || 0;
    const inGrace = Date.now() - lastCheck < OFFLINE_GRACE_MS;
    // Trong grace: giữ plan cũ; hết grace: vẫn giữ Pro nhưng broadcast warning
    const plan = license?.plan || 'free';
    await setPlan(plan, !inGrace ? 'offline-warning' : null);
  }
}

async function saveLicense(key, instanceId, status, expiresAt) {
  await chrome.storage.local.set({
    license: { key, instanceId, status, plan: 'pro', lastCheck: Date.now(), expiresAt },
  });
}

async function setPlan(plan, warning = null) {
  await chrome.storage.local.set({ currentPlan: plan });
  // Broadcast tới popup
  chrome.runtime
    .sendMessage({ type: 'RUNCTX_PLAN_CHANGED', plan, warning })
    .catch(() => {}); // popup có thể không mở
}

// Xử lý message từ content script / popup
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'RUNCTX_GET_PLAN') {
    chrome.storage.local.get('currentPlan').then(({ currentPlan }) => {
      sendResponse({ plan: currentPlan || 'free' });
    });
    return true; // async
  }

  if (msg.type === 'RUNCTX_LICENSE_ACTIVATE') {
    activateLicense(msg.key).then(sendResponse);
    return true;
  }

  if (msg.type === 'RUNCTX_LICENSE_DEACTIVATE') {
    deactivateLicense().then(sendResponse);
    return true;
  }
});

async function activateLicense(key) {
  const instanceId = crypto.randomUUID();
  try {
    const resp = await fetch(`${LS_API}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        license_key: key,
        instance_name: `sonsery-flow-${navigator.platform}`,
      }),
    });
    const data = await resp.json();
    if (data.activated) {
      await saveLicense(key, data.instance?.id || instanceId, 'active', null);
      await setPlan('pro');
      return { success: true };
    }
    return { success: false, error: data.error || 'Activation failed' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function deactivateLicense() {
  const { license } = await chrome.storage.local.get('license');
  if (!license?.key) return { success: true };
  try {
    await fetch(`${LS_API}/deactivate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        license_key: license.key,
        instance_id: license.instanceId,
      }),
    });
  } catch { /* best effort */ }
  await chrome.storage.local.remove('license');
  await setPlan('free');
  return { success: true };
}
```

### P0-6 — Sửa `popup.html` để set plan trước khi scripts khác chạy

Thêm inline script **ngay sau** `<script src="popup/features.js"></script>`,
trước `<script src="popup/theme-init.js"></script>`:

```html
<!-- popup.html — thêm sau features.js -->
<script>
  // Set plan từ storage trước khi bất kỳ script nào dùng __RUNCTX_PLAN__
  // Dùng chrome.storage.local.get sync-like qua callback ngay khi DOM load
  (function () {
    if (typeof chrome === 'undefined' || !chrome.storage) return;
    chrome.storage.local.get('currentPlan', function (res) {
      window.__RUNCTX_PLAN__ = res.currentPlan || 'free';
      // Re-apply flags sau khi có plan thật
      window.__RUNCTX_FLAGS__ = {
        chatTab: window.__RUNCTX_PLAN__ === 'pro',
      };
    });
  })();
</script>
```

> **Lưu ý:** chrome.storage.local.get là async. Để an toàn, `setupTabs()` trong
> `popup.js` phải được gọi **sau** khi plan được set. Giải pháp đơn giản nhất:
> trong `popup.js`, wrap `setupTabs()` trong một `setTimeout(() => { setupTabs(); }, 0)`
> hoặc dùng `chrome.storage.local.get` trực tiếp trước khi gọi setup.

### P0-7 — Thêm UI nhập license key vào `popup/settings.js`

Thêm section "License" vào cuối tab Settings trong `popup.html`:

```html
<!-- popup.html — thêm vào cuối tab-settings, trước đóng </div> -->
<div class="section-divider">
  <div class="section-header">License</div>
  <div id="licenseStatus" class="license-status">Free edition</div>
  <div class="license-key-row" id="licenseKeyRow">
    <input
      id="licenseKeyInput"
      type="text"
      placeholder="SF-PR-xxxx-xxxx-xxxx"
      spellcheck="false"
      autocomplete="off"
    />
    <button id="licenseActivateBtn" class="action-btn primary" type="button">Activate</button>
  </div>
  <button id="licenseDeactivateBtn" class="action-btn danger" type="button"
    style="display:none">Deactivate</button>
</div>
```

Logic trong `popup/settings.js` (thêm vào cuối file):

```js
// popup/settings.js — thêm license UI logic
async function renderLicenseStatus() {
  const { license, currentPlan } = await chrome.storage.local.get(['license', 'currentPlan']);
  const statusEl = document.getElementById('licenseStatus');
  const keyRow = document.getElementById('licenseKeyRow');
  const deactivateBtn = document.getElementById('licenseDeactivateBtn');

  if (currentPlan === 'pro' && license?.key) {
    statusEl.textContent = `Pro · ${license.key.slice(0, 10)}...`;
    statusEl.className = 'license-status pro';
    keyRow.style.display = 'none';
    deactivateBtn.style.display = '';
  } else {
    statusEl.textContent = 'Free edition';
    statusEl.className = 'license-status';
    keyRow.style.display = '';
    deactivateBtn.style.display = 'none';
  }
}

document.getElementById('licenseActivateBtn')?.addEventListener('click', async () => {
  const key = document.getElementById('licenseKeyInput').value.trim();
  if (!key) return;
  const btn = document.getElementById('licenseActivateBtn');
  btn.textContent = 'Activating...';
  btn.disabled = true;
  const result = await chrome.runtime.sendMessage({ type: 'RUNCTX_LICENSE_ACTIVATE', key });
  if (result?.success) {
    await renderLicenseStatus();
    // Reload popup để áp dụng plan mới
    window.location.reload();
  } else {
    alert(`Activation failed: ${result?.error || 'Unknown error'}`);
    btn.textContent = 'Activate';
    btn.disabled = false;
  }
});

document.getElementById('licenseDeactivateBtn')?.addEventListener('click', async () => {
  if (!confirm('Deactivate license on this machine?')) return;
  await chrome.runtime.sendMessage({ type: 'RUNCTX_LICENSE_DEACTIVATE' });
  window.location.reload();
});

// Gọi khi settings tab mở
renderLicenseStatus();
```

### P0-8 — Sửa `manifest.json` để load `services/license.js`

Thêm `"services/license.js"` vào mảng `content_scripts[0].js`,
**trước** `"content.js"`:

```json
"js": [
  ...,
  "services/license.js",
  "content.js",
  "mobile-bridge.js"
]
```

Logic license check (background) **không load qua manifest** — nó là
code trong `background.js` service worker (copy/import trực tiếp vào file đó).

---

## 6. Storage shape

```json
{
  "license": {
    "key": "SF-PR-xxxx-xxxx",
    "instanceId": "uuid-v4-per-machine",
    "plan": "pro",
    "status": "active",
    "lastCheck": 1234567890000,
    "expiresAt": null
  },
  "currentPlan": "pro"
}
```

| `status` | Ý nghĩa |
|---|---|
| `active` | Key hợp lệ, đang dùng |
| `expired` | Maintenance hết hạn — vẫn dùng Pro cũ, disable auto-update |
| `invalid` | Key sai / bị revoke → downgrade Free |

`currentPlan`: `'free'` hoặc `'pro'` — đây là giá trị duy nhất popup đọc.

---

## 7. Key format

| Prefix | Loại | Expire |
|---|---|---|
| `SF-PR-` | Pro vĩnh viễn | Không |
| `SF-MT-` | Maintenance (update sau năm 1) | 1 năm |
| `SF-POC-` | Demo/test | 30–90 ngày |

---

## 8. Giá & bán hàng

- **Pro $39 one-time**, max 3 máy. Không subscription.
- **Maintenance $15/năm** (optional) — minor update + adapter fix sau năm đầu.
- **Major Upgrade $29** (optional) — lên v2.0.
- Bản cũ không bao giờ bị brick khi hết maintenance.
- Tăng lên $59 sau 1000 sales — early adopter giữ $39 trọn đời.
- Bán qua **Gumroad** + license API **LemonSqueezy**.
- Refund 14 ngày nếu lỗi kỹ thuật phía tool.

---

## 9. Sync code Pro → Free repo

Vấn đề: fix nhiều commits ở Pro repo, không nhớ file nào thuộc Free, copy tay mệt.

### Cách sync — dùng `git diff` để tìm đúng file đã thay đổi

**Bước 1 — Xem file nào thay đổi kể từ lần sync gần nhất:**

```bash
# Ở Pro repo — xem tất cả file thay đổi giữa 2 tag/commit
git diff v1.2.0..HEAD --name-only

# Hoặc nếu nhớ ngày sync gần nhất
git log --since="2026-09-26" --name-only --pretty=format: | sort -u | grep -v '^$'
```

**Bước 2 — Lọc chỉ file thuộc Free (loại bỏ file Pro):**

```bash
# File Pro cần loại: project.js, terminal.js, chat.js, skills*.js, prompts.js
# adapter gemini/deepseek/qwen/zai/kimi/huggingface/ptero/duck/arena/aistudio
# mention/, diff-preview-modal.js, license.js, license-check.js
# prompts/ (trừ agentctx.txt)

git diff v1.2.0..HEAD --name-only | grep -v \
  -e 'popup/project' \
  -e 'popup/terminal' \
  -e 'popup/chat' \
  -e 'popup/skill' \
  -e 'popup/prompts' \
  -e 'adapters/gemini' \
  -e 'adapters/deepseek' \
  -e 'adapters/qwen' \
  -e 'adapters/zai' \
  -e 'adapters/kimi' \
  -e 'adapters/huggingface' \
  -e 'adapters/ptero' \
  -e 'adapters/duck' \
  -e 'adapters/arena' \
  -e 'adapters/aistudio' \
  -e 'mention/' \
  -e 'diff-preview-modal' \
  -e 'services/license' \
  -e 'prompts/dev' \
  -e 'prompts/reviewer' \
  -e 'prompts/.*-skill' \
  -e 'prompts/e2e' \
  -e 'prompts/todo' \
  -e 'prompts/payload'
```

**Bước 3 — Copy file đó sang Free repo:**

```bash
# Ví dụ kết quả bước 2 ra: runctx/handlers.py, adapters/chatgpt.js
# Copy từng file (hoặc dùng vòng lặp)

FREE_REPO="../sonsery-flow"   # đường dẫn tới Free repo

git diff v1.2.0..HEAD --name-only | grep -v \
  -e 'popup/project' -e 'popup/terminal' -e 'popup/chat' \
  -e 'popup/skill' -e 'popup/prompts' \
  -e 'adapters/gemini' -e 'adapters/deepseek' -e 'adapters/qwen' \
  -e 'adapters/zai' -e 'adapters/kimi' -e 'adapters/huggingface' \
  -e 'adapters/ptero' -e 'adapters/duck' -e 'adapters/arena' \
  -e 'adapters/aistudio' -e 'mention/' -e 'diff-preview-modal' \
  -e 'services/license' -e 'prompts/dev' -e 'prompts/reviewer' \
  -e 'prompts/.*-skill' -e 'prompts/e2e' -e 'prompts/todo' \
  -e 'prompts/payload' \
| while read -r f; do
    # Bỏ qua file bị xoá (không tồn tại trong Pro nữa)
    [ -f "$f" ] || continue
    # Tạo thư mục nếu chưa có
    mkdir -p "$FREE_REPO/$(dirname $f)"
    cp "$f" "$FREE_REPO/$f"
    echo "synced: $f"
done
```

**Bước 4 — Commit sang Free repo:**

```bash
cd $FREE_REPO
git add -A
git commit -m "sync: core fixes from Pro ($(date +%Y-%m-%d))"
git push origin main
```

### Đặt sync tag sau mỗi lần sync

Để lần sau biết sync từ đâu:

```bash
# Ở Pro repo — sau khi sync xong
git tag sync-to-free-$(date +%Y%m%d)
```

Lần sau dùng tag này thay `v1.2.0`:

```bash
git diff sync-to-free-20260926..HEAD --name-only
```

### Trường hợp fix ảnh hưởng cả file Pro lẫn Free trong cùng 1 file

Ví dụ: sửa `popup/tabs.js` (Free) nhưng file đó cũng có chỉnh liên quan
logic Pro → **không copy nguyên file**, dùng patch:

```bash
# Xem diff của file đó
git diff v1.2.0..HEAD -- popup/tabs.js

# Tự apply phần Free vào Free repo bằng tay (hoặc copy + xoá phần Pro)
```

Trường hợp này hiếm — hầu hết file hoặc 100% Free hoặc 100% Pro.

---

## 10. Checklist implement (theo thứ tự)

- [ ] **P0-1** Sửa `popup/features.js` — thêm `window.__RUNCTX_PLAN__`
- [ ] **P0-2** Sửa `popup/tabs.js` — thêm `_applyPlanGate()`, thay `_applyChatFeatureFlag()`
- [ ] **P0-3** Sửa `adapters/index.js` — thêm `_FREE_ADAPTERS` whitelist
- [ ] **P0-4** Tạo `services/license.js` — content script API
- [ ] **P0-5** Sửa `background.js` — thêm toàn bộ license check logic
- [ ] **P0-6** Sửa `popup.html` — thêm inline script set plan từ storage
- [ ] **P0-7** Sửa `popup.html` + `popup/settings.js` — thêm License UI
- [ ] **P0-8** Sửa `manifest.json` — thêm `services/license.js` vào content scripts
- [ ] **P1** Setup LemonSqueezy product + webhook
- [ ] **P1** Test end-to-end: Free (4 tab, 3 adapter) → nhập key → Pro (8 tab, 13 adapter)
- [ ] **P1** Test offline grace 14 ngày
- [ ] **P1** Test key invalid → downgrade Free
- [ ] **P2** Tạo repo `sonsery-flow` public (MIT) — copy file Free theo §4
- [ ] **P2** Landing page + README badge
