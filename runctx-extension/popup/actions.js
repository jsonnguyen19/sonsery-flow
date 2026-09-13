// ============================================================
// ACTION HANDLERS
// ============================================================

async function sendStateToTab() {
  const automationInput = document.getElementById("automation");
  const statusEl = document.getElementById("statusEl");
  const tab = await getActiveTab();
  const enabled = automationInput.checked;
  await chrome.storage.local.set({ enabled });

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "RUNCTX_SET_STATE",
      enabled,
    });
    statusEl.textContent = enabled
      ? "Connected to this tab. Start watchctx in terminal."
      : "Paused.";
  } catch {
    statusEl.textContent = "Could not connect to this tab. Reload the page and try again.";
  }

  renderBadge();
}

// Set role buttons (ONLY set role, no context injection)
function setupRoleButtons() {
  const setDevBtn = document.getElementById("setDevBtn");
  const setReviewerBtn = document.getElementById("setReviewerBtn");

  setDevBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    // Check current role
    const state = await chrome.storage.local.get(["tabRoles"]);
    const roles = state.tabRoles || {};
    const currentRole = roles[tab.id];

    if (currentRole === "dev") {
      // Unset role
      delete roles[tab.id];
      await chrome.storage.local.set({ tabRoles: roles });
      await renderRoleStatus();
      toastInTab("✅ Unset Dev role", "info");
    } else {
      // Set role
      const result = await setTabRole("dev");
      if (!result?.success) {
        toastInTab("❌ Failed to set role", "error");
      }
    }
  });

  setReviewerBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    // Check current role
    const state = await chrome.storage.local.get(["tabRoles"]);
    const roles = state.tabRoles || {};
    const currentRole = roles[tab.id];

    if (currentRole === "reviewer") {
      // Unset role
      delete roles[tab.id];
      await chrome.storage.local.set({ tabRoles: roles });
      await renderRoleStatus();
      toastInTab("✅ Unset Reviewer role", "info");
    } else {
      // Set role
      const result = await setTabRole("reviewer");
      if (!result?.success) {
        toastInTab("❌ Failed to set role", "error");
      }
    }
  });
}

function setupPinButton() {
  const pinTabBtn = document.getElementById("pinTabBtn");
  pinTabBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) return;
    const state = await chrome.storage.local.get(["pinnedTabId"]);
    const pinnedTabId = state.pinnedTabId || null;
    if (pinnedTabId === tab.id) {
      // Unpin
      await chrome.storage.local.set({ pinnedTabId: null });
      toastInTab("Tab unpinned. All tabs will run automation.", "info");
    } else {
      // Pin to this tab
      await chrome.storage.local.set({ pinnedTabId: tab.id });
      toastInTab("📌 Pinned to this tab!", "success");
    }
    renderPinBtn();
  });
}

