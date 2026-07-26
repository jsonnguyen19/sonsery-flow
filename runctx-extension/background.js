// Bridge proxy to bypass Private Network Access (PNA) restriction
const BRIDGE_URL = 'http://127.0.0.1:8765';

async function proxyBridgeRequest(endpoint, options = {}) {
  const url = `${BRIDGE_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  return response;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'RUNCTX_GET_TAB_ID') {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return true;
  }

  if (message?.type === 'RUNCTX_BRIDGE_GET_RESULT') {
    proxyBridgeRequest(`/result?t=${Date.now()}`)
      .then(async (res) => {
        if (!res.ok) {
          sendResponse({ error: `HTTP ${res.status}` });
          return;
        }
        const data = await res.json();
        sendResponse({ data });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === 'RUNCTX_BRIDGE_CONSUME_RESULT') {
    proxyBridgeRequest('/result/consume', { method: 'POST' })
      .then((res) => {
        sendResponse({ ok: res.ok, status: res.status });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === 'RUNCTX_SWITCH_TAB') {
    handleSwitchTab(message.target, message.message)
      .then((result) => {
        sendResponse(result);
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }
});

async function handleSwitchTab(target, message) {
  console.log('🔄 Switching tab to:', target, message);
  
  // Get all tabs
  const tabs = await chrome.tabs.query({});
  console.log('📋 All tabs:', tabs.map(t => ({ id: t.id, url: t.url, active: t.active, pinned: t.pinned })));
  
  // Get tab URLs from storage
  const state = await chrome.storage.local.get(['tabUrls']);
  const urls = state.tabUrls || {};
  console.log('📌 Stored URLs:', urls);
  
  // Get URL pattern for target role
  const targetUrlPattern = urls[target];
  if (!targetUrlPattern) {
    return { ok: false, error: `No URL pattern found for role: ${target}. Please set up the tab role first.` };
  }
  console.log('🎯 Target URL pattern:', targetUrlPattern);
  
  // Find tab with matching URL pattern
  let targetTab = null;
  for (const tab of tabs) {
    if (tab.url && tab.url.includes(targetUrlPattern)) {
      targetTab = tab;
      console.log('✅ Found matching tab:', tab.id, tab.url);
      break;
    }
  }
  
  // Also check by session ID if URL pattern doesn't match exactly
  if (!targetTab) {
    // Extract session ID from pattern (e.g., /s/xxxx-xxxx-xxxx)
    const sessionMatch = targetUrlPattern.match(/\/s\/[a-f0-9-]+/);
    if (sessionMatch) {
      console.log('🔍 Searching by session ID:', sessionMatch[0]);
      for (const tab of tabs) {
        if (tab.url && tab.url.includes(sessionMatch[0])) {
          targetTab = tab;
          console.log('✅ Found tab by session ID:', tab.id, tab.url);
          break;
        }
      }
    }
  }
  
  if (!targetTab) {
    console.log('❌ No tab found');
    return { ok: false, error: `No tab found matching URL: ${targetUrlPattern}. Please open the ${target} tab.` };
  }
  
  const targetTabId = targetTab.id;
  console.log('🔄 Switching to tab:', targetTabId);
  
  // Switch to the tab
  await chrome.tabs.update(targetTabId, { active: true });
  
  // Pin the tab
  await chrome.tabs.update(targetTabId, { pinned: true });
  
  // Unpin old tab if any
  const oldState = await chrome.storage.local.get(['pinnedTabId']);
  if (oldState.pinnedTabId && oldState.pinnedTabId !== targetTabId) {
    try {
      await chrome.tabs.update(oldState.pinnedTabId, { pinned: false });
    } catch (e) {
      // Tab may not exist anymore
    }
  }
  
  // Pin new tab
  await chrome.tabs.update(targetTabId, { pinned: true });
  
  // Save pinned tab id
  await chrome.storage.local.set({ pinnedTabId: targetTabId });
  
  // Update tabRoles with new tabId for consistency
  const roleState = await chrome.storage.local.get(['tabRoles']);
  const roles = roleState.tabRoles || {};
  // Remove old entries for this role
  for (const [tabId, role] of Object.entries(roles)) {
    if (role === target) {
      delete roles[tabId];
    }
  }
  roles[targetTabId] = target;
  await chrome.storage.local.set({ tabRoles: roles });
  
  console.log(`✅ Switched to ${target} tab:`, targetTabId);
  
  // If there's a message, inject it into the chat
  if (message) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: (msg) => {
          // Try to inject message into chat input
          const selectors = [
            'div[contenteditable="true"]',
            'textarea',
            '[contenteditable="true"]',
            '#prompt-textarea',
            '[data-testid="prompt-textarea"]'
          ];
          
          let target = null;
          for (const selector of selectors) {
            target = document.querySelector(selector);
            if (target) break;
          }
          
          if (!target) {
            console.warn('No chat input found for message injection');
            return false;
          }
          
          target.focus();
          
          if (target.tagName === 'TEXTAREA') {
            target.value = msg;
            target.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            target.textContent = msg;
            target.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              inputType: 'insertText',
              data: msg
            }));
          }
          
          return true;
        },
        args: [message],
      });
      
      // Auto-send after message injection
      setTimeout(async () => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            func: async () => {
              const sent = await window.RunctxBridge?.AdapterRegistry?.clickSendButtonWhenReady?.();
              console.log('Auto-send after switch:', sent);
              return sent;
            },
          });
        } catch (e) {
          console.warn('Auto-send after switch failed:', e);
        }
      }, 500);
    } catch (e) {
      console.warn('Message injection failed:', e);
    }
  }
  
  return { ok: true, tabId: targetTabId };
}
