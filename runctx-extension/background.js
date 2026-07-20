chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'RUNCTX_GET_TAB_ID') {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return true;
  }
});
