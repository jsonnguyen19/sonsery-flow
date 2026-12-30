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
// ---- @mention integration -------------------------------------------
// Claude's composer is a Tiptap/ProseMirror `div.ProseMirror[contenteditable="true"]`.
// Claude opens NO native '@' popover (unlike ChatGPT) -> no CSS to hide.
// We override two core defaults for Claude-specific edge cases:
//   - getCaretRect: an empty paragraph <p><br></p> yields a zero collapsed
//     rect -> the dropdown would jump to the page's top-left corner.
//   - insertText: Tiptap does not always honor execCommand("insertText") ->
//     fall back to text nodes + <br> + beforeinput/input events.
//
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

// ============================================================
// TRANSCRIPT (for the popup's "+ New context" button)
// ============================================================
// Verified against claude.ai's live DOM (2026):
//   - user messages:      [data-testid="user-message"]
//   - assistant messages: [data-is-streaming] (present while streaming AND after)
// The legacy .font-user-message / .font-claude-response classes matched 0
// elements, so they are NOT used here.
//
// Returns [{role:'user'|'assistant', el}] in DOM order, de-duplicated so a
// wrapper that contains both a user and an assistant node is not counted twice.
// Class names observed inside a Claude assistant turn that are pure UI chrome
// (status line "Claude responded:…", thinking/tool status, timestamp, action
// buttons, hidden a11y text). Stripped from a clone before the transcript text
// is extracted so the context stays clean.
const CLAUDE_CHROME_SELECTORS = [
  '[data-testid="TurnStatus"]',
  '[data-testid="message-actions"]',
  '[data-testid="code-block-copy"]',
  ".cds-message-actions-outset",
  ".cds-row-control",
  ".cds-row-label",
  ".cds-row-label-face",
  ".group\\/status",
  ".group\\/status-line",
  ".group\\/copy",
  ".group\\/morph",
  ".shell-button",
  ".sr-only",
];

// Clone a Claude turn node and strip UI chrome so only the message body remains.
function claudeCleanClone(el) {
  const clone = el.cloneNode(true);
  for (const sel of CLAUDE_CHROME_SELECTORS) {
    try {
      clone.querySelectorAll(sel).forEach((n) => n.remove());
    } catch {
      /* invalid selector on this browser — skip */
    }
  }
  return clone;
}

function claudeCollectTranscriptNodes() {
  const userNodes = Array.from(document.querySelectorAll('[data-testid="user-message"]'));
  const assistantNodes = Array.from(document.querySelectorAll("[data-is-streaming]"));

  // Tag each node with its role and sort by document order using the ORIGINAL
  // nodes (compareDocumentPosition only works on nodes attached to the DOM; a
  // clone would not carry positional info). Only after sorting do we clone +
  // strip UI chrome.
  const tagged = [
    ...userNodes.map((el) => ({ el, role: "user" })),
    ...assistantNodes.map((el) => ({ el, role: "assistant" })),
  ];

  // Drop nested duplicates: if a node is contained by another tagged node,
  // keep the outer one only when roles differ; for same-role nesting keep the
  // deepest (the actual message body).
  const kept = [];
  for (const cand of tagged) {
    const isDescendantOfKept = kept.some((k) => k.el !== cand.el && k.el.contains(cand.el));
    if (isDescendantOfKept) {
      // Replace the ancestor with the descendant when the role matches.
      const idx = kept.findIndex((k) => k.el !== cand.el && k.el.contains(cand.el));
      if (idx >= 0 && kept[idx].role === cand.role) kept[idx] = cand;
      continue;
    }
    // Remove any kept node that is a descendant of this candidate.
    for (let i = kept.length - 1; i >= 0; i--) {
      if (cand.el.contains(kept[i].el)) kept.splice(i, 1);
    }
    kept.push(cand);
  }

  // Document order (compareDocumentPosition) on the original nodes.
  kept.sort((a, b) => {
    if (a.el === b.el) return 0;
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  // Now clone + strip UI chrome for each kept node.
  return kept.map((k) => ({ role: k.role, el: claudeCleanClone(k.el) }));
}

function claudeExtractApiMessageText(msg) {
  if (!msg) return "";
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const block of msg.content) {
      if (block && block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        parts.push(block.text.trim());
      }
    }
    if (parts.length > 0) return parts.join("\n\n");
  }
  return typeof msg.text === "string" ? msg.text.trim() : "";
}

function claudeOrderApiMessages(chatMessages, leafUuid) {
  if (!Array.isArray(chatMessages) || chatMessages.length === 0) return [];
  if (leafUuid) {
    const byUuid = new Map();
    for (const m of chatMessages) {
      if (m && m.uuid) byUuid.set(m.uuid, m);
    }
    if (byUuid.has(leafUuid)) {
      const chain = [];
      const visited = new Set();
      let cur = byUuid.get(leafUuid);
      while (cur && !visited.has(cur.uuid)) {
        visited.add(cur.uuid);
        chain.push(cur);
        cur = cur.parent_message_uuid ? byUuid.get(cur.parent_message_uuid) : null;
      }
      if (chain.length > 0) {
        chain.reverse();
        return chain;
      }
    }
  }
  return [...chatMessages].sort((a, b) => (a?.index ?? 0) - (b?.index ?? 0));
}

async function claudeGetOrgId(signal) {
  try {
    const m = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/);
    if (m && m[1]) return decodeURIComponent(m[1]);
  } catch {
    /* ignore cookie read errors */
  }
  try {
    const res = await fetch("/api/organizations", { credentials: "include", signal });
    if (!res.ok) return null;
    const orgs = await res.json();
    if (Array.isArray(orgs) && orgs[0]?.uuid) return orgs[0].uuid;
  } catch {
    /* ignore */
  }
  return null;
}

async function claudeFetchApiTranscript() {
  const convId = window.__RUNCTX__.AppAdapters.claude.getSessionId?.();
  if (!convId || typeof fetch !== "function") return null;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
  try {
    const signal = controller ? controller.signal : undefined;
    const orgId = await claudeGetOrgId(signal);
    if (!orgId) return null;
    const url = `/api/organizations/${encodeURIComponent(orgId)}/chat_conversations/${encodeURIComponent(convId)}?tree=True&rendering_mode=messages&render_all_tools=true`;
    const res = await fetch(url, { credentials: "include", signal });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.chat_messages)) return null;
    const ordered = claudeOrderApiMessages(data.chat_messages, data.current_leaf_message_uuid);
    const out = [];
    for (const m of ordered) {
      const role = m?.sender === "human" ? "user" : m?.sender === "assistant" ? "assistant" : null;
      if (!role) continue;
      const text = claudeExtractApiMessageText(m);
      if (!text) continue;
      out.push({ role, text });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

Object.assign(window.__RUNCTX__.AppAdapters.claude, {
  getTranscriptNodes() {
    return claudeCollectTranscriptNodes();
  },
  getFullTranscriptNodes() {
    return claudeFetchApiTranscript();
  },
});
