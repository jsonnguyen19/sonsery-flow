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
// Dedup theo id của payload (fallback hash content nếu không có id).
// Lý do tồn tại: trước đây chỉ nhớ 1 hash cuối -> khi user đổi chat
// (SPA route change) hoặc switch qua lại giữa các tab, payload CŨ trong DOM
// sẽ không còn trùng hash cuối nữa và bị xử lý lại (switch loop).
//
// Queue lưu 100 key gần nhất, độc lập với thứ tự xem / tab khác.
//
// PERSIST: queue được đồng bộ xuống `chrome.storage.local` theo key
// `processedPayloadKeys_<tabId>` để sống qua:
//   - F5 / reload tab
//   - Đóng browser rồi mở lại
//   - Extension reload (content script re-inject)
// `background.js` xóa key này khi tab đóng (chrome.tabs.onRemoved) để tránh
// leak storage + tránh va chạm nếu Chrome tái sử dụng tabId.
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

// Dedup key cho payload: ưu tiên id (unique, timestamp ms).
// Fallback: hash nội dung payload nếu id thiếu / không hợp lệ.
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
    // Refresh vị trí: xóa rồi add lại để nó thành "mới nhất" trong Set
    // (Set giữ insertion order -> đảm bảo eviction FIFO đúng nghĩa "ít dùng gần đây").
    processedPayloadKeys.delete(key);
  }
  processedPayloadKeys.add(key);
  while (processedPayloadKeys.size > PROCESSED_QUEUE_MAX) {
    const oldest = processedPayloadKeys.values().next().value;
    processedPayloadKeys.delete(oldest);
  }
  persistProcessedQueue();
}

// Persist queue xuống storage.local. Fire-and-forget: KHÔNG await trong đường
// tick để tránh nghẽn interval. Lỗi (context invalidated, quota, ...) chỉ log
// — lần mark sau sẽ ghi đè trạng thái mới nhất.
function persistProcessedQueue() {
  if (ownTabId === null || !processedPayloadKeysLoaded) return;
  const key = PROCESSED_QUEUE_KEY_PREFIX + String(ownTabId);
  try {
    chrome.storage.local.set({ [key]: Array.from(processedPayloadKeys) }).catch(() => {
      // context invalidated / quota — bỏ qua, RAM vẫn giữ state đúng.
    });
  } catch {
    // chrome.storage undefined (context gone)
  }
}

// Load queue từ storage vào RAM. Gọi 1 lần khi content script init (sau khi
// có ownTabId). Nếu chưa có ownTabId (background chưa trả lời), retry ngắn.
async function loadProcessedQueue() {
  if (processedPayloadKeysLoaded) return;
  if (ownTabId === null) return;
  const key = PROCESSED_QUEUE_KEY_PREFIX + String(ownTabId);
  try {
    const state = await chrome.storage.local.get([key]);
    const arr = state?.[key];
    if (Array.isArray(arr)) {
      // Chỉ nhận string; bỏ entry rác nếu có.
      processedPayloadKeys = new Set(arr.filter((x) => typeof x === "string"));
    }
  } catch {
    // storage fail — coi như queue rỗng (an toàn hơn là crash).
  }
  processedPayloadKeysLoaded = true;
}

