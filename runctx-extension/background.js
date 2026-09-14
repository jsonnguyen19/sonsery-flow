// Bridge proxy to bypass Private Network Access (PNA) restriction
const BRIDGE_URL = "http://127.0.0.1:8765";

// ============================================================
// SIDE PANEL - Open panel on action icon click
// ============================================================
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("sidePanel.setPanelBehavior failed:", error));

// ============================================================
// SPEED MULTIPLIER (background / service worker side)
// ============================================================
const BG_SPEED_FACTORS = { slow: 1.5, normal: 1.0, fast: 0.5 };

async function getSpeedScaledMs(baseMs) {
  try {
    const data = await chrome.storage.local.get(["speedMode", "envSettings"]);
    const mode = data.speedMode || data.envSettings?.speedMode || "normal";
    const factor = BG_SPEED_FACTORS[mode] || 1.0;
    return Math.round(baseMs * factor);
  } catch {
    return baseMs;
  }
}

async function proxyBridgeRequest(endpoint, options = {}) {
  const url = `${BRIDGE_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return response;
}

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

  if (message?.type === "RUNCTX_SWITCH_TAB") {
    handleSwitchTab(message.target, message.message)
      .then((result) => {
        sendResponse(result);
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }
});

async function handleSwitchTab(target, message) {
  // Get all tabs
  const tabs = await chrome.tabs.query({});

  // Get tab URLs from storage
  const state = await chrome.storage.local.get(["tabUrls"]);
  const urls = state.tabUrls || {};

  // Get URL pattern for target role
  const targetUrlPattern = urls[target];
  if (!targetUrlPattern) {
    return {
      ok: false,
      error: `No URL pattern found for role: ${target}. Please set up the tab role first.`,
    };
  }

  // Find tab with matching URL pattern
  let targetTab = null;
  for (const tab of tabs) {
    if (tab.url && tab.url.includes(targetUrlPattern)) {
      targetTab = tab;
      break;
    }
  }

  if (!targetTab) {
    return {
      ok: false,
      error: `No tab found matching URL: ${targetUrlPattern}. Please open the ${target} tab.`,
    };
  }

  const targetTabId = targetTab.id;

  // Switch to the tab
  await chrome.tabs.update(targetTabId, { active: true });

  // Save pinned tab id (extension's own pin, not Chrome's native pin)
  // Note: We don't use chrome.tabs.update({ pinned: true/false }) because:
  // - Chrome's native pin shrinks the tab, user doesn't want that
  // - Extension's pin is just a marker in storage for automation targeting
  await chrome.storage.local.set({ pinnedTabId: targetTabId });

  // Update tabRoles with new tabId for consistency
  const roleState = await chrome.storage.local.get(["tabRoles"]);
  const roles = roleState.tabRoles || {};
  // Remove old entries for this role
  for (const [tabId, role] of Object.entries(roles)) {
    if (role === target) {
      delete roles[tabId];
    }
  }
  roles[targetTabId] = target;
  await chrome.storage.local.set({ tabRoles: roles });

  console.log(`✅ Switched to ${target} tab:`, targetTabId);

  // If there's a message, inject it into the chat
  if (message) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: (msg) => {
          // Try to inject message into chat input
          const selectors = [
            'div[contenteditable="true"]',
            "textarea",
            '[contenteditable="true"]',
            "#prompt-textarea",
            '[data-testid="prompt-textarea"]',
          ];

          let target = null;
          for (const selector of selectors) {
            target = document.querySelector(selector);
            if (target) break;
          }

          if (!target) {
            console.warn("No chat input found for message injection");
            return false;
          }

          target.focus();

          if (target.tagName === "TEXTAREA") {
            target.value = msg;
            target.dispatchEvent(new Event("input", { bubbles: true }));
          } else {
            target.textContent = msg;
            target.dispatchEvent(
              new InputEvent("input", {
                bubbles: true,
                inputType: "insertText",
                data: msg,
              })
            );
          }

          return true;
        },
        args: [message],
      });

      // Auto-send after message injection
      // Scale the delay with the speed setting (normal = 500ms).
      const switchSendDelayMs = await getSpeedScaledMs(500);
      setTimeout(async () => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            func: async () => {
              const sent = await window.RunctxBridge?.AdapterRegistry?.clickSendButtonWhenReady?.();
              console.log("Auto-send after switch:", sent);
              return sent;
            },
          });
        } catch (e) {
          console.warn("Auto-send after switch failed:", e);
        }
      }, switchSendDelayMs);
    } catch (e) {
      console.warn("Message injection failed:", e);
    }
  }

  return { ok: true, tabId: targetTabId };
}

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  console.log("Command received:", command);

  if (command === "toggle-automation") {
    // Get current state
    const state = await chrome.storage.local.get(["enabled"]);
    const current = state.enabled || false;
    const newState = !current;

    // Save state
    await chrome.storage.local.set({ enabled: newState });

    // Notify all tabs about state change
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      try {
        await chrome.tabs.sendMessage(tab.id, {
          type: "RUNCTX_SET_STATE",
          enabled: newState,
        });
      } catch {
        // Tab might not have content script loaded
      }
    }

    console.log(`Toggle automation: ${newState ? "ON" : "OFF"}`);
  }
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
