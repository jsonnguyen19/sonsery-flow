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

window.RunctxBridge.AppAdapters.duck = {
  matches: () => location.hostname.includes("duck.ai"),

  getChatInput: () => {
    const selectors = [
      'textarea[name="user-prompt"]',
      'textarea[aria-label="Reply..."]',
      'textarea[placeholder="Reply..."]',
      "textarea",
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    // Duck.ai shows a stop button (aria-label "Stop") while generating.
    const busySelectors = [
      'button[aria-label="Stop"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Duck.ai is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      'button[type="submit"][aria-label="Send"]',
      'button[aria-label="Send"]',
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

  // Duck.ai sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
