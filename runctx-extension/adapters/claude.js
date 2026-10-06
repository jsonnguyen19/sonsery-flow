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

function isEnabledButton(el) {
  if (!el || !isVisible(el)) return false;
  return (
    !el.disabled &&
    el.getAttribute("aria-disabled") !== "true" &&
    el.getAttribute("data-disabled") !== "true" &&
    !el.classList.contains("disabled")
  );
}

// ============================================================
// CLAUDE ADAPTER
// ============================================================
// Composer detection + busy/send helpers. Anything appended at the bottom of
// this file must live inside marker comments, and nothing outside those
// markers may reference identifiers defined inside them.

window.__RUNCTX__.AppAdapters.claude = {
  matches: () => location.hostname.includes("claude.ai"),

  // Conversation id from the URL: /chat/<uuid> -> <uuid>.
  getSessionId: () => (location.pathname.match(/\/chat\/([a-z0-9-]+)/i) || [])[1] || null,

  getChatInput: () => {
    // Generic fallback selector list. It may be overridden at the bottom of
    // this file (via Object.assign) with a ProseMirror-anchored selector.
    const selectors = [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][enterkeyhint]',
      'div[contenteditable="true"][role="textbox"]',
      "textarea",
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
      'button[aria-label*="Interrupt"]',
      '[data-testid*="stop"] button',
      '[data-testid*="cancel"] button',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isEnabledButton)
    );
    return isBusy ? "Claude is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      'button[aria-label="Send Message"]',
      'button[aria-label="Send message"]',
      'button[aria-label*="Send"]',
      '[data-testid="send-button"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isEnabledButton))
      .find(Boolean);
  },
};

// @runctx-mention-block:start
// ---- Pro @mention integration ---------------------------------------
// Claude's composer is a Tiptap/ProseMirror `div.ProseMirror[contenteditable="true"]`.
// Claude opens NO native '@' popover (unlike ChatGPT) -> no CSS to hide.
// We override two core defaults for Claude-specific edge cases:
//   - getCaretRect: an empty paragraph <p><br></p> yields a zero collapsed
//     rect -> the dropdown would jump to the page's top-left corner.
//   - insertText: Tiptap does not always honor execCommand("insertText") ->
//     fall back to text nodes + <br> + beforeinput/input events.
//
// Everything between the two markers is stripped from the Community build
// by scripts/split/06-strip-manifest-and-adapters.sh.
const CLAUDE_COMPOSER_SELECTORS = [
  'div.ProseMirror[contenteditable="true"]',
  'div[contenteditable="true"][enterkeyhint]',
  'div[contenteditable="true"][role="textbox"]',
  'div[contenteditable="true"][aria-label*="Message"]',
  'div[contenteditable="true"][aria-label*="Talk"]',
  '[data-testid="chat-input"] div[contenteditable="true"]',
  '[data-testid="composer"] div[contenteditable="true"]',
];

function claudeGetComposer() {
  for (const selector of CLAUDE_COMPOSER_SELECTORS) {
    const el = Array.from(document.querySelectorAll(selector)).find(isVisible);
    if (el) return el;
  }
  return null;
}

// Compute the caret rect for the dropdown anchor. An empty paragraph
// collapses to a zero rect -> insert a temporary \u200b marker span to obtain
// a real rect, then remove it.
function claudeGetCaretRect(composer) {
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

// Insert text into the Tiptap/ProseMirror composer.
// Try execCommand first (keeps undo history); fall back to inserting text
// nodes + <br> for newlines and dispatching beforeinput/input so ProseMirror
// syncs its internal doc.
function claudeInsertText(composer, text) {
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

// @runctx-mention-merge:start
Object.assign(window.__RUNCTX__.AppAdapters.claude, {
  supportsMention: true,
  getChatInput: claudeGetComposer,
  getCaretRect: claudeGetCaretRect,
  insertText: claudeInsertText,
});
// @runctx-mention-merge:end
