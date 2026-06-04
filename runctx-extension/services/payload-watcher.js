window.RunctxBridge = window.RunctxBridge || {};

const PAYLOAD_STABLE_MS = 1800;

let pendingPayload = '';
let pendingPayloadHash = '';
let pendingPayloadFirstSeenAt = 0;

function looksLikeRunctxPayload(text) {
  const payload = window.RunctxBridge.HashUtils.cleanCodeBlock(text);
  if (!payload) return false;
  if (!(payload.includes('"type"') || payload.includes("'type'") || /^type:\s*/m.test(payload))) return false;
  return /\b(batch|edit|write)\b/.test(payload);
}

function getCodeBlocks() {
  return Array.from(document.querySelectorAll('pre code, pre'))
    .map((node) => window.RunctxBridge.HashUtils.cleanCodeBlock(node.innerText || node.textContent || ''))
    .filter(Boolean);
}

function getLastPayloadBlock() {
  const blocks = getCodeBlocks();

  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
  }

  return null;
}

function trackStablePayload(payload) {
  const hash = window.RunctxBridge.HashUtils.hashText(payload);

  if (hash !== pendingPayloadHash) {
    pendingPayload = payload;
    pendingPayloadHash = hash;
    pendingPayloadFirstSeenAt = Date.now();
    window.RunctxBridge.Logger?.debug('Payload candidate changed. Waiting for stable copy...', {
      hash,
      length: payload.length,
    });
    return null;
  }

  if (Date.now() - pendingPayloadFirstSeenAt < PAYLOAD_STABLE_MS) {
    return null;
  }

  return {
    payload: pendingPayload,
    hash: pendingPayloadHash,
  };
}

function resetPendingPayload() {
  pendingPayload = '';
  pendingPayloadHash = '';
  pendingPayloadFirstSeenAt = 0;
}

window.RunctxBridge.PayloadWatcher = {
  async copyPayloadIfNeeded({ getState, setState }) {
    const state = getState();
    if (!state.enabled) return;

    const payload = getLastPayloadBlock();
    if (!payload) {
      resetPendingPayload();
      return;
    }

    const stablePayload = trackStablePayload(payload);
    if (!stablePayload) return;

    if (stablePayload.hash === state.lastCodeHash) return;

    const copied = await window.RunctxBridge.ClipboardTransport.write(stablePayload.payload);
    if (!copied) {
      window.RunctxBridge.showToast('Clipboard write failed', 'error');
      window.RunctxBridge.Logger?.error('Payload clipboard write failed', {
        hash: stablePayload.hash,
        length: stablePayload.payload.length,
      });
      return;
    }

    const payloadCount = state.payloadCount + 1;

    window.RunctxBridge.showToast('Payload copied', 'success');
    window.RunctxBridge.Logger?.info('Payload copied after stable wait', {
      hash: stablePayload.hash,
      length: stablePayload.payload.length,
      stableMs: PAYLOAD_STABLE_MS,
    });

    setState({ lastCodeHash: stablePayload.hash, payloadCount });

    await chrome.storage.local.set({
      payloadCount,
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
