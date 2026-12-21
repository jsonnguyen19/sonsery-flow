window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

window.__RUNCTX__.AppAdapters.deepseek = {
  matches: () => location.hostname.includes("chat.deepseek.com"),

  // Conversation id from the URL: /a/chat/s/<uuid> -> <uuid>.
  getSessionId: () => (location.pathname.match(/\/s\/([a-f0-9-]+)/i) || [])[1] || null,

  getBusyReason: () => {
    const busySelectors = [
      'div[role="button"].ds-button[aria-label*="Stop"]',
      'div[role="button"].ds-button[aria-label*="Cancel"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
    ];

    const isBusy = busySelectors.some((selector) => document.querySelector(selector));
    return isBusy ? "DeepSeek is still processing input" : "";
  },

  getSendButton: () => {
    const selectors = [
      'div[role="button"].ds-button--primary.ds-button--filled.ds-button--circle',
      'div[role="button"].ds-button--primary.ds-button--icon-relative-m',
      'div[role="button"].ds-button--filled.ds-button--circle',
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => document.querySelector(selector))
      .find(
        (el) =>
          el &&
          el.getAttribute("aria-disabled") !== "true" &&
          !el.classList.contains("ds-button--disabled")
      );
  },

  // Detect whether the DeepSeek sidebar is currently expanded.
  // The sidebar is collapsed state when the collapse button still exists
  // but the sidebar container is hidden. We detect expansion by checking
  // the presence of the collapse button whose icon is the "panel" glyph.
  // The toggle button is always present (with the panel glyph) but only
  // *visible* while the sidebar is expanded. So: if the toggle button is
  // visible → sidebar is expanded; if not → sidebar is collapsed.
  getSidebarState: () => {
    const toggle = window.__RUNCTX__.AppAdapters.deepseek.getSidebarToggle();
    if (!toggle) return "unknown";
    const rect = toggle.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? "expanded" : "collapsed";
  },

  // Find the sidebar collapse/expand toggle button.
  //
  // The real toggle (confirmed via user click capture) is:
  //   div[role="button"].ds-button.ds-button--iconLabelTertiary
  // carrying the "panel" glyph (9.67272 / 0.522841). It is NOT one of the
  // 4 iconLabelPrimary buttons in the header.
  getSidebarToggle: () => {
    const PANEL_GLYPH = ["9.67272", "0.522841"];

    const candidates = Array.from(
      document.querySelectorAll('div[role="button"].ds-button--iconLabelTertiary')
    );

    const isPanelGlyph = (btn) => {
      const d = btn.querySelector("svg path")?.getAttribute("d") || "";
      return PANEL_GLYPH.every((p) => d.includes(p));
    };

    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    // Prefer a visible toggle (sidebar expanded).
    for (const btn of candidates) {
      if (isPanelGlyph(btn) && isVisible(btn)) return btn;
    }
    // Fallback: any matching toggle, even if hidden.
    for (const btn of candidates) {
      if (isPanelGlyph(btn)) return btn;
    }

    return null;
  },

  // Collapse the sidebar if it is currently expanded.
  // Returns true if a click was performed, false otherwise.
  collapseSidebar: () => {
    const state = window.__RUNCTX__.AppAdapters.deepseek.getSidebarState();
    if (state !== "expanded") return false;

    const btn = window.__RUNCTX__.AppAdapters.deepseek.getSidebarToggle();
    if (!btn) return false;

    // DeepSeek (React) may not respond to a plain .click().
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
      window.__RUNCTX__.Logger?.debug("[DS-collapse] full event sequence dispatched");
    } catch (e) {
      window.__RUNCTX__.Logger?.warn("[DS-collapse] event dispatch failed, fallback .click():", e);
      btn.click();
    }

    return true;
  },
};

// @runctx-mention-block:start
// ---- Pro @mention integration ---------------------------------------
// DeepSeek (2026) uses a TEXTAREA, not contenteditable.
// => caret is computed via selectionStart/End, insert via setRangeText/value.
// => getCaretRect is overridden to anchor the dropdown to the caret inside
//    the textarea (mirror div measurement).
//
// Everything between the two markers is stripped from the Community build
// by scripts/split/06-strip-manifest-and-adapters.sh.
function deepseekMentionGetChatInput() {
  return document.querySelector("textarea");
}

