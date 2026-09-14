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

window.RunctxBridge.AppAdapters.aistudio = {
  matches: () => location.hostname.includes("aistudio.google.com"),

  getChatInput: () => {
    const selectors = [
      'textarea[formcontrolname="promptText"]',
      'textarea[aria-label="Enter a prompt"]',
      'textarea[placeholder^="Start typing a prompt"]',
      "textarea",
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    // AI Studio shows a stop button while generating.
    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
      "ms-stop-button button",
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "AI Studio is still processing input" : "";
  },

  getSendButton: () => {
    // AI Studio uses an Angular <ms-run-button> wrapping a <button> whose
    // label is "Run" (with Ctrl shortcut). aria-disabled="true" while empty.
    const selectors = [
      "ms-run-button button",
      'button[aria-label*="Run"]',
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

  // AI Studio sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
