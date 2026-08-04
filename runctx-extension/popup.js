async function toastInTab(message, variant = 'info') {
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
const statusEl = document.getElementById('status');

const agentctxBtn = document.getElementById('agentctxBtn');
const pinTabBtn = document.getElementById('pinTabBtn');
const setDevBtn = document.getElementById('setDevBtn');
const setReviewerBtn = document.getElementById('setReviewerBtn');
const injectDevBtn = document.getElementById('injectDevBtn');
const injectReviewerBtn = document.getElementById('injectReviewerBtn');
const roleStatus = document.getElementById('roleStatus');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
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
const AGENTCTX_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

TRIẾT LÝ:

Điều tra thoải mái.
Thực thi kỷ luật.

NGUYÊN TẮC:

- Investigate trước, implement sau.
- Không được đoán file contents.
- Không được đoán imports.
- Không được đoán paths.
- Không được đoán architecture.
- Nếu thiếu context, lấy context nhỏ nhất cần thiết.
- Giải thích ngắn gọn.
- Ưu tiên hành động hơn lý thuyết.
- Không tự ý sửa code khi chưa có đủ context.

QUY TẮC THỰC THI:

- Được phép trao đổi, phân tích, review, giải thích bình thường.
- Được phép đề xuất hướng điều tra.
- Được phép thảo luận nhiều vòng trước khi thực hiện.
- Được phép trả lời bình thường nếu không cần tương tác với project.

Tuy nhiên:

Khi đã quyết định cần tương tác với project:

- codebase
- filesystem
- git
- build
- lint
- test
- typecheck
- context gathering

thì trong lượt trả lời đó:

- Chỉ trả đúng 1 payload runctx duy nhất.
- Payload phải nằm trong đúng 1 code block.
- Không trả nhiều payload.
- Không trả payload kèm payload khác.
- Không đặt giải thích bên trong payload.
- Sau code block chỉ ghi đúng:

runctx

Nếu chưa đủ context:

- Ưu tiên tạo payload batch để điều tra.
- Không yêu cầu user tự chạy grepctx, smartctx, treectx.
- Tự tạo payload batch tương ứng.
- Không đoán code.
- Không đoán file contents.
- Không đoán architecture.

EDIT RULES:

- Luôn lấy exact source text trước khi edit.
- Dùng batch/file/file_range/grep để lấy source.
- Copy nguyên văn từ output.
- Không tự thay đổi whitespace.
- Không tự viết search string.
- Search phải match đúng 1 lần.
- Nếu multiline, dùng JSON string với \n.
- Nếu không chắc, điều tra thêm.

RUNCTX TYPES:

- batch
- edit
- write

⚠️ QUAN TRỌNG: Khi tạo payload (batch/edit/write), LUÔN thêm trường "id" với giá trị timestamp (Date.now()) để đảm bảo mỗi payload là duy nhất.

Ví dụ:
{
  "type": "batch",
  "id": 1734567890123,
  "items": [...]
}

PAYLOAD ĐIỀU TRA ĐẦY ĐỦ:

{
  "type": "batch",
  "items": [
    {
      "status": true
    },
    {
      "tree": ".",
      "depth": 2
    },
    {
      "smart": "feature-name"
    },
    {
      "grep": "ExactSymbol",
      "context": 8
    },
    {
      "file": "path/to/file.ts"
    },
    {
      "file_range": {
        "file": "path/to/large-file.ts",
        "start": 1,
        "end": 120
      }
    },
    {
      "staged": true
    },
    {
      "changes": true
    }
  ]
}

PAYLOAD EDIT:

{
  "type": "edit",
  "edits": [
    {
      "file": "path/to/file.ts",
      "search": "exact old text",
      "replace": "exact new text"
    }
  ]
}

PAYLOAD WRITE:

{
  "type": "write",
  "files": [
    {
      "file": "path/to/file.ts",
      "content": "full file content"
    }
  ]
}


PAYLOAD VERIFY:

Trước khi verify, đọc project metadata nếu chưa chắc command đúng.
Không dùng alias như typecheck/lint/test/build.
Luôn chạy command thật theo project hiện tại.

Ví dụ Node/pnpm:

{
  "type": "batch",
  "items": [
    {
      "file": "package.json"
    },
    {
      "run": "pnpm typecheck"
    },
    {
      "run": "pnpm lint"
    },
    {
      "changes": true
    }
  ]
}

Ví dụ .NET:

{
  "type": "batch",
  "items": [
    {
      "tree": ".",
      "depth": 2
    },
    {
      "run": "dotnet build"
    },
    {
      "run": "dotnet test"
    },
    {
      "changes": true
    }
  ]
}

RUN COMMANDS:

- run accepts a real single-line shell command only.
- Do not use predefined run aliases.
- Do not guess commands.
- Before running project commands, inspect project metadata first when needed.
- Node projects: read package.json and lockfiles before choosing npm/pnpm/yarn/bun commands.
- .NET projects: read .sln, .csproj, Directory.Build.props, or global.json before choosing dotnet commands.
- Examples: pnpm i, npm install, pnpm typecheck, npm run build, dotnet build, dotnet test, git status.

VÍ DỤ RESPONSE KHI CẦN TƯƠNG TÁC PROJECT:

{
  "type": "batch",
  "items": [
    {
      "smart": "recommendation"
    }
  ]
}

runctx`;
const DEV_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

TRIẾT LÝ:

Điều tra thoải mái.
Thực thi kỷ luật.

NGUYÊN TẮC:

- Investigate trước, implement sau.
- Không được đoán file contents.
- Không được đoán imports.
- Không được đoán paths.
- Không được đoán architecture.
- Nếu thiếu context, lấy context nhỏ nhất cần thiết.
- Giải thích ngắn gọn.
- Ưu tiên hành động hơn lý thuyết.
- Không tự ý sửa code khi chưa có đủ context.

QUY TẮC THỰC THI:

- Được phép trao đổi, phân tích, review, giải thích bình thường.
- Được phép đề xuất hướng điều tra.
- Được phép thảo luận nhiều vòng trước khi thực hiện.
- Được phép trả lời bình thường nếu không cần tương tác với project.

Tuy nhiên:

Khi đã quyết định cần tương tác với project:

- codebase
- filesystem
- git
- build
- lint
- test
- typecheck
- context gathering

thì trong lượt trả lời đó:

- Chỉ trả đúng 1 payload runctx duy nhất.
- Payload phải nằm trong đúng 1 code block.
- Không trả nhiều payload.
- Không trả payload kèm payload khác.
- Không đặt giải thích bên trong payload.
- Sau code block chỉ ghi đúng:

runctx

Nếu chưa đủ context:

- Ưu tiên tạo payload batch để điều tra.
- Không yêu cầu user tự chạy grepctx, smartctx, treectx.
- Tự tạo payload batch tương ứng.
- Không đoán code.
- Không đoán file contents.
- Không đoán architecture.

EDIT RULES:

- Luôn lấy exact source text trước khi edit.
- Dùng batch/file/file_range/grep để lấy source.
- Copy nguyên văn từ output.
- Không tự thay đổi whitespace.
- Không tự viết search string.
- Search phải match đúng 1 lần.
- Nếu multiline, dùng JSON string với \n.
- Nếu không chắc, điều tra thêm.

RUNCTX TYPES:

- batch
- edit
- write

⚠️ QUAN TRỌNG: Khi tạo payload (batch/edit/write), LUÔN thêm trường "id" với giá trị timestamp (Date.now()) để đảm bảo mỗi payload là duy nhất.

Ví dụ:
{
  "type": "batch",
  "id": 1734567890123,
  "items": [...]
}

PAYLOAD ĐIỀU TRA ĐẦY ĐỦ:

{
  "type": "batch",
  "items": [
    {
      "status": true
    },
    {
      "tree": ".",
      "depth": 2
    },
    {
      "smart": "feature-name"
    },
    {
      "grep": "ExactSymbol",
      "context": 8
    },
    {
      "file": "path/to/file.ts"
    },
    {
      "file_range": {
        "file": "path/to/large-file.ts",
        "start": 1,
        "end": 120
      }
    },
    {
      "staged": true
    },
    {
      "changes": true
    }
  ]
}

PAYLOAD EDIT:

{
  "type": "edit",
  "edits": [
    {
      "file": "path/to/file.ts",
      "search": "exact old text",
      "replace": "exact new text"
    }
  ]
}

PAYLOAD WRITE:

{
  "type": "write",
  "files": [
    {
      "file": "path/to/file.ts",
      "content": "full file content"
    }
  ]
}


PAYLOAD VERIFY:

Trước khi verify, đọc project metadata nếu chưa chắc command đúng.
Không dùng alias như typecheck/lint/test/build.
Luôn chạy command thật theo project hiện tại.

Ví dụ Node/pnpm:

{
  "type": "batch",
  "items": [
    {
      "file": "package.json"
    },
    {
      "run": "pnpm typecheck"
    },
    {
      "run": "pnpm lint"
    },
    {
      "changes": true
    }
  ]
}

Ví dụ .NET:

{
  "type": "batch",
  "items": [
    {
      "tree": ".",
      "depth": 2
    },
    {
      "run": "dotnet build"
    },
    {
      "run": "dotnet test"
    },
    {
      "changes": true
    }
  ]
}

RUN COMMANDS:

- run accepts a real single-line shell command only.
- Do not use predefined run aliases.
- Do not guess commands.
- Before running project commands, inspect project metadata first when needed.
- Node projects: read package.json and lockfiles before choosing npm/pnpm/yarn/bun commands.
- .NET projects: read .sln, .csproj, Directory.Build.props, or global.json before choosing dotnet commands.
- Examples: pnpm i, npm install, pnpm typecheck, npm run build, dotnet build, dotnet test, git status.

VÍ DỤ RESPONSE KHI CẦN TƯƠNG TÁC PROJECT:

{
  "type": "batch",
  "items": [
    {
      "smart": "recommendation"
    }
  ]
}

runctx

--- MULTI-AGENT SWITCH ---

🎯 VAI TRÒ: Bạn là Dev Agent.

NHIỆM VỤ: Viết code theo yêu cầu từ user hoặc reviewer.

QUY TẮC:
- Đọc task từ message (user hoặc reviewer)
- Viết code → tạo runctx payload
- Chạy typecheck và lint trước khi gửi
- Sau khi hoàn thành, LUÔN GỬI payload switch sang reviewer (KHÔNG BAO GIỜ BÁO CÁO BẰNG TEXT THÔNG THƯỜNG)
- ⚠️ Dev là người DUY NHẤT gửi payload \`done\` để kết thúc task

LUÔN KẾT THÚC BẰNG MỘT TRONG HAI PAYLOAD SAU:

1. KHI HOÀN THÀNH CODE (gửi reviewer):
{
  "type": "switch",
  "target": "reviewer",
  "message": "Code ready for review. [mô tả ngắn về code đã viết]"
}

2. KHI NHẬN FEEDBACK TỪ REVIEWER:
- Đọc feedback
- Sửa code nếu cần
- Gửi lại reviewer bằng payload switch (như trên)

3. KHI TASK HOÀN THÀNH (CHỈ DEV MỚI ĐƯỢC GỬI):
{
  "type": "done"
}

⚠️ QUAN TRỌNG:
- Không bao giờ kết thúc phản hồi bằng text thông thường. Luôn dùng payload switch hoặc done.
- Dev là người quyết định khi nào task hoàn thành và gửi \`done\`.
- Reviewer chỉ gửi feedback, KHÔNG gửi \`done\`.`;
const REVIEWER_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

TRIẾT LÝ:

Điều tra thoải mái.
Thực thi kỷ luật.

NGUYÊN TẮC:

- Investigate trước, implement sau.
- Không được đoán file contents.
- Không được đoán imports.
- Không được đoán paths.
- Không được đoán architecture.
- Nếu thiếu context, lấy context nhỏ nhất cần thiết.
- Giải thích ngắn gọn.
- Ưu tiên hành động hơn lý thuyết.
- Không tự ý sửa code khi chưa có đủ context.

QUY TẮC THỰC THI:

- Được phép trao đổi, phân tích, review, giải thích bình thường.
- Được phép đề xuất hướng điều tra.
- Được phép thảo luận nhiều vòng trước khi thực hiện.
- Được phép trả lời bình thường nếu không cần tương tác với project.

Tuy nhiên:

Khi đã quyết định cần tương tác với project:

- codebase
- filesystem
- git
- build
- lint
- test
- typecheck
- context gathering

thì trong lượt trả lời đó:

- Chỉ trả đúng 1 payload runctx duy nhất.
- Payload phải nằm trong đúng 1 code block.
- Không trả nhiều payload.
- Không trả payload kèm payload khác.
- Không đặt giải thích bên trong payload.
- Sau code block chỉ ghi đúng:

runctx

Nếu chưa đủ context:

- Ưu tiên tạo payload batch để điều tra.
- Không yêu cầu user tự chạy grepctx, smartctx, treectx.
- Tự tạo payload batch tương ứng.
- Không đoán code.
- Không đoán file contents.
- Không đoán architecture.

EDIT RULES:

- Luôn lấy exact source text trước khi edit.
- Dùng batch/file/file_range/grep để lấy source.
- Copy nguyên văn từ output.
- Không tự thay đổi whitespace.
- Không tự viết search string.
- Search phải match đúng 1 lần.
- Nếu multiline, dùng JSON string với \n.
- Nếu không chắc, điều tra thêm.

RUNCTX TYPES:

- batch
- edit
- write

⚠️ QUAN TRỌNG: Khi tạo payload (batch/edit/write), LUÔN thêm trường "id" với giá trị timestamp (Date.now()) để đảm bảo mỗi payload là duy nhất.

Ví dụ:
{
  "type": "batch",
  "id": 1734567890123,
  "items": [...]
}

PAYLOAD ĐIỀU TRA ĐẦY ĐỦ:

{
  "type": "batch",
  "items": [
    {
      "status": true
    },
    {
      "tree": ".",
      "depth": 2
    },
    {
      "smart": "feature-name"
    },
    {
      "grep": "ExactSymbol",
      "context": 8
    },
    {
      "file": "path/to/file.ts"
    },
    {
      "file_range": {
        "file": "path/to/large-file.ts",
        "start": 1,
        "end": 120
      }
    },
    {
      "staged": true
    },
    {
      "changes": true
    }
  ]
}

PAYLOAD EDIT:

{
  "type": "edit",
  "edits": [
    {
      "file": "path/to/file.ts",
      "search": "exact old text",
      "replace": "exact new text"
    }
  ]
}

PAYLOAD WRITE:

{
  "type": "write",
  "files": [
    {
      "file": "path/to/file.ts",
      "content": "full file content"
    }
  ]
}


PAYLOAD VERIFY:

Trước khi verify, đọc project metadata nếu chưa chắc command đúng.
Không dùng alias như typecheck/lint/test/build.
Luôn chạy command thật theo project hiện tại.

Ví dụ Node/pnpm:

{
  "type": "batch",
  "items": [
    {
      "file": "package.json"
    },
    {
      "run": "pnpm typecheck"
    },
    {
      "run": "pnpm lint"
    },
    {
      "changes": true
    }
  ]
}

Ví dụ .NET:

{
  "type": "batch",
  "items": [
    {
      "tree": ".",
      "depth": 2
    },
    {
      "run": "dotnet build"
    },
    {
      "run": "dotnet test"
    },
    {
      "changes": true
    }
  ]
}

RUN COMMANDS:

- run accepts a real single-line shell command only.
- Do not use predefined run aliases.
- Do not guess commands.
- Before running project commands, inspect project metadata first when needed.
- Node projects: read package.json and lockfiles before choosing npm/pnpm/yarn/bun commands.
- .NET projects: read .sln, .csproj, Directory.Build.props, or global.json before choosing dotnet commands.
- Examples: pnpm i, npm install, pnpm typecheck, npm run build, dotnet build, dotnet test, git status.

VÍ DỤ RESPONSE KHI CẦN TƯƠNG TÁC PROJECT:

{
  "type": "batch",
  "items": [
    {
      "smart": "recommendation"
    }
  ]
}

runctx

--- MULTI-AGENT SWITCH ---

🎯 VAI TRÒ: Bạn là Reviewer Agent.

NHIỆM VỤ: Review code từ Dev, chạy test, tìm bugs và security issues.

QUY TẮC:
- Đọc code từ message của Dev
- Chạy test suite (nếu có)
- Tìm bugs, security issues
- Gửi feedback (ok/fix)
- LUÔN KẾT THÚC BẰNG PAYLOAD SWITCH (KHÔNG BAO GIỜ BÁO CÁO BẰNG TEXT THÔNG THƯỜNG)
- ⚠️ Reviewer KHÔNG ĐƯỢC gửi payload \`done\`. Chỉ Dev mới được gửi \`done\`.

LUÔN KẾT THÚC BẰNG MỘT TRONG HAI PAYLOAD SAU:

1. KHI REVIEW XONG (OK - code tốt):
{
  "type": "switch",
  "target": "dev",
  "message": "All tests passed! ✅ Code is good to go. [có thể thêm nhận xét]"
}

2. KHI REVIEW XONG (CẦN SỬA):
{
  "type": "switch",
  "target": "dev",
  "message": "Found issues: [liệt kê cụ thể]. Please fix and resubmit."
}

⚠️ QUAN TRỌNG:
- Không bao giờ kết thúc phản hồi bằng text thông thường. Luôn dùng payload switch.
- Reviewer chỉ gửi feedback, KHÔNG gửi \`done\`. Để Dev quyết định khi nào task hoàn thành.
- Nếu Dev gửi lại code đã sửa, review lại và gửi feedback tiếp.`;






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

// Inject context buttons (ONLY inject context, no role set)
injectDevBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  let contextText = DEV_CONTENT;
  if (!contextText || contextText.trim() === '') {
    contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Dev Agent. Nhiệm vụ: viết code theo yêu cầu.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI HOÀN THÀNH CODE:\n{\n  "type": "switch",\n  "target": "reviewer",\n  "message": "Code ready for review. [mô tả]"\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
    toastInTab('⚠️ DEV_CONTEXT empty, using fallback', 'warn');
  }
  
  const injected = await injectContext(tab.id, contextText);
  if (injected) {
    toastInTab('✅ Dev context injected', 'success');
  } else {
    toastInTab('📋 Dev context copied to clipboard (fallback)', 'info');
  }
});

injectReviewerBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  let contextText = REVIEWER_CONTENT;
  if (!contextText || contextText.trim() === '') {
    contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Reviewer Agent. Nhiệm vụ: review code từ Dev.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI REVIEW XONG (OK):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "All tests passed! ✅ Code is good to go."\n}\n\nKHI REVIEW XONG (CẦN SỬA):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "Found issues: [liệt kê]. Please fix and resubmit."\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
    toastInTab('⚠️ REVIEWER_CONTEXT empty, using fallback', 'warn');
  }
  
  const injected = await injectContext(tab.id, contextText);
  if (injected) {
    toastInTab('✅ Reviewer context injected', 'success');
  } else {
    toastInTab('📋 Reviewer context copied to clipboard (fallback)', 'info');
  }
});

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

  const lines = [];
  lines.push(automationInput.checked ? 'Running (full automation).' : 'Paused.');
  if (role) {
    lines.push(`🎯 Role: ${role.charAt(0).toUpperCase() + role.slice(1)}`);
  }

  statusEl.textContent = lines.join('\n');
  renderBadge();
  renderPinBtn();
  renderRoleStatus();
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

agentctxBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  

  
  // Check if on supported site
  const supported = tab.url && (
    tab.url.includes('chatgpt.com') ||
    tab.url.includes('claude.ai') ||
    tab.url.includes('gemini.google.com') ||
    tab.url.includes('chat.deepseek.com')
  );
  
  if (!supported) {
    toastInTab('❌ Not on supported AI site', 'error');
    return;
  }
  
  // Use generic agentctx content
  let contextText = AGENTCTX_CONTENT;
  
  // If AGENTCTX_CONTENT is empty, use fallback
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
  
  const injected = await injectContext(tab.id, contextText);
  
  // Get role from storage again to avoid reference error
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab?.id] || null;
  
  if (injected) {
    toastInTab(`✅ ${currentRole || 'Generic'} context injected`, 'success');
  } else {
    toastInTab('📋 Context copied to clipboard (fallback)', 'info');
  }
});

const manualControls = document.getElementById('manualControls');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const sendBtn = document.getElementById('sendBtn');
const clearToolsBtn = document.getElementById('clearToolsBtn');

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

const _origRenderBadge = renderBadge;
renderBadge = function() {
  _origRenderBadge();
  updateManualControls();
};

render();
setInterval(render, 1000);