/**
 * Compute the caret rect inside a textarea by measuring the text before it.
 * Returns a DOMRect-like {top,left,bottom,right,width,height}.
 */
function deepseekMentionGetCaretRect(composer) {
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

    const span = document.createElement("span");
    span.textContent = before.length ? before.slice(-1) : " ";
    // Place the text before the caret + the marker.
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

    // If the caret is outside the visible area -> fall back to the textarea origin.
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
}

/**
 * Insert text into the textarea at the caret (selectionStart), keeping the existing text.
 * Returns true on success.
 */
function deepseekMentionInsertText(composer, text) {
  if (!composer || composer.tagName !== "TEXTAREA") return false;
  try {
    const start = composer.selectionStart ?? composer.value.length;
    const end = composer.selectionEnd ?? start;
    const before = composer.value.slice(0, start);
    const after = composer.value.slice(end);
    composer.value = before + text + after;
    const caret = start + text.length;
    composer.selectionStart = caret;
    composer.selectionEnd = caret;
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
}
// @runctx-mention-block:end

// Merge the Pro @mention capabilities into the adapter (stripped in Community).
// @runctx-mention-merge:start
Object.assign(window.__RUNCTX__.AppAdapters.deepseek, {
  supportsMention: true,
  getChatInput: deepseekMentionGetChatInput,
  getCaretRect: deepseekMentionGetCaretRect,
  insertText: deepseekMentionInsertText,
});
// @runctx-mention-merge:end

// @runctx-pro-block:start
// ============================================================
// AUTO-RETRY (rate limit) — DeepSeek only
// ============================================================
// When DeepSeek hits a rate limit after a message is sent, the model stays
// silent and a warning "retry" icon button (circular arrow glyph) appears
// next to the failed message. Behaviour:
//   1. Retry button detected -> sticky toast shown immediately.
//   2. Every 5s -> auto-click retry + toast the attempt number.
//   3. Button disappears (retry succeeded) -> success toast, loop stops.
(function setupDeepSeekAutoRetry() {
  if (!location.hostname.includes("chat.deepseek.com")) return;

  const RETRY_GLYPH = "1.272 6.21348";
  const RETRY_TOAST_ID = "runctx-ds-autoretry";
  const RETRY_INTERVAL_MS = 5000;

  const state = { attempts: 0, timerId: null, active: false };

  const getRetryButton = () => {
    const candidates = document.querySelectorAll(
      'div[role="button"].ds-button--warning.ds-button--filled'
    );
    for (const btn of candidates) {
      const d = btn.querySelector("svg path")?.getAttribute("d") || "";
      if (d.includes(RETRY_GLYPH)) {
        const r = btn.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return btn;
      }
    }
    return null;
  };

  // React may ignore a plain .click() -> dispatch the full pointer+mouse sequence.
  const clickRetry = (btn) => {
    const fireMouse = (type) =>
      btn.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    const firePointer = (type) =>
      btn.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: "mouse",
          isPrimary: true,
        })
      );
    try {
      firePointer("pointerdown");
      fireMouse("mousedown");
      firePointer("pointerup");
      fireMouse("mouseup");
      fireMouse("click");
    } catch {
      btn.click();
    }
  };

  const toast = async (fn) => {
    if (await window.__RUNCTX__.shouldShowToasts()) fn();
  };

  const stopLoop = () => {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    state.active = false;
    state.attempts = 0;
  };

  const startLoop = () => {
    state.active = true;
    state.attempts = 0;
    window.__RUNCTX__.Logger?.info?.("[DS-autoretry] rate limit detected, auto-retry every 5s");
    toast(() =>
      window.__RUNCTX__.showStickyToast(
        RETRY_TOAST_ID,
        "DeepSeek rate limited — auto-retrying every 5s",
        "warn"
      )
    );
    state.timerId = setInterval(async () => {
      const btn = getRetryButton();
      if (!btn) {
        // Retry succeeded -> the button is gone.
        stopLoop();
        window.__RUNCTX__.hideStickyToast(RETRY_TOAST_ID);
        toast(() => window.__RUNCTX__.showToast("DeepSeek retry succeeded", "success"));
        return;
      }
      state.attempts += 1;
      clickRetry(btn);
      toast(() =>
        window.__RUNCTX__.showStickyToast(
          RETRY_TOAST_ID,
          "Clicked retry #" + state.attempts + " — will retry again in 5s if still failing",
          "warn"
        )
      );
      window.__RUNCTX__.Logger?.debug?.("[DS-autoretry] clicked retry #" + state.attempts);
    }, RETRY_INTERVAL_MS);
  };

  // Expose on the adapter (defined above) for tests / manual inspection.
  window.__RUNCTX__.AppAdapters.deepseek.getRetryButton = getRetryButton;
  window.__RUNCTX__.AppAdapters.deepseek._autoRetryState = state;

  let checkTimer = null;
  const check = () => {
    if (!state.active && getRetryButton()) startLoop();
  };

  const observer = new MutationObserver(() => {
    if (checkTimer) return;
    checkTimer = setTimeout(() => {
      checkTimer = null;
      check();
    }, 300);
  });

  // ============================================================
  // PIN GATE (perf)
  // ============================================================
  // The auto-retry observer only runs while a tab is pinned. Rationale:
  // auto-retry is only meaningful when automation is driving the chat; on an
  // unpinned tab it would keep a body-wide MutationObserver alive forever for
  // nothing. When the tab is pinned the observer attaches exactly like before
  // and behaviour is identical. When unpinned -> observer disconnects + any
  // running retry loop stops.
  let isObserving = false;
  let cachedPinnedTabId = null;
  let ownTabId = null;

  const shouldObserve = () =>
    cachedPinnedTabId !== null && ownTabId !== null && cachedPinnedTabId === ownTabId;

  function applyPinGate() {
    const want = shouldObserve();
    if (want && !isObserving) {
      observer.observe(document.body, { childList: true, subtree: true });
      isObserving = true;
      // Immediate check in case the retry button is already in the DOM.
      check();
    } else if (!want && isObserving) {
      observer.disconnect();
      isObserving = false;
      stopLoop();
      try {
        window.__RUNCTX__.hideStickyToast(RETRY_TOAST_ID);
      } catch {
        /* noop */
      }
    }
  }

  async function refreshPinGate() {
    try {
      const st = await chrome.storage.local.get(["pinnedTabId"]);
      // Match content.js / terminal.js semantics: accept any non-null value.
      // (Number.isInteger was too strict and would silently ignore a string
      // pinnedTabId written by legacy data or another extension.)
      cachedPinnedTabId = st?.pinnedTabId ?? null;
    } catch {
      cachedPinnedTabId = null;
    }
    applyPinGate();
  }

  // Resolve ownTabId via the background (same pattern as content.js).
  try {
    chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, async (res) => {
      void chrome.runtime.lastError;
      ownTabId = res?.tabId ?? null;
      await refreshPinGate();
    });
  } catch {
    /* runtime gone — nothing to do */
  }

  // React to pin/unpin immediately.
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.pinnedTabId) {
        refreshPinGate();
      }
    });
  }
})();
// @runctx-pro-block:end

