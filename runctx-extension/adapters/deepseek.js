window.RunctxBridge = window.RunctxBridge || {};
window.RunctxBridge.AppAdapters = window.RunctxBridge.AppAdapters || {};

window.RunctxBridge.AppAdapters.deepseek = {
  matches: () => location.hostname.includes('chat.deepseek.com'),

  getBusyReason: () => {
    const busySelectors = [
      'div[role="button"].ds-button[aria-label*="Stop"]',
      'div[role="button"].ds-button[aria-label*="Cancel"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
    ];

    const isBusy = busySelectors.some((selector) => document.querySelector(selector));
    return isBusy ? 'DeepSeek is still processing input' : '';
  },

  getSendButton: () => {
    const selectors = [
      'div[role="button"].ds-button--primary.ds-button--filled.ds-button--circle',
      'div[role="button"].ds-button--primary.ds-button--icon-relative-m',
      'div[role="button"].ds-button--filled.ds-button--circle',
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find((el) => el && el.getAttribute('aria-disabled') !== 'true' && !el.classList.contains('ds-button--disabled'));
  },
};
