window.RunctxBridge = window.RunctxBridge || {};

async function getResultFromBridge() {
  const logger = window.RunctxBridge.Logger;
  const bridgeResult = await window.RunctxBridge.HttpBridgeTransport.getResult();

  if (bridgeResult?.result) {
    return {
      source: 'bridge',
      text: bridgeResult.result,
    };
  }

  return null;
}

window.RunctxBridge.ResultWatcher = {
  async pasteResultIfNeeded({ getState, setState }) {
    const logger = window.RunctxBridge.Logger;
    const state = getState();

    const result = await getResultFromBridge();
    if (!result?.text) {
      return;
    }

    window.RunctxBridge.showToast('📥 Result received from bridge', 'info');

    const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(result.text);
    if (!trimmed.startsWith('RUNCTX_RESULT')) {
      window.RunctxBridge.showToast('⚠️ Invalid result format (missing RUNCTX_RESULT)', 'warn');
      return;
    }

    if (!state.enabled) {
      // Manual mode: notify only
      window.RunctxBridge.showToast('📋 Result ready — click Paste', 'info');
      return;
    }

    // Automation mode
    window.RunctxBridge.showToast('⚡ Automation mode: processing result...', 'info');
    
    logger.info('New result detected', {
      source: result.source,
      length: trimmed.length,
    });

    const resultCount = state.resultCount + 1;

    let injected = false;
    let injectionMethod = '';

    window.RunctxBridge.showToast('💉 Injecting result into chat...', 'info');

    try {
      injected = window.RunctxBridge.DomTransport.inject(trimmed);
      if (injected) injectionMethod = 'DOM';
      logger.info('DOM inject finished', { injected });
    } catch (error) {
      logger.error('DOM inject crashed', error);
      window.RunctxBridge.showToast('⚠️ DOM inject crashed: ' + error.message, 'error');
    }

    if (!injected) {
      window.RunctxBridge.showToast('🔄 Trying fallback paste...', 'info');
      try {
        injected = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
        if (injected) injectionMethod = 'fallback';
        logger.warn('Fallback paste attempted', { injected });
      } catch (error) {
        logger.error('Fallback paste crashed', error);
        window.RunctxBridge.showToast('⚠️ Fallback paste crashed: ' + error.message, 'error');
      }
    }

    if (!injected) {
      window.RunctxBridge.showToast('❌ Could not find chat input', 'error');
      logger.error('Result injection failed: chat input not found or rejected');
      return;
    }

    window.RunctxBridge.showToast('✅ Result injected via ' + injectionMethod, 'success');

    // Track token usage
    try {
      chrome.runtime.sendMessage({
        type: 'RUNCTX_TRACK_RESULT',
        result: trimmed,
        label: 'Result from bridge'
      }, (response) => {
        if (chrome.runtime.lastError) {
          console.warn('Track result error:', chrome.runtime.lastError);
        }
      });
    } catch (e) {
      console.warn('Track result failed:', e);
    }

    // Consume the result only after successful injection
    window.RunctxBridge.showToast('🗑️ Consuming result from bridge...', 'info');
    const consumed = await window.RunctxBridge.HttpBridgeTransport.consumeResult();
    if (consumed) {
      window.RunctxBridge.showToast('✅ Result consumed', 'success');
      await chrome.storage.local.set({
        resultCount,
        lastResultAt: new Date().toLocaleTimeString(),
      });
    } else {
      window.RunctxBridge.showToast('⚠️ Failed to consume result - will retry', 'warn');
    }

    if (injected) {
      window.RunctxBridge.showToast('📤 Auto-sending message...', 'info');
      setTimeout(() => {
        window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady().then((sent) => {
          logger.info('Auto send finished', { sent });
          if (sent) {
            window.RunctxBridge.showToast('✅ Message sent successfully!', 'success');
          } else {
            window.RunctxBridge.showToast('⚠️ Send button not found after waiting', 'warn');
          }
        }).catch((error) => {
          logger.error('Auto send crashed', error);
          window.RunctxBridge.showToast('❌ Auto send crashed: ' + error.message, 'error');
        });
      }, 250);
    }
  },
};
