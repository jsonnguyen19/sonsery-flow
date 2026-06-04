window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.ResultWatcher = {
  async pasteResultIfNeeded({ getState, setState }) {
    const state = getState();
    if (!state.enabled || !state.autoPaste) return;

    let text = '';
    try {
      text = await window.RunctxBridge.ClipboardTransport.read();
    } catch {
      return;
    }

    const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(text);
    if (!trimmed.startsWith('RUNCTX_RESULT')) return;

    const hash = window.RunctxBridge.HashUtils.hashText(trimmed);
    if (hash === state.lastResultHash) return;

    const resultCount = state.resultCount + 1;
    setState({ lastResultHash: hash, resultCount });

    const pasted = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
    if (!pasted) {
      window.RunctxBridge.showToast('Could not find chat input', 'error');
    } else {
      window.RunctxBridge.showToast('Result pasted', 'success');
    }

    if (pasted && state.autoSend) {
      setTimeout(() => {
        window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady().then((sent) => {
          window.RunctxBridge.showToast(sent ? 'Message sent' : 'Send button not found after waiting', sent ? 'success' : 'warn');
        });
      }, 250);
    }

    await chrome.storage.local.set({
      resultCount,
      lastResultAt: new Date().toLocaleTimeString(),
    });
  },
};
