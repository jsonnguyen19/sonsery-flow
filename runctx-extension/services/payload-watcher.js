window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// PAYLOAD WATCHER
// ============================================================
// Main entry: detect stable payload in latest assistant message,
// handle switch payloads, copy to clipboard, track usage.
//
// Detection  -> PayloadDetector (services/payload-detector.js)
// Stability  -> PayloadStability (services/payload-stability.js)

// Register the "switch" payload type with the detector. The switch workflow
// is a Pro-only feature (multi-agent); the Community split strips this file's
// switch branch AND this registration line, so the detector's special-type
// list stays empty in the Community build.
window.__RUNCTX__.PayloadDetector?.registerSpecialType?.("switch");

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
async function sendRejectionFeedback({ tool, reason, files, commands }) {
  try {
    const lines = [];
    lines.push("❌ User REJECTED the diff preview for the payload.");
    lines.push("");
    lines.push(`Tool: ${tool}`);
    if (Array.isArray(files) && files.length) {
      lines.push(`Files: ${files.join(", ")}`);
    }
    if (Array.isArray(commands) && commands.length) {
      lines.push("Commands:");
      for (const c of commands) lines.push(`  - ${c}`);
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
  async copyPayloadIfNeeded({
    getState,
    setState,
    onSwitch,
    hasProcessed,
    markProcessed,
    computeKey,
  }) {
    const state = getState();
    if (!state.enabled) return;

    const payload = window.__RUNCTX__.PayloadDetector.getLastPayloadBlock();
    if (!payload) {
      window.__RUNCTX__.PayloadStability.resetPendingPayload();
      return;
    }

    // Dedup key: ưu tiên id (unique), fallback hash content.
    // Queue per-tab nhớ 100 key gần nhất -> không bị lừa khi user đổi chat
    // hoặc switch qua lại giữa các tab (payload cũ trong DOM đã được mark).
    const payloadId = window.__RUNCTX__.PayloadDetector.getPayloadId(payload);
    const payloadKey = computeKey(payload, payloadId);

    if (hasProcessed(payloadKey)) {
      return;
    }

    const stablePayload = window.__RUNCTX__.PayloadStability.trackStablePayload(payload);
    if (!stablePayload) {
      return;
    }

    // Kiểm tra lại với stable payload
    const stableId = window.__RUNCTX__.PayloadDetector.getPayloadId(stablePayload.payload);
    const stableKey = computeKey(stablePayload.payload, stableId);

    if (hasProcessed(stableKey)) {
      return;
    }

    // Toast detect NGAY khi bắt được payload mới (sau dedup để không spam).
    // In kèm tool + id để debug biết ext có bắt được payload hay không.
    try {
      if (await window.__RUNCTX__.shouldShowToasts()) {
        let detectedTool = "unknown";
        try {
          const parsedDetect = JSON.parse(stablePayload.payload);
          detectedTool = parsedDetect.tool || parsedDetect.type || "unknown";
        } catch {}
        const idLabel = stableId ? String(stableId) : "no id";
        window.__RUNCTX__.showToast(
          `📦 Payload detected: ${detectedTool} (id: ${idLabel})`,
          "info"
        );
      }
    } catch {}

    // Check for switch payload
    //
    // QUAN TRONG: switch payload KHONG BAO GIO duoc copy vao clipboard,
    // bat ke onSwitch thanh cong hay that bai. Ly do:
    //   - watchctx chi hieu tool shell|read|replace|write, khong hieu `switch`.
    //   - Neu switch fail ma payload roi xuong clipboard -> watchctx publish
    //     invalid_result -> extension inject "Invalid payload" vao composer ->
    //     AI tuong loi -> sinh lai payload switch moi -> nhiem vong lap.
    // Vi vay: LUON markProcessed + resetPendingPayload + return ngay sau khi
    // goi onSwitch, du ket qua la gi. Neu that bai, markProcessed se chan
    // tick sau thu lai payload nay (tranh spam); nguoi dung co the dung nut
    // #refreshSwitchBtn de retry thu cong.
    try {
      const parsed = JSON.parse(stablePayload.payload);
      if (parsed.type === "switch" || parsed.tool === "switch") {
        if (onSwitch) {
          await onSwitch(stablePayload.payload);
        }
        markProcessed(stableKey);
        window.__RUNCTX__.PayloadStability.resetPendingPayload();
        return;
      }
    } catch {
      // Not JSON or invalid, proceed with normal copy
    }

    // ---- Diff preview gate (replace / write / dangerous shell) ----
    // Nếu tool là replace/write, HOẶC tool là shell mà lệnh được đánh giá là
    // "căng thẳng" (isDangerousShellPayload), VÀ setting diffPreviewMode !==
    // "never", VÀ có DiffPreviewModal -> hiển thị modal. Chờ user Approve/Reject.
    // Reject: KHÔNG ghi clipboard, nhưng vẫn track hash như đã xử lý.
    //
    // Shell an toàn (ls, cat, grep...) đi thẳng qua gate để không làm phiền.
    try {
      const PreviewModal = window.__RUNCTX__.DiffPreviewModal;
      if (PreviewModal && PreviewModal.isDiffPreviewEnabled()) {
        const parsedForPreview = JSON.parse(stablePayload.payload);
        const previewTool = parsedForPreview.tool || parsedForPreview.type;
        const needsPreview =
          previewTool === "replace" ||
          previewTool === "write" ||
          (previewTool === "shell" &&
            typeof PreviewModal.isDangerousShellPayload === "function" &&
            PreviewModal.isDangerousShellPayload(parsedForPreview));
        if (needsPreview) {
          const decision = await new Promise((resolve) => {
            PreviewModal.showDiffPreview({
              parsed: parsedForPreview,
              onApprove: () => resolve("approve"),
              onReject: (reason) => resolve({ kind: "reject", reason: reason || "" }),
            });
          });

          if (decision && decision.kind === "reject") {
            // Mark key đã xử lý -> không lặp lại payload này.
            const rejectedCount = state.payloadCount + 1;
            markProcessed(stableKey);
            setState({ payloadCount: rejectedCount });
            await chrome.storage.local.set({
              payloadCount: rejectedCount,
              lastPayloadAt: new Date().toLocaleTimeString(),
            });
            window.__RUNCTX__.PayloadStability.resetPendingPayload();

            window.__RUNCTX__.Logger?.info("Payload rejected by user", {
              key: stableKey,
              tool: previewTool,
              reason: decision.reason || null,
            });

            // Log rejection qua background (thống kê).
            try {
              chrome.runtime.sendMessage({
                type: "RUNCTX_TRACK_PAYLOAD",
                payload: stablePayload.payload,
                label: `Rejected (${String(stableKey).slice(0, 8)})`,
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
              commands:
                previewTool === "shell" && Array.isArray(parsedForPreview.commands)
                  ? parsedForPreview.commands.filter((c) => typeof c === "string")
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

    // Analytics attribution: bao cho bridge biet payload nay copy tu AI nao.
    // Gui TRUOC khi ghi clipboard de watcher doc origin kip thoi (TTL 5s).
    // Best-effort: loi khong chan flow copy.
    try {
      const role = window.__RUNCTX__.AdapterRegistry?.getCurrentRole?.() || "unknown";
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_ORIGIN", role });
    } catch {}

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

    const shortHash = String(stableKey).slice(0, 8);

    // Sticky in-progress indicator: stays until the matching result arrives.
    // Applies to both manual and automation modes when toasts are enabled.
    if (await window.__RUNCTX__.shouldShowToasts()) {
      window.__RUNCTX__.showStickyToast("runctx-progress", "Processing...", "info");
    }
    const showToastsState2 = await chrome.storage.local.get(["enabled"]);
    const isAutomation = showToastsState2.enabled === true;
    window.__RUNCTX__.Logger?.info("Payload copied after stable wait", {
      key: stableKey,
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

    markProcessed(stableKey);
    setState({ payloadCount });

    await chrome.storage.local.set({
      payloadCount,
      lastPayloadAt: new Date().toLocaleTimeString(),
    });
  },
};
