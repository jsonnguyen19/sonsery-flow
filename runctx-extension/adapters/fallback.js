window.RunctxBridge = window.RunctxBridge || {};
window.RunctxBridge.AppAdapters = window.RunctxBridge.AppAdapters || {};

window.RunctxBridge.AppAdapters.fallback = {
  matches: () => true,

  getBusyReason: () => '',

  getSendButton: () => {
    const selectors = [
      '[data-testid="send-button"]',
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
  },

  // Fallback adapter has no sidebar concept.
  collapseSidebar: () => false,
};