// Guard for the manual switch-retry (RUNCTX_REFRESH_SWITCH):
// lấy payload switch cuối cùng trong chat rồi gửi sang tab bên kia.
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

  if (message?.type === "RUNCTX_SCRAPE_CHAT") {
    try {
      const data = scrapeDeepSeekChat();
      sendResponse({ ok: true, data });
    } catch (e) {
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
    return true;
  }

  if (message?.type === "RUNCTX_REFRESH_SWITCH") {
    if (pendingSwitchTick) {
      sendResponse({ ok: true, skipped: true });
      return true;
    }
    pendingSwitchTick = true;
    (async () => {
      try {
        // Retry = lấy payload switch CUỐI CÙNG trong chat rồi gửi sang bên kia.
        const payload = window.__RUNCTX__.PayloadDetector.getLastPayloadBlock();
        if (!payload) {
          sendResponse({ ok: false, error: "No payload found" });
          return;
        }

        let isSwitch = false;
        try {
          const parsed = JSON.parse(payload);
          isSwitch = parsed.type === "switch" || parsed.tool === "switch";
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

// Expose cho mobile-bridge.js (content script cùng context) tái sử dụng.
// Không phá logic cũ — chỉ bổ sung tham chiếu trên namespace __RUNCTX__.
//
// LƯU Ý BẢO MẬT: content script chạy ở ISOLATED world (manifest không khai
// báo world:'MAIN'), nên `window.__RUNCTX__` KHÔNG nhìn thấy từ page script.
// Nếu sau này đổi bất kỳ script nào sang MAIN world, PHẢI review lại việc
// expose scrapeDeepSeekChat ở đây (có thể leak nội dung chat ra page).
window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// DEEPSEEK CHAT SCRAPER (cho tab Chat trong side panel)
// ============================================================
// Lay snapshot DOM chat cua DeepSeek -> sanitize -> tra ve popup.
// Selector dua tren DOM DeepSeek 2026 (da verify qua user cung cap):
//   - Message wrapper: .ds-message
//   - Assistant body:  .ds-markdown.ds-assistant-message-main-content
//   - Action bar:      .ds-flex._0a3d93b (nut copy/regenerate/...)
//   - User text:       .ds-message khong chua assistant body
//
// Sanitize: whitelist tag + attr. Loai bo script/style/iframe/svg/button.
// Tra ve {messages:[{role, html}], hash}.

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
  // Tat ca cac tag khac: khong cho attr (tru class — se strip luon).
};

function sanitizeChatHtml(node) {
  // Clone de khong pha DOM goc.
  const clone = node.cloneNode(true);

  // 1) Remove cac node khong mong muon (selector-level).
  clone
    .querySelectorAll(
      ".ds-flex._0a3d93b, svg, script, style, iframe, noscript, button, [role='button'], [role='toolbar']"
    )
    .forEach((el) => el.remove());

  // 2) Walk tree: chi giu whitelist tag + attr, con lai unwrap.
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, null);
  const toUnwrap = [];
  while (walker.nextNode()) {
    const el = walker.currentNode;
    const tag = el.tagName;
    if (!CHAT_SANITIZE_ALLOWED_TAGS.has(tag)) {
      toUnwrap.push(el);
      continue;
    }
    // Strip attr ngoai whitelist.
    const allowed = CHAT_SANITIZE_ALLOWED_ATTRS[tag] || [];
    for (const attr of Array.from(el.attributes)) {
      if (!allowed.includes(attr.name)) {
        el.removeAttribute(attr.name);
      }
    }
    // Guard href/src: chan javascript: va data: ngoai image.
    if (tag === "A" && el.hasAttribute("href")) {
      const href = el.getAttribute("href") || "";
      if (/^\s*javascript:/i.test(href)) el.removeAttribute("href");
      // Mo link ngoai tab moi an toan hon.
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
  // Unwrap nguoc tu sau ve truoc (con truoc cha) de giu thu tu.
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
    // Assistant body co class ds-assistant-message-main-content.
    const assistantBody = wrap.querySelector(".ds-assistant-message-main-content");
    const role = assistantBody ? "assistant" : "user";

    // Body de scrape:
    //  - assistant: .ds-markdown ben trong main-content (bo action bar).
    //  - user: tim .ds-markdown khac, hoac fallback text trong wrapper.
    let bodyEl = null;
    if (role === "assistant") {
      bodyEl =
        wrap.querySelector(".ds-assistant-message-main-content .ds-markdown") ||
        wrap.querySelector(".ds-assistant-message-main-content");
    } else {
      // User message: thu .ds-markdown (mot so version co), neu khong co
      // thi lay toan bo text cua wrapper tru khi cac node action.
      bodyEl = wrap.querySelector(".ds-markdown");
    }

    let html = "";
    if (bodyEl) {
      html = sanitizeChatHtml(bodyEl);
    } else {
      // Fallback: escape plain text cua wrapper.
      const text = (wrap.textContent || "").trim();
      if (!text) continue;
      html = `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
    }

    if (!html.trim()) continue;
    messages.push({ role, html });
  }

  // Hash don gian tu noi dung messages de dedup o popup.
  // Khong dung crypto: chi can detect thay doi.
  let hashInput = "";
  for (const m of messages) hashInput += m.role + "\u0001" + m.html + "\u0002";
  let h = 0;
  for (let i = 0; i < hashInput.length; i++) {
    h = (h * 31 + hashInput.charCodeAt(i)) | 0;
  }
  const hash = String(h) + ":" + messages.length;

  return { messages, hash };
}

// Gắn scraper lên namespace để mobile-bridge.js gọi trực tiếp (cùng tab).
window.__RUNCTX__.scrapeDeepSeekChat = scrapeDeepSeekChat;

// ============================================================
// LOAD HISTORY — cuộn ngầm để lấy message cũ hơn (cho mobile)
// ============================================================
//
// DeepSeek dùng virtual list (.ds-virtual-list) — chỉ render ~5-8 message
// quanh viewport. Muốn lấy cũ hơn phải scroll container lên đầu, chờ render,
// rồi scrape. Sau đó trả scroll về vị trí cũ để user laptop không thấy nhảy.
//
// Trả về {messages, hasMore, scrolledToTop} hoặc null nếu fail.
// Chỉ ĐỌC + scroll container — không sửa DOM message.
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
  // Fallback: chính .ds-virtual-list.
  return document.querySelector(".ds-virtual-list");
}

async function scrollAndScrapeOlder(batchSize = 10, oldestKey = null) {
  const container = findScrollContainer();
  if (!container) return null;

  // Lưu vị trí hiện tại để trả về sau (không cho user thấy nhảy).
  const beforeScrollTop = container.scrollTop;

  // Nếu đã ở sát đỉnh rồi -> hết message cũ.
  if (beforeScrollTop <= 2) {
    return { messages: [], hasMore: false, scrolledToTop: true };
  }

  // Scroll LÊN 1 đoạn nhỏ (~1 viewport) để DeepSeek render message liền trước.
  // KHÔNG nhảy về 0 (đó là message đầu tiên cả chat).
  const step = Math.max(200, Math.floor(container.clientHeight * 0.8));
  const targetTop = Math.max(0, beforeScrollTop - step);
  container.scrollTop = targetTop;

  // Chờ render (virtual list cần vài trăm ms).
  await new Promise((r) => setTimeout(r, 700));

  // Scrape sau khi scroll -> có thêm message cũ hơn.
  const scraped = scrapeDeepSeekChat();
  const messages = scraped?.messages || [];

  // Cắt batch: nếu có oldestKey (do phone gửi) -> lấy mọi message cũ hơn
  // message đó (tức mọi message TRƯỚC vị trí oldestKey trong mảng).
  // Nếu không -> fallback lấy batchSize message đầu.
  let batch;
  if (oldestKey) {
    const idx = messages.findIndex((m) => msgKey(m) === oldestKey);
    if (idx > 0) {
      // Message cũ hơn = mọi thứ trước idx. Lấy tối đa batchSize gần nhất.
      batch = messages.slice(Math.max(0, idx - batchSize), idx);
    } else {
      // Không tìm thấy oldestKey (DeepSeek đã đổi DOM) -> lấy batch đầu.
      batch = messages.slice(0, batchSize);
    }
  } else {
    batch = messages.slice(0, batchSize);
  }

  // Nếu batch rỗng (không có gì cũ hơn) -> coi như hết.
  if (!batch.length) {
    container.scrollTop = beforeScrollTop;
    return { messages: [], hasMore: false, scrolledToTop: true };
  }

  // Trả scroll về vị trí cũ (giữ nguyên cho user).
  container.scrollTop = beforeScrollTop;

  // Còn tin cũ nếu chưa chạm đỉnh container.
  const nowAtTop = targetTop <= 2;
  return {
    messages: batch,
    hasMore: !nowAtTop,
    scrolledToTop: nowAtTop,
  };
}

// Key cho 1 message — PHẢI khớp công thức với mobile app.js (djb2 + role + length)
// để oldestKey dedup chính xác giữa 2 bên.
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
// DeepSeek lưu toàn bộ lịch sử chat trong IndexedDB:
//   DB:    deepseek-chat
//   Store: history-message
//   Key:   <session-id> (UUID, khớp với URL /a/chat/s/<uuid>)
//   Value: { data: { chat_session, chat_messages: [...] } }
//
// Mỗi message: { message_id, parent_id, role: USER|ASSISTANT, fragments: [...] }
// Content nằm ở fragments[].content với type REQUEST (user) / RESPONSE (assistant).
//
// Trả về mảng [{ role: 'user'|'assistant', html }] theo thứ tự message_id tăng dần,
// hoặc null nếu fail.
function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Render markdown đơn giản: escape + giữ xuống dòng + code fence.
// Không full markdown (tránh phụ thuộc lib), nhưng đủ cho chat.
function renderMarkdownSimple(md) {
  if (!md) return "";
  const escaped = escapeHtml(md);
  // Code fence ```...```
  const parts = escaped.split(/```/);
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      // Trong code block
      out += `<pre><code>${parts[i].trim()}</code></pre>`;
    } else {
      // Ngoài code: xuống dòng -> <br>, đoạn -> <p>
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
        // Sort theo message_id tăng dần (thứ tự thời gian).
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

// Lấy session id từ URL hiện tại.
function getCurrentSessionId() {
  const m = location.pathname.match(/\/s\/([a-f0-9-]+)/i);
  return m ? m[1] : null;
}
window.__RUNCTX__.getCurrentSessionId = getCurrentSessionId;

let payloadTickRunning = false;
let resultTickRunning = false;

// Cache own tabId once via background
let ownTabId = null;
try {
  chrome.runtime.sendMessage({ type: "RUNCTX_GET_TAB_ID" }, async (res) => {
    // When the extension has just been reloaded this callback can fire with
    // chrome.runtime.lastError set and res === undefined. Swallow it silently:
    // the orphaned script will be torn down by handleContextInvalidated().
    void chrome.runtime.lastError;
    ownTabId = res?.tabId ?? null;
    // Sau khi có tabId -> load queue đã persist (nếu có) từ storage.
    // Queue phải sẵn sàng TRƯỚC tick đầu tiên để tránh re-fire payload cũ.
    if (ownTabId !== null) {
      await loadProcessedQueue();
    }
  });
} catch {
  // chrome.runtime already gone — nothing to do here.
}

// Constants (base values, scaled at runtime by Speed factor)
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
    // Chờ queue load xong trước tick đầu tiên. Nếu ownTabId chưa có (background
    // chậm trả lời), tick này bị skip — tick sau sẽ chạy khi queue sẵn sàng.
    // Tránh race: tick chạy trước khi hydrate -> tưởng payload mới -> re-fire.
    if (!processedPayloadKeysLoaded) {
      if (ownTabId !== null) {
        await loadProcessedQueue();
      }
      if (!processedPayloadKeysLoaded) return;
    }
    payloadTickRunning = true;
    try {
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
    if (parsed.type !== "switch" && parsed.tool !== "switch") return false;

    const target = parsed.target;
    const message = parsed.message || "";

    const showToastsState = await chrome.storage.local.get(["showToasts"]);
    const showToasts = showToastsState.showToasts !== false;

    // Delay nhẹ trước khi switch tab để toast "📦 Payload detected" (do
    // payload-watcher phát ngay trước đó) kịp render ở tab hiện tại.
    // Không có delay này, chrome.tabs.update(active) đổi tab quá nhanh
    // khiến user không kịp thấy toast detect payload.
    await new Promise((r) => setTimeout(r, 500));

    const result = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "RUNCTX_SWITCH_TAB",
          target: target,
          message: message,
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
        window.__RUNCTX__.showToast(`✅ Switched to ${target}`, "success");
      }
      // Đánh dấu key đã xử lý (theo id, fallback hash content) để lần tick sau
      // không bắt lại payload này — kể cả khi user đổi chat / switch qua lại.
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
        window.__RUNCTX__.showToast(`❌ Switch failed: ${result?.error || "unknown"}`, "error");
      }
      window.__RUNCTX__.Logger?.error("Switch failed", { error: result?.error });
      return false;
    }
  } catch (e) {
    window.__RUNCTX__.Logger?.error("Switch payload parse error", e);
    return false;
  }
}

// Start intervals immediately on load to preserve the legacy timing exactly
// (first tick scheduled at T0). The speed factor may still be loading here,
// but normal is 1.0 by default so its timing is identical to legacy.
startIntervals();

// Restart intervals when the speed setting changes so slow/fast take effect
// without a page reload. Normal users never change this, so their intervals
// are created once exactly like legacy.
if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.speedMode) {
      startIntervals();
    }
  });
}

// ============================================================
// @MENTION — init + SPA lifecycle
// ============================================================
// Bind mention khi DOM ready KHONG du cho SPA (ChatGPT/DeepSeek... composer
// bi REPLACE khi doi chat). MutationObserver watch body, debounce 200ms,
// composer moi -> destroy + re-init.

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
    // Composer chua doi -> khong lam gi.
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

  // Cho mention/core.js doc user custom skill tu chrome.storage.local.
  // Content script co permission "storage" -> goi truc tiep duoc.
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
