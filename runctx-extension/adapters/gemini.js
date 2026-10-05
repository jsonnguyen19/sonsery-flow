window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

// ============================================================
// GEMINI ADAPTER
// ============================================================
// Composer: Quill editor `div.ql-editor[contenteditable="true"]` wrapped in
// `rich-textarea`. Gemini also has older `textarea` fallbacks in some builds.

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
  );
}

// @runctx-mention-block:start
// ---- Pro @mention integration ---------------------------------------
// Gemini uses a Quill editor (`div.ql-editor[contenteditable="true"]`).
// Gemini opens NO native '@' popover -> no CSS to hide.
// We override two core defaults for Gemini-specific edge cases:
//   - getChatInput: anchor to the Quill editor first (generic fallbacks kept).
//   - getCaretRect: an empty Quill paragraph yields a zero collapsed rect ->
//     the dropdown would jump to the page's top-left corner.
//   - insertText: Quill does not always honor execCommand("insertText") ->
//     fall back to text nodes + <br> + beforeinput/input events.
//
// Everything between the two markers is stripped from the Community build
// by scripts/split/06-strip-manifest-and-adapters.sh.
const GEMINI_COMPOSER_SELECTORS = [
  'div.ql-editor[contenteditable="true"]',
  'rich-textarea div[contenteditable="true"]',
  'div[contenteditable="true"][aria-label*="Enter a prompt"]',
  'div[contenteditable="true"][aria-label*="Message"]',
  'div[contenteditable="true"][role="textbox"]',
  '[contenteditable="true"]',
];

function geminiGetComposer() {
  for (const selector of GEMINI_COMPOSER_SELECTORS) {
    const el = Array.from(document.querySelectorAll(selector)).find(isVisible);
    if (el) return el;
  }
  return null;
}

// Compute the caret rect for the dropdown anchor. An empty Quill paragraph
// collapses to a zero rect -> insert a temporary \u200b marker span to obtain
// a real rect, then remove it.
function geminiGetCaretRect(composer) {
  try {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0).cloneRange();
      if (composer.contains(range.startContainer)) {
        let rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) {
          const marker = document.createElement("span");
          marker.textContent = "\u200b";
          range.insertNode(marker);
          rect = marker.getBoundingClientRect();
          const parent = marker.parentNode;
          parent.removeChild(marker);
          parent.normalize?.();
        }
        if (rect.width || rect.height || rect.top) return rect;
      }
    }
  } catch {
    /* fallthrough */
  }
  // Last-resort: anchor to the composer's top-left so the dropdown is still
  // usable (never at the page corner 0,0).
  const fallback = composer.getBoundingClientRect();
  return {
    top: fallback.top,
    left: fallback.left,
    bottom: fallback.bottom,
    right: fallback.right,
    width: 0,
    height: 0,
  };
}

// Insert text into the Quill composer.
// Try execCommand first (keeps undo history); fall back to inserting text
// nodes + <br> for newlines and dispatching beforeinput/input so Quill
// syncs its internal delta.
function geminiInsertText(composer, text) {
  if (!composer) return false;
  const str = String(text == null ? "" : text);
  try {
    composer.focus?.({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    if (!composer.contains(range.startContainer)) return false;

    let ok = false;
    try {
      ok = document.execCommand("insertText", false, str);
    } catch {
      ok = false;
    }
    if (ok) {
      composer.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: str })
      );
      return true;
    }

    range.deleteContents();
    const parts = str.split("\n");
    let last = null;
    parts.forEach((part, i) => {
      if (i > 0) {
        const br = document.createElement("br");
        range.insertNode(br);
        range.setStartAfter(br);
        last = br;
      }
      if (part) {
        const node = document.createTextNode(part);
        range.insertNode(node);
        range.setStartAfter(node);
        last = node;
      }
    });
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    if (last) {
      composer.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: str,
        })
      );
      composer.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: str })
      );
    }
    return true;
  } catch {
    return false;
  }
}
// @runctx-mention-block:end

window.__RUNCTX__.AppAdapters.gemini = {
  matches: () => location.hostname.includes("gemini.google.com"),

  getChatInput: () => {
    const selectors = [
      'div.ql-editor[contenteditable="true"]',
      'rich-textarea div[contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="Enter a prompt"]',
      'div[contenteditable="true"][aria-label*="Message"]',
      "textarea",
    ];

    return selectors.map((selector) => document.querySelector(selector)).find(Boolean);
  },

  getBusyReason: () => {
    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Pause"]',
    ];

    const isBusy = busySelectors.some((selector) => document.querySelector(selector));
    return isBusy ? "Gemini is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      '[data-test-id="send-button-container"] gem-icon-button.submit.has-input button',
      '[data-test-id="send-button-container"] gem-icon-button[aria-disabled="false"] button',
      "gem-icon-button.send-button.submit.has-input button",
      'button[aria-label*="Gửi tin nhắn"]',
      'button[aria-label*="Send message"]',
      'button[aria-label*="Send"]',
      'button[aria-label*="Submit"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find(
        (el) =>
          el &&
          !el.disabled &&
          el.closest("gem-icon-button")?.getAttribute("aria-disabled") !== "true"
      );
  },
};

// Merge the Pro @mention capabilities into the adapter (stripped in Community).
// @runctx-mention-merge:start
Object.assign(window.__RUNCTX__.AppAdapters.gemini, {
  supportsMention: true,
  getChatInput: geminiGetComposer,
  getCaretRect: geminiGetCaretRect,
  insertText: geminiInsertText,
});
// @runctx-mention-merge:end
