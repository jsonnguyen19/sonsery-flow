// window.__RUNCTX_IS_CONTENT_SCRIPT__ is set by content-marker.js, which
// runs as the first entry of content_scripts[0].js in manifest.json.
const __RUNCTX__ = window.__RUNCTX__;

let enabled = false;
let payloadCount = 0;
let resultCount = 0;
let lastResultHash = "";

// ============================================================
// PROCESSED PAYLOAD QUEUE (per-tab, PERSISTED, FIFO)
// ============================================================
// Dedup by payload id (falls back to a content hash when id is missing).
// Rationale: previously only the last hash was remembered -> when the user
// switched chats (SPA route change) or moved between tabs, an OLD payload in
// the DOM no longer matched the last hash and was reprocessed (switch loop).
//
// The queue stores the last 100 keys, independent of view order / tab.
//
// PERSIST: the queue is synced to `chrome.storage.local` under
// `processedPayloadKeys_<tabId>` so it survives:
//   - F5 / tab reload
//   - Browser close & reopen
//   - Extension reload (content script re-inject)
// `background.js` removes this key when the tab closes (chrome.tabs.onRemoved)
// to avoid leaking storage and to prevent collisions if Chrome reuses tabId.
const PROCESSED_QUEUE_MAX = 100;
const PROCESSED_QUEUE_KEY_PREFIX = "processedPayloadKeys_";
let processedPayloadKeys = new Set();
let processedPayloadKeysLoaded = false;

async function loadState() {
  const state = await chrome.storage.local.get([
    "enabled",
    "payloadCount",
    "resultCount",
    "lastResultHash",
  ]);

  enabled = Boolean(state.enabled);
  payloadCount = Number(state.payloadCount || 0);
  resultCount = Number(state.resultCount || 0);
  lastResultHash = String(state.lastResultHash || "");
}

function getRuntimeState() {
  return {
    enabled,
    payloadCount,
    resultCount,
    lastResultHash,
  };
}

function setRuntimeState(patch) {
  if (Object.prototype.hasOwnProperty.call(patch, "enabled")) enabled = Boolean(patch.enabled);
  if (Object.prototype.hasOwnProperty.call(patch, "payloadCount"))
    payloadCount = Number(patch.payloadCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, "resultCount"))
    resultCount = Number(patch.resultCount || 0);
  if (Object.prototype.hasOwnProperty.call(patch, "lastResultHash"))
    lastResultHash = String(patch.lastResultHash || "");
}

// Dedup key for a payload: prefer id (unique, timestamp ms).
// Fallback: hash of the payload content if id is missing / invalid.
function computePayloadKey(payload, id) {
  if (id !== null && id !== undefined && /^\d+$/.test(String(id))) {
    return "id:" + String(id);
  }
  return "h:" + __RUNCTX__.HashUtils.hashText(payload);
}

function hasProcessedPayload(key) {
  return processedPayloadKeys.has(key);
}

function markPayloadProcessed(key) {
  if (!key) return;
  if (processedPayloadKeys.has(key)) {
    // Refresh position: delete then re-add so it becomes the "newest" in the
    // Set (Sets keep insertion order -> true LRU-style FIFO eviction).
    processedPayloadKeys.delete(key);
  }
  processedPayloadKeys.add(key);
  while (processedPayloadKeys.size > PROCESSED_QUEUE_MAX) {
    const oldest = processedPayloadKeys.values().next().value;
    processedPayloadKeys.delete(oldest);
  }
  persistProcessedQueue();
}

// Persist the queue to storage.local. Fire-and-forget: do NOT await on the
// tick path to avoid blocking the interval. Errors (invalidated context,
// quota, ...) are only logged — the next mark will overwrite with the latest
// state.
function persistProcessedQueue() {
  if (ownTabId === null || !processedPayloadKeysLoaded) return;
  const key = PROCESSED_QUEUE_KEY_PREFIX + String(ownTabId);
  try {
    chrome.storage.local.set({ [key]: Array.from(processedPayloadKeys) }).catch(() => {
      // context invalidated / quota — ignore, RAM still holds the correct state.
    });
  } catch {
    // chrome.storage undefined (context gone)
  }
}

// Load the queue from storage into RAM. Called once on content script init
// (after ownTabId is known). If ownTabId is not yet available (background has
// not replied), retry briefly.
async function loadProcessedQueue() {
  if (processedPayloadKeysLoaded) return;
  if (ownTabId === null) return;
  const key = PROCESSED_QUEUE_KEY_PREFIX + String(ownTabId);
  try {
    const state = await chrome.storage.local.get([key]);
    const arr = state?.[key];
    if (Array.isArray(arr)) {
      // Only accept strings; drop junk entries if any.
      processedPayloadKeys = new Set(arr.filter((x) => typeof x === "string"));
    }
  } catch {
    // storage failure — treat as an empty queue (safer than crashing).
  }
  processedPayloadKeysLoaded = true;
}

