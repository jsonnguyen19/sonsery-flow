window.RunctxBridge = window.RunctxBridge || {};

const PAYLOAD_STABLE_MS = 1800;

let pendingPayload = '';
let pendingPayloadHash = '';
let pendingPayloadFirstSeenAt = 0;

const RUNCTX_PAYLOAD_TYPES = ['batch', 'edit', 'write', 'delete', 'move'];

function hasRunctxTypeDeclaration(payload) {
  return RUNCTX_PAYLOAD_TYPES.some((type) => {
    const jsonTypeWithSpace = `"type": "${type}"`;
    const jsonTypeNoSpace = `"type":"${type}"`;
    const singleQuoteTypeWithSpace = `'type': '${type}'`;
    const singleQuoteTypeNoSpace = `'type':'${type}'`;
    const yamlType = new RegExp(`^type:\\s*${type}\\s*$`, 'm');

    return (
      payload.includes(jsonTypeWithSpace) ||
      payload.includes(jsonTypeNoSpace) ||
      payload.includes(singleQuoteTypeWithSpace) ||
      payload.includes(singleQuoteTypeNoSpace) ||
      yamlType.test(payload)
    );
  });
}

function looksLikeRunctxPayload(text) {
  const payload = window.RunctxBridge.HashUtils.cleanCodeBlock(text);
  if (!payload) return false;
  if (!(payload.includes('"type"') || payload.includes("'type'") || /^type:\s*/m.test(payload))) return false;
  return hasRunctxTypeDeclaration(payload);
}

function isAssistantOwnedBlock(node) {
  const message = node.closest('[data-message-author-role]');
  if (message) return message.getAttribute('data-message-author-role') === 'assistant';

  const claudeMessage = node.closest('.font-claude-response');
  if (claudeMessage) return true;

  return true;
}

function getLatestAssistantMessage() {
  const selectors = [
    '[data-message-author-role="assistant"]',
    '.font-claude-response',
  ];

  const messages = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
  return messages.at(-1) || null;
}

function getCodeBlocks() {
  const latestAssistantMessage = getLatestAssistantMessage();
  const root = latestAssistantMessage || document;

  return Array.from(root.querySelectorAll('pre code, pre'))
    .filter((node) => isAssistantOwnedBlock(node))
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
    if (!state.enabled || !state.isAgentTab) return;

    const payload = getLastPayloadBlock();
    if (!payload) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_NONE');
      resetPendingPayload();
      return;
    }

    const payloadHash = window.RunctxBridge.HashUtils.hashText(payload);

    if (payloadHash === state.lastCodeHash) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_DUPLICATE_SKIPPED', {
        hash: payloadHash,
      });
      return;
    }

    await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_CANDIDATE_FOUND', {
      hash: payloadHash,
      length: payload.length,
      preview: payload.slice(0, 120),
    });

    const stablePayload = trackStablePayload(payload);
    if (!stablePayload) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_WAITING_STABLE');
      return;
    }

    if (stablePayload.hash === state.lastCodeHash) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_DUPLICATE_SKIPPED', {
        hash: stablePayload.hash,
      });
      return;
    }

    const latestState = getState();
    if (!latestState.enabled || !latestState.isAgentTab) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_COPY_CANCELLED_DISABLED', {
        hash: stablePayload.hash,
      });
      return;
    }

    await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_COPY_START', {
      hash: stablePayload.hash,
      length: stablePayload.payload.length,
      preview: stablePayload.payload.slice(0, 120),
    });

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

    await window.RunctxBridge.HttpBridgeTransport?.log?.('PAYLOAD_COPIED', {
      hash: stablePayload.hash,
      length: stablePayload.payload.length,
      payloadCount,
    });

    setState({ lastCodeHash: stablePayload.hash, payloadCount });

    await chrome.storage.local.set({
      payloadCount,
      lastCodeHash: stablePayload.hash,
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
