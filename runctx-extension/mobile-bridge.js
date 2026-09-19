/* Sonsery Flow — Mobile Bridge.
 *
 * Content script chạy trên DeepSeek (xem manifest.json content_scripts entry).
 * Kết nối WS tới mobile/server (`/ext`), relay:
 *   - ext_send_prompt     -> adapter.getChatInput/insertText/getSendButton
 *   - ext_request_snapshot-> scrapeDeepSeekChat (dùng lại content.js)
 *   - ext_ping            -> ext_pong
 *
 * KHÔNG sửa logic cũ — chỉ subscribe sự kiện + gọi hàm đã có sẵn.
 * Cần bật tab pinned: chỉ phản hồi khi tab hiện tại == pinnedTabId.
 *
 * Ext-token đọc từ chrome.storage.local key `mobile_ext_token` (README §6.1).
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

  // Instance lock: chống nhiều content script cùng mở WS /ext.
  // Mỗi instance sinh UUID riêng khi load; khi F5, instance mới ghi UUID của nó
  // vào chrome.storage.session -> instance cũ thấy UUID khác -> tự ngừng mở WS.
  // Tránh loop 'ws open/close' khi nhiều tab hoặc F5 liên tục.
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
    // v1 chỉ hỗ trợ DeepSeek (README §7). Manifest cho script này chạy trên mọi
    // site AI, nên phải chặn ở đây kẻo tab ChatGPT/Claude được ghim cũng kết nối.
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

  // ---------- Snapshot (gọi trực tiếp scraper của content.js) ----------
  function requestLocalSnapshot() {
    try {
      const fn = window.__RUNCTX__?.scrapeDeepSeekChat;
      if (typeof fn === "function") return fn();
    } catch (e) {
      log("scrape failed:", e);
    }
    return null;
  }

  // ---------- Snapshot payload (giới hạn kích thước) ----------
  // SYNC với mobile/config.py (SNAPSHOT_MAX_MESSAGES, WS_MAX_SIZE = 1MB).
  // Gửi nguyên chat dài -> frame > 1MB -> server đóng WS (1009) -> vòng lặp reconnect.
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
      // Bỏ ~1/4 message cũ nhất mỗi vòng cho tới khi đủ nhỏ.
      messages = messages.slice(Math.max(1, Math.ceil(messages.length / 4)));
      data = make();
    }
    return data;
  }

  // ---------- Prompt injection (dùng adapter registry có sẵn) ----------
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
      // Xoá sạch trước khi insert để tránh nối vào draft cũ.
      input.value = "";
      input.selectionStart = input.selectionEnd = 0;
      inserted = adapter.insertText(input, text);
    }
    if (!inserted) {
      inserted = registry.pasteTextToChat(text);
    }
    if (!inserted) return { ok: false, error: "insert failed" };

    // Chờ nút Send ready (adapter có busy detection).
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
      // Kết nối mới: server có thể vừa restart (mất snapshot cache) -> ép đẩy lại
      // snapshot + status ở tick kế tiếp thay vì chờ hash đổi.
      lastPushedHash = "";
      lastPinned = null;
      // Re-emit processing state hiện tại (nếu đang processing) cho server mới.
      if (processingActive) emitProcessing(true, processingMessage);
      // Re-emit automation state hiện tại.
      emitAutomation(automationActive);
      // KHÔNG reset lastFullHistorySession ở đây — server restart có thể khiến
      // WS reconnect liên tục, reset sẽ làm pushFullHistory flood IDB.
      // Session đổi thật thì getCurrentSessionId() trả id khác -> tự push lại.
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
      // Trước khi reconnect, kiểm tra vẫn còn là pinned tab không.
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
      // Chỉ tab đang pinned mới đáp.
      if (!(await isThisPinnedTab())) {
        // Vẫn gửi status để server biết tab hiện tại không phải pinned.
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
      // KHÔNG push full history ở đây — mobile bấm Refresh chỉ cần snapshot DOM mới.
      // Full history chỉ gửi khi session đổi (pollTick phát hiện) hoặc lần đầu.
      await pushStatus();
      return;
    }

    if (type === "ext_set_automation") {
      // Phone yêu cầu toggle automation.
      // Gửi qua background (không tự set storage) -> background dùng CHUNG
      // logic với hotkey Ctrl+Shift+. -> mọi tab nhận RUNCTX_SET_STATE đúng.
      // Content script không gọi chrome.tabs.sendMessage tới content script
      // khác được (chỉ tới background), nên phải đi vòng qua background.
      if (!(await isThisPinnedTab())) {
        // Chỉ tab pinned mới được toggle (tránh nhiều tab tranh nhau).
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
      // Phone xin load thêm message cũ. Chỉ tab pinned mới đáp.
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
      // Sau khi send xong, snapshot sẽ được đẩy theo polling phía dưới.
      return;
    }
  }

  // ---------- Status push ----------
  //
  // "Processing" = luồng cũ (payload-watcher) đang chuyển payload cho terminal.
  // Được mirror từ sticky toast 'runctx-progress' của extension. KHÁC với
  // busy DeepSeek (đang trả lời) — processing này KHÔNG chặn input mobile.
  //
  // Observer chỉ ĐỌC lifecycle toast (gọi hàm gốc rồi bắn WS), không sửa
  // behavior của toast gốc -> không side effect lên luồng watchctx.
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

  // Đọc state automation lần đầu từ chrome.storage.local (cùng key luồng cũ).
  async function loadAutomationState() {
    try {
      const cur = await chrome.storage.local.get(["enabled"]);
      automationActive = Boolean(cur.enabled);
    } catch {
      automationActive = false;
    }
  }

  // Watch storage: nếu user bật/tắt automation từ extension popup hoặc hotkey
  // -> đồng bộ lên mobile.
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

  // Đọc full history từ IDB + gửi cho mobile. Chỉ chạy khi có session id.
  //
  // Giới hạn: WS_MAX_SIZE = 1MB. Full history có thể > 1MB với session dài
  // -> phải cắt bớt (lấy N message gần nhất) để không vượt size -> tránh
  // server đóng WS code 4409 -> mobile reconnect loop.
  const FULL_HISTORY_MAX_MESSAGES = 200;
  const FULL_HISTORY_MAX_BYTES = 700 * 1024; // 700KB, chừa margin cho JSON wrapper
  let lastFullHistorySession = null;
  let lastSeenSessionId = null;

  // Phát hiện session đổi (New chat, đổi hội thoại) -> báo mobile xoá chat.
  // Chạy TRƯỚC pushFullHistory: session mới có thể chưa có record IDB.
  function detectSessionChange() {
    const sessionId = window.__RUNCTX__?.getCurrentSessionId?.() || null;
    if (sessionId === lastSeenSessionId) return;
    lastSeenSessionId = sessionId;
    // Reset cache full history -> session mới sẽ push lại (nếu có data).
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
      // Cùng session đã gửi rồi -> bỏ qua (tránh spam IDB mỗi 1.5s).
      if (sessionId === lastFullHistorySession) return;
      const reader = window.__RUNCTX__?.readFullHistoryFromIDB;
      if (typeof reader !== "function") return;
      const all = await reader(sessionId);
      // Session mới (New chat) chưa có record IDB -> vẫn đánh dấu đã xử lý
      // để không đọc lại mỗi poll tick. Nội dung sẽ tới qua chat_snapshot.
      if (!all || !all.length) {
        lastFullHistorySession = sessionId;
        return;
      }

      // Cắt: ưu tiên N message gần nhất, đồng thời giới hạn byte.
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

  // ---------- Periodic snapshot push (khi là tab pinned) ----------
  const SNAPSHOT_POLL_MS = 1500;
  let lastPushedHash = "";
  let lastPinned = null;

  async function pollTick() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const pinned = await getPinnedTabId();
    const isPinned = pinned != null && pinned === ownTabId;

    // Phát hiện thay đổi tab pinned.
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

    // Phát hiện session đổi (New chat) -> báo mobile clear chat.
    detectSessionChange();

    // Full history từ IDB — chỉ gửi khi session đổi (cache bên trong).
    pushFullHistory().catch(() => {});

    // Snapshot.
    try {
      const snapshot = requestLocalSnapshot();
      if (snapshot && snapshot.hash && snapshot.hash !== lastPushedHash) {
        // Re-check pinned NGAY trước send: cửa sổ race nhỏ giữa đầu tick và
        // lúc scrape xong — nếu tab vừa bị bỏ pin, không đẩy snapshot cũ lên
        // server (tránh broadcast nhầm từ tab không còn pinned).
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

  setInterval(() => {
    pollTick().catch(() => {});
  }, SNAPSHOT_POLL_MS);

  // ---------- Storage bootstrap ----------
  // Chỉ DUY NHẤT tab đang pinned mở WS /ext (server giữ 1 kết nối).
  // Khi mất pin hoặc đổi pinned sang tab khác -> tab này đóng WS.
  // Đăng ký instance này là owner.
  // Owner cũ được coi là "chết" nếu heartbeat stale > OWNER_STALE_MS (F5 /
  // tab cũ bị kill không kịp nhả). Nếu owner cũ còn sống (heartbeat mới),
  // instance này nhường.
  const OWNER_STALE_MS = 3000;
  const OWNER_HEARTBEAT_MS = 1500;
  let ownerHeartbeatTimer = null;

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
      // `valid` = instance này thoả điều kiện làm owner (DeepSeek pinned).
      // Chỉ claimOwnership() gọi writeOwner() sau khi đã kiểm tra canOwn,
      // nên valid luôn true ở đây; field này để instance khác phân biệt
      // owner "hợp lệ" với owner cũ do bản cũ / site khác ghi.
      await area.set({ [OWNER_KEY]: { id: instanceId, ts: Date.now(), valid: true } });
    } catch {
      /* noop */
    }
  }

  // CHỈ instance trên DeepSeek pinned tab mới được claim ownership.
  // Điều này chặn content-script của site AI khác (ChatGPT/Claude/...) chiếm
  // OWNER_KEY, vốn là blocker: nếu tab khác claim trước, DeepSeek pinned
  // không bao giờ mở được /ext.
  //
  // Cơ chế:
  // - Nếu instance này KHÔNG phải DeepSeek pinned tab -> không ghi OWNER_KEY.
  //   Nếu đang là owner (pinned vừa đổi khỏi tab này) -> nhả ownership.
  // - Nếu là DeepSeek pinned tab -> claim khi: chưa có owner, owner là chính
  //   mình, hoặc owner hiện tại không phải DeepSeek pinned (kiểm tra qua
  //   ownerIsPinnedDeepSeek — xem shouldConnect để biết điều kiện hợp lệ),
  //   hoặc owner stale.
  //
  // `canOwn` được truyền vào để tránh phụ thuộc vòng với shouldConnect.
  async function claimOwnership(canOwn) {
    if (!canOwn) {
      // Không đủ điều kiện sở hữu -> nếu đang giữ thì nhả VÀ xoá OWNER_KEY
      // nếu chính mình là owner hiện tại. Nếu chỉ set isOwner=false mà không
      // xoá storage, instance DeepSeek mới (khi pinned đổi sang nó) sẽ đọc
      // thấy owner cũ (valid=true, ts mới) và "standing by" vĩnh viễn ->
      // bridge chết cho tới khi owner cũ stale.
      if (isOwner) {
        log("no longer eligible to own bridge — releasing");
        isOwner = false;
        try {
          ws?.close();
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

    // Owner hiện tại là instance khác. Nếu owner đó KHÔNG còn hợp lệ
    // (không phải DeepSeek pinned — ví dụ tab ChatGPT chiếm nhầm), ta được
    // phép giành lại. Điều kiện hợp lệ được đánh dấu qua owner.valid cờ mà
    // các instance ghi kèm khi writeOwner.
    const ownerValidFlag = cur && cur.valid === true;

    if (!cur || sameInstance) {
      await writeOwner();
      isOwner = true;
    } else if (stale) {
      log("previous owner stale, taking over");
      await writeOwner();
      isOwner = true;
    } else if (ownerForeign && !ownerValidFlag) {
      // Owner cũ không hợp lệ (không phải DeepSeek pinned) -> chiếm lại.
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
          log("ext token chưa set — vào chrome.storage.local đặt key", TOKEN_STORAGE_KEY);
          scheduleReconnect();
          return;
        }
        ensureConnectionState().catch(() => {});
      });
    } catch (e) {
      log("storage load failed:", e);
      scheduleReconnect();
    }
  }

  // Theo dõi token đổi (user paste token mới) + pinned tab đổi.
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
          // Token mới -> thử kết nối lại (trước đây thiếu bước này).
          ensureConnectionState().catch(() => {});
        }
      }

      if (changes.pinnedTabId) {
        // Pinned tab đổi -> trạng thái eligibility của instance này có thể
        // vừa đổi (được ghim / bị bỏ ghim). Cập nhật ownership trước, rồi
        // mới quyết định mở/đóng WS.
        (async () => {
          const eligible = await isThisPinnedTab();
          await claimOwnership(eligible);
          await ensureConnectionState();
        })().catch(() => {});
      }
    });
  } catch {
    /* noop */
  }

  // Theo dõi owner đổi: nếu instance khác claim -> instance này nhường, đóng WS.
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
      // OWNER_KEY bị REMOVE (newValue == null): owner cũ vừa nhả.
      // Trường hợp điển hình: pinnedTabId đổi từ DeepSeek tab A sang tab B.
      // A chạy claimOwnership(false) -> remove OWNER_KEY; B có thể đã chạy
      // claimOwnership(true) TRƯỚC khi A remove, thấy owner A còn valid nên
      // standing by. Nếu không re-claim ở đây, B sẽ chết cho tới khi có
      // pinnedTabId change lần nữa.
      // -> Instance nào là DeepSeek pinned eligible thì giành lại ngay.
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
  // claimOwnership() chỉ chạy khi instance này là DeepSeek pinned tab — nhờ
  // vậy content-script của ChatGPT/Claude/Qwen/... không thể chiếm OWNER_KEY.
  (async () => {
    ownTabId = await getOwnTabId();
    hookStickyToast();
    await loadAutomationState();
    const eligible = await isThisPinnedTab();
    await claimOwnership(eligible);
    loadTokenAndConnect();
  })();
})();
