const RunctxBridge = window.RunctxBridge;

let enabled = false;
let autoPaste = false;
let autoSend = false;
let payloadCount = 0;
let resultCount = 0;
let lastCodeHash = '';
let lastResultHash = '';

async function loadState() {
  const state = await chrome.storage.local.get([
    'enabled',
    'autoPaste',
    'autoSend',
    'payloadCount',
    'resultCount',
    'lastCodeHash',
    'lastResultHash',
  ]);

  enabled = Boolean(state.enabled);
  autoPaste = state.autoPaste !== false;
  autoSend = state.autoSend !== false;
  payloadCount = Number(state.payloadCount || 0);
  resultCount = Number(state.resultCount || 0);
  lastCodeHash = String(state.lastCodeHash || '');
  lastResultHash = String(state.lastResultHash || '');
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
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'RUNCTX_SET_STATE') {
    enabled = Boolean(message.enabled);
    autoPaste = message.autoPaste !== false;
    autoSend = message.autoSend !== false;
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

let payloadTickRunning = false;
let resultTickRunning = false;

setInterval(() => {
  if (payloadTickRunning) return;
  payloadTickRunning = true;
  RunctxBridge.PayloadWatcher.copyPayloadIfNeeded({
    getState: getRuntimeState,
    setState: setRuntimeState,
  }).catch(() => {}).finally(() => {
    payloadTickRunning = false;
  });
}, 700);

setInterval(() => {
  if (resultTickRunning) return;
  resultTickRunning = true;
  RunctxBridge.ResultWatcher.pasteResultIfNeeded({
    getState: getRuntimeState,
    setState: setRuntimeState,
  }).catch(() => {}).finally(() => {
    resultTickRunning = false;
  });
}, 1000);
