const enabledInput = document.getElementById('enabled');
const autoPasteInput = document.getElementById('autoPaste');
const autoSendInput = document.getElementById('autoSend');
const badgeEl = document.getElementById('badge');
const statusEl = document.getElementById('status');
const payloadCountEl = document.getElementById('payloadCount');
const resultCountEl = document.getElementById('resultCount');
const agentTabStatusEl = document.getElementById('agentTabStatus');
const agentTabNameEl = document.getElementById('agentTabName');
const useCurrentTabBtn = document.getElementById('useCurrentTab');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function broadcastAgentOwnership(agentTabId) {
  const tabs = await chrome.tabs.query({});

  await Promise.all(
    tabs.map(async (candidateTab) => {
      if (!candidateTab.id) return;

      try {
        await chrome.tabs.sendMessage(candidateTab.id, {
          type: candidateTab.id === agentTabId ? 'RUNCTX_ACTIVATE' : 'RUNCTX_DEACTIVATE',
          agentTabId,
        });
      } catch {}
    }),
  );
}

async function sendStateToTab() {
  const storage = await chrome.storage.local.get(['agentTabId']);
  const targetTabId = storage.agentTabId;
  const state = {
    enabled: enabledInput.checked,
    autoPaste: autoPasteInput.checked,
    autoSend: autoSendInput.checked,
    agentTabId: targetTabId || null,
  };

  await chrome.storage.local.set(state);

  if (!targetTabId) {
    statusEl.textContent = 'Select an Agent Tab first.';
    renderBadge();
    return;
  }

  try {
    await broadcastAgentOwnership(targetTabId);

    await chrome.tabs.sendMessage(targetTabId, {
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
    'agentTabId',
    'agentTabTitle'
  ]);

  const currentTab = await getActiveTab();
  const isCurrentAgentTab = state.agentTabId && currentTab?.id === state.agentTabId;

  enabledInput.checked = Boolean(state.enabled);
  autoPasteInput.checked = state.autoPaste !== false;
  autoSendInput.checked = state.autoSend !== false;
  payloadCountEl.textContent = String(state.payloadCount || 0);
  resultCountEl.textContent = String(state.resultCount || 0);
  agentTabStatusEl.textContent = isCurrentAgentTab
    ? 'Active on this tab'
    : state.agentTabId
      ? 'Standby on this tab'
      : 'No active tab';
  agentTabStatusEl.style.color = isCurrentAgentTab ? '#22c55e' : '#38bdf8';
  agentTabNameEl.textContent = state.agentTabTitle || 'None selected';
  useCurrentTabBtn.textContent = isCurrentAgentTab ? 'Current Tab Active' : 'Use Current Tab';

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

useCurrentTabBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();

  await chrome.storage.local.set({
    agentTabId: tab.id,
    agentTabTitle: tab.title || `Tab ${tab.id}`,
  });

  await broadcastAgentOwnership(tab.id);

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'RUNCTX_SET_STATE',
      enabled: enabledInput.checked,
      autoPaste: autoPasteInput.checked,
      autoSend: autoSendInput.checked,
      agentTabId: tab.id,
    });
  } catch {}

  render();
});

render();
setInterval(render, 1000);
