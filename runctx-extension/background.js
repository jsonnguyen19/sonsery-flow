// Import single source of truth cho speed factors.
// Background là service worker (dùng self, không có window).
importScripts("utils/speed-config.js");

// Role subsystem (multi-agent Dev/Reviewer) — Pro-only. The Community split
// removes this import line AND services/role-manager.js AND the
// RUNCTX_SWITCH_TAB message branch below.
importScripts("services/role-manager.js");

// Bridge proxy to bypass Private Network Access (PNA) restriction
// Bridge co the listen o port khac 8765 neu port goc bi chiem/block
// (Windows reserved port range do Hyper-V/WSL/Docker). Danh sach nay phai
// khop voi BRIDGE_PORT + BRIDGE_PORT_SCAN_RANGE trong runctx/constants.py.
const BRIDGE_PORT_BASE = 8765;
const BRIDGE_PORT_SCAN_RANGE = 20;
const BRIDGE_PORT_CANDIDATES = [
  BRIDGE_PORT_BASE,
  ...Array.from({ length: BRIDGE_PORT_SCAN_RANGE }, (_, i) => BRIDGE_PORT_BASE + i + 1),
];

// Port dang dung. Duoc cache sau lan resolve dau tien. Reset khi fetch fail
// de lan sau scan lai tu dau (bridge co the restart o port khac).
let _activeBridgePort = BRIDGE_PORT_BASE;

// Bridge co the ghi port thuc te ra file .state/watchctx.bridge-port,
// nhung extension (service worker) khong doc duoc file he thong. Thay vao do,
// ta probe tung port bang fetch HEAD/GET nhe de tim port song.
let _resolvingPort = null;

async function resolveBridgePort() {
  if (_resolvingPort) return _resolvingPort;

  _resolvingPort = (async () => {
    for (const port of BRIDGE_PORT_CANDIDATES) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 400);
        const resp = await fetch(`http://127.0.0.1:${port}/result`, {
          method: "GET",
          signal: ctrl.signal,
          cache: "no-store",
        });
        clearTimeout(t);
        // Bat ky response nao (ke ca 404) cung chung to co HTTP server.
        if (resp) {
          _activeBridgePort = port;
          return port;
        }
      } catch {
        // port nay khong co gi -> thu port ke tiep
      }
    }
    return _activeBridgePort;
  })();

  try {
    return await _resolvingPort;
  } finally {
    _resolvingPort = null;
  }
}

function bridgeUrl(endpoint) {
  return `http://127.0.0.1:${_activeBridgePort}${endpoint}`;
}

// ============================================================
// SIDE PANEL - Open panel on action icon click
// ============================================================
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("sidePanel.setPanelBehavior failed:", error));

// ============================================================
// SPEED MULTIPLIER (background / service worker side)
// ============================================================
// ⚠️ SPEED_FACTORS được định nghĩa DUY NHẤT ở utils/speed-config.js
// và được importScripts() ở đầu file này. Không hardcode lại.

async function getSpeedScaledMs(baseMs) {
  try {
    const cfg = self.__RUNCTX_SPEED__;
    const data = await chrome.storage.local.get(["speedMode", "envSettings"]);
    const mode = data.speedMode || data.envSettings?.speedMode || cfg.DEFAULT_SPEED_MODE;
    const factor = cfg.getSpeedFactorFromMode(mode);
    return Math.round(baseMs * factor);
  } catch {
    return baseMs;
  }
}

// Expose for other importScripts modules (services/role-manager.js calls this
// when injecting + auto-sending a message after a switch). Function
// declarations in importScripts files share the SW global scope, but ESLint
// analyses each file in isolation and would flag a cross-file reference as
// `no-undef`. Exposing it on `self` documents the contract and silences the
// lint rule. The Community split strips the caller (role-manager.js), so the
// assignment becomes a harmless global in the Community build.
self.getSpeedScaledMs = getSpeedScaledMs;

