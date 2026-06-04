let enabled = false;
let autoPaste = true;
let autoSend = true;
let lastCodeHash = '';
let lastResultHash = '';
let payloadCount = 0;
let resultCount = 0;

function hashText(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return String(hash);
}

function cleanCodeBlock(text) {
  return (text || '').replace(/\r/g, '').trim();
}

function looksLikeRunctxPayload(text) {
  const payload = cleanCodeBlock(text);
  if (!payload) return false;
  if (!(payload.includes('"type"') || payload.includes("'type'") || /^type:\s*/m.test(payload))) return false;
  return /\b(batch|edit|write)\b/.test(payload);
}

function getCodeBlocks() {
  return Array.from(document.querySelectorAll('pre code, pre'))
    .map((node) => cleanCodeBlock(node.innerText || node.textContent || ''))
    .filter(Boolean);
}

function getLastPayloadBlock() {
  const blocks = getCodeBlocks();

  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
  }

  return null;
}

function getChatInput() {
  const selectors = [
    'div.ProseMirror[contenteditable="true"]',
    '[data-testid="prompt-textarea"]',
    '#prompt-textarea',
    'textarea',
    '[contenteditable="true"]'
  ];

  return selectors
    .map((selector) => document.querySelector(selector))
    .find(Boolean);
}

function pasteTextToChat(text) {
  const target = getChatInput();
  if (!target) return false;

  target.focus();

  if (target.tagName === 'TEXTAREA') {
    target.value = text;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  const dataTransfer = new DataTransfer();
  dataTransfer.setData('text/plain', text);

  const pasteEvent = new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: dataTransfer,
  });

  const accepted = target.dispatchEvent(pasteEvent);

  if (!target.textContent?.includes(text.slice(0, 20))) {
    target.textContent = text;
    target.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      inputType: 'insertText',
      data: text,
    }));
  }

  return accepted || Boolean(target.textContent?.trim());
}

const APP_ADAPTERS = {
  chatgpt: {
    matches: () => location.hostname.includes('chatgpt.com'),
    getBusyReason: () => {
      const busySelectors = [
        '[data-testid="stop-button"]',
        'button[aria-label*="Stop"]',
        'button[aria-label*="Pause"]',
        'button[aria-label*="Cancel"]'
      ];

      const isBusy = busySelectors.some((selector) => document.querySelector(selector));
      return isBusy ? 'ChatGPT is still processing input' : '';
    },
    getSendButton: () => {
      const selectors = [
        '[data-testid="send-button"]',
        'button[aria-label="Send prompt"]',
        'button[aria-label="Send message"]'
      ];

      return selectors
        .map((selector) => document.querySelector(selector))
        .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    }
  },
  gemini: {
    matches: () => location.hostname.includes('gemini.google.com'),
    getBusyReason: () => '',
    getSendButton: () => {
      const selectors = [
        'button[aria-label*="Send"]',
        'button[aria-label*="Submit"]'
      ];

      return selectors
        .map((selector) => document.querySelector(selector))
        .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    }
  },
  deepseek: {
    matches: () => location.hostname.includes('chat.deepseek.com'),
    getBusyReason: () => '',
    getSendButton: () => {
      const selectors = [
        'button[aria-label*="Send"]',
        'button[type="submit"]'
      ];

      return selectors
        .map((selector) => document.querySelector(selector))
        .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    }
  },
  fallback: {
    matches: () => true,
    getBusyReason: () => '',
    getSendButton: () => {
      const selectors = [
        '[data-testid="send-button"]',
        'button[aria-label*="Send"]',
        'button[type="submit"]'
      ];

      return selectors
        .map((selector) => document.querySelector(selector))
        .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    }
  }
};

