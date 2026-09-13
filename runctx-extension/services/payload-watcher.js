window.RunctxBridge = window.RunctxBridge || {};

const PAYLOAD_STABLE_MS = 300;
const PAYLOAD_STABLE_MIN_MS = 200;

let pendingPayload = "";
let pendingPayloadHash = "";
let pendingPayloadFirstSeenAt = 0;

// Toast debounce trackers
window._lastPayloadToast = 0;

const RUNCTX_TOOLS = ["shell", "read", "replace", "write"];
const RUNCTX_SPECIAL_TYPES = ["switch"];

function hasRunctxToolDeclaration(payload) {
  // Check for tool-based payload (including switch)
  const allTools = [...RUNCTX_TOOLS, "switch"];
  const hasTool = allTools.some((tool) => {
    const jsonToolWithSpace = `"tool": "${tool}"`;
    const jsonToolNoSpace = `"tool":"${tool}"`;
    const singleQuoteToolWithSpace = `'tool': '${tool}'`;
    const singleQuoteToolNoSpace = `'tool':'${tool}'`;
    const yamlTool = new RegExp(`^tool:\\s*${tool}\\s*$`, "m");

    return (
      payload.includes(jsonToolWithSpace) ||
      payload.includes(jsonToolNoSpace) ||
      payload.includes(singleQuoteToolWithSpace) ||
      payload.includes(singleQuoteToolNoSpace) ||
      yamlTool.test(payload)
    );
  });

  // Check for special types
  const hasSpecial = RUNCTX_SPECIAL_TYPES.some((type) => {
    const jsonTypeWithSpace = `"type": "${type}"`;
    const jsonTypeNoSpace = `"type":"${type}"`;
    const singleQuoteTypeWithSpace = `'type': '${type}'`;
    const singleQuoteTypeNoSpace = `'type':'${type}'`;
    const yamlType = new RegExp(`^type:\\s*${type}\\s*$`, "m");

    return (
      payload.includes(jsonTypeWithSpace) ||
      payload.includes(jsonTypeNoSpace) ||
      payload.includes(singleQuoteTypeWithSpace) ||
      payload.includes(singleQuoteTypeNoSpace) ||
      yamlType.test(payload)
    );
  });

  return hasTool || hasSpecial;
}

function looksLikeRunctxPayload(text) {
  const payload = window.RunctxBridge.HashUtils.cleanCodeBlock(text);
  if (!payload) return false;
  if (!(
    payload.includes('"tool"') ||
    payload.includes("'tool'") ||
    /^tool:\\s*/m.test(payload) ||
    payload.includes('"type"') ||
    payload.includes("'type'") ||
    /^type:\\s*/m.test(payload)
  ))
    return false;
  return hasRunctxToolDeclaration(payload);
}

function isAssistantOwnedBlock(node) {
  const message = node.closest("[data-message-author-role]");
  if (message) return message.getAttribute("data-message-author-role") === "assistant";

  const claudeMessage = node.closest(".font-claude-response");
  if (claudeMessage) return true;

  return true;
}

function getLatestAssistantMessage() {
  const selectors = ['[data-message-author-role="assistant"]', ".font-claude-response"];

  const messages = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
  return messages.at(-1) || null;
}

function getCodeBlocks() {
  const latestAssistantMessage = getLatestAssistantMessage();
  const root = latestAssistantMessage || document;

  return Array.from(root.querySelectorAll("pre code, pre"))
    .filter((node) => isAssistantOwnedBlock(node))
    .map((node) =>
      window.RunctxBridge.HashUtils.cleanCodeBlock(node.innerText || node.textContent || "")
    )
    .filter(Boolean);
}

function getPayloadId(payload) {
  try {
    const parsed = JSON.parse(payload);
    if (parsed.id) {
      return String(parsed.id);
    }
  } catch {}
  return null;
}

function getLastPayloadBlock() {
  const blocks = getCodeBlocks();
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
  }
  return null;
}

function isValidJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function trackStablePayload(payload) {
  const hash = window.RunctxBridge.HashUtils.hashText(payload);
  const now = Date.now();

  if (hash !== pendingPayloadHash) {
    pendingPayload = payload;
    pendingPayloadHash = hash;
    pendingPayloadFirstSeenAt = now;
    window.RunctxBridge.Logger?.debug("Payload candidate changed. Waiting for stable copy...", {
      hash,
      length: payload.length,
    });
    return null;
  }

  const elapsed = now - pendingPayloadFirstSeenAt;

  // EARLY DETECTION: if JSON is valid and stable for min time, copy immediately
  if (isValidJson(pendingPayload) && elapsed >= PAYLOAD_STABLE_MIN_MS) {
    window.RunctxBridge.Logger?.debug("Payload stable (early detection)", {
      elapsedMs: elapsed,
      hash,
      length: pendingPayload.length,
    });
    return {
      payload: pendingPayload,
      hash: pendingPayloadHash,
    };
  }

  // Fallback: wait for max time
  if (elapsed >= PAYLOAD_STABLE_MS) {
    if (isValidJson(pendingPayload)) {
      window.RunctxBridge.Logger?.debug("Payload stable (max timeout)", {
        elapsedMs: elapsed,
        hash,
        length: pendingPayload.length,
      });
      return {
        payload: pendingPayload,
        hash: pendingPayloadHash,
      };
    }
    window.RunctxBridge.Logger?.debug("Invalid JSON after max timeout, resetting");
    resetPendingPayload();
    return null;
  }

  return null;
}

