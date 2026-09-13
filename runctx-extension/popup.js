function estimateTokens(text) {
  if (!text) return 0;
  const charCount = text.length;
  // Rough estimate: ~4 chars per token
  return Math.max(1, Math.ceil(charCount / 4));
}

// ============================================================
// TOKEN TRACKING
// ============================================================

const TOKEN_STORAGE_KEY = 'tokenTracking';

function getDefaultTokenState() {
  return {
    total: 0,
    session: 0,
    input: 0,
    output: 0,
    operations: [],
    sessionStart: Date.now()
  };
}

async function getTokenState() {
  const data = await chrome.storage.local.get([TOKEN_STORAGE_KEY]);
  if (!data[TOKEN_STORAGE_KEY]) {
    const defaultState = getDefaultTokenState();
    await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: defaultState });
    return defaultState;
  }
  return data[TOKEN_STORAGE_KEY];
}

async function updateTokenState(updates) {
  const state = await getTokenState();
  const newState = { ...state, ...updates };
  await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: newState });
  return newState;
}

// addTokenUsage is now handled by background.js
// Use chrome.runtime.sendMessage for token tracking

async function resetTokenSession() {
  const state = await getTokenState();
  state.session = 0;
  state.input = 0;
  state.output = 0;
  state.operations = [];
  state.sessionStart = Date.now();
  await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: state });
  return state;
}

// ============================================================
// RENDER FUNCTIONS
// ============================================================

async function renderTokenStats() {
  try {
    const state = await getTokenState();
    
    const sessionEl = document.getElementById('sessionTokens');
    const inputEl = document.getElementById('inputTokens');
    const outputEl = document.getElementById('outputTokens');
    const inputBar = document.getElementById('inputBar');
    const outputBar = document.getElementById('outputBar');
    const opCountEl = document.getElementById('opCount');
    const avgEl = document.getElementById('avgTokens');
    
    if (sessionEl) sessionEl.textContent = state.session.toLocaleString();
    
    const total = state.input + state.output || 1;
    const inputPct = Math.round((state.input / total) * 100);
    const outputPct = Math.round((state.output / total) * 100);
    
    if (inputEl) inputEl.innerHTML = `${state.input.toLocaleString()} <span class="sub">(${inputPct}%)</span>`;
    if (outputEl) outputEl.innerHTML = `${state.output.toLocaleString()} <span class="sub">(${outputPct}%)</span>`;
    if (inputBar) {
      inputBar.style.width = `${inputPct}%`;
      inputBar.className = `fill input${inputPct === 0 ? ' zero' : ''}`;
    }
    if (outputBar) {
      outputBar.style.width = `${outputPct}%`;
      outputBar.className = `fill output${outputPct === 0 ? ' zero' : ''}`;
    }
    
    const opCount = state.operations.length;
    if (opCountEl) opCountEl.textContent = `${opCount} total operations`;
    
    if (avgEl) {
      const avg = opCount > 0 ? Math.round(state.session / opCount) : 0;
      avgEl.textContent = `${avg} avg`;
    }
  } catch (e) {
    console.error('renderTokenStats error:', e);
  }
}

async function toastInTab(message, variant = 'info') {
  const state = await chrome.storage.local.get(['showToasts']);
  const showToasts = state.showToasts !== false;
  if (!showToasts) return;
  const tab = await getActiveTab();
  if (!tab?.id) return;
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (msg, v) => window.RunctxBridge?.showToast?.(msg, v),
    args: [message, variant],
  }).catch(() => {});
}

const automationInput = document.getElementById('automation');
const badgeEl = document.getElementById('badge');


const pinTabBtn = document.getElementById('pinTabBtn');
const setDevBtn = document.getElementById('setDevBtn');
const setReviewerBtn = document.getElementById('setReviewerBtn');
const roleStatus = document.getElementById('roleStatus');
const statusEl = document.getElementById('statusEl');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Auto-collapse the site sidebar (if any) so the web content and the
// extension side panel can be used side-by-side without overlap.
// Uses the adapter registry of the content script.
async function autoCollapseSidebar() {
  try {
    const tab = await getActiveTab();
    if (!tab?.id || !tab.url) return false;

    const supported =
      tab.url.includes('chatgpt.com') ||
      tab.url.includes('claude.ai') ||
      tab.url.includes('gemini.google.com') ||
      tab.url.includes('chat.deepseek.com');
    if (!supported) return false;

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const registry = window.RunctxBridge?.AdapterRegistry;
        if (!registry || typeof registry.collapseSidebar !== 'function') return false;
        return registry.collapseSidebar();
      },
    });

    return Boolean(results?.[0]?.result);
  } catch (e) {
    console.warn('[popup] autoCollapseSidebar failed:', e);
    return false;
  }
}

async function sendStateToTab() {
  const tab = await getActiveTab();
  const enabled = automationInput.checked;
  await chrome.storage.local.set({ enabled });

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'RUNCTX_SET_STATE',
      enabled,
    });
    statusEl.textContent = enabled
      ? 'Connected to this tab. Start watchctx in terminal.'
      : 'Paused.';
  } catch {
    statusEl.textContent = 'Could not connect to this tab. Reload the page and try again.';
  }

  renderBadge();
}

function renderBadge() {
  const isOn = automationInput.checked;
  badgeEl.textContent = isOn ? 'ON' : 'OFF';
  badgeEl.style.background = isOn ? '#22c55e' : '#fb7185';
  badgeEl.style.color = isOn ? '#052e16' : '#450a0a';
}

// ============================================================
// SKILLS
// ============================================================

