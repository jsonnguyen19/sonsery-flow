window.RunctxBridge = window.RunctxBridge || {};
window.RunctxBridge.AppAdapters = window.RunctxBridge.AppAdapters || {};

window.RunctxBridge.AppAdapters.gemini = {
  matches: () => location.hostname.includes('gemini.google.com'),

  getBusyReason: () => '',

  getSendButton: () => {
    const selectors = [
      'button[aria-label*="Send"]',
      'button[aria-label*="Submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
  },
};
