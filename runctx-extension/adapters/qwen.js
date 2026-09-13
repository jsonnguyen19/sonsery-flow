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

window.RunctxBridge.AppAdapters.qwen = {
  matches: () => location.hostname.includes("chat.qwen.ai"),

  getChatInput: () => {
    const selectors = [
      "textarea.message-input-textarea",
      'div[contenteditable="true"][role="textbox"]',
      "textarea",
      '[contenteditable="true"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    // Qwen shows a stop button while generating. The send button becomes
    // disabled during generation too, so we look for explicit stop controls.
    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Dừng"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Hủy"]',
      '[class*="stop-button"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Qwen is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      ".chat-prompt-send-button button.send-button",
      ".message-input-right-button-send button",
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

  collapseSidebar: () => false,
};
