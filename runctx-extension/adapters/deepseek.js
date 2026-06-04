window.RunctxBridge = window.RunctxBridge || {};
window.RunctxBridge.AppAdapters = window.RunctxBridge.AppAdapters || {};

window.RunctxBridge.AppAdapters.deepseek = {
  matches: () => location.hostname.includes('chat.deepseek.com'),

  getBusyReason: () => '',

  getSendButton: () => {
    const selectors = [
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
  },
};
