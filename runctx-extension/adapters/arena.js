window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

window.__RUNCTX__.AppAdapters.arena = window.__RUNCTX__.AdapterHelpers.createSelectorAdapter({
  hostname: "arena.ai",
  busyMessage: "Arena.ai",
  inputSelectors: [
    'textarea[name="message"]',
    'textarea[placeholder="Ask followup…"]',
    'textarea[placeholder^="Ask followup"]',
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
    'button[type="submit"][aria-label="Send message"]',
    'button[aria-label="Send message"]',
    'button[aria-label*="Send"]',
    'button[type="submit"]',
  ],
});
