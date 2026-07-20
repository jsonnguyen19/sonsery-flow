window.RunctxBridge = window.RunctxBridge || {};

let clipboardFallbackWarned = false;

async function readAutomationResult() {
  const logger = window.RunctxBridge.Logger;
  const bridgeResult = await window.RunctxBridge.HttpBridgeTransport.readNextResult();

  if (bridgeResult?.result) {
    return {
      source: 'bridge',
      text: bridgeResult.result,
    };
  }

  if (bridgeResult?.available) {
    return null;
  }

  try {
    const clipboardText = await window.RunctxBridge.ClipboardTransport.read();
    return {
      source: 'clipboard',
      text: clipboardText,
    };
  } catch (error) {
    if (!document.hasFocus()) {
      return null;
    }

    if (!clipboardFallbackWarned) {
      logger.error('Clipboard fallback failed unexpectedly.', error);
      clipboardFallbackWarned = true;
    }
    return null;
  }
}

window.RunctxBridge.ResultWatcher = {
  async pasteResultIfNeeded({ getState, setState }) {
    const logger = window.RunctxBridge.Logger;
    const state = getState();

    if (!state.enabled) {
      // Manual mode: peek bridge for new result and notify
      const peekResult = await window.RunctxBridge.HttpBridgeTransport.peekResult();
      if (!peekResult?.result) return;
      const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(peekResult.result);
      if (!trimmed.startsWith('RUNCTX_RESULT')) return;
      const hash = window.RunctxBridge.HashUtils.hashText(trimmed);
      if (hash === state.lastResultHash) return;
      setState({ lastResultHash: hash });
      window.RunctxBridge.showToast('Result ready — click Paste', 'info');
      return;
    }

    // Automation mode
    const automationResult = await readAutomationResult();
    if (!automationResult?.text) {
      return;
    }


    const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(automationResult.text);
    if (!trimmed.startsWith('RUNCTX_RESULT')) {
      return;
    }

    const hash = window.RunctxBridge.HashUtils.hashText(trimmed);
    if (hash === state.lastResultHash) {
      return;
    }

    logger.info('New result detected', {
      source: automationResult.source,
      hash,
      length: trimmed.length,
    });

    const resultCount = state.resultCount + 1;
    setState({ lastResultHash: hash, resultCount });

    let injected = false;

    try {
      injected = window.RunctxBridge.DomTransport.inject(trimmed);
      logger.info('DOM inject finished', { injected });
    } catch (error) {
      logger.error('DOM inject crashed', error);
    }

    if (!injected) {
      try {
        injected = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
        logger.warn('Fallback paste attempted', { injected });
      } catch (error) {
        logger.error('Fallback paste crashed', error);
      }
    }

    if (!injected) {
      window.RunctxBridge.showToast('Could not find chat input', 'error');
      logger.error('Result injection failed: chat input not found or rejected');
    } else {
      window.RunctxBridge.showToast('Result injected', 'success');
    }

    if (injected) {
      setTimeout(() => {
        window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady().then((sent) => {
          logger.info('Auto send finished', { sent });
          window.RunctxBridge.showToast(sent ? 'Message sent' : 'Send button not found after waiting', sent ? 'success' : 'warn');
        }).catch((error) => {
          logger.error('Auto send crashed', error);
          window.RunctxBridge.showToast('Auto send crashed. Check console.', 'error');
        });
      }, 250);
    }

    await chrome.storage.local.set({
      resultCount,
      lastResultHash: hash,
      lastResultAt: new Date().toLocaleTimeString(),
    });
  },
};