// ============================================================
// TRANSCRIPT (for the popup's "+ New context" button)
// ============================================================
// DeepSeek's primary transcript source is IndexedDB (full history, immune to
// the virtual list). The flag below tells content.js to try IDB first; the
// DOM collector is the fallback when IDB is unavailable (e.g. brand-new chat
// not yet persisted).
//
// Returns [{role, el}] for the currently-rendered window only.
Object.assign(window.__RUNCTX__.AppAdapters.deepseek, {
  preferIndexedDBTranscript: true,

  getTranscriptNodes() {
    const out = [];
    const wrappers = Array.from(document.querySelectorAll(".ds-message"));
    for (const wrap of wrappers) {
      // Clone and strip action bars so Copy/Download labels do not leak in.
      const clone = wrap.cloneNode(true);
      clone
        .querySelectorAll(".ds-flex._0a3d93b, [role='button'], .ds-button, svg")
        .forEach((n) => n.remove());
      const assistant = clone.querySelector(".ds-assistant-message-main-content");
      if (assistant) {
        out.push({ role: "assistant", el: assistant });
      } else {
        const userEl =
          clone.querySelector(".ds-collapsible-text") ||
          clone.querySelector(".ds-markdown") ||
          clone;
        out.push({ role: "user", el: userEl });
      }
    }
    return out;
  },
});
