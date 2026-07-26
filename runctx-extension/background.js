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
});
