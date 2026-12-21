/* Sonsery Flow — Ask API bridge (standalone module).
 *
 * Connects to the ask-api relay (ws://127.0.0.1:<ASK_API_PORT>/ext) and
 * handles two message types:
 *   - ask_request  -> inject prompt into the web AI composer, send, wait for
 *                     the new assistant reply, return {ok, text}
 *   - ext_ping     -> ext_pong
 *
 * Deliberately independent from content.js / mobile-bridge.js:
 *   - it does NOT touch the payload/result watcher, the clipboard, or the
 *     bridge (/rpc).
 *   - it only READS the already-present DOM via the existing adapter registry
 *     + a minimal assistant-message reader (generic, not DeepSeek-only).
 *
 * PINNED-ONLY: the bridge ONLY connects / accepts asks when this tab is the
 * pinned tab (same rule as content.js isPinnedToThisTab and mobile-bridge
 * shouldConnect). That is what keeps it from racing payload-watcher /
 * result-watcher on the shared composer, and from stealing the /ext channel
 * from an unrelated AI tab.
 *
 * Config (chrome.storage.local, set from the popup Ask API tab):
 *   askApiEnabled : boolean
 *   askApiUrl     : ws url, default ws://127.0.0.1:8791/ext (WS listener)
 *   askApiToken   : ext token (matches ask-api/.state/ext-token)
 */

