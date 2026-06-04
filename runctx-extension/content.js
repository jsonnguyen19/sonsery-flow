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

function clickSendButton() {
  const selectors = [
    '[data-testid="send-button"]',
    'button[aria-label="Send prompt"]',
    'button[aria-label="Send message"]',
    'button[type="submit"]'
  ];

  const button = selectors
    .map((selector) => document.querySelector(selector))
    .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');

  if (!button) return false;

  button.click();
  return true;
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
  if (!copied) return;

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
  if (pasted && autoSend) {
    setTimeout(() => clickSendButton(), 250);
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