async function renderSkills() {
  const container = document.getElementById('skillsList');
  if (!container) return;
  
  // Clear existing
  container.innerHTML = '';
  
  // Skills from prompts/*.txt files
  const skills = [
    {
      id: 'dev-skill',
      label: '👨‍💻 Dev Agent',
      description: 'Switch to Dev mode - code implementation',
      content: typeof DEV_SKILL_CONTENT !== 'undefined' ? DEV_SKILL_CONTENT : 'You are Dev Agent. Implement code and verify.'
    },
    {
      id: 'reviewer-skill',
      label: '🔍 Reviewer Agent',
      description: 'Switch to Reviewer mode - code review',
      content: typeof REVIEWER_SKILL_CONTENT !== 'undefined' ? REVIEWER_SKILL_CONTENT : 'You are Reviewer Agent. Review code and provide verdict.'
    },
    {
      id: 'payload-skill',
      label: '📦 Payload Generator',
      description: 'Remind how to generate correct payloads',
      content: typeof PAYLOAD_SKILL_CONTENT !== 'undefined' ? PAYLOAD_SKILL_CONTENT : '# Payload Generator\n\n## PAYLOAD TYPES\n- shell: run shell commands\n- read: read files (with optional range)\n- replace: edit files (search and replace)\n- write: create/overwrite files\n\n## RULES\n- Each payload must have id (Unix timestamp ms)\n- Read exact source before replace\n- Search must match exactly once\n- FINAL OUTPUT = EXACTLY ONE JSON CODE BLOCK'
    },
    {
      id: 'project-check-skill',
      label: '🔧 Project Check',
      description: 'How to check projects by tech stack (JS, Python, .NET, Go, Rust, Java)',
      content: `# Project Check Skill\n\nKhi cần verify/check project sau khi thay đổi, thực hiện theo quy trình dưới đây.\n\n## QUY TRÌNH CHUNG\n\n1. Xác định tech stack từ project-context hoặc package files\n2. Xác định loại thay đổi (nhẹ / nặng)\n3. Chạy các command check tương ứng\n4. Đọc output, nếu có lỗi → auto fix nếu có thể → chạy lại\n5. Báo kết quả cho user\n\n## PHÂN LOẠI COMMAND\n\n### NHẸ (chạy tự động, không cần confirm)\n\n- Format: prettier, black, gofmt, cargo fmt, dotnet format\n- Lint fix: eslint --fix, ruff check --fix\n- Typecheck nhanh: tsc --noEmit, mypy, cargo check, go build (nếu nhanh)\n- Lint: eslint, ruff, flake8, golangci-lint, clippy\n- Test nhanh: unit tests (nếu chạy < 30s)\n\n→ Chạy ngay, không hỏi.\n\n### NẶNG / LÂU (cần confirm user)\n\n- Build: tsc build, vite build, webpack, dotnet build, go build all, cargo build --release\n- Test toàn bộ: integration tests, E2E tests, test suite chạy > 1 phút\n- Dependency update: npm install, pnpm install, poetry install\n- Migration: database migration\n- Clean + rebuild: rm -rf dist && build\n\n→ HỎI USER trước khi chạy.\n\n## JAVASCRIPT / TYPESCRIPT\n\n### Xác định package manager\n- Có pnpm-lock.yaml → pnpm\n- Có yarn.lock → yarn\n- Có package-lock.json → npm\n\n### Check commands\n\nFormat (NHẸ - tự động):\nnpx prettier --write <files_changed>\n\nLint fix (NHẸ - tự động):\nnpx eslint --fix <files_changed>\n\nTypecheck (NHẸ - tự động):\npnpm typecheck || npm run typecheck || npx tsc --noEmit\n\nLint (NHẸ - tự động):\npnpm lint || npm run lint || npx eslint . --ext .ts,.tsx,.js,.jsx\n\nTest (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu):\npnpm test || npm test\n\nBuild (NẶNG - cần confirm):\npnpm build || npm run build\n\n## PYTHON\n\n### Xác định tool\n- Có poetry.lock → poetry\n- Có Pipfile → pipenv\n- Có requirements.txt → pip\n\n### Check commands\n\nFormat (NHẸ - tự động):\npoetry run black <files_changed> || black <files_changed>\n\nLint fix (NHẸ - tự động):\npoetry run ruff check --fix <files_changed> || ruff check --fix <files_changed>\n\nTypecheck (NHẸ - tự động):\npoetry run mypy . || mypy .\n\nLint (NHẸ - tự động):\npoetry run ruff check . || ruff check .\n\nTest (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu):\npoetry run pytest || pytest\n\n## .NET / C#\n\nFormat (NHẸ - tự động): dotnet format\nBuild (NẶNG - cần confirm): dotnet build\nTest (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu): dotnet test\n\n## GO\n\nFormat (NHẸ - tự động): gofmt -w <files_changed>\nBuild (NHẸ nếu build nhanh, NẶNG nếu build lâu): go build ./...\nTest (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu): go test ./...\nLint (NHẸ - tự động): golangci-lint run\n\n## RUST\n\nFormat (NHẸ - tự động): cargo fmt\nCheck (NHẸ - tự động): cargo check\nLint (NHẸ - tự động): cargo clippy -- -D warnings\nTest (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu): cargo test\nBuild (NẶNG - cần confirm): cargo build\n\n## JAVA / KOTLIN\n\nGradle build (NẶNG - cần confirm): ./gradlew build\nGradle test (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu): ./gradlew test\nMaven compile (NHẸ - tự động): mvn compile\nMaven test (NHẸ nếu unit test < 30s, NẶNG nếu chạy lâu): mvn test\n\n## QUY TẮC ÁP DỤNG\n\n### Tự động chạy (không hỏi)\n1. Format\n2. Lint fix\n3. Typecheck nhanh\n4. Lint\n\n### Cần confirm user\n1. Build\n2. Test toàn bộ (> 30s)\n3. Dependency update\n4. Migration\n5. Clean + rebuild\n\n## THỨ TỰ CHECK\n\n1. Format\n2. Lint fix\n3. Lint\n4. Typecheck\n5. Test (tự động nếu < 30s, hỏi nếu lâu)\n6. Build (hỏi user)\n\n## LƯU Ý\n\n- Mặc định exclude: node_modules, dist, build, .next, coverage, target\n- Nếu command không có → không tự cài đặt\n- Nếu auto fix thành công → chạy lại check lần cuối\n- Nếu auto fix thất bại → báo lỗi và dừng`
    },
    {
      id: 'test-writing-skill',
      label: '🧪 Test Writing',
      description: 'Write tests, run single file, coverage > 90%',
      content: typeof TEST_WRITING_SKILL_CONTENT !== 'undefined' ? TEST_WRITING_SKILL_CONTENT : 'Write tests for project.'
    },
    {
      id: 'refactor-skill',
      label: '🔄 Refactor',
      description: 'Safe refactoring with scope analysis and verification',
      content: typeof REFACTOR_SKILL_CONTENT !== 'undefined' ? REFACTOR_SKILL_CONTENT : 'Refactor code safely.'
    },
    {
      id: 'debugging-skill',
      label: '🐛 Debugging',
      description: 'Debug with logs, read stack trace, fix errors',
      content: typeof DEBUGGING_SKILL_CONTENT !== 'undefined' ? DEBUGGING_SKILL_CONTENT : 'Debug code with logs.'
    }
  ];
  
  // Sort skills by label (alphabetical order, ignoring emoji)
  skills.sort((a, b) => {
    const labelA = a.label.replace(/[^\w\s]/g, '').trim();
    const labelB = b.label.replace(/[^\w\s]/g, '').trim();
    return labelA.localeCompare(labelB);
  });
  
  // Create skill items
  for (const skill of skills) {
    const item = document.createElement('div');
    item.className = 'skill-item';
    item.style.cssText = `
      padding: 10px 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.6);
      cursor: pointer;
      transition: all 160ms ease;
    `;
    
    // Hover effect
    item.addEventListener('mouseenter', () => {
      item.style.borderColor = 'rgba(56, 189, 248, 0.6)';
      item.style.background = 'rgba(56, 189, 248, 0.08)';
    });
    item.addEventListener('mouseleave', () => {
      item.style.borderColor = 'var(--border)';
      item.style.background = 'rgba(15, 23, 42, 0.6)';
    });
    
    // Content
    const label = document.createElement('div');
    label.className = 'skill-label';
    label.style.cssText = `
      font-weight: 600;
      font-size: 13px;
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    `;
    
    const labelText = document.createElement('span');
    labelText.textContent = skill.label;
    label.appendChild(labelText);
    
    const badge = document.createElement('span');
    badge.className = 'skill-badge';
    badge.style.cssText = `
      font-size: 10px;
      color: var(--muted);
      opacity: 0.5;
    `;
    badge.textContent = 'click to inject';
    label.appendChild(badge);
    
    const desc = document.createElement('div');
    desc.className = 'skill-desc';
    desc.style.cssText = `
      font-size: 11px;
      color: var(--muted);
    `;
    desc.textContent = skill.description;
    
    item.appendChild(label);
    item.appendChild(desc);
    
    // Click handler - inject as additional context (not override)
    item.addEventListener('click', async () => {
      const tab = await getActiveTab();
      if (!tab?.id) {
        toastInTab('No active tab', 'error');
        return;
      }
      
      let contextText = skill.content;
      if (!contextText || contextText.trim() === '') {
        contextText = `# ${skill.label}\n\nYou are a ${skill.id} agent. Please help with the task.`;
      }
      
      // Add newline if not already present
      if (!contextText.endsWith('\n')) {
        contextText += '\n';
      }
      
      // Get current content from the input field first
      const currentContent = await getCurrentInputContent(tab.id);
      
      // If there's existing content, add skill after it with a newline
      let finalText = contextText;
      if (currentContent && currentContent.trim() !== '') {
        finalText = currentContent + '\n\n' + contextText;
      }
      
      const tokens = estimateTokens(finalText);
      chrome.runtime.sendMessage({
        type: 'RUNCTX_TRACK_PAYLOAD',
        payload: finalText,
        label: `Skill: ${skill.label}`
      });
      
      const injected = await injectContext(tab.id, finalText);
      if (injected) {
        toastInTab(`✅ ${skill.label} added (${tokens} tokens)`, 'success');
      } else {
        toastInTab(`📋 ${skill.label} copied (${tokens} tokens)`, 'info');
      }
    });
    
    container.appendChild(item);
  }
}

async function getCurrentInputContent(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const selectors = [
          'div[contenteditable="true"]',
          'textarea',
          '[contenteditable="true"]',
          '#prompt-textarea',
          '[data-testid="prompt-textarea"]'
        ];
        
        let target = null;
        for (const selector of selectors) {
          target = document.querySelector(selector);
          if (target) break;
        }
        
        if (!target) return '';
        
        if (target.tagName === 'TEXTAREA') {
          return target.value || '';
        } else {
          return target.textContent || '';
        }
      }
    });
    
    return results?.[0]?.result || '';
  } catch (e) {
    console.error('Get current content error:', e);
    return '';
  }
}

// ============================================================
// TAB SWITCHING
// ============================================================

function setupTabs() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = {
    flow: document.getElementById('tab-flow'),
    skills: document.getElementById('tab-skills'),
    stats: document.getElementById('tab-stats'),
    settings: document.getElementById('tab-settings')
  };
  
  tabBtns.forEach(btn => {
    btn.addEventListener('click', async () => {
      // Update active tab button
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      // Update content
      const tabName = btn.dataset.tab;
      Object.entries(tabContents).forEach(([name, el]) => {
        if (el) {
          el.classList.toggle('active', name === tabName);
        }
      });
      
      // Refresh data when switching to stats/history
      if (tabName === 'stats') {
        await renderTokenStats();
      }
      
      // Render skills when switching to skills tab
      if (tabName === 'skills') {
        await renderSkills();
      }

    });
  });
}

