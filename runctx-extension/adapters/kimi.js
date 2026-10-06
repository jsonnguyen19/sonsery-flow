window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
  );
}

window.__RUNCTX__.AppAdapters.kimi = {
  matches: () => location.hostname.includes("kimi.ai") || location.hostname.includes("kimi.com"),

  // Conversation id from the URL: /chat/<id> -> <id>.
  getSessionId: () => (location.pathname.match(/\/chat\/([a-z0-9-]+)/i) || [])[1] || null,

  getChatInput: () => {
    const selectors = [
      'div.chat-input-editor[contenteditable="true"][data-lexical-editor="true"]',
      'div[contenteditable="true"][data-lexical-editor="true"]',
      '.chat-input-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      "textarea",
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Dừng"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Hủy"]',
      '[class*="stop-button"]',
      '[class*="stop-icon"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Kimi is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      '.send-button-container:not(.disabled) svg[name="Send"]',
      ".send-button-container:not(.disabled)",
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    const candidates = selectors.flatMap((selector) =>
      Array.from(document.querySelectorAll(selector)).filter(isVisible)
    );

    // Prefer a clickable send button that is not disabled.
    for (const el of candidates) {
      if (
        el &&
        el.getAttribute("aria-disabled") !== "true" &&
        !el.disabled &&
        !el.classList.contains("disabled") &&
        !el.closest(".disabled")
      ) {
        return el.closest(".send-button-container") || el;
      }
    }

    return null;
  },

  collapseSidebar: () => false,
};
