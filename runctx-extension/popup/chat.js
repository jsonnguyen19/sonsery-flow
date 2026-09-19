// ============================================================
// CHAT TAB — MIRROR DEEPSEEK CHAT DOM
// ============================================================
// View-only mirror cua DeepSeek chat trong side panel.
// Polling LUON chay khi popup mo (giong terminal.js), khong dung khi roi tab.
// Khi tab chat khong active: ket qua duoc tich vao `pending` (memory),
// KHONG dung DOM -> tranh giat + tranh flood khi user quay lai tab.
//
// Pipeline:
//   popup/chat.js
//     -> chrome.runtime.sendMessage({type: "RUNCTX_CHAT_FETCH"})
//     -> background.js proxy -> chrome.tabs.sendMessage(tabId, {type: "RUNCTX_SCRAPE_CHAT"})
//     -> content.js scrape DOM DeepSeek -> sanitize -> tra ve {messages, hash}
//
// Render: HTML da duoc sanitize o content script (chi cho phep tag an toan).

(() => {
  const POLL_INTERVAL_MS = 1200; // khi tab chat active
  const POLL_INTERVAL_HIDDEN_MS = 2500; // khi tab khac active
  const NEAR_BOTTOM_PX = 60;
  const SINCE_HASH_KEY = "runctx_chat_last_hash";

  const chatState = {
    lastHash: "",
    hydrated: false,
    timer: null,
    running: false,
    autoScroll: true,
    tabActive: false,
    // Pending luu truc tiep mang messages moi nhat (khong phai delta)
    // vi chat la snapshot, khong phai stream line nhu log.
    pendingSnapshot: null, // {messages, hash}
    pendingDropped: false,
  };

  function $(id) {
    return document.getElementById(id);
  }

  async function loadSinceHash() {
    try {
      const data = await chrome.storage.local.get([SINCE_HASH_KEY]);
      const v = data?.[SINCE_HASH_KEY];
      return typeof v === "string" ? v : "";
    } catch (e) {
      console.warn("[chat] loadSinceHash failed:", e);
      return "";
    }
  }

  function saveSinceHash(v) {
    if (typeof v !== "string") return;
    chrome.storage.local.set({ [SINCE_HASH_KEY]: v }).catch((e) => {
      console.warn("[chat] saveSinceHash failed:", e);
    });
  }

  function setLive(kind, label) {
    const dot = $("chatLiveDot");
    const lbl = $("chatLiveLabel");
    if (dot) {
      dot.classList.remove("on", "off");
      dot.classList.add(kind === "on" ? "on" : "off");
    }
    if (lbl) lbl.textContent = label;
  }

  function isNearBottom(el) {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }

  // Hien thi cac message trong 1 lan render duy nhat (snapshot).
  // Khac terminal (append), chat render lai toan bo vi content thay doi
  // lien tuc (assistant dang go, suy nghi).
  function renderSnapshot(snapshot) {
    const out = $("chatOutput");
    const empty = $("chatEmpty");
    const viewport = $("chatViewport");
    if (!out) return;

    const wasNearBottom = viewport ? isNearBottom(viewport) : true;

    // Clear roi build lai (nhanh, chi ~vai chuc node).
    out.textContent = "";

    if (!snapshot || !snapshot.messages || !snapshot.messages.length) {
      if (empty) empty.style.display = "";
      return;
    }

    if (empty) empty.style.display = "none";

    const fragment = document.createDocumentFragment();
    for (const msg of snapshot.messages) {
      const wrap = document.createElement("div");
      wrap.className = `chat-msg ${msg.role === "user" ? "user" : "assistant"}`;

      const roleEl = document.createElement("div");
      roleEl.className = "chat-msg-role";
      roleEl.textContent = msg.role === "user" ? "You" : "AI Assistant";
      wrap.appendChild(roleEl);

      const bodyEl = document.createElement("div");
      bodyEl.className = "chat-msg-body";
      // msg.html da duoc sanitize o content.js (whitelist tags + attrs).
      // Khong dung innerHTML raw tu bat ky nguon khac.
      bodyEl.innerHTML = msg.html || "";
      wrap.appendChild(bodyEl);

      fragment.appendChild(wrap);
    }
    out.appendChild(fragment);

    if (viewport && wasNearBottom && chatState.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }

  function bridgeFetchChat() {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "RUNCTX_CHAT_FETCH" }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (res?.error) {
          reject(new Error(res.error));
        } else {
          resolve(res);
        }
      });
    });
  }

  async function pollChat() {
    if (!chatState.running) return;
    try {
      const res = await bridgeFetchChat();
      if (!chatState.running) return;
      if (!res?.ok || !res?.data) {
        setLive("off", "OFFLINE");
        return;
      }
      const snapshot = res.data;

      // Dedup theo hash: content khong doi -> bo qua.
      if (snapshot.hash && snapshot.hash === chatState.lastHash) {
        setLive("on", "LIVE");
        return;
      }

      if (chatState.tabActive) {
        renderSnapshot(snapshot);
      } else {
        chatState.pendingSnapshot = snapshot;
        chatState.pendingDropped = false;
      }

      if (snapshot.hash) {
        chatState.lastHash = snapshot.hash;
        saveSinceHash(snapshot.hash);
      }
      setLive("on", "LIVE");
    } catch {
      setLive("off", "OFFLINE");
    }
  }

  function flushPending() {
    if (!chatState.pendingSnapshot) return;
    const snapshot = chatState.pendingSnapshot;
    chatState.pendingSnapshot = null;
    chatState.pendingDropped = false;
    renderSnapshot(snapshot);
    const viewport = $("chatViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }

  async function startBackgroundPolling() {
    if (chatState.running) return;
    if (!chatState.hydrated) {
      chatState.lastHash = await loadSinceHash();
      chatState.hydrated = true;
    }
    if (chatState.running) return;
    chatState.running = true;
    setLive("off", "IDLE");
    await pollChat();
    if (!chatState.running) return;
    scheduleNext();
  }

  function scheduleNext() {
    if (chatState.timer) {
      clearTimeout(chatState.timer);
      chatState.timer = null;
    }
    if (!chatState.running) return;
    const interval = chatState.tabActive ? POLL_INTERVAL_MS : POLL_INTERVAL_HIDDEN_MS;
    chatState.timer = setTimeout(async () => {
      await pollChat();
      scheduleNext();
    }, interval);
  }

  // Duoc tabs.js goi khi doi tab. Khong dung polling — chi doi che do + flush.
  function setChatTabActive(active) {
    const wasActive = chatState.tabActive;
    chatState.tabActive = !!active;
    if (active && !wasActive) {
      chatState.autoScroll = true;
      flushPending();
      pollChat();
    }
    scheduleNext();
  }

  function forceRefresh() {
    // Reset hash de bypass dedup (user muon refresh bat buoc).
    chatState.lastHash = "";
    pollChat();
  }

  function scrollToBottom() {
    const viewport = $("chatViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    chatState.autoScroll = true;
  }

  function clearView() {
    const out = $("chatOutput");
    const empty = $("chatEmpty");
    if (out) out.textContent = "";
    if (empty) empty.style.display = "";
    // Khong reset lastHash — tranh fetch lai toan bo chat ngay lap tuc.
  }

  function bindControls() {
    const refresh = $("chatRefreshBtn");
    const bottom = $("chatBottomBtn");
    const clear = $("chatClearBtn");
    const viewport = $("chatViewport");

    if (refresh) refresh.addEventListener("click", forceRefresh);
    if (bottom) bottom.addEventListener("click", scrollToBottom);
    if (clear) clear.addEventListener("click", clearView);

    if (viewport) {
      viewport.addEventListener("scroll", () => {
        chatState.autoScroll = isNearBottom(viewport);
      });
    }
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.setChatTabActive = setChatTabActive;
  window.__RUNCTX_POPUP__.startChatPolling = startBackgroundPolling;

  // Unplugged when the chatTab feature flag is off: no DOM is present and
  // polling must not start. Flip window.__RUNCTX_FLAGS__.chatTab to re-enable.
  if (window.__RUNCTX_FLAGS__?.chatTab !== true) return;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls);
  } else {
    bindControls();
  }

  function initPolling() {
    startBackgroundPolling();
    const activeBtn = document.querySelector(".tab-btn.active");
    if (activeBtn && activeBtn.dataset.tab === "chat") {
      setChatTabActive(true);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPolling);
  } else {
    initPolling();
  }
})();
