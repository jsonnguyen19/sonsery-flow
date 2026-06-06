const enabledInput = document.getElementById('enabled');
const autoPasteInput = document.getElementById('autoPaste');
const autoSendInput = document.getElementById('autoSend');
const badgeEl = document.getElementById('badge');
const statusEl = document.getElementById('status');
const payloadCountEl = document.getElementById('payloadCount');
const resultCountEl = document.getElementById('resultCount');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendStateToTab() {
  const tab = await getActiveTab();
  const state = {
    enabled: enabledInput.checked,
    autoPaste: autoPasteInput.checked,
    autoSend: autoSendInput.checked,
  };

  await chrome.storage.local.set(state);

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'RUNCTX_SET_STATE',
      ...state,
    });
    statusEl.textContent = state.enabled
      ? 'Connected to this tab. Start watchctx in terminal.'
      : 'Paused.';
  } catch {
    statusEl.textContent = 'Could not connect to this tab. Reload the page and try again.';
  }

  renderBadge();
}

function renderBadge() {
  badgeEl.textContent = enabledInput.checked ? 'ON' : 'OFF';
  badgeEl.style.background = enabledInput.checked ? '#22c55e' : '#fb7185';
  badgeEl.style.color = enabledInput.checked ? '#052e16' : '#450a0a';
}

async function render() {
  const state = await chrome.storage.local.get([
    'enabled',
    'autoPaste',
    'autoSend',
    'payloadCount',
    'resultCount',
    'lastPayloadAt',
    'lastResultAt',
  ]);

  enabledInput.checked = Boolean(state.enabled);
  autoPasteInput.checked = state.autoPaste !== false;
  autoSendInput.checked = state.autoSend !== false;
  payloadCountEl.textContent = String(state.payloadCount || 0);
  resultCountEl.textContent = String(state.resultCount || 0);

  const lines = [];
  lines.push(enabledInput.checked ? 'Running.' : 'Paused.');
  if (state.lastPayloadAt) lines.push(`Last payload: ${state.lastPayloadAt}`);
  if (state.lastResultAt) lines.push(`Last result: ${state.lastResultAt}`);
  lines.push('Terminal: watchctx');

  statusEl.textContent = lines.join('\n');
  renderBadge();
}

enabledInput.addEventListener('change', sendStateToTab);
autoPasteInput.addEventListener('change', sendStateToTab);
autoSendInput.addEventListener('change', sendStateToTab);

render();
setInterval(render, 1000);