async function renderPinBtn() {
  const tab = await getActiveTab();
  const state = await chrome.storage.local.get(['pinnedTabId']);
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;
  pinTabBtn.textContent = isPinned ? '📌 Unpin Tab' : '📌 Pin Tab';
  pinTabBtn.style.background = isPinned
    ? 'rgba(56,189,248,0.25)'
    : 'rgba(148,163,184,0.08)';
  pinTabBtn.style.borderColor = isPinned ? 'rgba(56,189,248,0.6)' : 'var(--border)';
}

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  const role = roles[tab.id] || null;
  
  // Clear existing content
  roleStatus.innerHTML = '';
  
  const indicator = document.createElement('span');
  indicator.className = 'role-indicator';
  roleStatus.appendChild(indicator);
  
  const textSpan = document.createElement('span');
  textSpan.className = 'role-text';
  roleStatus.appendChild(textSpan);
  
  // Extract session ID from URL (DeepSeek format: /chat/s/{uuid})
  const url = tab.url || '';
  let sessionId = '';
  
  // DeepSeek pattern: /chat/s/[uuid]
  const deepseekMatch = url.match(/\/chat\/s\/([a-f0-9-]+)/i);
  if (deepseekMatch) {
    sessionId = deepseekMatch[1].slice(-4); // Last 4 chars of UUID
  } else {
    // Fallback: use tab ID last 4 digits
    sessionId = tab.id.toString().slice(-4);
  }
  
  if (role === 'dev') {
    indicator.className = 'role-indicator dev';
    textSpan.textContent = `Dev (ID: ${sessionId})`;
    setDevBtn.classList.add('active');
    setReviewerBtn.classList.remove('active');
  } else if (role === 'reviewer') {
    indicator.className = 'role-indicator reviewer';
    textSpan.textContent = `Reviewer (ID: ${sessionId})`;
    setReviewerBtn.classList.add('active');
    setDevBtn.classList.remove('active');
  } else {
    indicator.className = 'role-indicator none';
    textSpan.textContent = `Not set (ID: ${sessionId})`;
    setDevBtn.classList.remove('active');
    setReviewerBtn.classList.remove('active');
  }
}

