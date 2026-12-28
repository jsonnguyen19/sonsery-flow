window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

window.__RUNCTX__.AppAdapters.duck = window.__RUNCTX__.AdapterHelpers.createSelectorAdapter({
  hostname: "duck.ai",
  busyMessage: "Duck.ai",
  inputSelectors: [
    'textarea[name="user-prompt"]',
    'textarea[aria-label="Reply..."]',
    'textarea[placeholder="Reply..."]',
    "textarea",
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
  ],
  busySelectors: [
    'button[aria-label="Stop"]',
    'button[aria-label*="Stop"]',
    'button[aria-label*="Cancel"]',
    'button[aria-label*="Abort"]',
  ],
  sendSelectors: [
    'button[type="submit"][aria-label="Send"]',
    'button[aria-label="Send"]',
    'button[type="submit"]',
  ],
});