// Guard for the manual switch-retry (RUNCTX_REFRESH_SWITCH):
// grab the last switch payload in the chat and forward it to the other tab.
let pendingSwitchTick = false;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "RUNCTX_SET_STATE") {
    enabled = Boolean(message.enabled);
    chrome.storage.local.set({ enabled });
    sendResponse({ ok: true, enabled });
    return true;
  }

  if (message?.type === "RUNCTX_GET_STATE") {
    sendResponse({ ok: true, enabled, payloadCount, resultCount });
    return true;
  }

  if (message?.type === "RUNCTX_GET_TRANSCRIPT") {
    try {
      const res = window.__RUNCTX__?.scrapeChatTranscript?.();
      sendResponse(res || { ok: false, error: "Transcript scraper unavailable" });
    } catch (e) {
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
    return true;
  }

  if (message?.type === "RUNCTX_REFRESH_SWITCH") {
    // License gate: this path calls handleSwitchPayload() directly (it does
    // not go through startPayloadInterval), so it must be gated explicitly.
    const gate = window.__RUNCTX__?.LicenseGate;
    if (gate?.isBlocked?.()) {
      sendResponse({ ok: false, error: gate.reason?.() || "License required" });
      return true;
    }
    if (pendingSwitchTick) {
      sendResponse({ ok: true, skipped: true });
      return true;
    }
    pendingSwitchTick = true;
    (async () => {
      try {
        // Retry = grab the LAST switch payload in the chat and forward it.
        const payload = window.__RUNCTX__.PayloadDetector.getLastPayloadBlock();
        if (!payload) {
          sendResponse({ ok: false, error: "No payload found" });
          return;
        }

        let isSwitch = false;
        try {
          const parsed = JSON.parse(payload);
          isSwitch =
            parsed.type === "switch" ||
            window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) === "switch";
        } catch {
          // not JSON
        }
        if (!isSwitch) {
          sendResponse({ ok: false, error: "Last payload is not a switch" });
          return;
        }

        const handled = await handleSwitchPayload(payload);
        sendResponse(handled ? { ok: true } : { ok: false, error: "Switch payload not handled" });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      } finally {
        pendingSwitchTick = false;
      }
    })();
    return true;
  }

  return false;
});

loadState();

// Exposed for mobile-bridge.js (same content script context) to reuse.
// Does not break existing logic — only adds a reference on __RUNCTX__.
//
// SECURITY NOTE: the content script runs in an ISOLATED world (manifest does
// not set world:'MAIN'), so `window.__RUNCTX__` is NOT visible from page
// scripts. If any script is later moved to the MAIN world, this
// scrapeDeepSeekChat export MUST be re-reviewed (could leak chat content to
// the page).
window.__RUNCTX__ = window.__RUNCTX__ || {};

// Get the conversation/session id for the active AI tab.
// Delegates to the matched adapter (each adapter knows its own URL shape).
// Generic fallbacks cover an unknown host / a new URL variant.
// Kept OUTSIDE the mobile/IDB block below so it survives the Community build
// (that block is stripped; this helper is a shared feature).
function getCurrentSessionId() {
  const fromAdapter = window.__RUNCTX__.AdapterRegistry?.getCurrentSessionId?.();
  if (fromAdapter) return fromAdapter;
  // Host-agnostic fallback — common conversation URL shapes.
  for (const re of [/\/c\/([a-z0-9-]+)/i, /\/chat\/([a-z0-9-]+)/i, /\/s\/([a-f0-9-]+)/i]) {
    const m = location.pathname.match(re);
    if (m) return m[1];
  }
  return null;
}
window.__RUNCTX__.getCurrentSessionId = getCurrentSessionId;

// ============================================================
// DEEPSEEK CHAT SCRAPER (for the mobile remote bridge)
// ============================================================
// Scrape a DOM snapshot of the DeepSeek chat -> sanitize -> return to popup.
// Selectors based on DeepSeek's 2026 DOM (verified with user-provided data):
//   - Message wrapper: .ds-message
//   - Assistant body:  .ds-markdown.ds-assistant-message-main-content
//   - Action bar:      .ds-flex._0a3d93b (copy/regenerate/... buttons)
//   - User text:       .ds-message not containing an assistant body
//
// Sanitize: tag + attr whitelist. Strips script/style/iframe/svg/button.
// Returns {messages:[{role, html}], hash}.

const CHAT_SCRAPE_MAX_MESSAGES = 200;
const CHAT_SANITIZE_ALLOWED_TAGS = new Set([
  "P",
  "BR",
  "HR",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "S",
  "DEL",
  "INS",
  "MARK",
  "CODE",
  "PRE",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TABLE",
  "THEAD",
  "TBODY",
  "TR",
  "TH",
  "TD",
  "A",
  "IMG",
  "SPAN",
  "DIV",
]);
const CHAT_SANITIZE_ALLOWED_ATTRS = {
  A: ["href", "title", "target", "rel"],
  IMG: ["src", "alt", "title", "width", "height"],
  // All other tags: no attrs allowed (including class — stripped).
};

function sanitizeChatHtml(node) {
  // Clone so the original DOM is untouched.
  const clone = node.cloneNode(true);

  // 1) Remove unwanted nodes (selector-level).
  clone
    .querySelectorAll(
      ".ds-flex._0a3d93b, svg, script, style, iframe, noscript, button, [role='button'], [role='toolbar']"
    )
    .forEach((el) => el.remove());

  // 2) Walk the tree: keep only whitelisted tags + attrs, unwrap the rest.
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, null);
  const toUnwrap = [];
  while (walker.nextNode()) {
    const el = walker.currentNode;
    const tag = el.tagName;
    if (!CHAT_SANITIZE_ALLOWED_TAGS.has(tag)) {
      toUnwrap.push(el);
      continue;
    }
    // Strip attrs outside the whitelist.
    const allowed = CHAT_SANITIZE_ALLOWED_ATTRS[tag] || [];
    for (const attr of Array.from(el.attributes)) {
      if (!allowed.includes(attr.name)) {
        el.removeAttribute(attr.name);
      }
    }
    // Guard href/src: block javascript: and data: outside images.
    if (tag === "A" && el.hasAttribute("href")) {
      const href = el.getAttribute("href") || "";
      if (/^\s*javascript:/i.test(href)) el.removeAttribute("href");
      // Open links in a new tab for safety.
      if (el.hasAttribute("href")) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (tag === "IMG" && el.hasAttribute("src")) {
      const src = el.getAttribute("src") || "";
      if (!/^(https?:|data:image\/)/i.test(src)) el.removeAttribute("src");
    }
  }
  // Unwrap in reverse (children before parents) to preserve order.
  for (let i = toUnwrap.length - 1; i >= 0; i--) {
    const el = toUnwrap[i];
    const parent = el.parentNode;
    if (!parent) continue;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }
  return clone.innerHTML;
}