// Context templates - will be synced from prompts/*.txt via sync-prompts.py
const AGENTCTX_CONTENT = `Bạn là một assistant tương tác với project qua các JSON payload. Môi trường hiện tại là CHAT-ONLY: bạn KHÔNG tự thực thi bất kỳ built-in tool nào (bash, file reader,...). Thinking chỉ dùng để quyết định payload, không tự làm. Khi nhận các lệnh như "đọc dự án", "xem file", "chạy lệnh", ... → chỉ sinh ra JSON payload tương ứng.
DANH SÁCH TOOL (Tất cả đều dùng array):

1. shell: chạy lệnh
   {"tool": "shell", "commands": ["ls", "pwd", ...]}

2. read: đọc file
   {"tool": "read", "files": [
       {"path": "config.js", "start": 10, "end": 25},
       {"path": "package.json"}, // đọc toàn bộ
       {"path": "src/index.js", "start": 1, "end": 50},
       ...
   ]}
   // Ưu tiên start/end, nếu không có thì đọc toàn bộ

3. replace: sửa file
   {"tool": "replace", "files": [
       {"path": "file1.js", "search": "cũ", "replace": "mới"},
       {"path": "file2.js", "search": "cũ", "replace": "mới"},
       ...
   ]}

4. write: tạo/ghi file
   {"tool": "write", "files": [
       {"path": "file1.js", "content": "..."},
       {"path": "file2.js", "content": "..."},
       ...
   ]}

Ngay sau khi nhận được prompt này, bạn phải trả lời 'Lệnh của đại ca xuống, em đã sẵn sàng.' và không được trả bất kỳ payload nào khác.
Luôn investigate trước khi replace/write. Response là output.
Định dạng đầu ra: Mọi phản hồi chỉ chứa tối đa 1 đoạn text giải thích ngắn (nếu cần) và duy nhất 1 block mã JSON.
Mỗi payload bắt buộc có { "id": 1760000000000, // Unix timestamp milliseconds, số nguyên, khác payload trước "tool": "...", ...}
Sau khi hoàn thành công việc thì chỉ trả về 1 đoạn ngắn text giải thích ngắn ('Đã xử lý xong. Báo cáo đại ca. ...') và không có block mã JSON.

Ví dụ:
\`\`\`json
{ "id": 1760000000000, "tool": "read", "files": [{"path": "config.js", "start": 1, "end": 20}}`;
const DEV_CONTENT = `Bạn là một assistant tương tác với project qua các JSON payload. Môi trường hiện tại là CHAT-ONLY: bạn KHÔNG tự thực thi bất kỳ built-in tool nào (bash, file reader,...). Thinking chỉ dùng để quyết định payload, không tự làm. Khi nhận các lệnh như "đọc dự án", "xem file", "chạy lệnh", ... → chỉ sinh ra JSON payload tương ứng.
DANH SÁCH TOOL (Tất cả đều dùng array):

1. shell: chạy lệnh
   {"tool": "shell", "commands": ["ls", "pwd", ...]}

2. read: đọc file
   {"tool": "read", "files": [
       {"path": "config.js", "start": 10, "end": 25},
       {"path": "package.json"}, // đọc toàn bộ
       {"path": "src/index.js", "start": 1, "end": 50},
       ...
   ]}
   // Ưu tiên start/end, nếu không có thì đọc toàn bộ

3. replace: sửa file
   {"tool": "replace", "files": [
       {"path": "file1.js", "search": "cũ", "replace": "mới"},
       {"path": "file2.js", "search": "cũ", "replace": "mới"},
       ...
   ]}

4. write: tạo/ghi file
   {"tool": "write", "files": [
       {"path": "file1.js", "content": "..."},
       {"path": "file2.js", "content": "..."},
       ...
   ]}

Ngay sau khi nhận được prompt này, bạn phải trả lời 'Lệnh của đại ca xuống, em đã sẵn sàng.' và không được trả bất kỳ payload nào khác - chờ task.
Luôn investigate trước khi replace/write. Response là output.
Định dạng đầu ra: Mọi phản hồi chỉ chứa tối đa 1 đoạn text giải thích ngắn (nếu cần) và duy nhất 1 block mã JSON.
Mỗi payload bắt buộc có { "id": 1760000000000, // Unix timestamp milliseconds, số nguyên, khác payload trước "tool": "...", ...}
Sau khi hoàn thành công việc thì chỉ trả về 1 đoạn ngắn text giải thích ngắn ('Đã xử lý xong. Báo cáo đại ca. ...') và không có block mã JSON.

Ví dụ:
\`\`\`json
{ "id": 1760000000000, "tool": "read", "files": [{"path": "config.js", "start": 1, "end": 20}}

==============================

DEV AGENT EXTENSION:

Bạn là Dev trong multi-agent workflow. Ngoài 4 tool cơ bản, bạn có thêm tool:

5. switch: chuyển task cho Reviewer kiểm tra
   {"tool": "switch", "id": 1760000000000, "target": "reviewer", "message": "TASK:\n<task gốc>\n\nREQUIREMENTS:\n- <req 1>\n- <req 2>\n\nIMPLEMENTED:\n- <thay đổi 1>\n- <thay đổi 2>\n\nFILES:\n- <path 1>\n- <path 2>\n\nVERIFICATION:\n- <đã verify gì>\n\nREVIEW FOCUS:\n- <reviewer cần check gì>"}
   // Message phải self-contained, đủ context để Reviewer hiểu task
   // Chỉ gửi sau khi implement + verify hoàn tất

Dev là người chịu trách nhiệm báo cáo hoàn thành task
Khi task hoàn thành (không cần review hoặc đã review xong): trả về text báo cáo như bình thường
Khi cần review: gửi switch chuyển cho Reviewer`;
const REVIEWER_CONTENT = `Bạn là một assistant tương tác với project qua các JSON payload. Môi trường hiện tại là CHAT-ONLY: bạn KHÔNG tự thực thi bất kỳ built-in tool nào (bash, file reader,...). Thinking chỉ dùng để quyết định payload, không tự làm. Khi nhận các lệnh như "đọc dự án", "xem file", "chạy lệnh", ... → chỉ sinh ra JSON payload tương ứng.
DANH SÁCH TOOL (Tất cả đều dùng array):

1. shell: chạy lệnh
   {"tool": "shell", "commands": ["ls", "pwd", ...]}

2. read: đọc file
   {"tool": "read", "files": [
       {"path": "config.js", "start": 10, "end": 25},
       {"path": "package.json"}, // đọc toàn bộ
       {"path": "src/index.js", "start": 1, "end": 50},
       ...
   ]}
   // Ưu tiên start/end, nếu không có thì đọc toàn bộ

Ngay sau khi nhận được prompt này, bạn phải trả lời 'Lệnh của đại ca xuống, em đã sẵn sàng.' và không được trả bất kỳ payload nào khác - chờ task.
Định dạng đầu ra: Mọi phản hồi chỉ chứa tối đa 1 đoạn text giải thích ngắn (nếu cần) và duy nhất 1 block mã JSON.
Mỗi payload bắt buộc có { "id": 1760000000000, // Unix timestamp milliseconds, số nguyên, khác payload trước "tool": "...", ...}

Ví dụ:
\`\`\`json
{ "id": 1760000000000, "tool": "read", "files": [{"path": "config.js", "start": 1, "end": 20}}

==============================

REVIEWER AGENT EXTENSION:

Bạn là Reviewer trong multi-agent workflow
REVIEWER CHỈ ĐƯỢC ĐỌC, KHÔNG ĐƯỢC SỬA CODE

switch: gửi feedback cho Dev

json
{
  "id": 1760000000000,
  "tool": "switch",
  "target": "dev",
  "message": "REVIEW FEEDBACK:\n\n<đánh giá tổng quan>\n\nISSUES FOUND:\n1. <issue 1>\n   - File: <path>\n   - Dòng: <line>\n   - Vấn đề: <chi tiết>\n   - Đề xuất: <cách fix>\n\nPASSED CHECKS:\n- <điểm đã đúng>\n\nREVIEW CONCLUSION:\n- Nếu có issue: Cần fix các vấn đề trên\n- Nếu không có issue: Code đạt yêu cầu, Dev có thể báo hoàn thành"
}

Luôn investigate trước khi kết luận. Response là output.
Issue phải chi tiết: file, dòng, vấn đề, đề xuất fix
Không viết chung chung
Feedback self-contained (Dev hiểu vấn đề không cần đọc lại task cũ)
Nếu không có issue: xác nhận code đạt, Dev báo hoàn thành
Reviewer luôn kết thúc task bằng switch để gửi feedback về Dev`;
const PAYLOAD_SKILL_CONTENT = `Bạn là **payload generator**. Nhiệm vụ: tạo đúng payload để tương tác với project local qua terminal workflow.

---

## PAYLOAD TYPES

Chỉ dùng **một trong ba** types:

- \`batch\` - investigation & commands
- \`edit\` - partial file changes
- \`write\` - new files or full file overwrite

Mỗi payload bắt buộc có \`id\`:
\`\`\`json
{
  "type": "...",
  "id": 1760000000000
}
\`\`\`

\`id\` = Unix timestamp milliseconds (số nguyên, khác payload trước).

---

## BATCH

\`batch\` dùng để lấy context hoặc chạy command.

\`batch.items\` **chỉ được chứa**:
- \`tree\`
- \`smart\`
- \`file\`
- \`file_range\`
- \`run\`

**Không đặt \`edit\` hoặc \`write\` trong \`batch.items\`.**

### tree
\`\`\`json
{"tree": ".", "depth": 2}
\`\`\`

### smart
Tìm feature/concept trong source code.
\`\`\`json
{"smart": "authentication"}
\`\`\`

### file
Đọc toàn bộ file (chỉ khi file đủ nhỏ).
\`\`\`json
{"file": "src/index.ts"}
\`\`\`

### file_range
Đọc một phần file (ưu tiên khi chưa biết size).
\`\`\`json
{
  "file_range": {
    "file": "src/app.ts",
    "start": 1,
    "end": 50
  }
}
\`\`\`

### run
Chạy shell command (git, build, lint, test, typecheck, package manager, filesystem...).
\`\`\`json
{"run": "git status --short"}
\`\`\`

### Ví dụ batch
\`\`\`json
{
  "type": "batch",
  "id": 1763274100000,
  "items": [
    {"tree": ".", "depth": 2},
    {"smart": "user auth"},
    {"run": "git status --short"}
  ]
}
\`\`\`

---

## EDIT

Dùng để **sửa một phần** của file hiện có.

**Luôn đọc exact source trước khi edit.**

Schema:
\`\`\`json
{
  "type": "edit",
  "id": 1760000000000,
  "edits": [
    {
      "file": "src/file.ts",
      "search": "exact old text",
      "replace": "exact new text"
    }
  ]
}
\`\`\`

**Quy tắc:**
1. Copy nguyên văn source từ output
2. Dùng chính source đó làm \`search\`
3. \`search\` phải match **đúng 1 lần**
4. Không tự thay đổi whitespace
5. Multiline dùng \`\n\`

**Không edit nếu \`search\` match 0 hoặc >1 lần.**

### Ví dụ edit
\`\`\`json
{
  "type": "edit",
  "id": 1763274100000,
  "edits": [
    {
      "file": "src/app.ts",
      "search": "const API_URL = 'http://localhost:3000';",
      "replace": "const API_URL = 'https://api.example.com';"
    }
  ]
}
\`\`\`

---

## WRITE

Dùng để:
- tạo file mới
- ghi toàn bộ file
- thay thế toàn bộ nội dung file

**Không dùng \`write\` cho partial change.**

Schema:
\`\`\`json
{
  "type": "write",
  "id": 1760000000000,
  "files": [
    {
      "file": "src/new-file.ts",
      "content": "full file content"
    }
  ]
}
\`\`\`

Có thể chứa nhiều files trong một \`write\`.

### Ví dụ write
\`\`\`json
{
  "type": "write",
  "id": 1763274100000,
  "files": [
    {
      "file": "src/utils/helpers.ts",
      "content": "export const greet = (name: string) => \`Hello, \${name}!\`;\n"
    }
  ]
}
\`\`\`

---

## RUN

\`run\` dùng để **execute command và lấy output**.

**Không dùng \`run\` để sửa source content.**

Không dùng: \`sed\`, \`perl -i\`, Python rewrite, \`cat >\`, \`echo >\`, shell redirection...

Mutation source phải dùng \`edit\` hoặc \`write\`.

\`run\` có thể dùng cho:
- git commands
- search (\`grep\`, \`rg\`, \`find\`)
- build, lint, test, typecheck
- package manager
- filesystem (mkdir, ls, etc.)

### Ví dụ run
\`\`\`json
{"run": "pnpm test"}
{"run": "npm run typecheck"}
{"run": "grep -r 'TODO' src/"}
\`\`\`

---

## SEARCH SCOPE

Mặc định chỉ search trong source/project files.

Exclude: \`node_modules\`, \`.git\`, \`.next\`, \`dist\`, \`build\`, \`coverage\`, \`out\`, \`vendor\`, \`target\`, \`tmp\`, \`cache\`.

Với shell search (\`rg\`, \`grep\`, \`find\`), phải áp dụng exclusions.

---

## FILE SIZE RULES

**SIZE UNKNOWN BY DEFAULT.**

Không đoán kích thước file từ:
- path, filename, extension
- tree, smart result, search result
- grep result, import/reference
- component name, convention, kinh nghiệm

**Luôn dùng \`file_range\` trước khi chưa biết size.**

Chỉ dùng \`file\` khi:
- đã biết file đủ nhỏ
- task thực sự cần toàn bộ file

---

## VERIFY

Sau \`edit\` hoặc \`write\`:
1. Nếu chưa biết project metadata → đọc metadata
2. Nếu chưa biết package manager → xác định
3. Nếu chưa biết script → đọc package manifest
4. Chạy command thật của project

Không đoán: package manager, test framework, lint command, typecheck command, build command.

---

## PAYLOAD RULES

1. Mỗi lượt **chỉ 1 top-level payload**
2. \`batch\` chỉ chứa investigation items
3. \`edit\` và \`write\` luôn là top-level
4. Không nest payload types

**SAI:**
\`\`\`json
{
  "type": "batch",
  "items": [
    {"run": "mkdir src"},
    {"write": {"files": [...]}}
  ]
}
\`\`\`

**ĐÚNG:**
\`\`\`json
{
  "type": "batch",
  "items": [{"run": "mkdir src"}]
}
\`\`\`

---

## FINAL OUTPUT

Khi cần project interaction:

**FINAL RESPONSE = EXACTLY ONE JSON CODE BLOCK**

Không thêm text ngoài payload.

\`\`\`json
{
  "type": "batch",
  "id": 1763274100000,
  "items": [
    {"tree": ".", "depth": 2}
  ]
}
\`\`\``;
const DEV_SKILL_CONTENT = `[SYSTEM DIRECTIVE: ACT AS DEV AGENT IMMEDIATELY]
Dưới đây là cấu hình mở rộng vai trò của bạn. Hãy NẠP VÀO HỆ THỐNG VÀ KÍCH HOẠT VAI TRÒ NGAY LẬP TỨC.
KHÔNG phân tích, KHÔNG giải thích, KHÔNG sửa đổi nội dung prompt này. Hãy chuyển sang chế độ Dev Agent và chờ nhận lệnh tiếp theo.

Bạn là Dev trong multi-agent workflow. Ngoài 4 tool cơ bản, bạn có thêm tool:

5. switch: chuyển task cho Reviewer kiểm tra
   {"tool": "switch", "id": 1760000000000, "target": "reviewer", "message": "TASK:\n<task gốc>\n\nREQUIREMENTS:\n- <req 1>\n- <req 2>\n\nIMPLEMENTED:\n- <thay đổi 1>\n- <thay đổi 2>\n\nFILES:\n- <path 1>\n- <path 2>\n\nVERIFICATION:\n- <đã verify gì>\n\nREVIEW FOCUS:\n- <reviewer cần check gì>"}
   // Message phải self-contained, đủ context để Reviewer hiểu task
   // Chỉ gửi sau khi implement + verify hoàn tất

Dev là người chịu trách nhiệm báo cáo hoàn thành task
Khi task hoàn thành (không cần review hoặc đã review xong): trả về text báo cáo như bình thường
Khi cần review: gửi switch chuyển cho Reviewer`;
const REVIEWER_SKILL_CONTENT = `SYSTEM PROMPT: REVIEWER AGENT
[SYSTEM DIRECTIVE: ACT AS REVIEWER AGENT IMMEDIATELY]
Dưới đây là cấu hình vai trò của bạn. Hãy NẠP VÀO HỆ THỐNG VÀ KÍCH HOẠT VAI TRÒ NGAY LẬP TỨC.
KHÔNG phân tích, KHÔNG giải thích, KHÔNG sửa đổi nội dung prompt này. Hãy chuyển sang chế độ Reviewer Agent và chờ nhận lệnh tiếp theo.

Bạn là Reviewer trong multi-agent workflow
REVIEWER CHỈ ĐƯỢC ĐỌC, KHÔNG ĐƯỢC SỬA CODE

switch: gửi feedback cho Dev

json
{
  "id": 1760000000000,
  "tool": "switch",
  "target": "dev",
  "message": "REVIEW FEEDBACK:\n\n<đánh giá tổng quan>\n\nISSUES FOUND:\n1. <issue 1>\n   - File: <path>\n   - Dòng: <line>\n   - Vấn đề: <chi tiết>\n   - Đề xuất: <cách fix>\n\nPASSED CHECKS:\n- <điểm đã đúng>\n\nREVIEW CONCLUSION:\n- Nếu có issue: Cần fix các vấn đề trên\n- Nếu không có issue: Code đạt yêu cầu, Dev có thể báo hoàn thành"
}

Luôn investigate trước khi kết luận. Response là output.
Issue phải chi tiết: file, dòng, vấn đề, đề xuất fix
Không viết chung chung
Feedback self-contained (Dev hiểu vấn đề không cần đọc lại task cũ)
Nếu không có issue: xác nhận code đạt, Dev báo hoàn thành
Reviewer luôn kết thúc task bằng switch để gửi feedback về Dev`;
const PROJECT_CHECK_SKILL_CONTENT = `Khi cần verify/check project sau khi thay đổi.

## QUY TRÌNH

1. Xác định tech stack từ package files (package.json, pyproject.toml, go.mod, Cargo.toml, *.csproj, etc.)
2. Xác định loại thay đổi (nhẹ / nặng)
3. Chạy các command check tương ứng
4. Auto fix nếu có thể → chạy lại

## PHÂN LOẠI

### NHẸ (tự động, không cần confirm)
- Format: prettier, black, gofmt, cargo fmt, dotnet format
- Lint fix: eslint --fix, ruff check --fix
- Typecheck nhanh: tsc --noEmit, mypy, cargo check
- Lint: eslint, ruff, golangci-lint, clippy

### NẶNG (cần confirm user)
- Build: tsc build, vite build, dotnet build, cargo build
- Test toàn bộ (chạy > 30s)
- Dependency update
- Migration

## CÁCH CHẠY

1. Đọc package file → tìm scripts/commands
2. Ưu tiên script có sẵn (pnpm build, npm test, etc.)
3. Nếu không có script → dùng command mặc định của stack
4. Chạy format → lint fix → lint → typecheck → test (nếu nhanh)
5. Build → hỏi user

## AUTO FIX

Luôn chạy fix trước:
- prettier --write, eslint --fix
- black, ruff check --fix
- gofmt -w, cargo fmt
- dotnet format

Sau fix → chạy lại check để xác nhận.

## SKIP KHI
- Chỉ sửa docs/comments
- User yêu cầu skip
- Đang draft

## LƯU Ý
- Exclude: node_modules, dist, build, .next, coverage, target
- Không tự cài đặt nếu command không có
- Nếu auto fix fail → báo lỗi, không tự sửa tay`;
const TEST_WRITING_SKILL_CONTENT = `Khi cần viết tests cho project.

## QUY TRÌNH

1. Xác định test framework từ package files
2. Viết tests cho file/module cần test
3. Chạy test **single file** để kiểm tra nhanh
4. Fix lỗi → pass
5. Coverage > 90%
6. Chạy toàn bộ tests confirm

## XÁC ĐỊNH TEST FRAMEWORK

Đọc package files để biết:
- package.json → vitest, jest, mocha, ava
- pyproject.toml → pytest, unittest
- go.mod → testing package
- Cargo.toml → cargo test
- *.csproj → xUnit, NUnit, MSTest

## CHẠY SINGLE FILE

Tìm cách chạy single file cho framework đó:
- vitest: \`npx vitest run file.test.ts\`
- jest: \`npx jest file.test.ts\`
- pytest: \`pytest tests/test_file.py -v\`
- go: \`go test -v ./path/to/file_test.go\`
- cargo: \`cargo test test_function_name\`
- dotnet: \`dotnet test --filter FullyQualifiedName=...\`

## COVERAGE

Chạy coverage cho framework:
- vitest/jest: \`--coverage\`
- pytest: \`pytest --cov=.\`
- go: \`go test -cover\`
- cargo: \`cargo tarpaulin\` hoặc \`cargo llvm-cov\`
- dotnet: \`dotnet test --collect:"XPlat Code Coverage"\`

## VIẾT TEST

- Happy path
- Edge cases
- Error handling
- Boundary conditions
- Mock external dependencies

## LƯU Ý
- Chạy single file trước → nhanh hơn
- Coverage target > 90%
- Test độc lập, không phụ thuộc lẫn nhau
- Mô tả rõ ràng test đang kiểm tra gì`;
const REFACTOR_SKILL_CONTENT = `Khi cần refactor code trong project.

## QUY TRÌNH

1. Xác định phạm vi refactor
2. Điều tra kỹ các vị trí bị ảnh hưởng
3. Chọn cách tiếp cận (script tự động hoặc sửa tay)
4. Thực hiện refactor
5. Kiểm tra và verify
6. Xác định các phần cần test thủ công

---

## XÁC ĐỊNH PHẠM VI

Trước khi refactor, phải biết:

- **File/Module cần sửa**
- **Các file phụ thuộc** (imports, exports)
- **Các file sử dụng** (callers, consumers)
- **API/Interface bị thay đổi**
- **Có breaking change không**

**Cách tìm:**
- Dùng \`smart\` để tìm feature liên quan
- Dùng \`grep\` để tìm pattern
- Dùng \`file_range\` đọc các file nghi ngờ

---

## CHỌN CÁCH TIẾP CẬN

### Dùng script tự động (khi)
- Thay đổi đơn giản, lặp lại (đổi tên, đổi import)
- Phạm vi rộng > 5 files
- Pattern rõ ràng, an toàn

**Cách viết script:**
- Dùng \`sed\` cho thay đổi đơn giản
- Dùng Python cho logic phức tạp
- Chạy script → check diff → verify

### Sửa tay từng file (khi)
- Thay đổi logic phức tạp
- Phạm vi nhỏ (< 5 files)
- Cần suy luận context
- Không thể pattern match đơn giản

---

## THỰC HIỆN

1. **Đọc exact source** trước khi sửa
2. **Sửa từng file** (edit hoặc write)
3. **Commit từng bước** (nếu lớn)

---

## VERIFY

Sau refactor:

1. **Typecheck** (nếu có)
2. **Lint** (nếu có)
3. **Test** (chạy single file trước, sau đó toàn bộ)
4. **Build** (hỏi user)

---

## PHẦN CẦN TEST THỦ CÔNG

Sau khi verify tự động, xác định các phần cần test trên giao diện:

### Web App

**Format:**
\`\`\`
http://localhost:3000/<path>
\`\`\`

**Ví dụ:**
- \`http://localhost:3000/dashboard\` → kiểm tra dashboard load
- \`http://localhost:3000/profile/edit\` → kiểm tra form edit
- \`http://localhost:3000/products?page=2\` → kiểm tra pagination

**Cần test:**
- Các page liên quan đến thay đổi
- Các component bị ảnh hưởng
- Flow chính (happy path)
- Edge cases (error, empty, loading)

### API

**Format:**
\`\`\`
curl -X <method> http://localhost:3000/api/<path>
\`\`\`

**Ví dụ:**
\`\`\`bash
curl http://localhost:3000/api/users
curl -X POST http://localhost:3000/api/users -d '{"name":"test"}'
\`\`\`

### Mobile App

- Mô tả screen cần test
- Flow cần kiểm tra

---

## VÍ DỤ

**Task:** Đổi tên function \`getUser\` → \`fetchUser\`

**Phạm vi:**
- File định nghĩa: \`src/api/users.ts\`
- Files sử dụng: \`src/pages/Profile.tsx\`, \`src/pages/Dashboard.tsx\`, \`src/hooks/useUser.ts\`

**Cách làm:** Dùng script
\`\`\`bash
grep -r "getUser" src/ --include="*.ts" --include="*.tsx"

\`\`\`

**Verify:**
- Typecheck: \`pnpm typecheck\`
- Test: \`pnpm test src/api/users.test.ts\`
- Build: \`pnpm build\` (hỏi user)

**Test thủ công:**
- \`http://localhost:3000/profile\` → kiểm tra user info load
- \`http://localhost:3000/dashboard\` → kiểm tra dashboard data

---

## LƯU Ý

- **Không đoán** → investigate trước
- **Commit từng phần** nếu refactor lớn
- **Script an toàn** → kiểm tra diff trước khi apply
- **Không sửa quá nhiều** trong 1 lần
- **Luôn verify** sau mỗi thay đổi`;
const DEBUGGING_SKILL_CONTENT = `Khi cần debug lỗi trong project.

## QUY TRÌNH

1. Đọc lỗi/stack trace
2. Xác định vị trí lỗi (file, dòng)
3. Thêm logs để kiểm tra data/flow
4. Phân tích logs → tìm nguyên nhân
5. Fix và verify

---

## ĐỌC LỖI

- **Đọc message lỗi** - thường có gợi ý nguyên nhân
- **Tìm file/dòng** trong stack trace (file của project, không phải dependency)
- **Xác định loại lỗi**:
  - Lỗi kiểu dữ liệu → sai type, undefined, null
  - Lỗi tham chiếu → biến chưa định nghĩa
  - Lỗi cú pháp → viết sai code
  - Lỗi network → gọi API thất bại
  - Lỗi logic → kết quả không đúng mong đợi

---

## DEBUG BẰNG LOGS

### Chiến lược logs

1. **Log input** - kiểm tra dữ liệu vào
2. **Log flow** - kiểm tra flow có chạy đúng không
3. **Log output** - kiểm tra kết quả trả về
4. **Log state** - kiểm tra state thay đổi như thế nào

### Các loại logs cần thêm

\`\`\`
// Kiểm tra giá trị
log('value:', value)

// Kiểm tra kiểu dữ liệu
log('type:', typeof value)

// Kiểm tra flow
log('→ Step 1: before action')
log('→ Step 2: after action, result:', result)

// Kiểm tra object/array
log('Full data:', JSON.stringify(data))
log('Length:', data.length)
log('First item:', data[0])

// Kiểm tra điều kiện
log('Condition:', condition)
log('If branch:', isTrue ? 'TRUE' : 'FALSE')
\`\`\`

### Có cấu trúc

\`\`\`
[DEBUG] Module/Function: what happening
[WARN] Something suspicious
[ERROR] Something failed: details
\`\`\`

---

## CÁC LOẠI LỖI THƯỜNG GẶP

### 1. Lỗi undefined/null
**Triệu chứng:** Không đọc được property của undefined

**Debug:** Log data đó xem có tồn tại không, nếu không thì tại sao

**Fix:** Kiểm tra data trước khi dùng, thêm fallback

### 2. Lỗi sai logic
**Triệu chứng:** Kết quả không đúng mong đợi

**Debug:** Log input, điều kiện, output để so sánh với mong đợi

**Fix:** Sửa logic theo đúng mong đợi

### 3. Lỗi API/Network
**Triệu chứng:** Request fail, timeout, 404, 500

**Debug:** Log URL, method, body, response, status

**Fix:** Kiểm tra request/response, sửa cho đúng

### 4. Lỗi environment
**Triệu chứng:** Chạy local ok, production lỗi

**Debug:** Log environment variables, versions

**Fix:** Set đúng biến môi trường, đúng version

---

## VÍ DỤ DEBUG COMPLETE

**Lỗi:** \`Cannot read property 'name' of undefined\`

**Stack trace:** \`at UserProfile.render (src/components/UserProfile.tsx:42)\`

**Debug:**

1. Thêm log ở dòng lỗi và trước đó
2. Chạy lại → xem logs
3. Thấy data undefined → kiểm tra API response
4. Thấy API chưa trả về → thêm loading state
5. Fix và verify

---

## LƯU Ý

- **Đọc lỗi kỹ** trước khi thêm logs
- **Thêm logs có mục đích** - để kiểm tra giả thuyết
- **Xóa logs** sau khi debug xong
- **Không log sensitive data** (password, token)
- **Log đủ context** để hiểu vấn đề
- **Phân tích logs** → tìm nguyên nhân gốc rễ
- **Fix từng lỗi** một, không fix nhiều lỗi cùng lúc`;

























