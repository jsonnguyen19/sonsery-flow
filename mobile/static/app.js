/* Sonsery Flow — Mobile Remote WS client.
 * Đọc README §4.1, §5, §11 để biết spec UI + protocol. */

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
    hasFullHistory: false, // đã load full từ IDB chưa -> snapshot chỉ merge, không thay thế
    oldestHash: null, // hash của message cũ nhất đang có (để dedup khi prepend)
    autoScroll: true,
    pendingPrompts: new Map(), // id -> { text, ts }
    reconnectDelay: 1000,
    reconnectTimer: null,
    manuallyClosed: false,
  };

  const MAX_RECONNECT_DELAY = 30000;

  // Session id của full history đã render (dùng cho session_changed + full_history).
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
    // Chỉ đổi màu chấm tròn — không text (tránh header co giật).
    let dotClass = "status-dot";
    let title = "Đang kết nối…";
    if (!state.connected) {
      dotClass = "status-dot offline";
      title = "Mất kết nối server";
      headerSubtitle.textContent = "Mất kết nối server";
    } else if (!state.bridgeConnected) {
      dotClass = "status-dot offline";
      title = "Laptop chưa bật extension hoặc chưa ghim tab";
      headerSubtitle.textContent = "Laptop chưa bật extension";
    } else if (state.pinnedTabId == null && !state.tabUrl) {
      dotClass = "status-dot notab";
      title = "Chưa ghim tab nào";
      headerSubtitle.textContent = "Chưa ghim tab nào";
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
    // Input mobile LUÔN dùng được khi bridge alive — processing KHÔNG chặn.
    const canSend =
      state.connected && state.bridgeConnected && (state.pinnedTabId != null || state.tabUrl);
    const shouldDisable = !canSend;
    promptInput.disabled = shouldDisable;
    sendBtn.disabled = shouldDisable || !promptInput.value.trim();
    refreshBtn.disabled = !state.connected;

    // Processing indicator — hiện banner ngay trên footer, KHÔNG ẩn input.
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
    automationBtn.title = on ? "Automation ON — bấm để tắt" : "Automation OFF — bấm để bật";
    // Chỉ cho bấm khi bridge alive.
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

    // Nếu ĐÃ có full history (từ IDB) -> KHÔNG xoá, chỉ MERGE message MỚI
    // (append những message chưa có vào cuối). Tránh mất scroll + mất lịch sử.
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

    // Chưa có full history -> render như cũ (thay thế toàn bộ).
    chatOutput.textContent = "";
    const frag = document.createDocumentFragment();
    for (const msg of messages) {
      frag.appendChild(buildMsgEl(msg));
    }
    chatOutput.appendChild(frag);
    state.hasSnapshot = true;
    // Đánh dấu message cũ nhất để dedup khi prepend history batch.
    if (messages.length) {
      state.oldestHash = messageKey(messages[0]);
    }
    if (wasNearBottom && state.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
    // Cập nhật nút Load more (lần đầu).
    updateHistorySpinner();
  }

  // Tạo element cho 1 message (dùng chung render snapshot + history batch).
  function buildMsgEl(msg) {
    const wrap = document.createElement("div");
    wrap.className = "chat-msg " + (msg.role === "user" ? "user" : "assistant");
    // Lưu key gốc để dedup chính xác (không phụ thuộc innerHTML sau sanitize).
    wrap.dataset.msgKey = messageKey(msg);

    const role = document.createElement("div");
    role.className = "chat-msg-role";
    role.textContent = msg.role === "user" ? "You" : "AI Assistant";
    wrap.appendChild(role);

    const body = document.createElement("div");
    body.className = "chat-msg-body";
    // Server đã sanitize ở content.js; lớp sanitize lần 2 ở client để defence-in-depth.
    body.innerHTML = utils.sanitizeHtmlString(msg.html || "");
    wrap.appendChild(body);
    return wrap;
  }

  // Key dedup: role + hash nội dung (djb2 đơn giản, ổn định).
  // Dùng CẢ chuỗi html (đã sanitize ở content.js, mobile sanitize lại lần 2
  // nhưng sanitize là idempotent -> kết quả giống nhau) để tránh trùng.
  function messageKey(msg) {
    const html = msg.html || "";
    let h = 5381;
    for (let i = 0; i < html.length; i++) {
      h = ((h << 5) + h + html.charCodeAt(i)) | 0;
    }
    return `${msg.role}::${h}::${html.length}`;
  }

  // Cùng công thức messageKey nhưng chạy trên extension (content.js) — phải
  // khớp để oldestKey dedup đúng. Extension dùng cùng thuật toán djb2.

  // ============ Session change (New chat / đổi hội thoại) ============
  function handleSessionChanged(sessionId) {
    // Xoá chat cũ, reset state -> sẵn sàng nhận snapshot/session mới.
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

  // ============ Full history (từ IndexedDB của DeepSeek) ============
  //
  // Extension đọc thẳng IndexedDB -> có TOÀN BỘ message (không giới hạn 5).
  // Render đè lên chat hiện tại. Các snapshot DOM sau đó vẫn merge bình thường
  // (dedup theo key) để cập nhật message mới.
  function renderFullHistory(messages, sessionId) {
    if (!messages.length) return;
    // Tránh render lại cùng session nhiều lần.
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
    // Đánh dấu đã có full history -> snapshot sau chỉ merge, không thay thế.
    state.hasFullHistory = true;
    // Full history rồi -> không cần load-more nữa.
    state.hasMoreHistory = false;
    updateHistorySpinner();
    if (wasNearBottom || state.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }

  // ============ History load (scroll lên đỉnh) ============
  function renderHistoryBatch(batch, hasMore) {
    const msgs = Array.isArray(batch) ? batch : [];
    state.hasMoreHistory = Boolean(hasMore);

    if (!msgs.length) {
      state.loadingHistory = false;
      updateHistorySpinner();
      return;
    }

    // Dedup bằng data-key đã lưu khi render -> khớp chính xác 100%.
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

    // Giữ scroll position: đo trước khi prepend.
    const prevHeight = viewport.scrollHeight;
    const prevTop = viewport.scrollTop;

    const frag = document.createDocumentFragment();
    for (const msg of filtered) {
      frag.appendChild(buildMsgEl(msg));
    }
    chatOutput.insertBefore(frag, chatOutput.firstChild);

    // Bù scroll trong CÙNG frame sau khi browser reflow xong.
    // 1 rAF đảm bảo DOM đã layout, đo scrollHeight chính xác.
    requestAnimationFrame(() => {
      const newHeight = viewport.scrollHeight;
      viewport.scrollTop = prevTop + (newHeight - prevHeight);
      // Ẩn spinner sau khi đã bù scroll (tránh layout shift do spinner biến mất).
      state.loadingHistory = false;
      updateHistorySpinner();
    });
  }

  function updateHistorySpinner() {
    if (historySpinner) {
      // Dùng class thay vì display:none -> tránh layout shift khi ẩn/hiện.
      historySpinner.classList.toggle("hidden", !state.loadingHistory);
    }
    if (loadMoreBtn) {
      // Nút chỉ hiện khi có tin cũ + không đang load.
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
    // Gửi kèm oldestKey (key của message cũ nhất đang có) -> ext chỉ trả về
    // message CŨ HƠN key này, tránh duplicate.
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
      toast("Mất kết nối server", "err");
      return;
    }
    const id = uuid();
    state.pendingPrompts.set(id, { text, ts: Date.now() });
    state.ws.send(JSON.stringify({ type: "send_prompt", data: { id, text } }));
    promptInput.value = "";
    autoResizeInput();
    sendBtn.disabled = true;
    // Timeout fallback: extension chờ nút Send tối đa 15s nên phone phải chờ lâu hơn.
    setTimeout(() => {
      if (state.pendingPrompts.has(id)) {
        state.pendingPrompts.delete(id);
        toast("Không nhận phản hồi từ laptop", "err");
      }
    }, 25000);
  }

  function handlePromptAck(data) {
    const id = data?.id;
    if (!id || !state.pendingPrompts.has(id)) return;
    const pending = state.pendingPrompts.get(id);
    state.pendingPrompts.delete(id);
    if (data.ok) {
      toast("Đã gửi tới laptop ✓", "ok");
    } else {
      const reason = data.reason || "unknown";
      const map = {
        ext_offline: "Laptop chưa bật extension",
        busy: "DeepSeek đang xử lý, thử lại sau",
        bad_message: "Message không hợp lệ",
        empty: "Prompt rỗng",
        too_long: "Prompt quá dài (tối đa 10.000 ký tự)",
        "not pinned tab": "Tab DeepSeek chưa được ghim",
        "no chat input": "Không tìm thấy ô nhập trên DeepSeek",
        "insert failed": "Không điền được prompt vào DeepSeek",
        "send button not ready": "Nút Send trên DeepSeek chưa sẵn sàng",
      };
      toast(map[reason] || `Gửi thất bại: ${reason}`, "err");
      // Trả prompt về ô nhập để không phải gõ lại (chỉ khi ô đang trống).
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
    } catch (e) {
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
        toast("Sai token — kiểm tra URL", "err");
        state.manuallyClosed = true;
        return;
      }
      if (ev.code === 4429) {
        // Bị chặn tạm thời: vẫn reconnect (backoff) để tự hồi phục sau khi hết block.
        toast("Thử sai quá nhiều — chờ 1 phút", "err");
        scheduleReconnect();
        return;
      }
      if (ev.code === 4403) {
        toast("Truy cập bị từ chối", "err");
        state.manuallyClosed = true;
        return;
      }
      // websockets đóng bằng 1009 (message too big); giữ 4409 để tương thích spec cũ.
      if (ev.code === 1009 || ev.code === 4409) {
        toast("Dữ liệu quá lớn", "err");
      }
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      /* close sẽ được gọi sau */
    });
  }

  function scheduleReconnect() {
    if (state.manuallyClosed) return;
    if (document.hidden) return; // pause khi tab ẩn
    if (state.reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      state.reconnectDelay = Math.min(state.reconnectDelay * 2, MAX_RECONNECT_DELAY);
      connect();
    }, delay);
  }

  // Resume reconnect khi tab active trở lại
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
        if (code === "ext_offline") toast("Laptop chưa bật extension", "err");
        else if (code === "busy") toast("DeepSeek đang xử lý", "err");
        else toast(`Lỗi: ${code}`, "err");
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

  // Nút cuộn xuống cuối: hiện khi user KHÔNG ở gần đáy.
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
    toast("Đang làm mới…");
  });

  if (automationBtn) {
    automationBtn.addEventListener("click", () => {
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
      if (!state.connected || !state.bridgeConnected) {
        toast("Chưa kết nối extension", "err");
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
  // Đơn giản: khi keyboard mở, thêm class `keyboard-open` cho body để CSS đẩy
  // footer lên 1 khoảng (padding-bottom ~200px) -> input cách đáy đủ xa, không
  // dính keyboard. Khi đóng, bỏ class.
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
    toast("Thiếu token trong URL", "err");
    if (statusDot) {
      statusDot.className = "status-dot offline";
      statusDot.title = "Thiếu token trong URL";
    }
    return;
  }

  renderStatus();
  showSkeleton(true);
  connect();
})();
