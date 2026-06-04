window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.AdapterRegistry = {
  getCurrentAdapter() {
    const adapters = window.RunctxBridge.AppAdapters || {};
    return Object.values(adapters).find((adapter) => adapter.matches()) || adapters.fallback;
  },

  getChatInput() {
    const adapter = this.getCurrentAdapter();
    const adapterInput = adapter.getChatInput?.();

    if (adapterInput) return adapterInput;

    const selectors = [
      'div.ProseMirror[contenteditable="true"]',
      '[data-testid="prompt-textarea"]',
      '#prompt-textarea',
      'textarea',
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find(Boolean);
  },

  pasteTextToChat(text) {
    const target = this.getChatInput();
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
  },

  async waitForSendButton({ timeoutMs = 15000, intervalMs = 500 } = {}) {
    const adapter = this.getCurrentAdapter();
    const startedAt = Date.now();
    let hasShownWaitingToast = false;

    while (Date.now() - startedAt < timeoutMs) {
      const busyReason = adapter.getBusyReason?.() || '';

      if (busyReason) {
        if (!hasShownWaitingToast) {
          window.RunctxBridge.showToast(`${busyReason}. Waiting to send...`, 'warn');
          hasShownWaitingToast = true;
        }
        await window.RunctxBridge.sleep(intervalMs);
        continue;
      }

      const button = adapter.getSendButton?.();
      if (button) return button;

      await window.RunctxBridge.sleep(intervalMs);
    }

    return null;
  },

  async clickSendButtonWhenReady() {
    const button = await this.waitForSendButton();
    if (!button) return false;

    button.click();
    return true;
  },
};