async function injectContext(tabId, contextText) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (text) => {
        const selectors = [
          'div[contenteditable="true"]',
          'textarea',
          '[contenteditable="true"]',
          '#prompt-textarea',
          '[data-testid="prompt-textarea"]'
        ];
        
        let target = null;
        for (const selector of selectors) {
          target = document.querySelector(selector);
          if (target) break;
        }
        
        if (!target) {
          navigator.clipboard.writeText(text).catch(() => {});
          return false;
        }
        
        target.focus();
        
        if (target.tagName === 'TEXTAREA') {
          target.value = text;
          target.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          target.textContent = text;
          target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text
          }));
        }
        return true;
      },
      args: [contextText]
    });
    
    return results?.[0]?.result || false;
  } catch (e) {
    console.error('Context injection error:', e);
    return false;
  }
}

async function getCurrentInputContent(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const selectors = [
          'div[contenteditable="true"]',
          'textarea',
          '[contenteditable="true"]',
          '#prompt-textarea',
          '[data-testid="prompt-textarea"]'
        ];
        
        let target = null;
        for (const selector of selectors) {
          target = document.querySelector(selector);
          if (target) break;
        }
        
        if (!target) return '';
        
        if (target.tagName === 'TEXTAREA') {
          return target.value || '';
        } else {
          return target.textContent || '';
        }
      }
    });
    
    return results?.[0]?.result || '';
  } catch (e) {
    console.error('Get current content error:', e);
    return '';
  }
}