function setupManualControls() {
  const copyBtn = document.getElementById("copyBtn");
  const pasteBtn = document.getElementById("pasteBtn");
  const sendBtn = document.getElementById("sendBtn");
  const clearToolsBtn = document.getElementById("clearToolsBtn");

  copyBtn.addEventListener("click", async () => {
    copyBtn.disabled = true;
    const payload = await runInTab(() => {
      const RUNCTX_PAYLOAD_TYPES = ["batch", "edit", "write", "delete", "move"];
      function cleanCodeBlock(text) {
        return text
          .replace(/^```[\w]*\n?/, "")
          .replace(/```$/, "")
          .trim();
      }
      function looksLikeRunctxPayload(text) {
        const payload = cleanCodeBlock(text);
        if (!payload) return false;
        return RUNCTX_PAYLOAD_TYPES.some(
          (type) => payload.includes(`"type": "${type}"`) || payload.includes(`"type":"${type}"`)
        );
      }
      function getLatestAssistantMessage() {
        const selectors = ['[data-message-author-role="assistant"]', ".font-claude-response"];
        const messages = selectors.flatMap((s) => Array.from(document.querySelectorAll(s)));
        return messages.at(-1) || null;
      }
      const root = getLatestAssistantMessage() || document;
      const blocks = Array.from(root.querySelectorAll("pre code, pre"))
        .map((node) => cleanCodeBlock(node.innerText || node.textContent || ""))
        .filter(Boolean);
      for (let i = blocks.length - 1; i >= 0; i--) {
        if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
      }
      return null;
    });
    copyBtn.disabled = false;
    if (!payload) {
      toastInTab("No runctx payload found", "warn");
      return;
    }
    try {
      await navigator.clipboard.writeText(payload);
      toastInTab("Payload copied", "success");
    } catch {
      toastInTab("Clipboard write failed", "error");
    }
  });

  pasteBtn.addEventListener("click", async () => {
    pasteBtn.disabled = true;
    let clipText = null;
    try {
      clipText = await navigator.clipboard.readText();
    } catch {
      toastInTab("Clipboard read failed", "error");
      pasteBtn.disabled = false;
      return;
    }
    if (!clipText) {
      toastInTab("Clipboard is empty", "warn");
      pasteBtn.disabled = false;
      return;
    }
    const result = await runInTab(
      (text) => {
        const injected = window.RunctxBridge?.DomTransport?.inject?.(text);
        if (injected) return "OK";
        const fallback = window.RunctxBridge?.AdapterRegistry?.pasteTextToChat?.(text);
        return fallback ? "OK_FALLBACK" : "INJECT_FAIL";
      },
      [clipText]
    );
    pasteBtn.disabled = false;
    if (result === "OK" || result === "OK_FALLBACK") {
      toastInTab("Pasted into input", "success");
    } else {
      toastInTab("Could not find chat input", "error");
    }
  });

  sendBtn.addEventListener("click", async () => {
    sendBtn.disabled = true;
    const result = await runInTab(async () => {
      const sent = await window.RunctxBridge?.AdapterRegistry?.clickSendButtonWhenReady?.();
      return sent ? "OK" : "NOT_FOUND";
    });
    sendBtn.disabled = false;
    if (result === "OK") {
      toastInTab("Message sent", "success");
    } else {
      toastInTab("Send button not found", "error");
    }
  });

  clearToolsBtn.addEventListener("click", async () => {
    clearToolsBtn.disabled = true;
    clearToolsBtn.textContent = "⏳ ...";

    try {
      // 1. Clear clipboard (browser side)
      await navigator.clipboard.writeText("");

      // 2. Clear clipboard in the page via runInTab
      await runInTab(() => {
        try {
          navigator.clipboard.writeText("").catch(() => {});
          return true;
        } catch {
          return false;
        }
      });

      // 3. Clear result from watchctx via bridge API
      try {
        const response = await fetch("http://127.0.0.1:8765/result/consume", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
        });
        if (response.ok) {
          console.log("✅ watchctx result cleared");
        } else {
          console.warn("⚠️ Failed to clear watchctx result:", response.status);
        }
      } catch {
        // Bridge might not be running - that's fine, just log
        console.log("ℹ️ watchctx bridge not available (result cleared from storage only)");
      }

      // 4. Clear stored result state in extension
      await chrome.storage.local.remove([
        "payloadCount",
        "resultCount",
        "lastPayloadAt",
        "lastResultAt",
      ]);

      toastInTab("🧹 Cleared clipboard & watchctx result", "success");

      // 5. Re-render to update UI
      await render();
    } catch (error) {
      toastInTab("❌ Failed to clear: " + error.message, "error");
    } finally {
      clearToolsBtn.disabled = false;
      clearToolsBtn.textContent = "🧹 Clear";
    }
  });
}

