/* Sonsery Flow — Mobile Bridge.
 *
 * Content script running on DeepSeek (see the manifest.json content_scripts entry).
 * Connects a WS to mobile/server (`/ext`), relays:
 *   - ext_send_prompt     -> adapter.getChatInput/insertText/getSendButton
 *   - ext_request_snapshot-> scrapeDeepSeekChat (reuses content.js)
 *   - ext_ping            -> ext_pong
 *
 * Does NOT modify existing logic — only subscribes to events + calls existing functions.
 * Requires a pinned tab: responds only when the current tab == pinnedTabId.
 *
 * Ext-token is read from chrome.storage.local key `mobile_ext_token` (README §6.1).
 */

(function () {
  "use strict";

  const SERVER_URL_BASE = "ws://127.0.0.1:8899/ext";
  const TOKEN_STORAGE_KEY = "mobile_ext_token";
  const RECONNECT_MIN = 1000;
  const RECONNECT_MAX = 30000;
  const PING_TIMEOUT_MS = 45000;

  let ws = null;
  let reconnectDelay = RECONNECT_MIN;
  let reconnectTimer = null;
  let pingTimer = null;
  let extToken = "";
  let ownTabId = null;

  // Instance lock: prevents multiple content scripts from opening /ext at once.
  // Each instance generates its own UUID on load; on F5, the new instance writes its UUID
  // to chrome.storage.session -> the old instance sees a different UUID -> stops opening a WS.
  // Avoids a 'ws open/close' loop with multiple tabs or rapid F5.
  const OWNER_KEY = "mobile_bridge_owner";
  const instanceId =
    (crypto && crypto.randomUUID && crypto.randomUUID()) ||
    `inst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  let isOwner = false;

  // ---------- Utilities ----------
  function log(...args) {
    try {
      console.log("[mobile-bridge]", ...args);
    } catch {
      /* noop */
    }
  }

  function getPinnedTabId() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(["pinnedTabId"], (res) => {
          const v = res?.pinnedTabId;
          resolve(Number.isInteger(v) ? v : null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  async function isThisPinnedTab() {
    // v1 only supports DeepSeek (README §7). The manifest lets this script run on every
    // AI site, so we must block here — otherwise a pinned ChatGPT/Claude tab would also connect.
    if (location.hostname !== "chat.deepseek.com") return false;
    const pinned = await getPinnedTabId();
    return pinned != null && pinned === ownTabId;
  }

  function getOwnTabId() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, (res) => {
          void chrome.runtime.lastError;
          resolve(res?.tabId ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  // ---------- Snapshot (calls content.js's scraper directly) ----------
  function requestLocalSnapshot() {
    try {
      const fn = window.__RUNCTX__?.scrapeDeepSeekChat;
      if (typeof fn === "function") return fn();
    } catch (e) {
      log("scrape failed:", e);
    }
    return null;
  }

  // ---------- Snapshot payload (size limits) ----------
  // SYNC with mobile/config.py (SNAPSHOT_MAX_MESSAGES, WS_MAX_SIZE = 1MB).
  // Sending a long chat as-is -> frame > 1MB -> server closes the WS (1009) -> reconnect loop.
  const SNAPSHOT_MAX_MESSAGES = 50;
  const SNAPSHOT_MAX_BYTES = 900 * 1024;

  function buildSnapshotData(snapshot) {
    const all = Array.isArray(snapshot?.messages) ? snapshot.messages : [];
    let messages = all.length > SNAPSHOT_MAX_MESSAGES ? all.slice(-SNAPSHOT_MAX_MESSAGES) : all;
    const make = () => ({
      messages,
      hash: snapshot?.hash || "",
      tabTitle: document.title || "DeepSeek",
      tabUrl: location.href,
      hasMore: messages.length < all.length,
    });
    const encoder = new TextEncoder();
    let data = make();
    while (
      messages.length > 1 &&
      encoder.encode(JSON.stringify({ type: "ext_snapshot", data })).length > SNAPSHOT_MAX_BYTES
    ) {
      // Drop ~1/4 of the oldest messages each pass until small enough.
      messages = messages.slice(Math.max(1, Math.ceil(messages.length / 4)));
      data = make();
    }
    return data;
  }

  // ---------- Prompt injection (uses the existing adapter registry) ----------
  async function injectPrompt(text) {
    const registry = window.__RUNCTX__?.AdapterRegistry;
    const adapter = registry?.getCurrentAdapter?.() || null;
    if (!registry || !adapter) return { ok: false, error: "no adapter" };

    const input = registry.getChatInput();
    if (!input) return { ok: false, error: "no chat input" };

    // Focus + insert.
    try {
      input.scrollIntoView?.({ block: "center" });
    } catch {
      /* noop */
    }
    try {
      input.focus?.({ preventScroll: true });
    } catch {
      /* noop */
    }

    let inserted = false;
    if (typeof adapter.insertText === "function" && input.tagName === "TEXTAREA") {
      // Clear before inserting to avoid appending to an old draft.
      input.value = "";
      input.selectionStart = input.selectionEnd = 0;
      inserted = adapter.insertText(input, text);
    }
    if (!inserted) {
      inserted = registry.pasteTextToChat(text);
    }
    if (!inserted) return { ok: false, error: "insert failed" };

    // Wait for the Send button to be ready (the adapter has busy detection).
    const clicked = await registry.clickSendButtonWhenReady();
    if (!clicked) return { ok: false, error: "send button not ready" };
    return { ok: true };
  }

  // ---------- WS lifecycle ----------
  function buildUrl() {
    return `${SERVER_URL_BASE}?token=${encodeURIComponent(extToken)}`;
  }

  function connect() {
    if (!extToken) {
      log("no ext token in storage — waiting");
      scheduleReconnect();
      return;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

    try {
      const url = buildUrl();
      const tokenPreview = extToken ? extToken.slice(0, 8) + "…" : "(empty)";
      log(`ws connecting to ${SERVER_URL_BASE} token=${tokenPreview}`);
      ws = new WebSocket(url);
    } catch (e) {
      log("ws construct failed:", e);
      scheduleReconnect();
      return;
    }

    ws.addEventListener("open", () => {
      log("ws open");
      reconnectDelay = RECONNECT_MIN;
      startPingWatchdog();
      // New connection: the server may have just restarted (lost its snapshot cache) -> force
      // a fresh snapshot + status on the next tick instead of waiting for the hash to change.
      lastPushedHash = "";
      lastPinned = null;
      // Re-emit the current processing state (if processing) for the new server.
      if (processingActive) emitProcessing(true, processingMessage);
      // Re-emit the current automation state.
      emitAutomation(automationActive);
      // Do NOT reset lastFullHistorySession here — a server restart may cause repeated WS
      // reconnects, and resetting would flood IDB with pushFullHistory calls.
      // A real session change makes getCurrentSessionId() return a different id -> repush.
    });

    ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      handleServerMessage(msg).catch((e) => log("handler error:", e));
    });

    ws.addEventListener("close", (ev) => {
      log(
        `ws close code=${ev.code} reason=${JSON.stringify(ev.reason || "")} wasClean=${ev.wasClean}`
      );
      ws = null;
      stopPingWatchdog();
      scheduleReconnect();
    });

    ws.addEventListener("error", (ev) => {
      log("ws error:", ev?.message || ev?.type || "unknown");
    });
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX);
      // Before reconnecting, check if we are still the pinned tab.
      shouldConnect()
        .then((want) => {
          if (want) connect();
        })
        .catch(() => {});
    }, reconnectDelay);
  }

  function send(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch (e) {
      log("send failed:", e);
      return false;
    }
  }

  function startPingWatchdog() {
    stopPingWatchdog();
    pingTimer = setTimeout(() => {
      log("ping watchdog: no traffic, forcing reconnect");
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    }, PING_TIMEOUT_MS);
  }
  function stopPingWatchdog() {
    if (pingTimer) {
      clearTimeout(pingTimer);
      pingTimer = null;
    }
  }
  function bumpPingWatchdog() {
    startPingWatchdog();
  }

  // ---------- Server message handling ----------
  async function handleServerMessage(msg) {
    bumpPingWatchdog();
    const type = msg?.type;

    if (type === "ext_ping") {
      send({ type: "ext_pong" });
      return;
    }

    if (type === "ext_hello") {
      await pushStatus();
      return;
    }

    if (type === "ext_request_snapshot") {
      // Only the pinned tab answers.
      if (!(await isThisPinnedTab())) {
        // Still send status so the server knows this tab is not the pinned one.
        await pushStatus();
        return;
      }
      const snapshot = requestLocalSnapshot();
      if (snapshot) {
        send({
          type: "ext_snapshot",
          data: buildSnapshotData(snapshot),
        });
      }
      // Do NOT push full history here — a mobile Refresh only needs a fresh DOM snapshot.
      // Full history is sent only when the session changes (detected by pollTick) or the first time.
      await pushStatus();
      return;
    }

    if (type === "ext_set_automation") {
      // Phone requests toggling automation.
      // Send through background (do not set storage directly) -> background uses the SAME
      // logic as the Ctrl+Shift+. hotkey -> every tab receives the correct RUNCTX_SET_STATE.
      // A content script cannot call chrome.tabs.sendMessage to another content script
      // (only to the background), so we must go through the background.
      if (!(await isThisPinnedTab())) {
        // Only the pinned tab may toggle (avoid multiple tabs fighting).
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_TOGGLE_AUTOMATION" }, (res) => {
          void chrome.runtime.lastError;
          if (res?.ok) {
            emitAutomation(Boolean(res.enabled));
          } else {
            log("toggle automation failed:", res?.error);
          }
        });
      } catch (e) {
        log("toggle automation failed:", e);
      }
      return;
    }

    if (type === "ext_load_more_history") {
      // Phone asks to load older messages. Only the pinned tab answers.
      if (!(await isThisPinnedTab())) return;
      const batchSize = Number(msg?.data?.batchSize) || 10;
      const oldestKey = msg?.data?.oldestKey || null;
      try {
        const fn = window.__RUNCTX__?.scrollAndScrapeOlder;
        if (typeof fn !== "function") {
          send({ type: "ext_history_batch", data: { messages: [], hasMore: false } });
          return;
        }
        const result = await fn(batchSize, oldestKey);
        if (!result) {
          send({ type: "ext_history_batch", data: { messages: [], hasMore: false } });
          return;
        }
        send({
          type: "ext_history_batch",
          data: { messages: result.messages || [], hasMore: Boolean(result.hasMore) },
        });
      } catch (e) {
        log("load more history failed:", e);
        send({ type: "ext_history_batch", data: { messages: [], hasMore: false } });
      }
      return;
    }

    if (type === "ext_send_prompt") {
      const id = msg?.data?.id;
      const text = msg?.data?.text || "";
      if (!(await isThisPinnedTab())) {
        send({ type: "ext_prompt_result", data: { id, ok: false, error: "not pinned tab" } });
        return;
      }
      let ok = false;
      let error = null;
      try {
        const res = await injectPrompt(text);
        ok = res.ok;
        error = res.error || null;
      } catch (e) {
        error = String(e?.message || e);
      }
      send({ type: "ext_prompt_result", data: { id, ok, error } });
      // After sending, the snapshot is pushed by the polling loop below.
      return;
    }
  }

  // ---------- Status push ----------
  //
  // "Processing" = the existing flow (payload-watcher) is handing a payload to the terminal.
  // Mirrored from the extension's 'runctx-progress' sticky toast. DIFFERENT from
  // DeepSeek busy (generating) — this processing does NOT block mobile input.
  //
  // The observer only READS the toast lifecycle (calls the original function then sends WS),
  // it does not modify the original toast behavior -> no side effects on the watchctx flow.
  let processingActive = false;
  let processingMessage = "";
  let automationActive = false;

  function emitProcessing(active, message) {
    processingActive = active;
    processingMessage = active ? message || "Processing..." : "";
    send({
      type: "ext_processing_changed",
      data: { processing: processingActive, message: processingMessage },
    });
  }

  function emitAutomation(enabled) {
    automationActive = Boolean(enabled);
    send({
      type: "ext_automation_changed",
      data: { enabled: automationActive },
    });
  }

  // Read the initial automation state from chrome.storage.local (same key as the old flow).
  async function loadAutomationState() {
    try {
      const cur = await chrome.storage.local.get(["enabled"]);
      automationActive = Boolean(cur.enabled);
    } catch {
      automationActive = false;
    }
  }

  // Watch storage: if the user toggles automation from the extension popup or the hotkey
  // -> sync to mobile.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.enabled) return;
      const next = Boolean(changes.enabled.newValue);
      if (next !== automationActive) emitAutomation(next);
    });
  } catch {
    /* noop */
  }

  function hookStickyToast() {
    const api = window.__RUNCTX__;
    if (!api || api.__mobileHooked) return;
    const origShow = api.showStickyToast;
    const origHide = api.hideStickyToast;
    if (typeof origShow !== "function" || typeof origHide !== "function") return;

    api.showStickyToast = function (id, message) {
      const ret = origShow.apply(this, arguments);
      if (id === "runctx-progress") emitProcessing(true, message);
      return ret;
    };
    api.hideStickyToast = function (id) {
      const ret = origHide.apply(this, arguments);
      if (id === "runctx-progress") emitProcessing(false, "");
      return ret;
    };
    api.__mobileHooked = true;
  }

  // Read full history from IDB + send to mobile. Only runs when there is a session id.
  //
  // Limit: WS_MAX_SIZE = 1MB. Full history can exceed 1MB on a long session
  // -> must trim (take the last N messages) so the size stays under the limit -> avoid the
  // server closing the WS with code 4409 -> mobile reconnect loop.
  const FULL_HISTORY_MAX_MESSAGES = 200;
  const FULL_HISTORY_MAX_BYTES = 700 * 1024; // 700KB, leaving margin for the JSON wrapper
  let lastFullHistorySession = null;
  let lastSeenSessionId = null;

  // Detect a session change (New chat, conversation switch) -> tell mobile to clear the chat.
  // Runs BEFORE pushFullHistory: a new session may not have an IDB record yet.
  function detectSessionChange() {
    const sessionId = window.__RUNCTX__?.getCurrentSessionId?.() || null;
    if (sessionId === lastSeenSessionId) return;
    lastSeenSessionId = sessionId;
    // Reset the full-history cache -> a new session will repush (if there is data).
    lastFullHistorySession = null;
    send({
      type: "ext_session_changed",
      data: { sessionId },
    });
  }

  async function pushFullHistory() {
    try {
      const sessionId = window.__RUNCTX__?.getCurrentSessionId?.();
      if (!sessionId) return;
      // Already sent for the same session -> skip (avoid spamming IDB every 1.5s).
      if (sessionId === lastFullHistorySession) return;
      const reader = window.__RUNCTX__?.readFullHistoryFromIDB;
      if (typeof reader !== "function") return;
      const all = await reader(sessionId);
      // A new session (New chat) has no IDB record yet -> still mark as handled
      // so we do not re-read every poll tick. Content will arrive via chat_snapshot.
      if (!all || !all.length) {
        lastFullHistorySession = sessionId;
        return;
      }

      // Trim: prefer the last N messages, also cap total bytes.
      let messages =
        all.length > FULL_HISTORY_MAX_MESSAGES ? all.slice(-FULL_HISTORY_MAX_MESSAGES) : all;
      const encoder = new TextEncoder();
      while (
        messages.length > 1 &&
        encoder.encode(JSON.stringify({ type: "ext_full_history", data: { sessionId, messages } }))
          .length > FULL_HISTORY_MAX_BYTES
      ) {
        messages = messages.slice(Math.max(1, Math.ceil(messages.length / 4)));
      }

      lastFullHistorySession = sessionId;
      send({
        type: "ext_full_history",
        data: { sessionId, messages },
      });
      log(`pushed full history: ${messages.length}/${all.length} messages`);
    } catch (e) {
      log("pushFullHistory failed:", e);
    }
  }

  async function pushStatus() {
    const pinned = await getPinnedTabId();
    const isPinned = pinned != null && pinned === ownTabId;
    send({
      type: "ext_status",
      data: {
        pinned: isPinned,
        pinnedTabId: pinned,
        processing: processingActive,
        processingMessage,
        automation: automationActive,
      },
    });
  }

  // ---------- Periodic snapshot push (when this is the pinned tab) ----------
  const SNAPSHOT_POLL_MS = 1500;
  let lastPushedHash = "";
  let lastPinned = null;

  async function pollTick() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const pinned = await getPinnedTabId();
    const isPinned = pinned != null && pinned === ownTabId;

    // Detect a pinned-tab change.
    if (pinned !== lastPinned) {
      lastPinned = pinned;
      send({
        type: "ext_tab_changed",
        data: isPinned
          ? { pinnedTabId: pinned, tabTitle: document.title || "DeepSeek", tabUrl: location.href }
          : { pinnedTabId: pinned, tabTitle: "", tabUrl: "" },
      });
      await pushStatus();
    }

    if (!isPinned) return;

    // Detect a session change (New chat) -> tell mobile to clear the chat.
    detectSessionChange();

    // Full history from IDB — sent only when the session changes (cached inside).
    pushFullHistory().catch(() => {});

    // Snapshot.
    try {
      const snapshot = requestLocalSnapshot();
      if (snapshot && snapshot.hash && snapshot.hash !== lastPushedHash) {
        // Re-check pinned RIGHT before send: small race window between the start of
        // the tick and scrape finishing — if the tab was just unpinned, do not push
        // a stale snapshot to the server (avoid broadcasting from an unpinned tab).
        if (!(await isThisPinnedTab())) return;
        lastPushedHash = snapshot.hash;
        send({
          type: "ext_snapshot",
          data: buildSnapshotData(snapshot),
        });
      }
    } catch {
      /* noop */
    }
  }

  // Periodic poll — started ONLY when this tab is the pinned DeepSeek tab.
  // Rationale (perf): previously this setInterval ran on every DeepSeek tab
  // forever, even when nothing was pinned (pollTick returns early on `ws`
  // closed, but the timer itself still fired every 1.5s indefinitely). Now
  // the timer only exists while the tab is pinned; pin/unpin toggles it via
  // syncPollTimer() below. When the tab is not pinned -> zero background
  // timers.
  let pollTimerId = null;

  function startPollTimer() {
    if (pollTimerId !== null) return;
    pollTimerId = setInterval(() => {
      pollTick().catch(() => {});
    }, SNAPSHOT_POLL_MS);
  }

  function stopPollTimer() {
    if (pollTimerId === null) return;
    clearInterval(pollTimerId);
    pollTimerId = null;
  }

  // ---------- Storage bootstrap ----------
  // ONLY the currently pinned tab opens /ext (the server holds one connection).
  // When it is unpinned or the pinned tab changes -> this tab closes the WS.
  // Register this instance as owner.
  // An old owner is considered "dead" if its heartbeat is stale > OWNER_STALE_MS (F5 /
  // an old tab killed without releasing in time). If the old owner is still alive
  // (fresh heartbeat), this instance stands by.
  const OWNER_STALE_MS = 3000;
  const OWNER_HEARTBEAT_MS = 1500;
  let ownerHeartbeatTimer = null;

  // Stop the owner-heartbeat timer. Called whenever this instance loses
  // ownership (unpin, release, or another instance takes over) so that an
  // unpinned tab has ZERO background timers (perf requirement). Idempotent.
  function stopOwnerHeartbeat() {
    if (ownerHeartbeatTimer) {
      clearInterval(ownerHeartbeatTimer);
      ownerHeartbeatTimer = null;
    }
  }

  async function readOwner() {
    try {
      const area = chrome.storage.session || chrome.storage.local;
      const cur = await area.get([OWNER_KEY]);
      return cur?.[OWNER_KEY] || null; // {id, ts}
    } catch {
      return null;
    }
  }

  async function writeOwner() {
    try {
      const area = chrome.storage.session || chrome.storage.local;
      // `valid` = this instance qualifies as owner (DeepSeek pinned).
      // Only claimOwnership() calls writeOwner() after checking canOwn,
      // so valid is always true here; the field lets another instance distinguish
      // a "valid" owner from an old owner written by a previous build / another site.
      await area.set({ [OWNER_KEY]: { id: instanceId, ts: Date.now(), valid: true } });
    } catch {
      /* noop */
    }
  }

  // ONLY an instance on the pinned DeepSeek tab may claim ownership.
  // This blocks content scripts from other AI sites (ChatGPT/Claude/...) from seizing
  // OWNER_KEY, which was a blocker: if another tab claimed first, the pinned DeepSeek tab
  // could never open /ext.
  //
  // Mechanism:
  // - If this instance is NOT the pinned DeepSeek tab -> do not write OWNER_KEY.
  //   If it is currently the owner (pin moved away from this tab) -> release ownership.
  // - If it is the pinned DeepSeek tab -> claim when: no owner, the owner is itself,
  //   the current owner is not the pinned DeepSeek tab (checked via
  //   ownerIsPinnedDeepSeek — see shouldConnect for the valid condition),
  //   or the owner is stale.
  //
  // `canOwn` is passed in to avoid a circular dependency with shouldConnect.
  async function claimOwnership(canOwn) {
    if (!canOwn) {
      // Not eligible to own -> if currently owning, release AND delete OWNER_KEY
      // if this instance is the current owner. If we merely set isOwner=false without
      // clearing storage, the new DeepSeek instance (when the pin moves to it) would read
      // the old owner (valid=true, fresh ts) and "stand by" forever ->
      // bridge dead until the old owner goes stale.
      if (isOwner) {
        log("no longer eligible to own bridge — releasing");
        isOwner = false;
        // Stop the heartbeat timer: an unpinned tab must have no intervals.
        stopOwnerHeartbeat();
        try {
          ws?.close();
        } catch {
          /* noop */
        }
        // Belt-and-suspenders: ws.close() triggers the close listener which
        // calls stopPingWatchdog(); but if close() throws, clear it here.
        try {
          stopPingWatchdog();
        } catch {
          /* noop */
        }
        try {
          const area = chrome.storage.session || chrome.storage.local;
          const cur = await area.get([OWNER_KEY]);
          if (cur?.[OWNER_KEY]?.id === instanceId) {
            await area.remove([OWNER_KEY]);
          }
        } catch {
          /* noop */
        }
      }
      return false;
    }

    const cur = await readOwner();
    const stale = cur && Date.now() - (cur.ts || 0) > OWNER_STALE_MS;
    const sameInstance = cur && cur.id === instanceId;
    const ownerForeign = cur && !sameInstance;

    // The current owner is a different instance. If that owner is NO LONGER valid
    // (not the pinned DeepSeek — e.g. a ChatGPT tab claimed by mistake), we may
    // reclaim. Validity is marked via owner.valid, written by every instance when
    // it calls writeOwner.
    const ownerValidFlag = cur && cur.valid === true;

    if (!cur || sameInstance) {
      await writeOwner();
      isOwner = true;
    } else if (stale) {
      log("previous owner stale, taking over");
      await writeOwner();
      isOwner = true;
    } else if (ownerForeign && !ownerValidFlag) {
      // The old owner is invalid (not the pinned DeepSeek) -> reclaim.
      log("previous owner not a valid DeepSeek pinned instance, taking over");
      await writeOwner();
      isOwner = true;
    } else {
      isOwner = false;
      log("another valid instance owns the bridge — standing by");
    }

    if (isOwner && !ownerHeartbeatTimer) {
      ownerHeartbeatTimer = setInterval(() => {
        if (isOwner) writeOwner();
      }, OWNER_HEARTBEAT_MS);
    }
    return isOwner;
  }

  async function shouldConnect() {
    if (!extToken) return false;
    if (!isOwner) return false;
    return await isThisPinnedTab();
  }

  async function ensureConnectionState() {
    const want = await shouldConnect();
    const isOpen =
      ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING);
    if (want && !isOpen) {
      reconnectDelay = RECONNECT_MIN;
      connect();
    } else if (!want && isOpen) {
      try {
        ws.close();
      } catch {
        /* noop */
      }
    }
  }

  function loadTokenAndConnect() {
    try {
      chrome.storage.local.get([TOKEN_STORAGE_KEY, "pinnedTabId"], (res) => {
        void chrome.runtime.lastError;
        const v = res?.[TOKEN_STORAGE_KEY];
        extToken = typeof v === "string" ? v : "";
        if (!extToken) {
          log("ext token not set — set chrome.storage.local key", TOKEN_STORAGE_KEY);
          // Only schedule a reconnect attempt when this tab is currently the
          // pinned DeepSeek tab. An unpinned tab has nothing to connect to and
          // must not keep a background timer alive (perf requirement).
          isThisPinnedTab()
            .then((pinned) => {
              if (pinned) scheduleReconnect();
            })
            .catch(() => {});
          return;
        }
        ensureConnectionState().catch(() => {});
      });
    } catch (e) {
      log("storage load failed:", e);
      isThisPinnedTab()
        .then((pinned) => {
          if (pinned) scheduleReconnect();
        })
        .catch(() => {});
    }
  }

  // Watch token changes (user pastes a new token) + pinned-tab changes.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;

      if (changes[TOKEN_STORAGE_KEY]) {
        const next = changes[TOKEN_STORAGE_KEY].newValue;
        if (typeof next === "string" && next !== extToken) {
          extToken = next;
          try {
            ws?.close();
          } catch {
            /* noop */
          }
          // New token -> try to reconnect (this step was missing before).
          ensureConnectionState().catch(() => {});
        }
      }

      if (changes.pinnedTabId) {
        // Pinned tab changed -> this instance's eligibility may have just
        // changed (pinned / unpinned). Update ownership first, then
        // decide whether to open/close the WS. Also start/stop the snapshot
        // poll timer so an unpinned tab has zero background timers.
        (async () => {
          const eligible = await isThisPinnedTab();
          await claimOwnership(eligible);
          await ensureConnectionState();
          if (eligible) {
            startPollTimer();
          } else {
            stopPollTimer();
          }
        })().catch(() => {});
      }
    });
  } catch {
    /* noop */
  }

  // Watch owner changes: if another instance claims -> this one stands by, closes the WS.
  try {
    const sessionArea = chrome.storage.session || chrome.storage.local;
    sessionArea.onChanged.addListener((changes, area) => {
      if (area !== "session" && area !== "local") return;
      if (!changes[OWNER_KEY]) return;
      const next = changes[OWNER_KEY].newValue;
      const nextId = next && typeof next === "object" ? next.id : next;
      if (nextId && nextId !== instanceId) {
        log("ownership transferred to another instance — releasing");
        isOwner = false;
        // Stop all background timers: this instance is no longer the owner.
        stopOwnerHeartbeat();
        try {
          stopPingWatchdog();
        } catch {
          /* noop */
        }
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
      // OWNER_KEY was REMOVED (newValue == null): the old owner just released.
      // Typical case: pinnedTabId changes from DeepSeek tab A to tab B.
      // A runs claimOwnership(false) -> remove OWNER_KEY; B may have already run
      // claimOwnership(true) BEFORE A removed, seen A as a valid owner, and
      // stood by. Without re-claiming here, B would be dead until the next
      // pinnedTabId change.
      // -> Whichever instance is the eligible pinned DeepSeek reclaims immediately.
      if (next == null && !isOwner) {
        (async () => {
          const eligible = await isThisPinnedTab();
          if (!eligible) return;
          await claimOwnership(true);
          await ensureConnectionState();
        })().catch(() => {});
      }
    });
  } catch {
    /* noop */
  }

  // Bootstrap.
  // claimOwnership() only runs when this instance is the pinned DeepSeek tab —
  // that way content scripts for ChatGPT/Claude/Qwen/... cannot seize OWNER_KEY.
  //
  // NOTE: storage.onChanged does NOT re-fire for events that happened before
  // this listener was registered (e.g. an extension reload mid-session). That
  // is why bootstrap re-reads pinnedTabId/owner state explicitly instead of
  // relying on a change event to arrive.
  (async () => {
    ownTabId = await getOwnTabId();
    hookStickyToast();
    await loadAutomationState();
    const eligible = await isThisPinnedTab();
    await claimOwnership(eligible);
    // Start the snapshot poll timer only if this tab is the pinned DeepSeek.
    // If it is not pinned, no timer is created -> no background work at all.
    if (eligible) {
      startPollTimer();
    }
    loadTokenAndConnect();
  })();
})();