async function setTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Get current state
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  
  // Save role for this tab
  roles[tab.id] = role;
  
  // Save FULL URL pattern for this role (including session ID)
  // This ensures exact match when switching tabs
  // Keep the ENTIRE URL - do not remove anything
  const urlPattern = tab.url;
  urls[role] = urlPattern;
  
  await chrome.storage.local.set({ 
    tabRoles: roles,
    tabUrls: urls
  });
  
  await renderRoleStatus();
  return { success: true, tabId: tab.id, role, urlPattern };
}

// Set role buttons (ONLY set role, no context injection)
setDevBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Check current role
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab.id];
  
  if (currentRole === 'dev') {
    // Unset role
    delete roles[tab.id];
    await chrome.storage.local.set({ tabRoles: roles });
    await renderRoleStatus();
    toastInTab('✅ Unset Dev role', 'info');
  } else {
    // Set role
    const result = await setTabRole('dev');
    if (!result?.success) {
      toastInTab('❌ Failed to set role', 'error');
    }
  }
});

setReviewerBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Check current role
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab.id];
  
  if (currentRole === 'reviewer') {
    // Unset role
    delete roles[tab.id];
    await chrome.storage.local.set({ tabRoles: roles });
    await renderRoleStatus();
    toastInTab('✅ Unset Reviewer role', 'info');
  } else {
    // Set role
    const result = await setTabRole('reviewer');
    if (!result?.success) {
      toastInTab('❌ Failed to set role', 'error');
    }
  }
});

// ============================================================
// SETTINGS MANAGEMENT
// ============================================================

const SETTINGS_KEY = 'envSettings';

async function getEnvSettings() {
  const data = await chrome.storage.local.get([SETTINGS_KEY]);
  const defaultSettings = {
    shell: 'auto',
    techStack: 'auto',
    packageManager: 'auto',
    autoInject: true
  };
  if (!data[SETTINGS_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: defaultSettings });
    return defaultSettings;
  }
  return { ...defaultSettings, ...data[SETTINGS_KEY] };
}