function setupInjectButton() {
  const injectBtn = document.getElementById("injectBtn");
  const injectSelect = document.getElementById("injectSelect");

  if (!injectBtn) return;

  injectBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    const selected = injectSelect?.value || "agentctx";
    const settings = await getEnvSettings();
    const envContext = buildEnvironmentContext(settings);

    let contextText = "";
    let label = "";

    if (selected === "dev") {
      contextText = DEV_CONTENT;
      label = "Dev context injected";
      if (!contextText || contextText.trim() === "") {
        contextText =
          AGENTCTX_CONTENT +
          '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Dev Agent. Nhiệm vụ: viết code theo yêu cầu.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI HOÀN THÀNH CODE:\n{\n  "type": "switch",\n  "target": "reviewer",\n  "message": "Code ready for review. [mô tả]"\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
        toastInTab("⚠️ DEV_CONTENT empty, using fallback", "warn");
      }
    } else if (selected === "reviewer") {
      contextText = REVIEWER_CONTENT;
      label = "Reviewer context injected";
      if (!contextText || contextText.trim() === "") {
        contextText =
          AGENTCTX_CONTENT +
          '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Reviewer Agent. Nhiệm vụ: review code từ Dev.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI REVIEW XONG (OK):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "All tests passed! ✅ Code is good to go."\n}\n\nKHI REVIEW XONG (CẦN SỬA):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "Found issues: [liệt kê]. Please fix and resubmit."\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
        toastInTab("⚠️ REVIEWER_CONTENT empty, using fallback", "warn");
      }
    } else {
      // agentctx (default)
      contextText = AGENTCTX_CONTENT;
      label = "Agentctx injected";
      if (!contextText || contextText.trim() === "") {
        contextText = `Bạn là AI assistant. Hỗ trợ code trong project local bằng runctx workflow.

KHI CẦN TƯƠNG TÁC PROJECT:
- Dùng runctx payload (batch/edit/write)
- Không đoán file contents, imports, paths
- Luôn investigate trước khi implement
- Sau code block ghi "runctx"

Để switch giữa Dev và Reviewer:
{
  "type": "switch",
  "target": "dev|reviewer",
  "message": "nội dung trao đổi"
}

Khi hoàn thành task:
{
  "type": "done"
}`;
        toastInTab("⚠️ AGENTCTX_CONTENT empty, using fallback", "warn");
      }
    }

    // Append environment context if there are non-auto settings
    if (envContext) {
      contextText = contextText + envContext;
      label += " + env";
    }

    const tokens = estimateTokens(contextText);
    chrome.runtime.sendMessage({
      type: "RUNCTX_TRACK_PAYLOAD",
      payload: contextText,
      label: label,
    });

    const injected = await injectContext(tab.id, contextText);
    if (injected) {
      toastInTab(`✅ ${label} (${tokens} tokens)`, "success");
    } else {
      toastInTab(`📋 ${label} copied (${tokens} tokens)`, "info");
    }
  });
}

function setupShowToastsToggle() {
  const showToastsToggle = document.getElementById("showToasts");
  if (!showToastsToggle) return;
  showToastsToggle.addEventListener("change", async () => {
    const checked = showToastsToggle.checked;
    await chrome.storage.local.set({ showToasts: checked });
  });
}

async function loadShowToastsState() {
  const state = await chrome.storage.local.get(["showToasts"]);
  const showToasts = state.showToasts !== false;
  const showToastsToggle = document.getElementById("showToasts");
  if (showToastsToggle) {
    showToastsToggle.checked = showToasts;
  }
}

function setupResetTokensButton() {
  const resetTokensBtn = document.getElementById("resetTokensBtn");
  if (resetTokensBtn) {
    resetTokensBtn.addEventListener("click", async () => {
      if (confirm("Reset session token count?")) {
        await resetTokenSession();
        await renderTokenStats();
      }
    });
  }
}

// Expose to window for other scripts
window.sendStateToTab = sendStateToTab;
window.setupRoleButtons = setupRoleButtons;
window.setupPinButton = setupPinButton;
window.setupManualControls = setupManualControls;
window.setupInjectButton = setupInjectButton;
window.setupShowToastsToggle = setupShowToastsToggle;
window.loadShowToastsState = loadShowToastsState;
window.setupResetTokensButton = setupResetTokensButton;
