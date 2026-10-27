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
// When the user rejects the diff preview, instead of only showing a toast we
// inject a reply into the composer and auto-send it to the AI. This lets the
// AI know the payload was rejected (with a reason if provided) so it can
// revise instead of resending it unchanged.
//
// Message format:
// - Header: tool + affected file list.
// - Reason: user-provided reason (if any).
// - Instruction: ask the AI to revise and NOT resend the same payload.
//
// Returns true if inject + send succeeded, false if any step failed.
async function sendRejectionFeedback({ tool, reason, files, commands }) {
  try {
    const lines = [];
    lines.push("User REJECTED the diff preview for the payload.");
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

    // Inject into the composer via DomTransport (native setter + events).
    const Dom = window.__RUNCTX__?.DomTransport;
    let injected = false;
    if (Dom?.inject) {
      try {
        injected = Dom.inject(message);
      } catch {
        injected = false;
      }
    }

    // Fallback: use AdapterRegistry.pasteTextToChat if DomTransport fails.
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

    // Auto-send after a short delay (so the composer can update the site state).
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

    // Dedup key: prefer id (unique), fall back to content hash.
    // The per-tab queue remembers the last 100 keys -> no false positives when
    // the user switches chats or moves between tabs (old DOM payloads are
    // already marked).
    const payloadId = window.__RUNCTX__.PayloadDetector.getPayloadId(payload);
    const payloadKey = computeKey(payload, payloadId);

    if (hasProcessed(payloadKey)) {
      return;
    }

    const stablePayload = window.__RUNCTX__.PayloadStability.trackStablePayload(payload);
    if (!stablePayload) {
      return;
    }

    // Re-check against the stable payload
    const stableId = window.__RUNCTX__.PayloadDetector.getPayloadId(stablePayload.payload);
    const stableKey = computeKey(stablePayload.payload, stableId);

    if (hasProcessed(stableKey)) {
      return;
    }

    // Toast the detect IMMEDIATELY when a new payload is caught (after dedup
    // to avoid spam). Includes tool + id to debug whether the extension is
    // catching the payload.
    try {
      if (await window.__RUNCTX__.shouldShowToasts()) {
        let detectedTool = "unknown";
        try {
          const parsedDetect = JSON.parse(stablePayload.payload);
          detectedTool =
            window.__RUNCTX__.PayloadDetector.getPayloadOp(parsedDetect) ||
            parsedDetect.type ||
            "unknown";
        } catch {}
        const idLabel = stableId ? String(stableId) : "no id";
        window.__RUNCTX__.showToast(`Payload detected: ${detectedTool} (id: ${idLabel})`, "info");
      }
    } catch {}

    // Check for a switch payload
    //
    // IMPORTANT: a switch payload is NEVER copied to the clipboard, whether
    // onSwitch succeeds or fails. Reason:
    //   - watchctx only understands tools shell|read|replace|write|delete, not `switch`.
    //   - If a switch fails and the payload falls into the clipboard -> watchctx
    //     publishes invalid_result -> the extension injects "Invalid payload"
    //     into the composer -> the AI thinks it errored -> regenerates a new
    //     switch payload -> endless loop.
    // So: ALWAYS markProcessed + resetPendingPayload + return right after
    // calling onSwitch, whatever the result. On failure, markProcessed blocks
    // the next tick from retrying this payload (avoids spam); the user can
    // use #refreshSwitchBtn for a manual retry.
    try {
      const parsed = JSON.parse(stablePayload.payload);
      if (
        parsed.type === "switch" ||
        window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) === "switch"
      ) {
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
    // If the tool is replace/write, OR the tool is shell with a "tense" command
    // (isDangerousShellPayload), AND diffPreviewMode !== "never", AND
    // DiffPreviewModal is available -> show the modal and wait for Approve/Reject.
    // Reject: do NOT write to the clipboard, but still track the hash as handled.
    //
    // Safe shell (ls, cat, grep...) passes through the gate to avoid nagging.
    try {
      const PreviewModal = window.__RUNCTX__.DiffPreviewModal;
      if (PreviewModal && PreviewModal.isDiffPreviewEnabled()) {
        // Canonical form (op/commands/files/mode) so the modal never depends on schema names.

        const parsedForPreview = window.__RUNCTX__.PayloadDetector.normalizePayload(
          JSON.parse(stablePayload.payload)
        );
        const previewTool = parsedForPreview.op || parsedForPreview.type;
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
            // Mark the key as handled -> do not repeat this payload.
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

            // Log the rejection via the background (analytics).
            try {
              chrome.runtime.sendMessage({
                type: "RUNCTX_TRACK_PAYLOAD",
                payload: stablePayload.payload,
                label: `Rejected (${String(stableKey).slice(0, 8)})`,
              });
            } catch {}

            // Send feedback to the AI via the composer + auto-send.
            // This is how we "tell" the AI the payload was rejected so it can
            // revise instead of resending unchanged.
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
                window.__RUNCTX__.showToast("Rejected — feedback sent to AI", "warn");
              } else {
                const suffix = decision.reason ? ` — ${decision.reason}` : "";
                window.__RUNCTX__.showToast(
                  `Payload rejected${suffix} (could not send feedback)`,
                  "warn"
                );
              }
            }

            return;
          }
          // Approve -> fall through to the clipboard write flow below.
        }
      }
    } catch (previewErr) {
      // If the preview errors (parse, modal, ...) -> fall back to a direct clipboard write.
      window.__RUNCTX__.Logger?.warn?.(
        "Diff preview gate failed, falling back to direct copy",
        previewErr
      );
    }

    // Chat tracking: tag the next history row with this tab's conversation id.
    // Sent BEFORE the clipboard write so the watcher can read it in time
    // (TTL 5s). Uses its own endpoint (/chat) and message type
    // (RUNCTX_BRIDGE_CHAT). Best-effort: errors never block the copy flow.
    try {
      const chatId = window.__RUNCTX__.getCurrentSessionId?.() || null;
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_CHAT", chatId });
    } catch {}

    // Analytics attribution: tell the bridge which AI this payload was copied
    // from. Best-effort: errors never block the copy flow.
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
