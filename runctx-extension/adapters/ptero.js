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

window.RunctxBridge.AppAdapters.ptero = {
  matches: () => location.hostname.includes("ptero.pro"),

  getChatInput: () => {
    const selectors = [
      "textarea#chat-input.chat-input",
      "#chat-input",
      "#chat-input-area textarea[placeholder]",
      "textarea",
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    // Ptero swaps the send button's icon to a stop icon while generating.
    // Detect by checking whether the stop icon inside #chat-send-btn is visible.
    const sendBtn = document.getElementById("chat-send-btn");
    if (sendBtn) {
      const stopIcon = sendBtn.querySelector(".chat-icon-stop");
      if (stopIcon && isVisible(stopIcon)) {
        return "Ptero is still processing input";
      }
    }

    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
      '[class*="stop-button"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Ptero is still processing input" : "";
  },

  getSendButton: () => {
    // Primary: the exact composer send button.
    const btn = document.getElementById("chat-send-btn");
    if (btn) {
      const stopIcon = btn.querySelector(".chat-icon-stop");
      const isGenerating = stopIcon && isVisible(stopIcon);
      const disabled =
        btn.disabled ||
        btn.getAttribute("aria-disabled") === "true" ||
        btn.classList.contains("disabled");
      if (!disabled && !isGenerating) return btn;
    }

    const selectors = [
      "button#chat-send-btn.chat-send-btn",
      '.chat-send-btn[title="Send"]',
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

  // Ptero sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