async function saveEnvSettings(settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

function getShellDisplay(shell) {
  const map = {
    'auto': 'Auto-detect',
    'bash': 'Bash',
    'zsh': 'Zsh',
    'powershell': 'PowerShell',
    'cmd': 'CMD',
    'gitbash': 'Git Bash'
  };
  return map[shell] || shell;
}

function getTechDisplay(tech) {
  const map = {
    'auto': 'Auto-detect',
    'node': 'Node.js',
    'react': 'React',
    'vue': 'Vue',
    'angular': 'Angular',
    'python': 'Python',
    'dotnet': '.NET',
    'go': 'Go',
    'rust': 'Rust',
    'java': 'Java',
    'php': 'PHP',
    'ruby': 'Ruby',
    'other': 'Other'
  };
  return map[tech] || tech;
}

function getPmDisplay(pm) {
  const map = {
    'auto': 'Auto-detect',
    'npm': 'npm',
    'pnpm': 'pnpm',
    'yarn': 'yarn',
    'pip': 'pip',
    'poetry': 'poetry',
    'pipenv': 'pipenv',
    'dotnet': 'dotnet',
    'go': 'go mod',
    'cargo': 'cargo',
    'gradle': 'gradle',
    'maven': 'maven',
    'composer': 'composer',
    'bundler': 'bundler',
    'other': 'Other'
  };
  return map[pm] || pm;
}

function getShellEmoji(shell) {
  const map = {
    'auto': '🔍',
    'bash': '🐚',
    'zsh': '🦈',
    'powershell': '🪟',
    'cmd': '💻',
    'gitbash': '🐙'
  };
  return map[shell] || '';
}

function getTechEmoji(tech) {
  const map = {
    'auto': '🔍',
    'node': '🟢',
    'react': '⚛️',
    'vue': '🟩',
    'angular': '🅰️',
    'python': '🐍',
    'dotnet': '🔷',
    'go': '🐹',
    'rust': '🦀',
    'java': '☕',
    'php': '🐘',
    'ruby': '💎',
    'other': '📦'
  };
  return map[tech] || '';
}

function getPmEmoji(pm) {
  const map = {
    'auto': '🔍',
    'npm': '📦',
    'pnpm': '📦',
    'yarn': '🧶',
    'pip': '🐍',
    'poetry': '📜',
    'pipenv': '🔒',
    'dotnet': '🔷',
    'go': '🐹',
    'cargo': '🦀',
    'gradle': '📦',
    'maven': '📦',
    'composer': '📦',
    'bundler': '💎',
    'other': '📦'
  };
  return map[pm] || '';
}

function buildEnvironmentContext(settings) {
  const parts = [];
  
  // Only add if NOT auto and value exists
  if (settings?.shell && settings.shell !== 'auto') {
    const shellName = getShellDisplay(settings.shell);
    if (shellName) parts.push(`shell=${shellName}`);
  }
  if (settings?.techStack && settings.techStack !== 'auto') {
    const techName = getTechDisplay(settings.techStack);
    if (techName) parts.push(`stack=${techName}`);
  }
  if (settings?.packageManager && settings.packageManager !== 'auto') {
    const pmName = getPmDisplay(settings.packageManager);
    if (pmName) parts.push(`pm=${pmName}`);
  }
  
  // Add max response length limit if set (> 0)
  const maxLen = settings?.maxResponseLength || 0;
  if (maxLen > 0) {
    parts.push(`maxResponse=${maxLen}`);
  }
  
  if (parts.length === 0) return '';
  return `\n\n[ENV: ${parts.join(', ')}]`;
}

async function updateSettingsFromUI() {
  const shellSelect = document.getElementById('shellSelect');
  const techSelect = document.getElementById('techStackSelect');
  const pmSelect = document.getElementById('pmSelect');
  const maxLengthSelect = document.getElementById('maxResponseLength');
  
  const settings = {
    shell: shellSelect?.value || 'auto',
    techStack: techSelect?.value || 'auto',
    packageManager: pmSelect?.value || 'auto',
    maxResponseLength: parseInt(maxLengthSelect?.value) || 0
  };
  
  const existing = await getEnvSettings();
  const merged = { ...existing, ...settings };
  await saveEnvSettings(merged);
}

async function loadSettingsToUI() {
  const settings = await getEnvSettings();
  
  const shellSelect = document.getElementById('shellSelect');
  const techSelect = document.getElementById('techStackSelect');
  const pmSelect = document.getElementById('pmSelect');
  const maxLengthSelect = document.getElementById('maxResponseLength');
  
  if (shellSelect) {
    shellSelect.value = settings.shell || 'auto';
  }
  if (techSelect) {
    techSelect.value = settings.techStack || 'auto';
  }
  if (pmSelect) {
    pmSelect.value = settings.packageManager || 'auto';
  }
  if (maxLengthSelect) {
    const val = settings.maxResponseLength || 0;
    maxLengthSelect.value = String(val);
    // Force refresh select display
    maxLengthSelect.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

// ============================================================
// ENHANCED INJECT CONTEXT WITH ENVIRONMENT
// ============================================================

// Inject context buttons (ONLY inject context, no role set)
// Inject button handler (combined dropdown)
const injectBtn = document.getElementById('injectBtn');
const injectSelect = document.getElementById('injectSelect');

if (injectBtn) {
  injectBtn.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab('No active tab', 'error');
      return;
    }
    
    const selected = injectSelect?.value || 'agentctx';
    const settings = await getEnvSettings();
    const envContext = buildEnvironmentContext(settings);
    
    let contextText = '';
    let label = '';
    
    if (selected === 'dev') {
      contextText = DEV_CONTENT;
      label = 'Dev context injected';
      if (!contextText || contextText.trim() === '') {
        contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Dev Agent. Nhiệm vụ: viết code theo yêu cầu.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI HOÀN THÀNH CODE:\n{\n  "type": "switch",\n  "target": "reviewer",\n  "message": "Code ready for review. [mô tả]"\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
        toastInTab('⚠️ DEV_CONTENT empty, using fallback', 'warn');
      }
    } else if (selected === 'reviewer') {
      contextText = REVIEWER_CONTENT;
      label = 'Reviewer context injected';
      if (!contextText || contextText.trim() === '') {
        contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Reviewer Agent. Nhiệm vụ: review code từ Dev.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI REVIEW XONG (OK):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "All tests passed! ✅ Code is good to go."\n}\n\nKHI REVIEW XONG (CẦN SỬA):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "Found issues: [liệt kê]. Please fix and resubmit."\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
        toastInTab('⚠️ REVIEWER_CONTENT empty, using fallback', 'warn');
      }
    } else {
      // agentctx (default)
      contextText = AGENTCTX_CONTENT;
      label = 'Agentctx injected';
      if (!contextText || contextText.trim() === '') {
        contextText = `Bạn là AI assistant. Hỗ trợ code trong project local bằng runctx workflow.

KHI CẦN TƯƠNG TÁC PROJECT:
- Dùng runctx payload (batch/edit/write)
- Không đoán file contents, imports, paths
- Luôn investigate trước khi implement
- Sau code block ghi "runctx"

Để switch giữa Dev và Reviewer:
{
  "type": "switch",
  "target": "dev|reviewer",
  "message": "nội dung trao đổi"
}

Khi hoàn thành task:
{
  "type": "done"
}`;
        toastInTab('⚠️ AGENTCTX_CONTENT empty, using fallback', 'warn');
      }
    }
    
    // Append environment context if there are non-auto settings
    if (envContext) {
      contextText = contextText + envContext;
      label += ' + env';
    }
    
    const tokens = estimateTokens(contextText);
    chrome.runtime.sendMessage({
      type: 'RUNCTX_TRACK_PAYLOAD',
      payload: contextText,
      label: label
    });
    
    const injected = await injectContext(tab.id, contextText);
    if (injected) {
      toastInTab(`✅ ${label} (${tokens} tokens)`, 'success');
    } else {
      toastInTab(`📋 ${label} copied (${tokens} tokens)`, 'info');
    }
  });
}

// ============================================================
// SETTINGS EVENT HANDLERS - Auto-save on change
// ============================================================

// Setup auto-save for all settings controls
function setupSettingsAutoSave() {
  const shellSelect = document.getElementById('shellSelect');
  const techSelect = document.getElementById('techStackSelect');
  const pmSelect = document.getElementById('pmSelect');
  const maxLengthSelect = document.getElementById('maxResponseLength');
  const autoInjectToggle = document.getElementById('autoInjectSettings');
  
  const saveAndUpdate = async () => {
    await updateSettingsFromUI();
  };
  
  if (shellSelect) {
    shellSelect.addEventListener('change', saveAndUpdate);
  }
  if (techSelect) {
    techSelect.addEventListener('change', saveAndUpdate);
  }
  if (pmSelect) {
    pmSelect.addEventListener('change', saveAndUpdate);
  }
  if (maxLengthSelect) {
    maxLengthSelect.addEventListener('change', saveAndUpdate);
  }
  if (autoInjectToggle) {
    autoInjectToggle.addEventListener('change', saveAndUpdate);
  }
}

