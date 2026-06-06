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
    await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_WATCHER_TICK', {
      enabled: state.enabled,
      autoPaste: state.autoPaste,
      autoSend: state.autoSend,
      lastResultHash: state.lastResultHash,
    });

    if (!state.enabled || !state.autoPaste || !state.isAgentTab) return;

    const automationResult = await readAutomationResult();
    if (!automationResult?.text) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_NONE');
      return;
    }

    await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_READ', {
      source: automationResult.source,
      length: automationResult.text.length,
      preview: automationResult.text.slice(0, 120),
    });

    const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(automationResult.text);
    if (!trimmed.startsWith('RUNCTX_RESULT')) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_IGNORED_NOT_RUNCTX', {
        source: automationResult.source,
        length: trimmed.length,
        preview: trimmed.slice(0, 120),
      });
      return;
    }

    const hash = window.RunctxBridge.HashUtils.hashText(trimmed);
    if (hash === state.lastResultHash) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_DUPLICATE_SKIPPED', {
        source: automationResult.source,
        hash,
      });
      logger.debug('Duplicate result skipped', { source: automationResult.source, hash });
      return;
    }

    await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_NEW', {
      source: automationResult.source,
      hash,
      length: trimmed.length,
    });

    logger.info('New result detected', {
      source: automationResult.source,
      hash,
      length: trimmed.length,
    });

    const resultCount = state.resultCount + 1;
    setState({ lastResultHash: hash, resultCount });

    let injected = false;
    let usedFallbackPaste = false;

    try {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_DOM_INJECT_START', { hash });
      injected = window.RunctxBridge.DomTransport.inject(trimmed);
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_DOM_INJECT_DONE', { hash, injected });
      logger.info('DOM inject finished', { injected });
    } catch (error) {
      logger.error('DOM inject crashed', error);
    }

    if (!injected) {
      try {
        await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_FALLBACK_PASTE_START', { hash });
        injected = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
        usedFallbackPaste = injected;
        await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_FALLBACK_PASTE_DONE', { hash, injected });
        logger.warn('Fallback paste attempted', { injected });
      } catch (error) {
        logger.error('Fallback paste crashed', error);
      }
    }

    if (!injected) {
      window.RunctxBridge.showToast('Could not find chat input', 'error');
      logger.error('Result injection failed: chat input not found or rejected');
    } else if (usedFallbackPaste) {
      window.RunctxBridge.showToast('Result pasted with fallback', 'warn');
    } else {
      window.RunctxBridge.showToast(automationResult.source === 'bridge' ? 'Result injected from bridge' : 'Result injected', 'success');
    }

    if (injected && state.autoSend) {
      await window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_AUTO_SEND_SCHEDULED', { hash });
      setTimeout(() => {
        const latestState = getState();
        if (!latestState.enabled || !latestState.autoSend || !latestState.isAgentTab) {
          window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_AUTO_SEND_CANCELLED_DISABLED', { hash });
          return;
        }

        window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_AUTO_SEND_START', { hash });
        window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady().then((sent) => {
          window.RunctxBridge.HttpBridgeTransport?.log?.('RESULT_AUTO_SEND_DONE', { hash, sent });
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
