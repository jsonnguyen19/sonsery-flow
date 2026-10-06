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

window.__RUNCTX__.AppAdapters.zai = {
  matches: () => location.hostname.includes("chat.z.ai"),

  // Conversation id from the URL: /c/<id> -> <id>.
  getSessionId: () => (location.pathname.match(/\/c\/([a-z0-9-]+)/i) || [])[1] || null,

  getChatInput: () => {
    const selectors = ["textarea#chat-input", "textarea", '[contenteditable="true"]'];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Dừng"]',
      'button[aria-label*="Hủy"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Z.ai is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      "button#send-message-button",
      'button[aria-label="Send Message"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(
        (el) =>
          el &&
          !el.disabled &&
          el.getAttribute("aria-disabled") !== "true" &&
          !el.classList.contains("disabled")
      );
  },

  collapseSidebar: () => false,
};
