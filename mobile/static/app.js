/* Sonsery Flow — Mobile Remote WS client.
 * See README §4.1, §5, §11 for the UI + protocol spec. */

(function () {
  "use strict";

  // ============ DOM refs ============
  const $ = (id) => document.getElementById(id);
  const viewport = $("chatViewport");
  const chatOutput = $("chatOutput");
  const emptyView = $("emptyView");
  const skeletonView = $("skeletonView");
  const promptInput = $("promptInput");
  const sendBtn = $("sendBtn");
  const appFooter = $("appFooter");
  const processingBanner = $("processingBanner");
  const statusDot = $("statusDot");
  const headerSubtitle = $("headerSubtitle");
  const refreshBtn = $("refreshBtn");
  const automationBtn = $("automationBtn");
  const hamburgerBtn = $("hamburgerBtn");
  const drawer = $("drawer");
  const drawerOverlay = $("drawerOverlay");
  const drawerClose = $("drawerClose");
  const toastHost = $("toastHost");
  const historySpinner = $("historySpinner");
  const loadMoreBtn = $("loadMoreBtn");
  const scrollBottomBtn = $("scrollBottomBtn");
  const utils = window.__SF_MOBILE_UTILS__;

  // ============ Token from URL ============
  const urlParams = new URLSearchParams(window.location.search);
  const TOKEN = urlParams.get("token") || "";

  // ============ State ============
  const state = {
    ws: null,
    connected: false, // WS to server
    bridgeConnected: false, // ext connected
    pinnedTabId: null,
    tabTitle: "",
    tabUrl: "",
    processing: false,
    processingMessage: "",
    automation: false,
    lastHash: "",
    hasSnapshot: false,
    hasMoreHistory: true,
    loadingHistory: false,
    hasFullHistory: false, // whether the full IDB history has loaded -> snapshot only merges, does not replace
    oldestHash: null, // hash of the oldest message we have (for dedup on prepend)
    autoScroll: true,
    pendingPrompts: new Map(), // id -> { text, ts }
    reconnectDelay: 1000,
    reconnectTimer: null,
    manuallyClosed: false,
  };

  const MAX_RECONNECT_DELAY = 30000;

  // Session id of the currently rendered full history (used by session_changed + full_history).
  let lastFullHistorySession = null;

  // ============ Toast ============
  function toast(text, kind) {
    const el = document.createElement("div");
    el.className = "toast " + (kind || "");
    el.textContent = text;
    toastHost.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 250);
    }, 2200);
  }

  // ============ Status badge ============
  function renderStatus() {
    // Only change the dot color — no text (avoid header jitter).
    let dotClass = "status-dot";
    let title = "Connecting…";
    if (!state.connected) {
      dotClass = "status-dot offline";
      title = "Lost connection to server";
      headerSubtitle.textContent = "Lost connection to server";
    } else if (!state.bridgeConnected) {
      dotClass = "status-dot offline";
      title = "Laptop extension off or no pinned tab";
      headerSubtitle.textContent = "Laptop extension is off";
    } else if (state.pinnedTabId == null && !state.tabUrl) {
      dotClass = "status-dot notab";
      title = "No pinned tab";
      headerSubtitle.textContent = "No pinned tab";
    } else if (state.processing) {
      dotClass = "status-dot busy";
      title = state.processingMessage || "Processing...";
      headerSubtitle.textContent = title;
    } else {
      dotClass = "status-dot online";
      title = state.tabTitle || "DeepSeek";
      headerSubtitle.textContent = title;
    }
    if (statusDot) {
      statusDot.className = dotClass;
      statusDot.title = title;
    }
    // Mobile input is ALWAYS usable when the bridge is alive — processing does NOT block.
    const canSend =
      state.connected && state.bridgeConnected && (state.pinnedTabId != null || state.tabUrl);
    const shouldDisable = !canSend;
    promptInput.disabled = shouldDisable;
    sendBtn.disabled = shouldDisable || !promptInput.value.trim();
    refreshBtn.disabled = !state.connected;

    // Processing indicator — shows a banner right above the footer, does NOT hide the input.
    const showProcessing = state.processing && state.connected && state.bridgeConnected;
    appFooter.classList.toggle("processing", showProcessing);
    if (processingBanner) {
      processingBanner.style.display = showProcessing ? "" : "none";
      if (showProcessing) {
        processingBanner.textContent = `⏳ ${state.processingMessage || "Processing..."}`;
      }
    }

    renderAutomation();
  }

  // ============ Automation toggle ============
  function renderAutomation() {
    if (!automationBtn) return;
    const on = state.automation;
    automationBtn.classList.toggle("on", on);
    automationBtn.classList.toggle("off", !on);
    automationBtn.setAttribute("aria-pressed", on ? "true" : "false");
    automationBtn.title = on ? "Automation ON — tap to turn off" : "Automation OFF — tap to turn on";
    // Only allow toggling when the bridge is alive.
    const canToggle = state.connected && state.bridgeConnected;
    automationBtn.disabled = !canToggle;
  }

  // ============ Chat render ============
  function showSkeleton(show) {
    skeletonView.style.display = show ? "" : "none";
  }

  function showEmpty(show) {
    emptyView.style.display = show ? "" : "none";
  }

  function renderSnapshot(data) {
    const messages = Array.isArray(data?.messages) ? data.messages : [];
    const wasNearBottom = utils.isNearBottom(viewport);
    showSkeleton(false);

    if (!messages.length) {
      showEmpty(true);
      state.hasSnapshot = true;
      return;
    }
    showEmpty(false);

    // If full history (from IDB) is already loaded -> do NOT clear, only MERGE new
    // messages (append unseen ones at the end). Avoid losing scroll + history.
    if (state.hasFullHistory) {
      const existingKeys = new Set();
      chatOutput.querySelectorAll(".chat-msg").forEach((el) => {
        if (el.dataset?.msgKey) existingKeys.add(el.dataset.msgKey);
      });
      const newMsgs = messages.filter((m) => !existingKeys.has(messageKey(m)));
      if (newMsgs.length) {
        const frag = document.createDocumentFragment();
        for (const msg of newMsgs) frag.appendChild(buildMsgEl(msg));
        chatOutput.appendChild(frag);
      }
      if (wasNearBottom && state.autoScroll) {
        viewport.scrollTop = viewport.scrollHeight;
      }
      updateHistorySpinner();
      return;
    }

    // No full history yet -> render as before (replace everything).
    chatOutput.textContent = "";
    const frag = document.createDocumentFragment();
    for (const msg of messages) {
      frag.appendChild(buildMsgEl(msg));
    }
    chatOutput.appendChild(frag);
    state.hasSnapshot = true;
    // Mark the oldest message for dedup when prepending a history batch.
    if (messages.length) {
      state.oldestHash = messageKey(messages[0]);
    }
    if (wasNearBottom && state.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
    // Update the Load more button (first time).
    updateHistorySpinner();
  }

  // Build an element for one message (shared by snapshot + history batch renders).
  function buildMsgEl(msg) {
    const wrap = document.createElement("div");
    wrap.className = "chat-msg " + (msg.role === "user" ? "user" : "assistant");
    // Store the raw key for exact dedup (independent of the sanitized innerHTML).
    wrap.dataset.msgKey = messageKey(msg);

    const role = document.createElement("div");
    role.className = "chat-msg-role";
    role.textContent = msg.role === "user" ? "You" : "AI Assistant";
    wrap.appendChild(role);

    const body = document.createElement("div");
    body.className = "chat-msg-body";
    // The server already sanitized in content.js; sanitize a second time on the client for defence-in-depth.
    body.innerHTML = utils.sanitizeHtmlString(msg.html || "");
    wrap.appendChild(body);
    return wrap;
  }

  // Dedup key: role + content hash (simple, stable djb2).
  // Uses the SAME html string (already sanitized in content.js, sanitized again
  // here — sanitize is idempotent, so the result is identical) to avoid duplicates.
  function messageKey(msg) {
    const html = msg.html || "";
    let h = 5381;
    for (let i = 0; i < html.length; i++) {
      h = ((h << 5) + h + html.charCodeAt(i)) | 0;
    }
    return `${msg.role}::${h}::${html.length}`;
  }

  // Same formula as messageKey but runs on the extension (content.js) — must
  // match so oldestKey dedup works. The extension uses the same djb2 algorithm.

  // ============ Session change (New chat / conversation switch) ============
  function handleSessionChanged(sessionId) {
    // Clear the old chat, reset state -> ready for the new snapshot/session.
    if (sessionId && sessionId === lastFullHistorySession) return;
    chatOutput.textContent = "";
    state.hasSnapshot = false;
    state.hasFullHistory = false;
    state.hasMoreHistory = true;
    state.oldestHash = null;
    state.lastHash = "";
    lastFullHistorySession = null;
    showEmpty(true);
    showSkeleton(false);
    updateHistorySpinner();
  }

  // ============ Full history (from DeepSeek IndexedDB) ============
  //
  // The extension reads IndexedDB directly -> gets ALL messages (not just 5).
  // Renders over the current chat. Later DOM snapshots still merge normally
  // (dedup by key) to update new messages.
  function renderFullHistory(messages, sessionId) {
    if (!messages.length) return;
    // Avoid re-rendering the same session multiple times.
    if (sessionId && sessionId === lastFullHistorySession) return;
    lastFullHistorySession = sessionId || null;

    const wasNearBottom = utils.isNearBottom(viewport);
    chatOutput.textContent = "";
    showSkeleton(false);
    showEmpty(false);

    const frag = document.createDocumentFragment();
    for (const msg of messages) {
      frag.appendChild(buildMsgEl(msg));
    }
    chatOutput.appendChild(frag);
    state.hasSnapshot = true;
    // Mark that full history is loaded -> later snapshots only merge, do not replace.
    state.hasFullHistory = true;
    // Full history is loaded -> no need to load-more.
    state.hasMoreHistory = false;
    updateHistorySpinner();
    if (wasNearBottom || state.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }

  // ============ History load (scroll to top) ============
  function renderHistoryBatch(batch, hasMore) {
    const msgs = Array.isArray(batch) ? batch : [];
    state.hasMoreHistory = Boolean(hasMore);

    if (!msgs.length) {
      state.loadingHistory = false;
      updateHistorySpinner();
      return;
    }

    // Dedup by the data-key stored at render time -> exact 100% match.
    const existingKeys = new Set();
    chatOutput.querySelectorAll(".chat-msg").forEach((el) => {
      if (el.dataset?.msgKey) existingKeys.add(el.dataset.msgKey);
    });
    const filtered = msgs.filter((m) => !existingKeys.has(messageKey(m)));

    if (!filtered.length) {
      state.loadingHistory = false;
      updateHistorySpinner();
      return;
    }

    // Preserve scroll position: measure before prepend.
    const prevHeight = viewport.scrollHeight;
    const prevTop = viewport.scrollTop;

    const frag = document.createDocumentFragment();
    for (const msg of filtered) {
      frag.appendChild(buildMsgEl(msg));
    }
    chatOutput.insertBefore(frag, chatOutput.firstChild);

    // Compensate scroll in the SAME frame after the browser finishes reflow.
    // 1 rAF guarantees the DOM has laid out, so scrollHeight is accurate.
    requestAnimationFrame(() => {
      const newHeight = viewport.scrollHeight;
      viewport.scrollTop = prevTop + (newHeight - prevHeight);
      // Hide the spinner after scroll compensation (avoid a layout shift from the spinner disappearing).
      state.loadingHistory = false;
      updateHistorySpinner();
    });
  }

  function updateHistorySpinner() {
    if (historySpinner) {
      // Use a class instead of display:none -> avoids layout shift when toggling.
      historySpinner.classList.toggle("hidden", !state.loadingHistory);
    }
    if (loadMoreBtn) {
      // The button only shows when older messages exist + not currently loading.
      const show = state.hasMoreHistory && !state.loadingHistory && state.hasSnapshot;
      loadMoreBtn.style.display = show ? "" : "none";
      loadMoreBtn.disabled = state.loadingHistory;
    }
  }

  function requestMoreHistory() {
    if (state.loadingHistory) return;
    if (!state.hasMoreHistory) return;
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    state.loadingHistory = true;
    updateHistorySpinner();
    // Send oldestKey (key of the oldest message we have) -> ext only returns
    // messages OLDER than this key, avoiding duplicates.
    state.ws.send(
      JSON.stringify({
        type: "request_more_history",
        data: { batchSize: 10, oldestKey: state.oldestHash || null },
      })
    );
  }

  // ============ Prompt send ============
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    // RFC4122 v4 fallback
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function sendPrompt() {
    const text = promptInput.value.trim();
    if (!text) return;
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      toast("Lost connection to server", "err");
      return;
    }
    const id = uuid();
    state.pendingPrompts.set(id, { text, ts: Date.now() });
    state.ws.send(JSON.stringify({ type: "send_prompt", data: { id, text } }));
    promptInput.value = "";
    autoResizeInput();
    sendBtn.disabled = true;
    // Timeout fallback: the extension waits up to 15s for the Send button, so the phone must wait longer.
    setTimeout(() => {
      if (state.pendingPrompts.has(id)) {
        state.pendingPrompts.delete(id);
        toast("No response from laptop", "err");
      }
    }, 25000);
  }

  function handlePromptAck(data) {
    const id = data?.id;
    if (!id || !state.pendingPrompts.has(id)) return;
    const pending = state.pendingPrompts.get(id);
    state.pendingPrompts.delete(id);
    if (data.ok) {
      toast("Sent to laptop ✓", "ok");
    } else {
      const reason = data.reason || "unknown";
      const map = {
        ext_offline: "Laptop extension is off",
        busy: "DeepSeek is working, try again later",
        bad_message: "Invalid message",
        empty: "Empty prompt",
        too_long: "Prompt too long (max 10,000 characters)",
        "not pinned tab": "DeepSeek tab is not pinned",
        "no chat input": "Could not find the DeepSeek input box",
        "insert failed": "Could not insert the prompt into DeepSeek",
        "send button not ready": "DeepSeek Send button not ready",
      };
      toast(map[reason] || `Send failed: ${reason}`, "err");
      // Return the prompt to the input so the user does not have to retype it (only when the input is empty).
      if (pending && !promptInput.value.trim()) {
        promptInput.value = pending.text;
        autoResizeInput();
        renderStatus();
      }
    }
  }

  // ============ WS lifecycle ============
  function wsUrl() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    return `${proto}//${host}/ws?token=${encodeURIComponent(TOKEN)}`;
  }

  function connect() {
    if (state.manuallyClosed) return;
    if (
      state.ws &&
      (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)
    )
      return;

    let ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch {
      scheduleReconnect();
      return;
    }
    state.ws = ws;

    ws.addEventListener("open", () => {
      state.connected = true;
      state.reconnectDelay = 1000;
      renderStatus();
      showSkeleton(!state.hasSnapshot);
    });

    ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    });

    ws.addEventListener("close", (ev) => {
      state.connected = false;
      state.bridgeConnected = false;
      state.ws = null;
      renderStatus();
      if (ev.code === 4401) {
        toast("Invalid token — check the URL", "err");
        state.manuallyClosed = true;
        return;
      }
      if (ev.code === 4429) {
        // Temporarily blocked: still reconnect (backoff) so it self-heals once the block expires.
        toast("Too many failed attempts — wait 1 minute", "err");
        scheduleReconnect();
        return;
      }
      if (ev.code === 4403) {
        toast("Access denied", "err");
        state.manuallyClosed = true;
        return;
      }
      // websockets closes with 1009 (message too big); 4409 kept for old spec compatibility.
      if (ev.code === 1009 || ev.code === 4409) {
        toast("Data too large", "err");
      }
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      /* close will fire afterwards */
    });
  }

  function scheduleReconnect() {
    if (state.manuallyClosed) return;
    if (document.hidden) return; // pause while the tab is hidden
    if (state.reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      state.reconnectDelay = Math.min(state.reconnectDelay * 2, MAX_RECONNECT_DELAY);
      connect();
    }, delay);
  }

  // Resume reconnect when the tab becomes active again
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !state.connected) {
      state.reconnectDelay = 1000;
      scheduleReconnect();
    }
  });

  // ============ Server message dispatch ============
  function handleServerMessage(msg) {
    const type = msg?.type;
    const data = msg?.data;
    switch (type) {
      case "bridge_status":
        state.bridgeConnected = Boolean(data?.connected);
        if (data?.tabTitle) state.tabTitle = data.tabTitle;
        if (data?.tabUrl) state.tabUrl = data.tabUrl;
        renderStatus();
        break;

      case "tab_changed":
        state.pinnedTabId = data?.pinnedTabId ?? null;
        state.tabTitle = data?.tabTitle || "";
        state.tabUrl = data?.tabUrl || "";
        renderStatus();
        break;

      case "ext_processing_changed":
        state.processing = Boolean(data?.processing);
        state.processingMessage = data?.message || "";
        renderStatus();
        break;

      case "ext_automation_changed":
        state.automation = Boolean(data?.enabled);
        renderAutomation();
        break;

      case "history_batch":
        renderHistoryBatch(data?.messages || [], data?.hasMore);
        break;

      case "full_history":
        renderFullHistory(data?.messages || [], data?.sessionId);
        break;

      case "session_changed":
        handleSessionChanged(data?.sessionId);
        break;

      case "chat_snapshot": {
        const hash = data?.hash || "";
        if (hash && hash === state.lastHash) break;
        state.lastHash = hash;
        renderSnapshot(data);
        break;
      }

      case "prompt_ack":
        handlePromptAck(data || {});
        break;

      case "error": {
        const code = data?.code || "internal";
        const text = data?.message || code;
        console.warn("[ws] error:", code, text);
        if (code === "ext_offline") toast("Laptop extension is off", "err");
        else if (code === "busy") toast("DeepSeek is working", "err");
        else toast(`Error: ${code}`, "err");
        break;
      }

      case "pong":
        break;

      default:
        break;
    }
  }

  // ============ Input behavior ============
  function autoResizeInput() {
    promptInput.style.height = "auto";
    promptInput.style.height = Math.min(promptInput.scrollHeight, 140) + "px";
  }

  promptInput.addEventListener("input", () => {
    autoResizeInput();
    const canSend =
      state.connected && state.bridgeConnected && (state.pinnedTabId != null || state.tabUrl);
    sendBtn.disabled = !canSend || !promptInput.value.trim();
  });

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });

  sendBtn.addEventListener("click", sendPrompt);

  viewport.addEventListener("scroll", () => {
    state.autoScroll = utils.isNearBottom(viewport);
    updateScrollBottomBtn();
  });

  // Scroll-to-bottom button: shown when the user is NOT near the bottom.
  function updateScrollBottomBtn() {
    if (!scrollBottomBtn) return;
    const show = !utils.isNearBottom(viewport, 120);
    scrollBottomBtn.style.display = show ? "" : "none";
  }

  if (scrollBottomBtn) {
    scrollBottomBtn.addEventListener("click", () => {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
      state.autoScroll = true;
      updateScrollBottomBtn();
    });
  }

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener("click", () => requestMoreHistory());
  }

  refreshBtn.addEventListener("click", () => {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    state.lastHash = "";
    state.ws.send(JSON.stringify({ type: "request_snapshot" }));
    toast("Refreshing…");
  });

  if (automationBtn) {
    automationBtn.addEventListener("click", () => {
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
      if (!state.connected || !state.bridgeConnected) {
        toast("Extension not connected", "err");
        return;
      }
      state.ws.send(JSON.stringify({ type: "toggle_automation" }));
    });
  }

  // ============ Drawer ============
  function openDrawer() {
    drawer.classList.add("open");
    drawerOverlay.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }
  function closeDrawer() {
    drawer.classList.remove("open");
    drawerOverlay.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }
  hamburgerBtn.addEventListener("click", openDrawer);
  drawerClose.addEventListener("click", closeDrawer);
  drawerOverlay.addEventListener("click", closeDrawer);
  drawer.querySelectorAll(".drawer-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      const view = btn.dataset.view;
      if (view === "chat") {
        closeDrawer();
      }
    });
  });

  // ============ Keyboard handling ============
  //
  // Simple: when the keyboard is open, add the `keyboard-open` class to the body
  // so CSS pushes the footer up (padding-bottom ~200px) -> the input is far enough
  // from the bottom and not glued to the keyboard. Remove the class when closed.
  if (window.visualViewport) {
    const vv = window.visualViewport;
    let wasOpen = false;
    const adjust = () => {
      const keyboardOpen = window.innerHeight - vv.height > 100;
      if (keyboardOpen && !wasOpen) {
        document.body.classList.add("keyboard-open");
        wasOpen = true;
      } else if (!keyboardOpen && wasOpen) {
        document.body.classList.remove("keyboard-open");
        wasOpen = false;
      }
    };
    vv.addEventListener("resize", adjust);
    vv.addEventListener("scroll", adjust);
    adjust();
  }

  // ============ Boot ============
  if (!TOKEN) {
    toast("Missing token in URL", "err");
    if (statusDot) {
      statusDot.className = "status-dot offline";
      statusDot.title = "Missing token in URL";
    }
    return;
  }

  renderStatus();
  showSkeleton(true);
  connect();
})();
