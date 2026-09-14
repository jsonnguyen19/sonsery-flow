window.RunctxBridge = window.RunctxBridge || {};
window.RunctxBridge.AppAdapters = window.RunctxBridge.AppAdapters || {};

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
  );
}

window.RunctxBridge.AppAdapters.arena = {
  matches: () => location.hostname.includes("arena.ai"),

  getChatInput: () => {
    const selectors = [
      'textarea[name="message"]',
      'textarea[placeholder="Ask followup…"]',
      'textarea[placeholder^="Ask followup"]',
      "textarea",
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    const busySelectors = [
      'button[aria-label="Stop"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Arena.ai is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      'button[type="submit"][aria-label="Send message"]',
      'button[aria-label="Send message"]',
      'button[aria-label*="Send"]',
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

  // Arena.ai sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
