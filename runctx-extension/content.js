const RunctxBridge = window.RunctxBridge;

let enabled = false;
let autoPaste = true;
let autoSend = true;
let payloadCount = 0;
let resultCount = 0;
let lastCodeHash = '';
let lastResultHash = '';
let agentTabId = null;
let isAgentTab = false;

async function loadState() {
  const state = await chrome.storage.local.get([
    'enabled',
    'autoPaste',
    'autoSend',
    'payloadCount',
    'resultCount',
    'lastCodeHash',
    'lastResultHash',
    'agentTabId'
  ]);

  enabled = Boolean(state.enabled);
  autoPaste = state.autoPaste !== false;
  autoSend = state.autoSend !== false;
  payloadCount = Number(state.payloadCount || 0);
  resultCount = Number(state.resultCount || 0);
  lastCodeHash = String(state.lastCodeHash || '');
  lastResultHash = String(state.lastResultHash || '');
  agentTabId = state.agentTabId ?? null;
  isAgentTab = false;
}


function getRuntimeState() {
  return {
    enabled,
    autoPaste,
    autoSend,
    payloadCount,
    resultCount,
    lastCodeHash,
    lastResultHash,
    agentTabId,
    isAgentTab,
  };
}

function setRuntimeState(patch) {
  if (Object.prototype.hasOwnProperty.call(patch, 'enabled')) enabled = Boolean(patch.enabled);
  if (Object.prototype.hasOwnProperty.call(patch, 'autoPaste')) autoPaste = patch.autoPaste !== false;
  if (Object.prototype.hasOwnProperty.call(patch, 'autoSend')) autoSend = patch.autoSend !== false;
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadCount')) payloadCount = Number(patch.payloadCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, 'resultCount')) resultCount = Number(patch.resultCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, 'lastCodeHash')) lastCodeHash = String(patch.lastCodeHash || '');
  if (Object.prototype.hasOwnProperty.call(patch, 'lastResultHash')) lastResultHash = String(patch.lastResultHash || '');
  if (Object.prototype.hasOwnProperty.call(patch, 'agentTabId')) {
    agentTabId = patch.agentTabId ?? null;
    if (agentTabId === null) isAgentTab = false;
  }
}

function syncStateFromStorageChange(changes) {
  const patch = {};

  for (const key of ['enabled', 'autoPaste', 'autoSend', 'payloadCount', 'resultCount', 'lastCodeHash', 'lastResultHash', 'agentTabId']) {
    if (Object.prototype.hasOwnProperty.call(changes, key)) {
      patch[key] = changes[key].newValue;
    }
  }

  if (Object.keys(patch).length > 0) {
    setRuntimeState(patch);
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  syncStateFromStorageChange(changes);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'RUNCTX_SET_STATE') {
    enabled = Boolean(message.enabled);
    autoPaste = message.autoPaste !== false;
    autoSend = message.autoSend !== false;
    agentTabId = message.agentTabId ?? agentTabId;
    chrome.storage.local.set({ enabled, autoPaste, autoSend, agentTabId });
    sendResponse({ ok: true, enabled, autoPaste, autoSend });
    return true;
  }

  if (message?.type === 'RUNCTX_ACTIVATE') {
    agentTabId = message.agentTabId ?? agentTabId;
    isAgentTab = true;
    sendResponse({ ok: true });
    return true;
  }

  if (message?.type === 'RUNCTX_DEACTIVATE') {
    agentTabId = message.agentTabId ?? agentTabId;
    isAgentTab = false;
    sendResponse({ ok: true });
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
  RunctxBridge.PayloadWatcher.copyPayloadIfNeeded({
    getState: getRuntimeState,
    setState: setRuntimeState,
  }).catch(() => {});
}, 700);

setInterval(() => {
  RunctxBridge.ResultWatcher.pasteResultIfNeeded({
    getState: getRuntimeState,
    setState: setRuntimeState,
  }).catch(() => {});
}, 1000);