(function () {
  "use strict";

  const DEFAULT_URL = "ws://127.0.0.1:8791/ext";
  const STORAGE_KEYS = ["askApiEnabled", "askApiUrl", "askApiToken"];
  const RECONNECT_MIN = 1000;
  const RECONNECT_MAX = 30000;
  const PING_WATCHDOG_MS = 45000;
  const ANSWER_POLL_MS = 300;
  const ANSWER_MAX_MS = 110000;
  const ANSWER_STABLE_MS = 900;

  let ws = null;
  let reconnectDelay = RECONNECT_MIN;
  let reconnectTimer = null;
  let pingWatchdogTimer = null;
  let enabled = false;
  let url = DEFAULT_URL;
  let token = "";
  // Set by the pinned gate. Only a pinned tab may hold /ext or accept asks.
  let pinnedOk = false;

  // Only ONE tab may hold the /ext connection (the relay allows one ext at a
  // time and replaces the old one). Use the same owner-lock idea as
  // mobile-bridge.js but with its own storage key so the two modules never
  // fight over ownership.
  const OWNER_KEY = "ask_bridge_owner";
  // Include a millisecond timestamp in the id so "latest tab wins" can compare
  // instances by creation time (see tryClaimOwnership). randomUUID has no ts.
  const instanceId = `ask-${Date.now()}-${
    (crypto && crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2, 10)
  }`;

  function log(...args) {
    try {
      console.log("[ask-bridge]", ...args);
    } catch {
      /* noop */
    }
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ---- Tab identity / pinned gate --------------------------------------------

  // Own tab id is cached once (same RUNCTX_GET_TAB_ID message content.js uses).
  let ownTabId = null;
  let ownTabIdPromise = null;

  function loadOwnTabId() {
    if (ownTabIdPromise) return ownTabIdPromise;
    ownTabIdPromise = new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, (res) => {
          void chrome.runtime.lastError;
          ownTabId = res?.tabId ?? null;
          resolve(ownTabId);
        });
      } catch {
        resolve(null);
      }
    });
    return ownTabIdPromise;
  }

  // True only when this tab is the pinned tab (pinnedTabId === ownTabId).
  // Mirrors content.js::isPinnedToThisTab — the gate that stops the Ask bridge
  // from racing the payload/result watchers and from seizing /ext on some
  // other AI tab.
  async function isThisPinnedTab() {
    try {
      const st = await chrome.storage.local.get(["pinnedTabId"]);
      const pinned = st?.pinnedTabId;
      if (!Number.isInteger(pinned)) return false;
      if (ownTabId === null) await loadOwnTabId();
      return ownTabId !== null && pinned === ownTabId;
    } catch {
      return false;
    }
  }

  // ---- Config ----------------------------------------------------------------

  async function loadConfig() {
    try {
      const state = await chrome.storage.local.get(STORAGE_KEYS);
      enabled = Boolean(state.askApiEnabled);
      url = typeof state.askApiUrl === "string" && state.askApiUrl ? state.askApiUrl : DEFAULT_URL;
      token = typeof state.askApiToken === "string" ? state.askApiToken : "";
    } catch {
      enabled = false;
    }
  }

  // ---- Adapter / DOM helpers (read-only reuse of existing modules) -----------

  function getRegistry() {
    return window.__RUNCTX__?.AdapterRegistry || null;
  }

  // Selectors for the assistant message wrapper (one wrapper = one message).
  // Mirrors services/payload-detector.js::getLatestAssistantMessage so every
  // site in the manifest has a wrapper to count (otherwise waitForAnswer never
  // sees a new message and times out).
  const ASSISTANT_WRAPPER_SELECTORS = [
    // ChatGPT
    '[data-message-author-role="assistant"]',
    // Claude
    ".font-claude-response",
    ".font-claude-message",
    // DeepSeek
    ".ds-message .ds-assistant-message-main-content",
    // Kimi
    '[data-role="assistant"]',
    '[class*="segment-assistant"]',
    '[class*="chat-content-item-assistant"]',
    // HuggingFace Chat
    ".message-assistant",
    '[class*="assistant-message"]',
    // Qwen
    '[data-message-role="assistant"]',
    ".qwen-markdown",
    ".markdown-body",
  ];

  // Selectors for the assistant message *content* only (no action bar).
  const ASSISTANT_CONTENT_SELECTORS = [
    '[data-message-author-role="assistant"] .markdown',
    '[data-message-author-role="assistant"]',
    ".ds-assistant-message-main-content .ds-markdown",
    ".ds-assistant-message-main-content",
    ".font-claude-response",
    ".font-claude-message",
    '[data-role="assistant"]',
    '[class*="segment-assistant"]',
    '[class*="chat-content-item-assistant"]',
    ".message-assistant",
    '[class*="assistant-message"]',
    '[data-message-role="assistant"]',
    ".qwen-markdown",
    ".markdown-body",
  ];

  // Elements stripped before reading text — the Copy / Download / regenerate
  // action buttons and the code-block language header that pollute the answer.
  const STRIP_SELECTORS =
    "button, [role='button'], [role='toolbar'], svg, script, style, noscript, " +
    ".ds-flex._0a3d93b, " +
    // Code-block header bars (language label) across the supported sites.
    "[class*='code-block-header'], [class*='codeblock-header'], " +
    "[class*='code-header'], [class*='md-code-block-header'], " +
    "[class*='markdown-code-header'], pre > div:first-child, " +
    "[class*='lang-label'], [class*='language-label']";

  // Bump when the DOM-reading logic changes. Echoed in the ask_response so the
  // caller can tell whether the extension is running the current build.
  const ASK_BRIDGE_BUILD = "2026-12-21h";

  // Snapshot the number of assistant messages currently in the DOM, so we can
  // detect the NEW assistant message that answers our prompt.
  function countAssistantMessages() {
    for (const sel of ASSISTANT_WRAPPER_SELECTORS) {
      const n = document.querySelectorAll(sel).length;
      if (n > 0) return n;
    }
    return 0;
  }

  // Walk a subtree and produce text with block-level elements separated by a
  // blank line (\n\n). Inline elements (span, code, strong, a, ...) keep their
  // natural spacing. <pre> keeps its own newlines verbatim.
  const BLOCK_TAGS = new Set([
    "P",
    "DIV",
    "PRE",
    "LI",
    "UL",
    "OL",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "BLOCKQUOTE",
    "TABLE",
    "TR",
    "SECTION",
    "ARTICLE",
  ]);

  function _extractBlockText(root) {
    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.nodeValue || "");
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName;
      // Skip elements hidden via inline style / hidden attr (we strip action
      // bars on the clone before walking, so this is mostly a safety net).
      if (node.style && node.style.display === "none") return;
      if (node.hidden) return;
      if (tag === "BR") {
        parts.push("\n");
        return;
      }
      if (tag === "PRE") {
        parts.push("\n" + (node.textContent || "") + "\n");
        return;
      }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) parts.push("\n");
      for (const child of node.childNodes) walk(child);
      if (isBlock) parts.push("\n");
    };
    walk(root);
    return parts
      .join("")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Read the LAST assistant message as clean plain text (no Copy/Download
  // buttons). We clone the node and strip the action-bar elements on the
  // CLONE — the live DOM (which may be streaming and owned by React) is never
  // mutated.
  function readLastAssistantText() {
    let target = null;
    for (const sel of ASSISTANT_CONTENT_SELECTORS) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length > 0) {
        target = nodes[nodes.length - 1];
        break;
      }
    }
    if (!target) return "";

    const clone = target.cloneNode(true);
    clone.querySelectorAll(STRIP_SELECTORS).forEach((el) => el.remove());

    return _extractBlockText(clone);
  }

  async function injectAndSend(prompt) {
    const registry = getRegistry();
    if (!registry) return { ok: false, error: "adapter registry unavailable" };

    const adapter = registry.getCurrentAdapter?.();
    if (!adapter) return { ok: false, error: "no adapter for this site" };

    // 1) Insert prompt.
    let inserted = false;
    try {
      inserted = registry.pasteTextToChat(prompt);
    } catch {
      inserted = false;
    }
    if (!inserted) {
      try {
        inserted = window.__RUNCTX__?.DomTransport?.inject?.(prompt) || false;
      } catch {
        inserted = false;
      }
    }
    if (!inserted) return { ok: false, error: "could not inject prompt into composer" };

    // 2) Click send when ready.
    let sent = false;
    try {
      sent = await registry.clickSendButtonWhenReady();
    } catch {
      sent = false;
    }
    if (!sent) return { ok: false, error: "send button not ready" };

    return { ok: true };
  }

  // Wait until a NEW assistant message appears after `prevCount`, then wait for
  // its text to stop changing (streaming finished).
  async function waitForAnswer(prevCount) {
    const startedAt = Date.now();
    let lastText = "";
    let lastChangeAt = 0;

    while (Date.now() - startedAt < ANSWER_MAX_MS) {
      const count = countAssistantMessages();
      if (count > prevCount) {
        const text = readLastAssistantText();
        if (text) {
          if (text !== lastText) {
            lastText = text;
            lastChangeAt = Date.now();
          } else if (Date.now() - lastChangeAt >= ANSWER_STABLE_MS) {
            return { ok: true, text: lastText };
          }
        }
      }
      await sleep(ANSWER_POLL_MS);
    }

    if (lastText) {
      // Timed out but we do have text — return what we have rather than nothing.
      return { ok: true, text: lastText };
    }
    return { ok: false, error: "timeout waiting for assistant reply" };
  }

  async function handleAskRequest(msg) {
    const reqId = msg.reqId;
    const prompt = msg.prompt;
    const t0 = Date.now();

    if (typeof reqId !== "string" || !reqId) {
      return { ok: false, error: "missing reqId" };
    }
    if (typeof prompt !== "string" || !prompt.trim()) {
      return { ok: false, error: "missing prompt" };
    }

    // Refuse to touch the shared composer when this tab is not pinned: a
    // payload/result watcher tick could be writing to the same input.
    if (!(await isThisPinnedTab())) {
      return { ok: false, error: "not pinned tab" };
    }

    const prevCount = countAssistantMessages();
    const sendRes = await injectAndSend(prompt);
    if (!sendRes.ok) {
      return { ok: false, error: sendRes.error, elapsed_ms: Date.now() - t0 };
    }

    const ans = await waitForAnswer(prevCount);
    if (!ans.ok) {
      return { ok: false, error: ans.error, elapsed_ms: Date.now() - t0 };
    }
    return { ok: true, text: ans.text, elapsed_ms: Date.now() - t0 };
  }

  // ---- WS lifecycle ----------------------------------------------------------

  function buildUrl() {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}token=${encodeURIComponent(token)}`;
  }

  function send(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  // NOTE: content scripts CANNOT use chrome.storage.session (extension pages /
  // service worker only). Using it here would be undefined, so we always use
  // chrome.storage.local for the owner lock. The key is namespaced
  // (ask_bridge_owner) so it never collides with mobile-bridge's lock.
  //
  // "Latest tab wins": the owner record is {id, ts}. A newer instance (larger
  // ts) seizes ownership; an older owner notices via storage.onChanged and
  // releases. If the owner is stale (tab gone > OWNER_STALE_MS) the new tab
  // also seizes. This avoids the "first tab wins forever" deadlock where a
  // closed tab keeps the lock and no other tab can connect.
  const OWNER_STALE_MS = 30000;

  async function readOwner() {
    try {
      const st = await chrome.storage.local.get([OWNER_KEY]);
      return st?.[OWNER_KEY] || null; // {id, ts} or legacy string
    } catch {
      return null;
    }
  }

  // Only a pinned tab may ever own /ext. This guard is belt-and-braces on top
  // of the call-site gates: a racing storage.onChanged must never let an
  // unpinned tab win the owner key and then be unable to connect (that would
  // leave /ext dead until the stale timeout).
  async function claimOwnership() {
    if (!pinnedOk) return false;
    try {
      await chrome.storage.local.set({ [OWNER_KEY]: { id: instanceId, ts: Date.now() } });
      return true;
    } catch {
      return false;
    }
  }

  async function releaseOwnership() {
    try {
      const cur = await readOwner();
      const curId = cur && typeof cur === "object" ? cur.id : cur;
      if (curId === instanceId) {
        await chrome.storage.local.remove([OWNER_KEY]);
      }
    } catch {
      /* noop */
    }
  }

  async function isOwner() {
    try {
      const cur = await readOwner();
      const curId = cur && typeof cur === "object" ? cur.id : cur;
      return curId === instanceId;
    } catch {
      return false;
    }
  }

  // Should this instance claim ownership? Latest tab wins: we take over when
  // the current owner's claim is older than our creation time (myTs) or is
  // stale. Otherwise a newer tab already owns the connection and we stand by.
  async function tryClaimOwnership() {
    if (!pinnedOk) return false;
    const cur = await readOwner();
    const curId = cur && typeof cur === "object" ? cur.id : cur;
    if (curId === instanceId) return true;
    if (!curId) return claimOwnership();
    const curTs = cur && typeof cur === "object" ? cur.ts || 0 : 0;
    const stale = Date.now() - curTs > OWNER_STALE_MS;
    // Latest tab wins: our instanceId encodes the creation timestamp as the
    // second segment (ask-<ts>-<uuid>).
    const myTs = Number(String(instanceId).split("-")[1]) || 0;
    if (stale || myTs >= curTs) return claimOwnership();
    return false;
  }

  // Claim only when nobody owns the connection (or the owner is stale). Used on
  // config changes: tabs that were disabled at bootstrap never claimed, and we
  // must not steal the connection from a live owner.
  async function claimIfFree() {
    if (!pinnedOk) return false;
    const cur = await readOwner();
    const curId = cur && typeof cur === "object" ? cur.id : cur;
    if (curId === instanceId) return true;
    const curTs = cur && typeof cur === "object" ? cur.ts || 0 : 0;
    if (!curId || Date.now() - curTs > OWNER_STALE_MS) return claimOwnership();
    return false;
  }

  // Owner heartbeat: refresh our claim timestamp so a live owner never looks
  // stale to other tabs. Driven by the relay's periodic ext_ping.
  async function refreshOwnership() {
    if (await isOwner()) await claimOwnership();
  }

  function connect() {
    if (!enabled || !token) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    // Pinned gate is enforced by the callers (bootstrap / config change /
    // reconnect); this is just a defensive re-check.
    if (!pinnedOk) return;

    try {
      ws = new WebSocket(buildUrl());
    } catch (e) {
      log("ws construct failed:", e);
      scheduleReconnect();
      return;
    }

    ws.addEventListener("open", () => {
      // Do NOT log the full URL here: it carries ?token=<ext-token>.
      log("ws open", url);
      reconnectDelay = RECONNECT_MIN;
      startPingWatchdog();
    });

    ws.addEventListener("close", (ev) => {
      log("ws close", ev.code, ev.reason);
      ws = null;
      stopPingWatchdog();
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      log("ws error");
    });

    ws.addEventListener("message", (ev) => {
      // Any frame = healthy link, so push the ping watchdog back out.
      if (pingWatchdogTimer) startPingWatchdog();
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "ext_hello") {
        send({ type: "ext_ping" });
        return;
      }
      if (msg.type === "ext_ping") {
        send({ type: "ext_pong" });
        refreshOwnership().catch(() => {});
        return;
      }
      if (msg.type === "ask_request") {
        handleAskRequest(msg)
          .then((res) => {
            send({ type: "ask_response", reqId: msg.reqId, build: ASK_BRIDGE_BUILD, ...res });
          })
          .catch((e) => {
            send({
              type: "ask_response",
              reqId: msg.reqId,
              ok: false,
              error: String(e?.message || e),
            });
          });
      }
    });
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX);
      pinnedOk = await isThisPinnedTab();
      if (enabled && token && pinnedOk && (await isOwner())) connect();
    }, reconnectDelay);
  }

  function startPingWatchdog() {
    stopPingWatchdog();
    pingWatchdogTimer = setTimeout(() => {
      log("ping watchdog fired — reconnecting");
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    }, PING_WATCHDOG_MS);
  }

  function stopPingWatchdog() {
    if (pingWatchdogTimer) {
      clearTimeout(pingWatchdogTimer);
      pingWatchdogTimer = null;
    }
  }

  // ---- Bootstrap -------------------------------------------------------------

  (async () => {
    log("bootstrap: start");
    await loadConfig();
    pinnedOk = await isThisPinnedTab();
    log("bootstrap: config", { enabled, hasToken: Boolean(token), url, pinnedOk });
    if (!enabled || !token) {
      log("bootstrap: disabled or no token — not connecting");
      return;
    }
    if (!pinnedOk) {
      log("bootstrap: tab is not pinned — staying idle");
      return;
    }
    // Latest tab wins: the newly opened tab seizes ownership; older tabs
    // release via storage.onChanged.
    const won = await tryClaimOwnership();
    if (!won) {
      log("another (newer) tab owns the /ext connection — standing by");
      return;
    }
    log("bootstrap: connecting");
    connect();
  })();

  // Release ownership when this tab goes away, so the next tab can claim
  // immediately without waiting for the stale timeout.
  try {
    window.addEventListener("pagehide", () => {
      releaseOwnership().catch(() => {});
    });
  } catch {
    /* noop */
  }

  // Watch owner changes: if another (newer) instance claims, this one releases
  // the WS and stands by. If the owner key is removed, try to reclaim.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (!changes[OWNER_KEY]) return;
      const next = changes[OWNER_KEY].newValue;
      const nextId = next && typeof next === "object" ? next.id : next;
      if (nextId && nextId !== instanceId) {
        log("ownership transferred to another tab — releasing");
        try {
          ws?.close();
        } catch {
          /* noop */
        }
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        return;
      }
      // Owner key removed: only the pinned tab may (re)claim. The pinnedOk
      // gate is essential here: when pin moves A -> B, A releases the key and
      // this listener runs on BOTH tabs. Without the gate, the now-unpinned A
      // could win the claim, then be blocked from connecting by connect()'s
      // pinnedOk check — leaving /ext dead until the stale timeout.
      if (next == null && enabled && token && pinnedOk) {
        (async () => {
          if (!(await isThisPinnedTab())) return;
          if (await tryClaimOwnership()) {
            connect();
          }
        })().catch(() => {});
      }
    });
  } catch {
    /* noop */
  }

  // React to config changes from the popup (enable/disable, new url/token).
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const relevant = STORAGE_KEYS.some((k) => k in changes);
      if (!relevant) return;
      loadConfig().then(async () => {
        pinnedOk = await isThisPinnedTab();
        if (!enabled || !token || !pinnedOk) {
          try {
            ws?.close();
          } catch {
            /* noop */
          }
          return;
        }
        if (!ws || ws.readyState === WebSocket.CLOSED) {
          // Same single-owner rule as bootstrap: only one tab may hold /ext.
          claimIfFree().then((ok) => {
            if (ok) connect();
          });
        }
      });
    });
  } catch {
    /* noop */
  }

  // React to pin / unpin. Pin moves => the new pinned tab may connect and the
  // old one must release; unpin => nobody owns /ext. This is the same gate
  // content.js uses for its watchers, so the two never run on the same tab
  // without coordination.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.pinnedTabId) return;
      isThisPinnedTab().then(async (pinned) => {
        pinnedOk = pinned;
        if (!pinned) {
          try {
            ws?.close();
          } catch {
            /* noop */
          }
          releaseOwnership().catch(() => {});
          return;
        }
        if (!enabled || !token) return;
        if (!ws || ws.readyState === WebSocket.CLOSED) {
          if (await claimIfFree()) connect();
        }
      });
    });
  } catch {
    /* noop */
  }
})();
