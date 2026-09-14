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

window.RunctxBridge.AppAdapters.huggingface = {
  matches: () => location.hostname.includes("huggingface.co"),

  getChatInput: () => {
    const selectors = [
      'textarea[placeholder="Ask anything"]',
      'form textarea[role="combobox"]',
      'textarea[role="combobox"]',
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
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
      '[class*="stop-button"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "HuggingFace is still processing input" : "";
  },

  getSendButton: () => {
    // HuggingFace composer: send button sits next to the attachment button.
    // It is a <button> with aria-label "Send" (or fallback submit).
    const selectors = [
      'button[aria-label="Send"]',
      'button[aria-label*="Send"]',
      'form button[type="submit"]',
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

  // HuggingFace chat sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
