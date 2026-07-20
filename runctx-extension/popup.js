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
const payloadCountEl = document.getElementById('payloadCount');
const resultCountEl = document.getElementById('resultCount');
const agentctxBtn = document.getElementById('agentctxBtn');
const pinTabBtn = document.getElementById('pinTabBtn');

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

async function render() {
  const state = await chrome.storage.local.get([
    'enabled',
    'payloadCount',
    'resultCount',
    'lastPayloadAt',
    'lastResultAt',
    'pinnedTabId',
  ]);

  automationInput.checked = Boolean(state.enabled);
  payloadCountEl.textContent = String(state.payloadCount || 0);
  resultCountEl.textContent = String(state.resultCount || 0);

  const tab = await getActiveTab();
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;

  const lines = [];
  lines.push(automationInput.checked ? 'Running (full automation).' : 'Paused.');
  if (isPinned) {
    lines.push('📌 Active: this tab.');
  } else if (pinnedTabId) {
    lines.push('📌 Active: another tab. Pin this tab to switch.');
  } else {
    lines.push('⚠️ No tab pinned. Pin a tab to start automation.');
  }
  if (state.lastPayloadAt) lines.push(`Last payload: ${state.lastPayloadAt}`);
  if (state.lastResultAt) lines.push(`Last result: ${state.lastResultAt}`);
  lines.push('Terminal: watchctx');

  statusEl.textContent = lines.join('\n');
  renderBadge();
  renderPinBtn();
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
  
  console.log('Agentctx button clicked, tab:', tab.id, tab.url);
  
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
  
  // Inject and execute code directly using scripting API
  const agentctxText = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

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

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (text) => {
        // Try to find chat input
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
          // Try copy to clipboard as fallback
          navigator.clipboard.writeText(text).then(() => {
            console.log('Agentctx copied to clipboard (fallback)');
          }).catch(() => {});
          return false;
        }
        
        target.focus();
        
        if (target.tagName === 'TEXTAREA') {
          target.value = text;
          target.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
        
        // For contenteditable
        target.textContent = text;
        target.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: text
        }));
        return true;
      },
      args: [agentctxText]
    });
    
    console.log('Script execution result:', results);
    if (results && results[0]?.result) {
      toastInTab('Agentctx pasted', 'success');
    } else {
      toastInTab('Copied to clipboard (fallback)', 'info');
    }
  } catch (err) {
    console.error('Agentctx injection error:', err);
    toastInTab(`Error: ${err.message || 'unknown'}`, 'error');
  }
});

const manualControls = document.getElementById('manualControls');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const sendBtn = document.getElementById('sendBtn');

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

const _origRenderBadge = renderBadge;
renderBadge = function() {
  _origRenderBadge();
  updateManualControls();
};

render();
setInterval(render, 1000);