function resetPendingPayload() {
  pendingPayload = "";
  pendingPayloadHash = "";
  pendingPayloadFirstSeenAt = 0;
}

window.RunctxBridge.PayloadWatcher = {
  async copyPayloadIfNeeded({ getState, setState, onSwitch }) {
    const state = getState();
    if (!state.enabled) return;

    const payload = getLastPayloadBlock();
    if (!payload) {
      resetPendingPayload();
      return;
    }

    // Ưu tiên hash theo id nếu có
    let payloadHash;
    const payloadId = getPayloadId(payload);
    if (payloadId) {
      payloadHash = window.RunctxBridge.HashUtils.hashText(payloadId);
    } else {
      payloadHash = window.RunctxBridge.HashUtils.hashText(payload);
    }

    if (payloadHash === state.lastCodeHash) {
      return;
    }

    const stablePayload = trackStablePayload(payload);
    if (!stablePayload) {
      return;
    }

    // Kiểm tra lại với stable payload
    let stableHash;
    const stableId = getPayloadId(stablePayload.payload);
    if (stableId) {
      stableHash = window.RunctxBridge.HashUtils.hashText(stableId);
    } else {
      stableHash = window.RunctxBridge.HashUtils.hashText(stablePayload.payload);
    }

    if (stableHash === state.lastCodeHash) {
      return;
    }

    // Check for switch payload
    try {
      const parsed = JSON.parse(stablePayload.payload);
      if (parsed.type === "switch" || parsed.tool === "switch") {
        if (onSwitch) {
          const handled = await onSwitch(stablePayload.payload);
          if (handled) {
            resetPendingPayload();
            return;
          }
        }
      }
    } catch {
      // Not JSON or invalid, proceed with normal copy
    }

    const copied = await window.RunctxBridge.ClipboardTransport.write(stablePayload.payload);
    if (!copied) {
      const showToastsState = await chrome.storage.local.get(["showToasts"]);
      const showToasts = showToastsState.showToasts !== false;
      if (showToasts) {
        window.RunctxBridge.showToast("Clipboard write failed", "error");
      }
      window.RunctxBridge.Logger?.error("Payload clipboard write failed", {
        hash: stablePayload.hash,
        length: stablePayload.payload.length,
      });
      return;
    }

    const payloadCount = state.payloadCount + 1;
    const hasId = !!getPayloadId(stablePayload.payload);

    const shortHash = String(stableHash).slice(0, 8);

    // Only show toast if automation is enabled and not recently shown
    const showToastsState2 = await chrome.storage.local.get(["showToasts", "enabled"]);
    const showToasts2 = showToastsState2.showToasts !== false;
    const isAutomation = showToastsState2.enabled === true;

    if (showToasts2) {
      // For automation: only show concise "📤 Payload sent" once
      if (isAutomation) {
        const now = Date.now();
        if (!window._lastPayloadToast || now - window._lastPayloadToast > 3000) {
          window.RunctxBridge.showToast("📤 Payload sent", "info");
          window._lastPayloadToast = now;
        }
      } else {
        // For manual: show detailed toast with id
        window.RunctxBridge.showToast(
          hasId ? `📋 Payload copied (id: ${shortHash})` : "📋 Payload copied",
          "success"
        );
      }
    }
    window.RunctxBridge.Logger?.info("Payload copied after stable wait", {
      hash: stableHash,
      hasId,
      length: stablePayload.payload.length,
      stableMs: PAYLOAD_STABLE_MS,
      automation: isAutomation,
    });

    // Track token usage
    try {
      chrome.runtime.sendMessage(
        {
          type: "RUNCTX_TRACK_PAYLOAD",
          payload: stablePayload.payload,
          label: hasId ? `Payload (${shortHash})` : "Payload",
        },
        () => {
          if (chrome.runtime.lastError) {
            console.warn("Track payload error:", chrome.runtime.lastError);
          }
        }
      );
    } catch (e) {
      console.warn("Track payload failed:", e);
    }

    setState({ lastCodeHash: stableHash, payloadCount });

    await chrome.storage.local.set({
      payloadCount,
      lastCodeHash: stableHash,
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
