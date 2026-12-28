window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

// ============================================================
// CHATGPT ADAPTER
// ============================================================
// Composer: ProseMirror `div.ProseMirror#prompt-textarea[contenteditable="true"]`.

// @runctx-mention-block:start
// ---- @mention integration (Pro) -------------------------------------
// ChatGPT opens its OWN "@" popover (Radix Popper, `div.popover.z-50`) as soon
// as the user types '@'. We hide it with an injected <style> so only OUR
// dropdown is visible. ProseMirror also ignores execCommand("insertText") in
// some builds, so insertText() fires a proper beforeinput/input pair.
//
// Everything between the two markers is stripped from the Community build
// (mention/ is Pro-only) by scripts/split/06-strip-manifest-and-adapters.sh.
const CHATGPT_COMPOSER_SELECTORS = [
  'div.ProseMirror#prompt-textarea[contenteditable="true"]',
  '#prompt-textarea[contenteditable="true"]',
  'div.ProseMirror[contenteditable="true"]',
  'div[contenteditable="true"][role="textbox"]',
];

function chatgptGetComposer() {
  for (const sel of CHATGPT_COMPOSER_SELECTORS) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

// ChatGPT renders a Radix popover with class tokens `popover` + `z-50`
// anchored to the composer. We hide any such node that is NOT our own
// dropdown host (#runctx-mention-dropdown-host).
const CHATGPT_MENTION_CSS_ID = "runctx-chatgpt-mention-css";
const CHATGPT_MENTION_CSS = `
  /* Hide ChatGPT native @ popover (Radix) — keep only our dropdown. */
  div.popover.z-50:not(#runctx-mention-dropdown-host),
  div[data-radix-popper-content-wrapper] > div.popover.z-50,
  div.z-50.popover[data-side],
  div.z-50.popover[data-align] {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }
`;

function chatgptEnsureMentionCss() {
  if (document.getElementById(CHATGPT_MENTION_CSS_ID)) return;
  try {
    const style = document.createElement("style");
    style.id = CHATGPT_MENTION_CSS_ID;
    style.textContent = CHATGPT_MENTION_CSS;
    (document.head || document.documentElement).appendChild(style);
  } catch {
    /* ignore */
  }
}

// Use the selection range rect when available; fall back to the composer
// bottom-left so the dropdown is still usable.
function chatgptGetCaretRect(composer) {
  try {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0).cloneRange();
      if (composer.contains(range.startContainer)) {
        let rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) {
          // Collapsed caret at an empty block -> collapse to a marker span.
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

// ProseMirror listens to beforeinput/input. We split the text on "\n" so
// multi-line inserts create proper paragraphs.
function chatgptInsertText(composer, text) {
  if (!composer) return false;
  const str = String(text == null ? "" : text);
  try {
    composer.focus?.({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    if (!composer.contains(range.startContainer)) return false;

    // Try execCommand first (works on most ProseMirror builds and keeps
    // undo history intact).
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

    // Fallback: delete the selection + insert a text node, then fire events.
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

window.__RUNCTX__.AppAdapters.chatgpt = {
  matches: () => location.hostname.includes("chatgpt.com"),

  // Conversation id from the URL: /c/<uuid> -> <uuid>.
  getSessionId: () => (location.pathname.match(/\/c\/([a-z0-9-]+)/i) || [])[1] || null,

  getBusyReason: () => {
    const busySelectors = [
      '[data-testid="stop-button"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="Pause"]',
      'button[aria-label*="Cancel"]',
    ];

    const isBusy = busySelectors.some((selector) => document.querySelector(selector));
    return isBusy ? "ChatGPT is still processing input" : "";
  },

  getSendButton: () => {
    // Ordered from most to least stable across ChatGPT builds/locales.
    // - data-composer-primary-action: stable hook on the new composer button.
    // - type="submit" inside the composer form: locale-independent fallback.
    // - aria-label variants: English + Vietnamese ("Gửi").
    const selectors = [
      '[data-testid="send-button"]',
      "button[data-composer-primary-action]",
      'form button[type="submit"]',
      'button[type="submit"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label="Send message"]',
      'button[aria-label="Gửi"]',
      'button[aria-label*="Send"]',
    ];

    const isEnabled = (el) => el && !el.disabled && el.getAttribute("aria-disabled") !== "true";

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (isEnabled(el)) return el;
    }
    return null;
  },
};

// Merge the Pro @mention capabilities into the adapter (stripped in Community).
// @runctx-mention-merge:start
Object.assign(window.__RUNCTX__.AppAdapters.chatgpt, {
  supportsMention: true,
  getChatInput: chatgptGetComposer,
  getCaretRect: chatgptGetCaretRect,
  insertText: chatgptInsertText,
  onDropdownOpen() {
    // Ensure the native '@' popover stays hidden while our dropdown is open.
    chatgptEnsureMentionCss();
  },
  onDropdownClose() {
    // Nothing to restore: the CSS is a permanent, inert rule.
  },
});
// @runctx-mention-merge:end
