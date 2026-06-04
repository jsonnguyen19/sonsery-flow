window.RunctxBridge = window.RunctxBridge || {};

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

window.RunctxBridge.PayloadWatcher = {
  async copyPayloadIfNeeded({ getState, setState }) {
    const state = getState();
    if (!state.enabled) return;

    const payload = getLastPayloadBlock();
    if (!payload) return;

    const hash = window.RunctxBridge.HashUtils.hashText(payload);
    if (hash === state.lastCodeHash) return;

    const copied = await window.RunctxBridge.ClipboardTransport.write(payload);
    if (!copied) {
      window.RunctxBridge.showToast('Clipboard write failed', 'error');
      return;
    }

    const payloadCount = state.payloadCount + 1;

    window.RunctxBridge.showToast('Payload copied', 'success');
    setState({ lastCodeHash: hash, payloadCount });

    await chrome.storage.local.set({
      payloadCount,
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