function getCurrentAdapter() {
  return Object.values(APP_ADAPTERS).find((adapter) => adapter.matches()) || APP_ADAPTERS.fallback;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForSendButton({ timeoutMs = 15000, intervalMs = 500 } = {}) {
  const adapter = getCurrentAdapter();
  const startedAt = Date.now();
  let hasShownWaitingToast = false;

  while (Date.now() - startedAt < timeoutMs) {
    const busyReason = adapter.getBusyReason?.() || '';

    if (busyReason) {
      if (!hasShownWaitingToast) {
        showToast(`${busyReason}. Waiting to send...`, 'warn');
        hasShownWaitingToast = true;
      }
      await sleep(intervalMs);
      continue;
    }

    const button = adapter.getSendButton?.();
    if (button) return button;

    await sleep(intervalMs);
  }

  return null;
}

async function clickSendButtonWhenReady() {
  const button = await waitForSendButton();
  if (!button) return false;

  button.click();
  return true;
}

function showToast(message, variant = 'info') {
  const existing = document.getElementById('runctx-bridge-toast-root');
  const root = existing || document.createElement('div');

  if (!existing) {
    root.id = 'runctx-bridge-toast-root';
    root.style.position = 'fixed';
    root.style.right = '16px';
    root.style.bottom = '16px';
    root.style.zIndex = '2147483647';
    root.style.display = 'grid';
    root.style.gap = '8px';
    root.style.pointerEvents = 'none';
    document.body.appendChild(root);
  }

  const toast = document.createElement('div');
  const accent = variant === 'success' ? '#22c55e' : variant === 'warn' ? '#f59e0b' : variant === 'error' ? '#fb7185' : '#38bdf8';

  toast.style.minWidth = '220px';
  toast.style.maxWidth = '340px';
  toast.style.padding = '10px 12px';
  toast.style.border = '1px solid rgba(148, 163, 184, 0.22)';
  toast.style.borderLeft = `4px solid ${accent}`;
  toast.style.borderRadius = '12px';
  toast.style.background = 'rgba(15, 23, 42, 0.96)';
  toast.style.color = '#e5e7eb';
  toast.style.font = '13px/1.35 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  toast.style.boxShadow = '0 14px 38px rgba(0, 0, 0, 0.34)';
  toast.style.backdropFilter = 'blur(8px)';
  toast.style.transform = 'translateY(8px)';
  toast.style.opacity = '0';
  toast.style.transition = 'opacity 160ms ease, transform 160ms ease';

  toast.innerHTML = `<strong style="display:block;margin-bottom:2px;color:#f8fafc;">Runctx Bridge</strong><span style="color:#cbd5e1;">${message}</span>`;
  root.appendChild(toast);

  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
  });

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    setTimeout(() => toast.remove(), 180);
  }, 2400);
}

function copyTextFallback(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '-9999px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  try {
    return document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyTextFallback(text);
  }
}

async function copyPayloadIfNeeded() {
  if (!enabled) return;

  const payload = getLastPayloadBlock();
  if (!payload) return;

  const hash = hashText(payload);
  if (hash === lastCodeHash) return;

  const copied = await writeClipboard(payload);
  if (!copied) {
    showToast('Clipboard write failed', 'error');
    return;
  }

  showToast('Payload copied', 'success');
  lastCodeHash = hash;
  payloadCount += 1;
  await chrome.storage.local.set({
    payloadCount,
    lastPayloadAt: new Date().toLocaleTimeString(),
  });
}

async function pasteResultIfNeeded() {
  if (!enabled || !autoPaste) return;

  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return;
  }

  const trimmed = cleanCodeBlock(text);
  if (!trimmed.startsWith('RUNCTX_RESULT')) return;

  const hash = hashText(trimmed);
  if (hash === lastResultHash) return;

  lastResultHash = hash;
  resultCount += 1;

  const pasted = pasteTextToChat(trimmed);
  if (!pasted) {
    showToast('Could not find chat input', 'error');
  } else {
    showToast('Result pasted', 'success');
  }

  if (pasted && autoSend) {
    setTimeout(() => {
      clickSendButtonWhenReady().then((sent) => {
        showToast(sent ? 'Message sent' : 'Send button not found after waiting', sent ? 'success' : 'warn');
      });
    }, 250);
  }

  await chrome.storage.local.set({
    resultCount,
    lastResultAt: new Date().toLocaleTimeString(),
  });
}

async function loadState() {
  const state = await chrome.storage.local.get(['enabled', 'autoPaste', 'autoSend', 'payloadCount', 'resultCount']);
  enabled = Boolean(state.enabled);
  autoPaste = state.autoPaste !== false;
  autoSend = state.autoSend !== false;
  payloadCount = Number(state.payloadCount || 0);
  resultCount = Number(state.resultCount || 0);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'RUNCTX_SET_STATE') {
    enabled = Boolean(message.enabled);
    autoPaste = message.autoPaste !== false;
    autoSend = message.autoSend !== false;
    lastCodeHash = '';
    lastResultHash = '';
    chrome.storage.local.set({ enabled, autoPaste, autoSend });
    sendResponse({ ok: true, enabled, autoPaste, autoSend });
    return true;
  }

  if (message?.type === 'RUNCTX_GET_STATE') {
    sendResponse({ ok: true, enabled, autoPaste, autoSend, payloadCount, resultCount });
    return true;
  }

  return false;
});

loadState();

setInterval(() => {
  copyPayloadIfNeeded().catch(() => {});
}, 700);

setInterval(() => {
  pasteResultIfNeeded().catch(() => {});
}, 1000);
