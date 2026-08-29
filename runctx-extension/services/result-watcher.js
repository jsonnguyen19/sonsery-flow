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

    if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('📥 Result received from bridge', 'info');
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

    if (!state.enabled) {
      // Manual mode: notify only
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('📋 Result ready — click Paste', 'info');
      }
      return;
    }

    // Automation mode
    if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('⚡ Automation mode: processing result...', 'info');
    }
    
    logger.info('New result detected', {
      source: result.source,
      length: trimmed.length,
    });

    const resultCount = state.resultCount + 1;

    let injected = false;
    let injectionMethod = '';

    if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('💉 Injecting result into chat...', 'info');
    }

    try {
      injected = window.RunctxBridge.DomTransport.inject(trimmed);
      if (injected) injectionMethod = 'DOM';
      logger.info('DOM inject finished', { injected });
    } catch (error) {
      logger.error('DOM inject crashed', error);
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('⚠️ DOM inject crashed: ' + error.message, 'error');
      }
    }

    if (!injected) {
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('🔄 Trying fallback paste...', 'info');
      }
      try {
        injected = window.RunctxBridge.AdapterRegistry.pasteTextToChat(trimmed);
        if (injected) injectionMethod = 'fallback';
        logger.warn('Fallback paste attempted', { injected });
      } catch (error) {
        logger.error('Fallback paste crashed', error);
        if (await window.RunctxBridge.shouldShowToasts()) {
            window.RunctxBridge.showToast('⚠️ Fallback paste crashed: ' + error.message, 'error');
        }
      }
    }

    if (!injected) {
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('❌ Could not find chat input', 'error');
      }
      logger.error('Result injection failed: chat input not found or rejected');
      return;
    }

    if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('✅ Result injected via ' + injectionMethod, 'success');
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
    if (await window.RunctxBridge.shouldShowToasts()) {
        window.RunctxBridge.showToast('🗑️ Consuming result from bridge...', 'info');
    }
    const consumed = await window.RunctxBridge.HttpBridgeTransport.consumeResult();
    if (consumed) {
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('✅ Result consumed', 'success');
      }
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
      if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('📤 Auto-sending message...', 'info');
      }
      setTimeout(async () => {
        const sent = await window.RunctxBridge.AdapterRegistry.clickSendButtonWhenReady();
        logger.info('Auto send finished', { sent });
        if (sent) {
          if (await window.RunctxBridge.shouldShowToasts()) {
            window.RunctxBridge.showToast('✅ Message sent successfully!', 'success');
          }
        } else {
          if (await window.RunctxBridge.shouldShowToasts()) {
            window.RunctxBridge.showToast('⚠️ Send button not found after waiting', 'warn');
          }
        }
      }).catch(async (error) => {
        logger.error('Auto send crashed', error);
        if (await window.RunctxBridge.shouldShowToasts()) {
          window.RunctxBridge.showToast('❌ Auto send crashed: ' + error.message, 'error');
        }
      });
    }
  },
};