function scrapeDeepSeekChat() {
  const wrappers = Array.from(document.querySelectorAll(".ds-message"));
  const limited = wrappers.slice(-CHAT_SCRAPE_MAX_MESSAGES);

  const messages = [];
  for (const wrap of limited) {
    // Assistant body has class ds-assistant-message-main-content.
    const assistantBody = wrap.querySelector(".ds-assistant-message-main-content");
    const role = assistantBody ? "assistant" : "user";

    // Body to scrape:
    //  - assistant: .ds-markdown inside main-content (excluding the action bar).
    //  - user: try another .ds-markdown, else fall back to wrapper text.
    let bodyEl = null;
    if (role === "assistant") {
      bodyEl =
        wrap.querySelector(".ds-assistant-message-main-content .ds-markdown") ||
        wrap.querySelector(".ds-assistant-message-main-content");
    } else {
      // User message: try .ds-markdown (present in some versions); otherwise
      // take the wrapper's full text minus action nodes.
      bodyEl = wrap.querySelector(".ds-markdown");
    }

    let html = "";
    if (bodyEl) {
      html = sanitizeChatHtml(bodyEl);
    } else {
      // Fallback: escape the wrapper's plain text.
      const text = (wrap.textContent || "").trim();
      if (!text) continue;
      html = `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
    }

    if (!html.trim()) continue;
    messages.push({ role, html });
  }

  // Simple hash of the messages content for popup-side dedup.
  // Not crypto: only needs to detect changes.
  let hashInput = "";
  for (const m of messages) hashInput += m.role + "\u0001" + m.html + "\u0002";
  let h = 0;
  for (let i = 0; i < hashInput.length; i++) {
    h = (h * 31 + hashInput.charCodeAt(i)) | 0;
  }
  const hash = String(h) + ":" + messages.length;

  return { messages, hash };
}

// Attach the scraper to the namespace so mobile-bridge.js can call it directly.
// (The old side-panel Chat tab that also consumed this has been removed.)
window.__RUNCTX__.scrapeDeepSeekChat = scrapeDeepSeekChat;

// ============================================================
// TRANSCRIPT SCRAPER — compact text-only context for "New context"
// ============================================================
// Goal: build a small, paste-able summary of the CURRENT chat so a fresh
// window can continue the task without re-reading the whole DOM.
//
// Token strategy (per user request): do NOT include code blocks. Only keep
// the prose BEFORE each block (that prose is what describes the work) plus
// short inline code. Long fenced blocks are replaced by a tiny marker so the
// model still knows a block existed without paying for its bytes.
//
// Supported sites (best-effort, selector-based):
//   - DeepSeek: .ds-message (+ .ds-assistant-message-main-content)
//   - Claude:   .font-claude-response (assistant) / .font-user-message (user)
//   - Generic:  [data-message-author-role]
// Returns { ok, text, messageCount, host }.
const TRANSCRIPT_MAX_MESSAGES = 60;
const TRANSCRIPT_MAX_CHARS = 6000; // hard cap ~1500 token
const TRANSCRIPT_BLOCK_MARKER = "[code block omitted]";

function _transcriptTextFromNode(root) {
  // Walk the subtree; collect prose text, skip <pre>/<code>/<script>/<style>
  // blocks (replace with a marker), and collapse whitespace.
  const parts = [];
  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.nodeValue || "";
      if (t.trim()) parts.push(t.replace(/\s+/g, " "));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName;
    if (tag === "PRE" || tag === "SCRIPT" || tag === "STYLE" || tag === "SVG") {
      parts.push(" " + TRANSCRIPT_BLOCK_MARKER + " ");
      return;
    }
    if (tag === "CODE") {
      // Inline code is short and useful; keep it but bound the length.
      const t = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (t) parts.push("`" + t.slice(0, 200) + "`");
      return;
    }
    if (tag === "BR") {
      parts.push("\n");
      return;
    }
    for (const child of node.childNodes) walk(child);
    // Block-level tags get a newline after them so prose keeps structure.
    if (/^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|TR)$/.test(tag)) parts.push("\n");
  };
  walk(root);
  return parts
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Convert a raw markdown/plain chat string (from IDB) into a compact
// text-only transcript chunk: strip fenced code blocks (replace with the
// marker) and keep short inline code. Mirrors _transcriptTextFromNode but
// works on strings rather than DOM.
function _transcriptTextFromMarkdown(md) {
  const src = String(md == null ? "" : md);
  if (!src.trim()) return "";
  // Split on fenced code blocks (```...```), keeping the prose around them.
  const parts = src.split(/```[\s\S]*?```/g);
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) out += " " + TRANSCRIPT_BLOCK_MARKER + " ";
    out += parts[i];
  }
  // Inline code: keep short snippets, bound length.
  out = out.replace(/`([^`\n]{1,200})`/g, "`$1`");
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Payload results are pasted into the chat by the automation and can be tens
// of KB of JSON. They add no useful signal to a context summary, so collapse
// them to a tiny marker. Detection: a message that opens with the standard
// "Đây là kết quả tôi chạy payload" preamble, or whose body is a JSON object
// containing the runctx envelope keys.
const PAYLOAD_RESULT_MARKER = "[payload result omitted]";
function _compactPayloadResult(text) {
  const t = String(text == null ? "" : text).trim();
  if (!t) return t;
  const looksLikeResult =
    /^Đây là kết quả tôi chạy payload/i.test(t) || /^\{\s*"(success|data|id)"\s*:/.test(t);
  if (!looksLikeResult) return t;
  // Keep the first line (the preamble) if it is short, drop the JSON blob.
  const firstLine = t.split(/\n/, 1)[0].trim();
  if (firstLine.length > 0 && firstLine.length <= 120 && firstLine !== t) {
    return firstLine + "\n" + PAYLOAD_RESULT_MARKER;
  }
  return PAYLOAD_RESULT_MARKER;
}

async function scrapeChatTranscript() {
  const host = location.hostname;
  const messages = [];

  const push = (role, el) => {
    if (!el) return;
    let text = _transcriptTextFromNode(el);
    // User messages often hold a huge pasted payload result -> collapse it.
    if (role === "user" && text) text = _compactPayloadResult(text);
    if (!text) return;
    // Skip a message that duplicates the previous one (same role + text). Some
    // sites render the same body twice (header + body), which would otherwise
    // bloat the context.
    const prev = messages[messages.length - 1];
    if (prev && prev.role === role && prev.text === text) return;
    messages.push({ role, text });
  };

  // Adapter-driven: each site declares how to collect its transcript nodes.
  // This keeps site specifics out of content.js and lets new sites opt in by
  // implementing getTranscriptNodes() (+ optional preferIndexedDBTranscript).
  const adapter = window.__RUNCTX__.AdapterRegistry?.getCurrentAdapter?.() || null;

  // ---- IndexedDB source (opt-in via adapter flag) ----
  // DeepSeek persists the FULL chat history in IndexedDB, which is immune to
  // its virtual list only rendering a handful of DOM messages. When the active
  // adapter opts in, prefer IDB and fall back to its DOM collector on failure.
  let idbMessages = null;
  if (adapter?.preferIndexedDBTranscript) {
    try {
      const sid = window.__RUNCTX__.getCurrentSessionId?.() || null;
      if (sid && typeof readFullHistoryFromIDB === "function") {
        idbMessages = await readFullHistoryFromIDB(sid);
      }
    } catch {
      idbMessages = null;
    }
  }

  if (Array.isArray(idbMessages) && idbMessages.length > 0) {
    // IDB gives {role, html}. Convert html back to text using the same
    // token-saving walker so inline code / omitted blocks behave identically.
    for (const m of idbMessages.slice(-TRANSCRIPT_MAX_MESSAGES)) {
      const tmp = document.createElement("div");
      tmp.innerHTML = m.html || "";
      let text = _transcriptTextFromNode(tmp);
      if (m.role === "user" && text) text = _compactPayloadResult(text);
      if (text) messages.push({ role: m.role, text });
    }
  } else {
    // ---- DOM source ----
    // Adapter-provided collector first; then a generic author-role fallback.
    let nodes = [];
    if (typeof adapter?.getTranscriptNodes === "function") {
      try {
        nodes = adapter.getTranscriptNodes() || [];
      } catch {
        nodes = [];
      }
    }
    if (!nodes.length) {
      nodes = Array.from(document.querySelectorAll("[data-message-author-role]")).map((node) => ({
        role: node.getAttribute("data-message-author-role") === "assistant" ? "assistant" : "user",
        el: node,
      }));
    }
    for (const n of nodes.slice(-TRANSCRIPT_MAX_MESSAGES)) {
      push(n.role, n.el);
    }
  }

  if (messages.length === 0) {
    return { ok: false, error: "No chat messages found on this page", host };
  }

  // Build the final text: header + "### user/assistant" sections.
  let out = "# Chat context (auto-captured)\n\n";
  out += `Source: ${host}\n`;
  out += `Messages: ${messages.length}\n\n`;
  for (const m of messages) {
    out += `## ${m.role}\n${m.text}\n\n`;
  }

  // Hard cap to keep the token count small; trim from the END (oldest are
  // usually less relevant when continuing a task). Keep the FULL header
  // (# title + Source + Messages lines + the blank line after them).
  if (out.length > TRANSCRIPT_MAX_CHARS) {
    const sep = out.indexOf("\n\n", out.indexOf("Messages:"));
    const headEnd = sep >= 0 ? sep + 2 : out.indexOf("\n\n") + 2;
    const head = out.slice(0, headEnd);
    const body = out.slice(headEnd);
    const keep = TRANSCRIPT_MAX_CHARS - head.length - 40;
    out = head + body.slice(body.length - Math.max(0, keep)).replace(/^[\s\S]*?\n## /, "## ");
    out += "\n… (truncated)\n";
  }

  return { ok: true, text: out.trimEnd(), messageCount: messages.length, host };
}

window.__RUNCTX__.scrapeChatTranscript = scrapeChatTranscript;

// ============================================================
// LOAD HISTORY — silent scroll to fetch older messages (for mobile)
// ============================================================
//
// DeepSeek uses a virtual list (.ds-virtual-list) — it only renders ~5-8
// messages around the viewport. To fetch older ones, scroll the container up,
// wait for rendering, then scrape. Afterwards, restore the scroll position so
// the laptop user does not see a jump.
//
// Returns {messages, hasMore, scrolledToTop} or null on failure.
// READ + scroll only — never modifies the message DOM.
function findScrollContainer() {
  const msg = document.querySelector(".ds-message");
  if (!msg) return null;
  let el = msg.parentElement;
  while (el && el !== document.body) {
    const cs = window.getComputedStyle(el);
    if (
      (cs.overflowY === "auto" || cs.overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight
    ) {
      return el;
    }
    el = el.parentElement;
  }
  // Fallback: the .ds-virtual-list itself.
  return document.querySelector(".ds-virtual-list");
}

async function scrollAndScrapeOlder(batchSize = 10, oldestKey = null) {
  const container = findScrollContainer();
  if (!container) return null;

  // Save the current position to restore later (no visible jump for the user).
  const beforeScrollTop = container.scrollTop;

  // Already near the top -> no more older messages.
  if (beforeScrollTop <= 2) {
    return { messages: [], hasMore: false, scrolledToTop: true };
  }

  // Scroll UP by a small step (~1 viewport) so DeepSeek renders the preceding
  // messages. Do NOT jump to 0 (that is the first message of the chat).
  const step = Math.max(200, Math.floor(container.clientHeight * 0.8));
  const targetTop = Math.max(0, beforeScrollTop - step);
  container.scrollTop = targetTop;

  // Wait for render (a virtual list needs a few hundred ms).
  await new Promise((r) => setTimeout(r, 700));

  // Scrape after scrolling -> older messages are now available.
  const scraped = scrapeDeepSeekChat();
  const messages = scraped?.messages || [];

  // Batch slice: if oldestKey is provided (from the phone) -> take everything
  // older than that message (i.e. everything BEFORE oldestKey in the array).
  // Otherwise -> fall back to the first batchSize messages.
  let batch;
  if (oldestKey) {
    const idx = messages.findIndex((m) => msgKey(m) === oldestKey);
    if (idx > 0) {
      // Older messages = everything before idx. Take up to batchSize closest.
      batch = messages.slice(Math.max(0, idx - batchSize), idx);
    } else {
      // oldestKey not found (DeepSeek DOM changed) -> take the first batch.
      batch = messages.slice(0, batchSize);
    }
  } else {
    batch = messages.slice(0, batchSize);
  }

  // Empty batch (nothing older) -> treat as exhausted.
  if (!batch.length) {
    container.scrollTop = beforeScrollTop;
    return { messages: [], hasMore: false, scrolledToTop: true };
  }

  // Restore scroll to the previous position (keep it unchanged for the user).
  container.scrollTop = beforeScrollTop;

  // More older messages remain if we have not reached the container top.
  const nowAtTop = targetTop <= 2;
  return {
    messages: batch,
    hasMore: !nowAtTop,
    scrolledToTop: nowAtTop,
  };
}

// Key for a message — MUST match the formula in mobile app.js (djb2 + role +
// length) so oldestKey dedup is consistent between both sides.
function msgKey(m) {
  const html = m.html || "";
  let h = 5381;
  for (let i = 0; i < html.length; i++) {
    h = ((h << 5) + h + html.charCodeAt(i)) | 0;
  }
  return `${m.role}::${h}::${html.length}`;
}

window.__RUNCTX__.scrollAndScrapeOlder = scrollAndScrapeOlder;

// ============================================================
// READ FULL HISTORY FROM INDEXEDDB
// ============================================================
//
// DeepSeek stores full chat history in IndexedDB:
//   DB:    deepseek-chat
//   Store: history-message
//   Key:   <session-id> (UUID, matches the URL /a/chat/s/<uuid>)
//   Value: { data: { chat_session, chat_messages: [...] } }
//
// Each message: { message_id, parent_id, role: USER|ASSISTANT, fragments: [...] }
// Content lives in fragments[].content with type REQUEST (user) / RESPONSE (assistant).
//
// Returns an array of [{ role: 'user'|'assistant', html }] sorted by ascending
// message_id, or null on failure.
function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Simple markdown render: escape + preserve newlines + code fences.
// Not full markdown (avoids library deps), but sufficient for chat.
function renderMarkdownSimple(md) {
  if (!md) return "";
  const escaped = escapeHtml(md);
  // Code fence ```...```
  const parts = escaped.split(/```/);
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      // Inside a code block
      out += `<pre><code>${parts[i].trim()}</code></pre>`;
    } else {
      // Outside code: newlines -> <br>, paragraphs -> <p>
      const text = parts[i]
        .split(/\n\n+/)
        .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
        .join("");
      out += text;
    }
  }
  return out;
}

function extractMessageText(msg) {
  const fragments = msg?.fragments || [];
  const wantType = msg.role === "USER" ? "REQUEST" : "RESPONSE";
  const frag = fragments.find((f) => f.type === wantType);
  return frag?.content || "";
}

function readFullHistoryFromIDB(sessionId) {
  return new Promise((resolve) => {
    if (!sessionId) {
      resolve(null);
      return;
    }
    let open;
    try {
      open = indexedDB.open("deepseek-chat");
    } catch {
      resolve(null);
      return;
    }
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      let tx;
      try {
        tx = db.transaction("history-message", "readonly");
      } catch {
        resolve(null);
        return;
      }
      const store = tx.objectStore("history-message");
      const req = store.get(sessionId);
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const record = req.result;
        if (!record || !record.data || !Array.isArray(record.data.chat_messages)) {
          resolve(null);
          return;
        }
        const raw = record.data.chat_messages;
        // Sort by ascending message_id (chronological order).
        const sorted = [...raw].sort((a, b) => (a.message_id || 0) - (b.message_id || 0));
        const messages = [];
        for (const m of sorted) {
          const role = m.role === "USER" ? "user" : "assistant";
          const text = extractMessageText(m);
          if (!text) continue;
          const html =
            role === "user"
              ? `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`
              : renderMarkdownSimple(text);
          messages.push({ role, html });
        }
        resolve(messages);
      };
    };
  });
}

window.__RUNCTX__.readFullHistoryFromIDB = readFullHistoryFromIDB;

let payloadTickRunning = false;
let resultTickRunning = false;

// ============================================================
// REACTIVE ACTIVITY GATE (performance)
// ============================================================
// Previously the payload/result intervals ran on EVERY AI tab all the time
// and only checked `isPinnedToThisTab()` INSIDE each tick. That meant every
// tab fired a storage read every ~700ms/1000ms forever, even when nothing
// was pinned -> wasted CPU/battery.
//
// Now intervals are only started when ALL conditions hold:
//   - extension context valid
//   - this tab is the pinned tab (pinnedTabId === ownTabId)
//   // @runctx-pro-block:start
//   - license not blocked (Pro)
//   // @runctx-pro-block:end
//
// NOTE: `enabled` (automation on/off) is DELIBERATELY NOT part of this gate.
// Manual mode (automation off, tab pinned) still needs the result interval
// running so result-watcher can show "Result received" and let the user
// paste the result by hand. Gating on `enabled` would break manual mode.
// The `enabled` flag is still checked INSIDE payload/result watchers to
// decide whether to auto-inject or just toast.
//
// `refreshActivityGate()` is called:
//   - once after init (once ownTabId is known)
//   - on every relevant chrome.storage change
// This preserves the exact old behaviour (same tick cadence, same gating
// logic inside ticks) but only pays the cost when the tab is actually pinned.
let activityActive = false;
let cachedPinnedTabId = null;

function shouldRunIntervals() {
  if (!isContextValidFlag || !isContextValid()) return false;
  if (ownTabId === null || cachedPinnedTabId !== ownTabId) return false;
  // @runctx-pro-block:start
  try {
    const gate = window.__RUNCTX__?.LicenseGate;
    if (gate?.isBlocked?.()) return false;
  } catch {
    /* gate not ready yet -> don't block */
  }
  // @runctx-pro-block:end
  return true;
}

function refreshActivityGate() {
  const shouldRun = shouldRunIntervals();
  if (shouldRun === activityActive) return;
  activityActive = shouldRun;
  if (shouldRun) {
    startIntervals();
  } else {
    stopAllIntervals();
  }
}

// Load the cached gate inputs and (re)apply the gate. Called on init and on
// every relevant storage change so intervals start/stop immediately.
async function syncActivityGateFromStorage() {
  try {
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    cachedPinnedTabId = state.pinnedTabId ?? null;
  } catch {
    // storage failure -> be conservative: keep gate closed
    cachedPinnedTabId = null;
  }
  refreshActivityGate();
}

// Init license gate (reads storage + subscribes to changes).
// Gate blocks the tick when status is invalid / unlicensed.
try {
  window.__RUNCTX__?.LicenseGate?.init?.();
} catch {
  /* noop */
}

// Cache own tabId once via background
let ownTabId = null;
try {
  chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, async (res) => {
    // When the extension has just been reloaded this callback can fire with
    // chrome.runtime.lastError set and res === undefined. Swallow it silently:
    // the orphaned script will be torn down by handleContextInvalidated().
    void chrome.runtime.lastError;
    ownTabId = res?.tabId ?? null;
    // Once tabId is known -> load the persisted queue (if any) from storage.
    // The queue must be ready BEFORE the first tick to avoid re-firing an
    // old payload.
    if (ownTabId !== null) {
      await loadProcessedQueue();
    }
    // Now that ownTabId is known, read pinnedTabId and start the intervals
    // only if this tab is the pinned one (regardless of automation on/off).
    await syncActivityGateFromStorage();
  });
} catch {
  // chrome.runtime already gone — nothing to do here.
}

// Constants (base values, scaled at runtime by the speed factor)
const PAYLOAD_INTERVAL_MS = 700;
const RESULT_INTERVAL_MS = 1000;

function scaledPayloadInterval() {
  return window.__RUNCTX__.Speed?.scale(PAYLOAD_INTERVAL_MS) ?? PAYLOAD_INTERVAL_MS;
}
function scaledResultInterval() {
  return window.__RUNCTX__.Speed?.scale(RESULT_INTERVAL_MS) ?? RESULT_INTERVAL_MS;
}

// Track interval IDs for cleanup
let payloadIntervalId = null;
let resultIntervalId = null;
let isContextValidFlag = true;

function isContextValid() {
  try {
    // Check if chrome.runtime is still accessible
    if (!chrome?.runtime?.id) return false;
    // Try to send a test message to verify context
    return true;
  } catch {
    return false;
  }
}

// Called once when the content script detects that its extension context has
// been invalidated (e.g. the user reloaded the extension). The old content
// script becomes "orphaned": chrome.runtime is gone, so it can never receive
// messages or storage events again. The only clean recovery is to reload the
// page so the freshly reloaded extension re-injects a new content script.
let contextInvalidatedHandled = false;
function handleContextInvalidated() {
  if (contextInvalidatedHandled) return;
  contextInvalidatedHandled = true;
  isContextValidFlag = false;
  stopAllIntervals();
  // Extension was reloaded/updated while this page was open. The old content
  // script is now orphaned (chrome.runtime is gone) and can never recover.
  // We deliberately DO NOT auto-reload the page: the user must manually
  // refresh the tab if they want the extension to re-inject.
  window.__RUNCTX__?.Logger?.debug?.(
    "[content] Extension context invalidated — please reload the page manually to re-init"
  );
}

function stopAllIntervals() {
  if (payloadIntervalId) {
    clearInterval(payloadIntervalId);
    payloadIntervalId = null;
  }
  if (resultIntervalId) {
    clearInterval(resultIntervalId);
    resultIntervalId = null;
  }
}

// setInterval keeps the legacy wall-clock semantics: ticks fire on a fixed
// cadence independent of how long the async watcher takes. The interval is
// scaled by the current speed factor when the interval is created (normal =
// 1.0 -> identical to legacy). Changing speed restarts the intervals with the
// new scaled value.
function startPayloadInterval() {
  payloadIntervalId = setInterval(async () => {
    if (!isContextValid()) {
      handleContextInvalidated();
      return;
    }
    if (payloadTickRunning) return;
    // Wait for the queue to load before the first tick. If ownTabId is not yet
    // available (background replied late), this tick is skipped — the next one
    // runs once the queue is ready. Avoids the race: tick before hydration ->
    // thinks a payload is new -> re-fires it.
    if (!processedPayloadKeysLoaded) {
      if (ownTabId !== null) {
        await loadProcessedQueue();
      }
      if (!processedPayloadKeysLoaded) return;
    }
    payloadTickRunning = true;
    try {
      const gate = window.__RUNCTX__?.LicenseGate;
      if (gate?.isBlocked?.()) {
        // Silently skip the tick. The Settings panel is the single source of
        // truth for license status (badge + hint); a per-tab toast here was
        // easy to miss (only fired with automation ON + a queued payload) and
        // gave the false impression the extension was "silently dead".
        return;
      }
      const pinned = await isPinnedToThisTab();
      if (pinned) {
        await __RUNCTX__.PayloadWatcher.copyPayloadIfNeeded({
          getState: getRuntimeState,
          setState: setRuntimeState,
          onSwitch: handleSwitchPayload,
          hasProcessed: hasProcessedPayload,
          markProcessed: markPayloadProcessed,
          computeKey: computePayloadKey,
        });
      }
    } catch (err) {
      console.error("Payload tick error:", err);
    } finally {
      payloadTickRunning = false;
    }
  }, scaledPayloadInterval());
}

function startResultInterval() {
  resultIntervalId = setInterval(async () => {
    if (!isContextValid()) {
      handleContextInvalidated();
      return;
    }
    if (resultTickRunning) return;
    resultTickRunning = true;
    try {
      const gate = window.__RUNCTX__?.LicenseGate;
      if (gate?.isBlocked?.()) {
        return;
      }
      const pinned = await isPinnedToThisTab();
      if (pinned) {
        await __RUNCTX__.ResultWatcher.pasteResultIfNeeded({
          getState: getRuntimeState,
          setState: setRuntimeState,
        });
      }
    } catch {
    } finally {
      resultTickRunning = false;
    }
  }, scaledResultInterval());
}

function startIntervals() {
  stopAllIntervals();
  startPayloadInterval();
  startResultInterval();
}

// Modified isPinnedToThisTab to check context
async function isPinnedToThisTab() {
  if (!isContextValidFlag || !isContextValid()) {
    isContextValidFlag = false;
    stopAllIntervals();
    return false;
  }
  try {
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    if (!state.pinnedTabId) return false;
    return ownTabId !== null && state.pinnedTabId === ownTabId;
  } catch (e) {
    if (e.message?.includes("context") || e.message?.includes("Extension context")) {
      handleContextInvalidated();
    } else {
      window.__RUNCTX__?.Logger?.warn?.("isPinnedToThisTab error:", e.message);
    }
    return false;
  }
}

async function handleSwitchPayload(payload) {
  try {
    const parsed = JSON.parse(payload);
    if (
      parsed.type !== "switch" &&
      window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) !== "switch"
    )
      return false;

    const target = parsed.target;
    const message = parsed.message || "";

    const showToastsState = await chrome.storage.local.get(["showToasts"]);
    const showToasts = showToastsState.showToasts !== false;

    // Small delay before switching tabs so the "Payload detected" toast
    // (emitted by payload-watcher just before) renders on the current tab.
    // Without it, chrome.tabs.update(active) switches too fast for the user
    // to notice the detect toast.
    await new Promise((r) => setTimeout(r, 500));

    const result = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "RUNCTX_SWITCH_TAB",
          target: target,
          message: message,
          // Pass the source tab explicitly. Chrome MV3 already sets sender.tab
          // for content-script messages, but being explicit keeps the contract
          // identical to the popup path (actions.js) and avoids relying on
          // Chrome behavior.
          sourceTabId: ownTabId ?? undefined,
        },
        (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(res);
          }
        }
      );
    });

    if (result?.ok) {
      if (showToasts) {
        window.__RUNCTX__.showToast(`Switched to ${target}`, "success");
      }
      // Mark the key as processed (by id, falling back to content hash) so the
      // next tick does not re-catch this payload — even across chat changes or
      // tab switches.
      let key;
      try {
        key = computePayloadKey(payload, parsed.id);
      } catch {
        key = "h:" + window.__RUNCTX__.HashUtils.hashText(payload);
      }
      markPayloadProcessed(key);
      return true;
    } else {
      if (showToasts) {
        window.__RUNCTX__.showToast(`Switch failed: ${result?.error || "unknown"}`, "error");
      }
      window.__RUNCTX__.Logger?.error("Switch failed", { error: result?.error });
      return false;
    }
  } catch (e) {
    window.__RUNCTX__.Logger?.error("Switch payload parse error", e);
    return false;
  }
}

// Do NOT start intervals unconditionally: performance fix. Intervals are
// started by refreshActivityGate() once we know this tab is pinned.
// If the tab is not pinned, no interval runs at all, regardless of
// automation on/off. See syncActivityGateFromStorage() called from the
// RUNCTX_GET_TAB_ID reply.

// Watch storage for all inputs that can flip the activity gate:
//   - pinnedTabId (pin/unpin this tab) -> start/stop intervals
//   - speedMode (restart intervals with new cadence while active)
//   // @runctx-pro-block:start
//   - license (could block/unblock the gate)
//   // @runctx-pro-block:end
if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    if (changes.speedMode) {
      // Only restart if intervals are currently active. The scaling is only
      // applied at interval creation, so restart preserves behaviour.
      if (activityActive) startIntervals();
      return;
    }

    // `enabled` (automation on/off) does NOT affect the activity gate: a
    // pinned tab keeps polling in manual mode so result-watcher can still
    // show "Result received" for the user to paste by hand. Only the inner
    // watcher logic consults `enabled`.

    if (changes.pinnedTabId) {
      // Pin/unpin -> (re)apply gate immediately. Cheap: rare user action.
      syncActivityGateFromStorage();
    }

    // @runctx-pro-block:start
    // License change -> re-apply gate too. Defer with setTimeout(0) so that
    // the license gate's OWN onChanged listener has already refreshed its
    // cached state before we re-check isBlocked(). Without this microtask
    // hop the two listeners race and our gate could observe a stale value.
    if (Object.keys(changes).some((k) => k === "license" || k.startsWith("license"))) {
      setTimeout(() => {
        syncActivityGateFromStorage();
      }, 0);
    }
    // @runctx-pro-block:end
  });
}

// ============================================================
// @MENTION — init + SPA lifecycle
// ============================================================
// Binding mention on DOM ready is NOT enough for SPAs (ChatGPT/DeepSeek...
// replace the composer on chat change). MutationObserver watches body,
// debounced 200ms; a new composer triggers destroy + re-init.

(function initMention() {
  let mentionController = null;
  let boundComposer = null;
  let mentionDebounceId = null;

  function getAdapter() {
    return window.__RUNCTX__.AdapterRegistry?.getCurrentAdapter?.() || null;
  }

  function getComposer() {
    const adapter = getAdapter();
    if (!adapter || !adapter.supportsMention) return null;
    return adapter.getChatInput?.() || null;
  }

  function teardownMention() {
    if (mentionController) {
      try {
        mentionController.destroy();
      } catch (e) {
        window.__RUNCTX__.Logger?.warn?.("[mention] destroy failed:", e);
      }
      mentionController = null;
    }
    boundComposer = null;
  }

  async function setupMention() {
    if (!window.__RUNCTX__.Mention?.MentionController) {
      window.__RUNCTX__.Logger?.warn?.("[mention] core.js not loaded — check manifest");
      return;
    }
    const adapter = getAdapter();
    if (!adapter || !adapter.supportsMention) {
      window.__RUNCTX__.Logger?.debug?.(
        "[mention] adapter has no supportsMention:",
        adapter?.constructor?.name || typeof adapter
      );
      teardownMention();
      return;
    }
    const composer = getComposer();
    if (!composer) {
      window.__RUNCTX__.Logger?.debug?.("[mention] composer not found yet (waiting)");
      teardownMention();
      return;
    }
    // Composer unchanged -> nothing to do.
    if (mentionController && boundComposer === composer) return;

    teardownMention();
    boundComposer = composer;

    const controller = new window.__RUNCTX__.Mention.MentionController();
    mentionController = controller;
    window.__RUNCTX__.Logger?.info?.("[mention] controller init");

    const cssUrl = chrome.runtime.getURL?.("mention/mention.css");
    await controller.init({
      adapter,
      rpcFn: window.__RUNCTX__.MentionRpcBridge,
      cssUrl,
    });
  }

  // Let mention/core.js read user custom skills from chrome.storage.local.
  // The content script has the "storage" permission -> can call directly.
  window.__RUNCTX__.getCustomSkills = async function () {
    try {
      const data = await chrome.storage.local.get(["customSkills"]);
      const arr = data?.customSkills;
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      window.__RUNCTX__.Logger?.warn?.("[mention] getCustomSkills failed:", e?.message || e);
      return [];
    }
  };

  function scheduleSetup() {
    if (mentionDebounceId) clearTimeout(mentionDebounceId);
    mentionDebounceId = setTimeout(() => {
      mentionDebounceId = null;
      setupMention();
    }, 200);
  }

  setupMention();

  const observer = new MutationObserver(scheduleSetup);
  observer.observe(document.body, { childList: true, subtree: true });
})();
