const automationInput = document.getElementById('automation');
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
  const enabled = automationInput.checked;
  const state = {
    enabled: enabled,
    autoPaste: enabled,
    autoSend: enabled,
  };

  await chrome.storage.local.set({ enabled, autoPaste: enabled, autoSend: enabled });

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'RUNCTX_SET_STATE',
      ...state,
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

async function render() {
  const state = await chrome.storage.local.get([
    'enabled',
    'payloadCount',
    'resultCount',
    'lastPayloadAt',
    'lastResultAt',
  ]);

  automationInput.checked = Boolean(state.enabled);
  payloadCountEl.textContent = String(state.payloadCount || 0);
  resultCountEl.textContent = String(state.resultCount || 0);

  const lines = [];
  lines.push(automationInput.checked ? 'Running (full automation).' : 'Paused.');
  if (state.lastPayloadAt) lines.push(`Last payload: ${state.lastPayloadAt}`);
  if (state.lastResultAt) lines.push(`Last result: ${state.lastResultAt}`);
  lines.push('Terminal: watchctx');

  statusEl.textContent = lines.join('\n');
  renderBadge();
}

automationInput.addEventListener('change', sendStateToTab);

render();
setInterval(render, 1000);