async function proxyBridgeRequest(endpoint, options = {}) {
  const doFetch = async () => {
    const url = bridgeUrl(endpoint);
    return fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });
  };

  try {
    return await doFetch();
  } catch (err) {
    // Fetch fail (network / connection refused) -> co the bridge da doi port.
    // Scan lai roi thu 1 lan nua.
    //
    // Luu y: resolveBridgePort() CAP NHAT _activeBridgePort ben trong, nen
    // phai so sanh voi port CU (truoc khi resolve) de biet co port moi hay khong.
    const prevPort = _activeBridgePort;
    const port = await resolveBridgePort();
    if (port === prevPort) {
      // Khong tim thay port nao khac -> throw loi goc.
      throw err;
    }
    return await doFetch();
  }
}

// Wrapper: goi proxyBridgeRequest + parse JSON + tra ve shape thong nhat
// { ok, status, data } hoac { ok: false, error }. Dung cho cac handler
// analytics (ANALYTICS/ORIGIN/EXPORT/RESET) de tranh lap code.
async function proxyBridgeJson(endpoint, options = {}) {
  try {
    const res = await proxyBridgeRequest(endpoint, options);
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ============================================================
// TAB CLOSE CLEANUP (pinned tab + processed-payload queue)
// ============================================================
// Role cleanup on tab close lives in services/role-manager.js. Here we only
// handle the Community-shared cleanup: the persisted processed-payload queue
// and the pinnedTabId marker.

chrome.tabs.onRemoved.addListener(async (tabId) => {
  // Cleanup persisted processed-payload queue cho tab vừa đóng.
  // Queue này do content script ghi (`processedPayloadKeys_<tabId>`).
  // Xóa ở đây để tránh leak storage + tránh va chạm nếu Chrome tái sử dụng
  // tabId cho tab mới (khi đó queue cũ sẽ khiến tab mới skip nhầm payload).
  try {
    await chrome.storage.local.remove(`processedPayloadKeys_${tabId}`);
  } catch {
    // storage fail — bỏ qua, không nghiêm trọng.
  }

  // Nếu tab vừa đóng là tab đang được extension ghim (pinnedTabId dùng cho
  // automation targeting) -> xoá để không còn target tới tab đã chết.
  const state = await chrome.storage.local.get(["pinnedTabId"]);
  if (state.pinnedTabId === tabId) {
    await chrome.storage.local.set({ pinnedTabId: null });
    console.log(`📍 Cleared pinnedTabId ${tabId} (tab closed)`);
  }

  // Role cleanup on tab close lives in services/role-manager.js (Pro-only).
  // The Community split strips both the module and this call site.
  self.__RUNCTX_ROLE__
    ?.handleTabRemoved?.(tabId)
    .catch((err) => console.error("handleTabRemoved failed:", err));
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "RUNCTX_GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_GET_RESULT") {
    proxyBridgeRequest(`/result?t=${Date.now()}`)
      .then(async (res) => {
        if (!res.ok) {
          sendResponse({ error: `HTTP ${res.status}` });
          return;
        }
        const data = await res.json();
        sendResponse({ data });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_GET_LOG") {
    const since = Number.isInteger(message.since) ? message.since : 0;
    const limit = Number.isInteger(message.limit) ? message.limit : 200;
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    proxyBridgeRequest(`/log?since=${since}&limit=${safeLimit}&t=${Date.now()}`)
      .then(async (res) => {
        if (!res.ok) {
          sendResponse({ ok: false, status: res.status });
          return;
        }
        const data = await res.json();
        sendResponse({ ok: true, data });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_CHAT_FETCH") {
    handleChatFetch()
      .then((result) => {
        sendResponse(result);
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_CONSUME_RESULT") {
    proxyBridgeRequest("/result/consume", { method: "POST" })
      .then((res) => {
        sendResponse({ ok: res.ok, status: res.status });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_SHUTDOWN") {
    proxyBridgeRequest("/shutdown", { method: "POST" })
      .then((res) => {
        sendResponse({ ok: res.ok, status: res.status });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_ANALYTICS") {
    proxyBridgeJson(`/analytics?t=${Date.now()}`).then(sendResponse);
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_ORIGIN") {
    proxyBridgeJson("/origin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: message.role || null }),
    }).then(sendResponse);
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_ANALYTICS_EXPORT") {
    proxyBridgeJson("/analytics/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: message.format === "csv" ? "csv" : "json" }),
    }).then(sendResponse);
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_ANALYTICS_RESET") {
    proxyBridgeJson("/analytics/reset", { method: "POST" }).then(sendResponse);
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_SUBRUNS") {
    proxyBridgeRequest(`/subruns?t=${Date.now()}`)
      .then(async (res) => {
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_SUBRUNS_KILL") {
    const body = message.all ? { all: true } : { sub_id: message.sub_id };
    proxyBridgeRequest("/subruns/kill", {
      method: "POST",
      body: JSON.stringify(body),
    })
      .then(async (res) => {
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_BRIDGE_RPC") {
    const tool = message.tool;
    const params = message.params || {};
    const reqId = Number.isInteger(message.id) ? message.id : Date.now();

    if (!tool || typeof tool !== "string") {
      sendResponse({ error: "RUNCTX_BRIDGE_RPC requires 'tool'" });
      return true;
    }

    proxyBridgeRequest("/rpc", {
      method: "POST",
      body: JSON.stringify({ id: reqId, tool, params }),
    })
      .then(async (res) => {
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message?.type === "RUNCTX_SWITCH_TAB") {
    // Delegated to the role subsystem (services/role-manager.js). The
    // Community split removes both the import line and role-manager.js, and
    // strips this branch.
    self.__RUNCTX_ROLE__
      .handleSwitchTab(message.target, message.message)
      .then((result) => {
        sendResponse(result);
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }
});

// ============================================================
// CHAT FETCH — SCRAPE DEEPSEEK CHAT DOM
// ============================================================
// Tim tab DeepSeek (uu tien pinnedTabId, fallback tab active cua window
// hien tai), roi yeu cau content script scrape DOM va tra ve HTML da
// duoc sanitize. Neu khong tim thay tab hoac tab khong phai DeepSeek
// -> tra loi {ok:false, error} de popup hien OFFLINE.

const DEEPSEEK_HOST_RE = /^https?:\/\/chat\.deepseek\.com\//i;

async function findDeepSeekTab() {
  // 1) Uu tien pinnedTabId neu la DeepSeek.
  try {
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    const pinnedId = state.pinnedTabId;
    if (Number.isInteger(pinnedId)) {
      try {
        const tab = await chrome.tabs.get(pinnedId);
        if (tab?.url && DEEPSEEK_HOST_RE.test(tab.url)) return tab;
      } catch {
        // Pinned tab da dong — bo qua, fallback ben duoi.
      }
    }
  } catch {
    // chrome.storage fail — khong nghiem trong, tiep tuc fallback.
  }

  // 2) Fallback: tab active cua window hien tai neu match host.
  try {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.url && DEEPSEEK_HOST_RE.test(active.url)) return active;
  } catch {
    // Query fail — bo qua.
  }

  // 3) Fallback cuoi: tab bat ky trong cung window co host DeepSeek.
  //    Dung khi user mo side panel nhung focus dang o tab khac.
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    for (const tab of tabs) {
      if (tab?.url && DEEPSEEK_HOST_RE.test(tab.url)) return tab;
    }
  } catch {
    // Query fail — bo qua.
  }

  return null;
}

async function handleChatFetch() {
  const tab = await findDeepSeekTab();
  if (!tab || !Number.isInteger(tab.id)) {
    return { ok: false, error: "No DeepSeek tab found" };
  }

  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id, { type: "RUNCTX_SCRAPE_CHAT" }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      if (!res?.ok) {
        resolve({ ok: false, error: res?.error || "scrape failed" });
        return;
      }
      resolve({ ok: true, data: res.data });
    });
  });
}

// ============================================================
// AUTOMATION TOGGLE — dùng chung cho hotkey + mobile-bridge
// ============================================================
//
// 1 nguồn duy nhất cho logic toggle: set storage.enabled + broadcast
// RUNCTX_SET_STATE tới mọi tab. Cả hotkey (chrome.commands) và mobile
// (message RUNCTX_TOGGLE_AUTOMATION) đều gọi hàm này -> không lệch logic.
async function setAutomation(nextEnabled) {
  await chrome.storage.local.set({ enabled: nextEnabled });
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, {
        type: "RUNCTX_SET_STATE",
        enabled: nextEnabled,
      });
    } catch {
      // Tab chưa có content script — bỏ qua.
    }
  }
  console.log(`Automation: ${nextEnabled ? "ON" : "OFF"}`);
  return nextEnabled;
}

async function toggleAutomation() {
  const state = await chrome.storage.local.get(["enabled"]);
  const next = !(state.enabled || false);
  return setAutomation(next);
}

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  console.log("Command received:", command);
  if (command === "toggle-automation") {
    await toggleAutomation();
  }
});

// Message handler cho mobile-bridge: toggle automation qua WS.
// Tách riêng khỏi onMessage chính (đăng ký ở listener khác) để tránh
// đụng logic cũ. Chỉ xử lý đúng type này.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "RUNCTX_TOGGLE_AUTOMATION") {
    toggleAutomation()
      .then((next) => sendResponse({ ok: true, enabled: next }))
      .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true; // async response
  }
  if (message?.type === "RUNCTX_SET_AUTOMATION") {
    const next = Boolean(message.enabled);
    setAutomation(next)
      .then((v) => sendResponse({ ok: true, enabled: v }))
      .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  return false;
});

// ============================================================
// TOKEN TRACKING - Auto track payload/result
// ============================================================

const TOKEN_STORAGE_KEY = "tokenTracking";

function estimateTokens(text) {
  if (!text) return 0;
  const charCount = typeof text === "string" ? text.length : JSON.stringify(text).length;
  return Math.max(1, Math.ceil(charCount / 4));
}

async function getTokenState() {
  const data = await chrome.storage.local.get([TOKEN_STORAGE_KEY]);
  if (!data[TOKEN_STORAGE_KEY]) {
    const defaultState = {
      total: 0,
      session: 0,
      input: 0,
      output: 0,
      operations: [],
      sessionStart: Date.now(),
    };
    await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: defaultState });
    return defaultState;
  }
  return data[TOKEN_STORAGE_KEY];
}

async function addTokenUsage({ input, output, label, type = "operation" }) {
  const state = await getTokenState();
  const total = (input || 0) + (output || 0);

  state.total += total;
  state.session += total;
  state.input += input || 0;
  state.output += output || 0;

  state.operations.push({
    timestamp: Date.now(),
    label: label || `${type} ${state.operations.length + 1}`,
    type,
    input: input || 0,
    output: output || 0,
    total,
  });

  // Keep last 100 operations
  if (state.operations.length > 100) {
    state.operations = state.operations.slice(-100);
  }

  await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: state });
  return state;
}

// Listen for payload/result messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "RUNCTX_TRACK_PAYLOAD") {
    const payloadText = message.payload || "";
    const tokens = estimateTokens(payloadText);
    addTokenUsage({
      input: tokens,
      output: 0,
      label: message.label || "Payload sent",
      type: "payload",
    })
      .then(() => {
        sendResponse({ ok: true, tokens });
      })
      .catch(() => {
        sendResponse({ ok: false });
      });
    return true;
  }

  if (message?.type === "RUNCTX_TRACK_RESULT") {
    const resultText = message.result || "";
    const tokens = estimateTokens(resultText);
    addTokenUsage({
      input: 0,
      output: tokens,
      label: message.label || "Result received",
      type: "result",
    })
      .then(() => {
        sendResponse({ ok: true, tokens });
      })
      .catch(() => {
        sendResponse({ ok: false });
      });
    return true;
  }
});
