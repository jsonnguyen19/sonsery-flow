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

window.__RUNCTX__.AppAdapters.aistudio = {
  matches: () => location.hostname.includes("aistudio.google.com"),

  // Conversation id from the URL: /prompts/<id> or /prompt/<id> -> <id>.
  getSessionId: () => (location.pathname.match(/\/prompts?\/([a-z0-9-]+)/i) || [])[1] || null,

  // @mention support — AI Studio's composer is a TEXTAREA (Angular form
  // control `promptText`), not contenteditable. So the caret is computed via
  // selectionStart/End and text is inserted via value + input event, exactly
  // like the DeepSeek adapter.
  supportsMention: true,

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

  /**
   * Compute the caret rect inside the textarea by mirroring the text before
   * the caret. Returns a DOMRect-like object.
   */
  getCaretRect(composer) {
    if (!composer || composer.tagName !== "TEXTAREA") {
      return window.__RUNCTX__.Mention?.defaultGetCaretRect?.() || null;
    }
    try {
      const pos = composer.selectionStart ?? 0;
      const before = composer.value.slice(0, pos);
      const after = composer.value.slice(pos);

      // Mirror div to measure the caret position.
      const mirror = document.createElement("div");
      const cs = window.getComputedStyle(composer);
      const props = [
        "boxSizing",
        "width",
        "height",
        "overflowX",
        "overflowY",
        "borderTopWidth",
        "borderRightWidth",
        "borderBottomWidth",
        "borderLeftWidth",
        "paddingTop",
        "paddingRight",
        "paddingBottom",
        "paddingLeft",
        "fontStyle",
        "fontVariant",
        "fontWeight",
        "fontStretch",
        "fontSize",
        "fontFamily",
        "lineHeight",
        "textAlign",
        "textTransform",
        "textIndent",
        "letterSpacing",
        "wordSpacing",
        "whiteSpace",
        "wordWrap",
        "wordBreak",
      ];
      for (const p of props) mirror.style[p] = cs[p];
      mirror.style.position = "absolute";
      mirror.style.visibility = "hidden";
      mirror.style.whiteSpace = "pre-wrap";
      mirror.style.wordWrap = "break-word";
      mirror.style.overflow = "hidden";
      mirror.style.width = cs.width;

      mirror.textContent = before;
      const marker = document.createElement("span");
      marker.textContent = "\u200b";
      mirror.appendChild(marker);
      mirror.appendChild(document.createTextNode(after));
      document.body.appendChild(mirror);

      const composerRect = composer.getBoundingClientRect();
      const markerRect = marker.getBoundingClientRect();
      const mirrorRect = mirror.getBoundingClientRect();
      const scrollTop = composer.scrollTop || 0;

      let top = composerRect.top + (markerRect.top - mirrorRect.top) - scrollTop;
      let left = composerRect.left + (markerRect.left - mirrorRect.left);

      // Clamp inside the textarea.
      const minTop = composerRect.top;
      const maxTop = composerRect.bottom - 18;
      if (top < minTop) top = minTop;
      if (top > maxTop) top = maxTop;
      if (left < composerRect.left) left = composerRect.left;
      if (left > composerRect.right) left = composerRect.right;

      document.body.removeChild(mirror);
      return {
        top,
        left,
        bottom: top + 18,
        right: left,
        width: 0,
        height: 18,
      };
    } catch {
      return window.__RUNCTX__.Mention?.defaultGetCaretRect?.() || null;
    }
  },

  /**
   * Insert text into the textarea at the caret (selectionStart).
   * Uses setRangeText when available (preserves undo), else value rebuild.
   */
  insertText(composer, text) {
    if (!composer || composer.tagName !== "TEXTAREA") return false;
    try {
      composer.focus?.({ preventScroll: true });
      const start = composer.selectionStart ?? composer.value.length;
      const end = composer.selectionEnd ?? start;
      if (typeof composer.setRangeText === "function") {
        composer.setRangeText(text, start, end, "end");
      } else {
        const before = composer.value.slice(0, start);
        const after = composer.value.slice(end);
        composer.value = before + text + after;
        const caret = start + text.length;
        composer.selectionStart = caret;
        composer.selectionEnd = caret;
      }
      composer.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text,
        })
      );
      return true;
    } catch {
      return false;
    }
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
