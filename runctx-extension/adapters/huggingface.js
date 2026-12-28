window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

window.__RUNCTX__.AppAdapters.huggingface = window.__RUNCTX__.AdapterHelpers.createSelectorAdapter({
  hostname: "huggingface.co",
  busyMessage: "HuggingFace",
  inputSelectors: [
    'textarea[placeholder="Ask anything"]',
    'form textarea[role="combobox"]',
    'textarea[role="combobox"]',
    "textarea",
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
  ],
  busySelectors: [
    'button[aria-label*="Stop"]',
    'button[aria-label*="Cancel"]',
    'button[aria-label*="Abort"]',
    '[class*="stop-button"]',
  ],
  sendSelectors: [
    'button[aria-label="Send"]',
    'button[aria-label*="Send"]',
    'form button[type="submit"]',
    'button[type="submit"]',
  ],
});