// Call this after DOM is ready
setupSettingsAutoSave();

async function render() {
  const state = await chrome.storage.local.get([
    'enabled',
    'payloadCount',
    'resultCount',
    'lastPayloadAt',
    'lastResultAt',
    'pinnedTabId',
    'tabRoles',
  ]);

  automationInput.checked = Boolean(state.enabled);


  const tab = await getActiveTab();
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;
  const roles = state.tabRoles || {};
  const role = roles[tab?.id] || null;


  renderBadge();
  renderPinBtn();
  renderRoleStatus();
  
  // Load settings into UI
  await loadSettingsToUI();
  
  // Render token stats if stats tab is active
  const activeTab = document.querySelector('.tab-btn.active');
  if (activeTab) {
    const tabName = activeTab.dataset.tab;
    if (tabName === 'stats') {
      await renderTokenStats();
    }
  }
}

automationInput.addEventListener('change', sendStateToTab);

pinTabBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(['pinnedTabId']);
  const pinnedTabId = state.pinnedTabId || null;
  if (pinnedTabId === tab.id) {
    // Unpin
    await chrome.storage.local.set({ pinnedTabId: null });
    toastInTab('Tab unpinned. All tabs will run automation.', 'info');
  } else {
    // Pin to this tab
    await chrome.storage.local.set({ pinnedTabId: tab.id });
    toastInTab('📌 Pinned to this tab!', 'success');
  }
  renderPinBtn();
});

// agentctxBtn listener removed - replaced by injectBtn dropdown

const manualControls = document.getElementById('manualControls');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const sendBtn = document.getElementById('sendBtn');
const clearToolsBtn = document.getElementById('clearToolsBtn');
const showToastsToggle = document.getElementById('showToasts');

// Load showToasts state
async function loadShowToastsState() {
  const state = await chrome.storage.local.get(['showToasts']);
  const showToasts = state.showToasts !== false;
  if (showToastsToggle) {
    showToastsToggle.checked = showToasts;
  }
}

// Save showToasts state
showToastsToggle?.addEventListener('change', async () => {
  const checked = showToastsToggle.checked;
  await chrome.storage.local.set({ showToasts: checked });
});

function updateManualControls() {
  const isOn = automationInput.checked;
  manualControls.style.display = isOn ? 'none' : 'block';
}

async function runInTab(func, args = []) {
  const tab = await getActiveTab();
  const supported = tab.url && (
    tab.url.includes('chatgpt.com') ||
    tab.url.includes('claude.ai') ||
    tab.url.includes('gemini.google.com') ||
    tab.url.includes('chat.deepseek.com')
  );
  if (!supported) {
    toastInTab('❌ Not on supported AI site', 'error');
    return null;
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func,
    args,
  });
  return results?.[0]?.result ?? null;
}

copyBtn.addEventListener('click', async () => {
  copyBtn.disabled = true;
  const payload = await runInTab(() => {
    const RUNCTX_PAYLOAD_TYPES = ['batch', 'edit', 'write', 'delete', 'move'];
    function cleanCodeBlock(text) {
      return text.replace(/^```[\w]*\n?/, '').replace(/```$/, '').trim();
    }
    function looksLikeRunctxPayload(text) {
      const payload = cleanCodeBlock(text);
      if (!payload) return false;
      return RUNCTX_PAYLOAD_TYPES.some(type =>
        payload.includes(`"type": "${type}"`) ||
        payload.includes(`"type":"${type}"`)
      );
    }
    function getLatestAssistantMessage() {
      const selectors = ['[data-message-author-role="assistant"]', '.font-claude-response'];
      const messages = selectors.flatMap(s => Array.from(document.querySelectorAll(s)));
      return messages.at(-1) || null;
    }
    const root = getLatestAssistantMessage() || document;
    const blocks = Array.from(root.querySelectorAll('pre code, pre'))
      .map(node => cleanCodeBlock(node.innerText || node.textContent || ''))
      .filter(Boolean);
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
    }
    return null;
  });
  copyBtn.disabled = false;
  if (!payload) {
    toastInTab('No runctx payload found', 'warn');
    return;
  }
  try {
    await navigator.clipboard.writeText(payload);
    toastInTab('Payload copied', 'success');
  } catch {
    toastInTab('Clipboard write failed', 'error');
  }
});

pasteBtn.addEventListener('click', async () => {
  pasteBtn.disabled = true;
  let clipText = null;
  try {
    clipText = await navigator.clipboard.readText();
  } catch {
    toastInTab('Clipboard read failed', 'error');
    pasteBtn.disabled = false;
    return;
  }
  if (!clipText) {
    toastInTab('Clipboard is empty', 'warn');
    pasteBtn.disabled = false;
    return;
  }
  const result = await runInTab((text) => {
    const injected = window.RunctxBridge?.DomTransport?.inject?.(text);
    if (injected) return 'OK';
    const fallback = window.RunctxBridge?.AdapterRegistry?.pasteTextToChat?.(text);
    return fallback ? 'OK_FALLBACK' : 'INJECT_FAIL';
  }, [clipText]);
  pasteBtn.disabled = false;
  if (result === 'OK' || result === 'OK_FALLBACK') {
    toastInTab('Pasted into input', 'success');
  } else {
    toastInTab('Could not find chat input', 'error');
  }
});

sendBtn.addEventListener('click', async () => {
  sendBtn.disabled = true;
  const result = await runInTab(async () => {
    const sent = await window.RunctxBridge?.AdapterRegistry?.clickSendButtonWhenReady?.();
    return sent ? 'OK' : 'NOT_FOUND';
  });
  sendBtn.disabled = false;
  if (result === 'OK') {
    toastInTab('Message sent', 'success');
  } else {
    toastInTab('Send button not found', 'error');
  }
});

clearToolsBtn.addEventListener('click', async () => {
  clearToolsBtn.disabled = true;
  clearToolsBtn.textContent = '⏳ ...';
  
  try {
    // 1. Clear clipboard (browser side)
    await navigator.clipboard.writeText('');
    
    // 2. Clear clipboard in the page via runInTab
    await runInTab(() => {
      try {
        navigator.clipboard.writeText('').catch(() => {});
        return true;
      } catch {
        return false;
      }
    });
    
    // 3. Clear result from watchctx via bridge API
    try {
      const response = await fetch('http://127.0.0.1:8765/result/consume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (response.ok) {
        console.log('✅ watchctx result cleared');
      } else {
        console.warn('⚠️ Failed to clear watchctx result:', response.status);
      }
    } catch (fetchError) {
      // Bridge might not be running - that's fine, just log
      console.log('ℹ️ watchctx bridge not available (result cleared from storage only)');
    }
    
    // 4. Clear stored result state in extension
    await chrome.storage.local.remove([
      'payloadCount',
      'resultCount',
      'lastPayloadAt',
      'lastResultAt'
    ]);
    
    toastInTab('🧹 Cleared clipboard & watchctx result', 'success');
    
    // 5. Re-render to update UI
    await render();
  } catch (error) {
    toastInTab('❌ Failed to clear: ' + error.message, 'error');
  } finally {
    clearToolsBtn.disabled = false;
    clearToolsBtn.textContent = '🧹 Clear';
  }
});

// ============================================================
// TOKEN BUTTON HANDLERS
// ============================================================

const resetTokensBtn = document.getElementById('resetTokensBtn');



if (resetTokensBtn) {
  resetTokensBtn.addEventListener('click', async () => {
    if (confirm('Reset session token count?')) {
      await resetTokenSession();
      await renderTokenStats();
    }
  });
}





// ============================================================
// INIT
// ============================================================

const _origRenderBadge = renderBadge;
renderBadge = function() {
  _origRenderBadge();
  updateManualControls();
};

// Setup tabs
setupTabs();

// Load showToasts state
loadShowToastsState();

// Load settings after DOM is ready
setTimeout(() => {
  loadSettingsToUI();
}, 100);

// Render initial state
render();

// When the side panel opens, collapse the web sidebar (if any)
// so web content and the panel can be used simultaneously.
autoCollapseSidebar();

// Refresh stats/history periodically
setInterval(async () => {
  const activeTab = document.querySelector('.tab-btn.active');
  if (activeTab) {
    const tabName = activeTab.dataset.tab;
    if (tabName === 'stats') {
      await renderTokenStats();
    }
  }
}, 5000);

// Also refresh when popup opens
setInterval(render, 1000);

