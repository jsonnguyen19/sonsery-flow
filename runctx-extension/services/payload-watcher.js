window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// PAYLOAD WATCHER
// ============================================================
// Main entry: detect stable payload in latest assistant message,
// handle switch payloads, copy to clipboard, track usage.
//
// Detection  -> PayloadDetector (services/payload-detector.js)
// Stability  -> PayloadStability (services/payload-stability.js)

// Toast debounce tracker
window.__RUNCTX__.lastPayloadToast = 0;

window.__RUNCTX__.PayloadWatcher = {
  async copyPayloadIfNeeded({ getState, setState, onSwitch }) {
    const state = getState();
    if (!state.enabled) return;

    const payload = window.__RUNCTX__.PayloadDetector.getLastPayloadBlock();
    if (!payload) {
      window.__RUNCTX__.PayloadStability.resetPendingPayload();
      return;
    }

    // Ưu tiên hash theo id nếu có
    let payloadHash;
    const payloadId = window.__RUNCTX__.PayloadDetector.getPayloadId(payload);
    if (payloadId) {
      payloadHash = window.__RUNCTX__.HashUtils.hashText(payloadId);
    } else {
      payloadHash = window.__RUNCTX__.HashUtils.hashText(payload);
    }

    if (payloadHash === state.lastCodeHash) {
      return;
    }

    const stablePayload = window.__RUNCTX__.PayloadStability.trackStablePayload(payload);
    if (!stablePayload) {
      return;
    }

    // Kiểm tra lại với stable payload
    let stableHash;
    const stableId = window.__RUNCTX__.PayloadDetector.getPayloadId(stablePayload.payload);
    if (stableId) {
      stableHash = window.__RUNCTX__.HashUtils.hashText(stableId);
    } else {
      stableHash = window.__RUNCTX__.HashUtils.hashText(stablePayload.payload);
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
            window.__RUNCTX__.PayloadStability.resetPendingPayload();
            return;
          }
        }
      }
    } catch {
      // Not JSON or invalid, proceed with normal copy
    }

    const copied = await window.__RUNCTX__.ClipboardTransport.write(stablePayload.payload);
    if (!copied) {
      const showToastsState = await chrome.storage.local.get(["showToasts"]);
      const showToasts = showToastsState.showToasts !== false;
      if (showToasts) {
        window.__RUNCTX__.showToast("Clipboard write failed", "error");
      }
      window.__RUNCTX__.Logger?.error("Payload clipboard write failed", {
        hash: stablePayload.hash,
        length: stablePayload.payload.length,
      });
      return;
    }

    const payloadCount = state.payloadCount + 1;
    const hasId = !!window.__RUNCTX__.PayloadDetector.getPayloadId(stablePayload.payload);

    const shortHash = String(stableHash).slice(0, 8);

    // Only show toast if automation is enabled and not recently shown
    const showToastsState2 = await chrome.storage.local.get(["showToasts", "enabled"]);
    const showToasts2 = showToastsState2.showToasts !== false;
    const isAutomation = showToastsState2.enabled === true;

    if (showToasts2) {
      // For automation: only show concise "📤 Payload sent" once
      if (isAutomation) {
        const now = Date.now();
        if (
          !window.__RUNCTX__.lastPayloadToast ||
          now - window.__RUNCTX__.lastPayloadToast > 3000
        ) {
          window.__RUNCTX__.showToast("📤 Payload sent", "info");
          window.__RUNCTX__.lastPayloadToast = now;
        }
      } else {
        // For manual: show detailed toast with id
        window.__RUNCTX__.showToast(
          hasId ? `📋 Payload copied (id: ${shortHash})` : "📋 Payload copied",
          "success"
        );
      }

      // Sticky in-progress indicator: stays until the matching result arrives.
      // Applies to both manual and automation modes when toasts are enabled.
      window.__RUNCTX__.showStickyToast("runctx-progress", "⏳ Processing...", "info");
    }
    window.__RUNCTX__.Logger?.info("Payload copied after stable wait", {
      hash: stableHash,
      hasId,
      length: stablePayload.payload.length,
      baseStableMs: window.__RUNCTX__.PayloadStability.PAYLOAD_STABLE_MS,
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
