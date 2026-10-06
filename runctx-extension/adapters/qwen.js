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

window.__RUNCTX__.AppAdapters.qwen = {
  matches: () => location.hostname.includes("chat.qwen.ai"),

  // Conversation id from the URL: /c/<uuid> -> <uuid>.
  getSessionId: () => (location.pathname.match(/\/c\/([a-z0-9-]+)/i) || [])[1] || null,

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

  // Detect whether the Qwen sidebar is currently expanded.
  getSidebarState: () => {
    const toggle = window.__RUNCTX__.AppAdapters.qwen.getSidebarToggle();
    if (!toggle) return "unknown";
    const rect = toggle.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? "expanded" : "collapsed";
  },

  // Find the sidebar collapse/expand toggle button.
  // The toggle button has id="sidebar-toggle-button" and contains a svg with use#qwpcicon-sidebarLeft
  getSidebarToggle: () => {
    const btn = document.getElementById("sidebar-toggle-button");
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? btn : null;
  },

  // Collapse the sidebar if it is currently expanded.
  // Returns true if a click was performed, false otherwise.
  collapseSidebar: () => {
    const state = window.__RUNCTX__.AppAdapters.qwen.getSidebarState();
    if (state !== "expanded") return false;

    const btn = window.__RUNCTX__.AppAdapters.qwen.getSidebarToggle();
    if (!btn) return false;

    // Dispatch the full pointer + mouse sequence to be safe.
    const fireMouse = (type, extra = {}) => {
      btn.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          ...extra,
        })
      );
    };
    const firePointer = (type) => {
      btn.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: "mouse",
          isPrimary: true,
        })
      );
    };

    try {
      firePointer("pointerdown");
      fireMouse("mousedown");
      firePointer("pointerup");
      fireMouse("mouseup");
      fireMouse("click");
      window.__RUNCTX__.Logger?.debug("[QW-collapse] full event sequence dispatched");
    } catch (e) {
      window.__RUNCTX__.Logger?.warn("[QW-collapse] event dispatch failed, fallback .click():", e);
      btn.click();
    }

    return true;
  },
};
