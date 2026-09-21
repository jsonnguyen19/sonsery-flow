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

// ============================================================
// REJECTION FEEDBACK
// ============================================================
// Khi user reject diff preview, thay vì chỉ hiện toast, ta inject 1 message
// phản hồi vào composer rồi auto-send cho AI. Nhờ vậy AI biết payload bị
// từ chối (kèm lý do nếu có) để revise thay vì gửi lại y nguyên.
//
// Message format:
// - Header: rõ tool + danh sách file bị ảnh hưởng.
// - Reason: lý do user nhập (nếu có).
// - Instruction: yêu cầu AI revise và KHÔNG gửi lại payload y nguyên.
//
// Trả về true nếu inject + send thành công, false nếu fail ở bước nào.
async function sendRejectionFeedback({ tool, reason, files }) {
  try {
    const lines = [];
    lines.push("❌ User REJECTED the diff preview for the payload.");
    lines.push("");
    lines.push(`Tool: ${tool}`);
    if (Array.isArray(files) && files.length) {
      lines.push(`Files: ${files.join(", ")}`);
    }
    if (reason && reason.trim()) {
      lines.push("");
      lines.push("Reason from user:");
      lines.push(reason.trim());
    }
    lines.push("");
    lines.push("Please REVISE your approach based on the reason above, then resubmit.");
    lines.push("Do NOT re-send the same payload unchanged.");
    const message = lines.join("\n");

    // Inject vào composer qua DomTransport (native setter + events).
    const Dom = window.__RUNCTX__?.DomTransport;
    let injected = false;
    if (Dom?.inject) {
      try {
        injected = Dom.inject(message);
      } catch {
        injected = false;
      }
    }

    // Fallback: dùng AdapterRegistry.pasteTextToChat nếu DomTransport fail.
    if (!injected) {
      const Registry = window.__RUNCTX__?.AdapterRegistry;
      if (Registry?.pasteTextToChat) {
        try {
          injected = !!Registry.pasteTextToChat(message);
        } catch {
          injected = false;
        }
      }
    }

    if (!injected) {
      window.__RUNCTX__.Logger?.warn?.("Rejection feedback: could not inject into composer");
      return false;
    }

    // Auto-send sau delay ngắn (để composer kịp update state của site).
    const Registry = window.__RUNCTX__?.AdapterRegistry;
    if (Registry?.clickSendButtonWhenReady) {
      try {
        const sent = await Registry.clickSendButtonWhenReady();
        return !!sent;
      } catch (e) {
        window.__RUNCTX__.Logger?.warn?.("Rejection feedback: send failed", e);
        return false;
      }
    }

    window.__RUNCTX__.Logger?.warn?.(
      "Rejection feedback: AdapterRegistry.clickSendButtonWhenReady unavailable"
    );
    return false;
  } catch (e) {
    window.__RUNCTX__.Logger?.error?.("sendRejectionFeedback error", e);
    return false;
  }
}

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

    // ---- Diff preview gate (replace / write only) ----
    // Nếu tool là replace/write VÀ setting diffPreviewMode !== "never" VÀ có
    // DiffPreviewModal -> hiển thị modal. Chờ user Approve/Reject.
    // Reject: KHÔNG ghi clipboard, nhưng vẫn track hash như đã xử lý.
    try {
      const PreviewModal = window.__RUNCTX__.DiffPreviewModal;
      if (PreviewModal && PreviewModal.isDiffPreviewEnabled()) {
        const parsedForPreview = JSON.parse(stablePayload.payload);
        const previewTool = parsedForPreview.tool || parsedForPreview.type;
        if (previewTool === "replace" || previewTool === "write") {
          const decision = await new Promise((resolve) => {
            PreviewModal.showDiffPreview({
              parsed: parsedForPreview,
              onApprove: () => resolve("approve"),
              onReject: (reason) => resolve({ kind: "reject", reason: reason || "" }),
            });
          });

          if (decision && decision.kind === "reject") {
            // Track hash như đã xử lý -> không lặp lại payload này.
            const rejectedCount = state.payloadCount + 1;
            setState({ lastCodeHash: stableHash, payloadCount: rejectedCount });
            await chrome.storage.local.set({
              payloadCount: rejectedCount,
              dedupMap: window.__RUNCTX__?.dedupMap || {},
              lastPayloadAt: new Date().toLocaleTimeString(),
            });
            window.__RUNCTX__.PayloadStability.resetPendingPayload();

            window.__RUNCTX__.Logger?.info("Payload rejected by user", {
              hash: stableHash,
              tool: previewTool,
              reason: decision.reason || null,
            });

            // Log rejection qua background (thống kê).
            try {
              chrome.runtime.sendMessage({
                type: "RUNCTX_TRACK_PAYLOAD",
                payload: stablePayload.payload,
                label: `Rejected (${String(stableHash).slice(0, 8)})`,
              });
            } catch {}

            // Gửi message phản hồi cho AI qua composer + auto-send.
            // Đây là cách "nói" với AI rằng payload bị reject, để nó
            // revise thay vì gửi lại y nguyên.
            const feedbackSent = await sendRejectionFeedback({
              tool: previewTool,
              reason: decision.reason || "",
              files: Array.isArray(parsedForPreview.files)
                ? parsedForPreview.files.map((f) => f.path || f.file).filter(Boolean)
                : [],
            });

            const showToastsStateRej = await chrome.storage.local.get(["showToasts"]);
            const showToastsRej = showToastsStateRej.showToasts !== false;
            if (showToastsRej) {
              if (feedbackSent) {
                window.__RUNCTX__.showToast("🚫 Rejected — feedback sent to AI", "warn");
              } else {
                const suffix = decision.reason ? ` — ${decision.reason}` : "";
                window.__RUNCTX__.showToast(
                  `🚫 Payload rejected${suffix} (could not send feedback)`,
                  "warn"
                );
              }
            }

            return;
          }
          // Approve -> rơi xuống flow ghi clipboard bên dưới.
        }
      }
    } catch (previewErr) {
      // Nếu preview lỗi (parse, modal, ...) -> fallback ghi clipboard như cũ.
      window.__RUNCTX__.Logger?.warn?.(
        "Diff preview gate failed, falling back to direct copy",
        previewErr
      );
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
      window.__RUNCTX__.showStickyToast("runctx-progress", "Processing...", "info");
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
      dedupMap: window.__RUNCTX__?.dedupMap || {},
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
