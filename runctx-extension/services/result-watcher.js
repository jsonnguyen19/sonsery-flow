window.RunctxBridge = window.RunctxBridge || {};

// Toast debounce trackers
window._lastResultToast = 0;
window._lastProcessToast = 0;
window._lastSuccessToast = 0;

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

let _lastInjectedResultHash = '';

window.RunctxBridge.ResultWatcher = {
  async pasteResultIfNeeded({ getState, setState }) {
    const logger = window.RunctxBridge.Logger;
    const state = getState();

    const result = await getResultFromBridge();
    if (!result?.text) {
      return;
    }

    // Deduplicate: skip if same result hash already injected
    if (result.hash && result.hash === _lastInjectedResultHash) {
      return;
    }

    const trimmed = window.RunctxBridge.HashUtils.cleanCodeBlock(result.text);
    // Check if it's valid JSON with success/error structure
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.success !== 'boolean') {
        throw new Error('Missing success field');
      }
      // Valid new format
    } catch (e) {
      // Check for old format
      if (!trimmed.startsWith('RUNCTX_RESULT')) {
        if (await window.RunctxBridge.shouldShowToasts()) {
            window.RunctxBridge.showToast('⚠️ Invalid result format', 'warn');
        }
        return;
      }
    }

    // Manual mode: only show result ready toast once
    if (!state.enabled) {
      if (await window.RunctxBridge.shouldShowToasts()) {
        const now = Date.now();
        if (!window._lastResultToast || now - window._lastResultToast > 3000) {
          window.RunctxBridge.showToast('📥 Result ready - click Paste to use', 'info');
          window._lastResultToast = now;
        }
      }
      return;
    }

    // Automation mode: show processing toast once
    const now = Date.now();
    if (await window.RunctxBridge.shouldShowToasts()) {
      if (!window._lastProcessToast || now - window._lastProcessToast > 3000) {
        window.RunctxBridge.showToast('⏳ Processing result...', 'info');
        window._lastProcessToast = now;
      }
    }
    
    logger.info('New result detected', {
      source: result.source,
      length: trimmed.length,
    });

    const resultCount = state.resultCount + 1;

    let injected = false;
    let injectionMethod = '';

    try {
      injected = window.RunctxBridge.DomTransport.inject(trimmed);
      if (injected) injectionMethod = 'DOM';
      logger.info('DOM inject finished', { injected });
    } catch (error) {
      logger.error('DOM inject crashed', error);
    }

    if (!injected) {
      try {
        injected = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
        if (injected) injectionMethod = 'fallback';
        logger.warn('Fallback paste attempted', { injected });
      } catch (error) {
        logger.error('Fallback paste crashed', error);
      }
    }

    if (!injected) {
      if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('❌ Cannot find chat input', 'error');
      }
      logger.error('Result injection failed: chat input not found or rejected');
      return;
    }

    // Show success toast once (only one toast for completion)
    if (await window.RunctxBridge.shouldShowToasts()) {
      if (!window._lastSuccessToast || Date.now() - window._lastSuccessToast > 3000) {
        window.RunctxBridge.showToast('📥 Result received', 'success');
        window._lastSuccessToast = Date.now();
      }
    }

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

    // Mark as injected in-memory IMMEDIATELY to prevent re-injection on next tick
    if (result.hash) {
      _lastInjectedResultHash = result.hash;
    }

    // Consume the result only after successful injection
    const consumed = await window.RunctxBridge.HttpBridgeTransport.consumeResult();
    if (consumed) {
      await chrome.storage.local.set({
        resultCount,
        lastResultAt: new Date().toLocaleTimeString(),
      });
    } else {
      if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('⚠️ Failed to consume result - will retry', 'warn');
      }
    }

    if (injected) {
      setTimeout(async () => {
        const sent = await window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady();
        logger.info('Auto send finished', { sent });
        if (!sent) {
          if (await window.RunctxBridge.shouldShowToasts()) {
            window.RunctxBridge.showToast('⚠️ Send button not found', 'warn');
          }
        }
      }).catch(async (error) => {
        logger.error('Auto send crashed', error);
      });
    }
  },
};
