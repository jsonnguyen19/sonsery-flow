// ============================================================
// SHARED HELPERS
// ============================================================

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Auto-collapse the site sidebar (if any) so the web content and the
// extension side panel can be used side-by-side without overlap.
// Uses the adapter registry of the content script.
async function autoCollapseSidebar() {
  try {
    const tab = await getActiveTab();
    if (!tab?.id || !tab.url) return false;

    const supported =
      tab.url.includes("chatgpt.com") ||
      tab.url.includes("claude.ai") ||
      tab.url.includes("gemini.google.com") ||
      tab.url.includes("chat.deepseek.com") ||
      tab.url.includes("chat.qwen.ai") ||
      tab.url.includes("chat.z.ai") ||
      tab.url.includes("huggingface.co") ||
      tab.url.includes("ptero.pro") ||
      tab.url.includes("duck.ai") ||
      tab.url.includes("arena.ai") ||
      tab.url.includes("aistudio.google.com");
    if (!supported) return false;

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const registry = window.__RUNCTX__?.AdapterRegistry;
        if (!registry || typeof registry.collapseSidebar !== "function") return false;
        return registry.collapseSidebar();
      },
    });

    return Boolean(results?.[0]?.result);
  } catch (e) {
    console.warn("[popup] autoCollapseSidebar failed:", e);
    return false;
  }
}

async function toastInTab(message, variant = "info") {
  const state = await chrome.storage.local.get(["showToasts"]);
  const showToasts = state.showToasts !== false;
  if (!showToasts) return;
  const tab = await getActiveTab();
  if (!tab?.id) return;
  chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      func: (msg, v) => window.__RUNCTX__?.showToast?.(msg, v),
      args: [message, variant],
    })
    .catch(() => {});
}

async function runInTab(func, args = []) {
  const tab = await getActiveTab();
  const supported =
    tab.url &&
    (tab.url.includes("chatgpt.com") ||
      tab.url.includes("claude.ai") ||
      tab.url.includes("gemini.google.com") ||
      tab.url.includes("chat.deepseek.com") ||
      tab.url.includes("chat.qwen.ai") ||
      tab.url.includes("chat.z.ai") ||
      tab.url.includes("huggingface.co") ||
      tab.url.includes("ptero.pro") ||
      tab.url.includes("duck.ai") ||
      tab.url.includes("arena.ai") ||
      tab.url.includes("aistudio.google.com"));
  if (!supported) {
    toastInTab("Not on supported AI site", "error");
    return null;
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func,
    args,
  });
  return results?.[0]?.result ?? null;
}

async function injectContext(tabId, contextText) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (text) => {
        // Prefer DomTransport -> goes through AdapterRegistry.getChatInput()
        // (native setter + beforeinput/input/change/keyup). Required for
        // React controlled composers (Qwen, ChatGPT, Claude...).
        const transport = window.__RUNCTX__?.DomTransport;
        if (transport?.inject) {
          const ok = transport.inject(text);
          if (ok) return true;
        }

        // Fallback: generic selectors (old behavior for sites with no
        // matching adapter or when DomTransport fails).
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
          navigator.clipboard.writeText(text).catch(() => {});
          return false;
        }

        target.focus();

        if (target.tagName === "TEXTAREA") {
          target.value = text;
          target.dispatchEvent(new Event("input", { bubbles: true }));
        } else {
          target.textContent = text;
          target.dispatchEvent(
            new InputEvent("input", {
              bubbles: true,
              inputType: "insertText",
              data: text,
            })
          );
        }
        return true;
      },
      args: [contextText],
    });

    return results?.[0]?.result || false;
  } catch (e) {
    console.error("Context injection error:", e);
    return false;
  }
}

async function getCurrentInputContent(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        // Prefer the current site's adapter (Qwen/Gemini/DeepSeek...).
        let target = null;
        try {
          target = window.__RUNCTX__?.AdapterRegistry?.getChatInput?.() || null;
        } catch {
          target = null;
        }

        // Fallback: generic selectors (old behavior).
        if (!target) {
          const selectors = [
            'div[contenteditable="true"]',
            "textarea",
            '[contenteditable="true"]',
            "#prompt-textarea",
            '[data-testid="prompt-textarea"]',
          ];
          for (const selector of selectors) {
            target = document.querySelector(selector);
            if (target) break;
          }
        }

        if (!target) return "";

        if (target.tagName === "TEXTAREA") {
          return target.value || "";
        } else {
          return target.textContent || "";
        }
      },
    });

    return results?.[0]?.result || "";
  } catch (e) {
    console.error("Get current content error:", e);
    return "";
  }
}

// Capture a compact text-only transcript of the ACTIVE chat tab.
// Used by the Skills tab's "+ New context" button. Prefers the content
// script's scrapeChatTranscript() via tabs.sendMessage; falls back to
// scripting.executeScript for tabs where the content script has not yet
// registered the message listener (e.g. right after extension reload).
async function getChatTranscript(tabId) {
  const tab = tabId ? { id: tabId } : await getActiveTab();
  if (!tab?.id) return { ok: false, error: "No active tab" };

  // 1) Fast path: message to the content script.
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "RUNCTX_GET_TRANSCRIPT" });
    if (res && res.ok) return res;
    if (res && res.error) {
      // Fall through to executeScript only when the listener was missing.
      if (!/Receiving end does not exist/i.test(String(res.error))) {
        return res;
      }
    }
  } catch (e) {
    // "Could not establish connection" -> content script not injected yet.
    const msg = String(e?.message || e);
    if (!/Receiving end does not exist|Could not establish connection/i.test(msg)) {
      return { ok: false, error: msg };
    }
  }

  // 2) Fallback: run the scraper directly in the page context.
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        try {
          return window.__RUNCTX__?.scrapeChatTranscript?.() || null;
        } catch (e) {
          return { ok: false, error: String(e?.message || e) };
        }
      },
    });
    const r = results?.[0]?.result;
    return r || { ok: false, error: "Transcript scraper unavailable" };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.getActiveTab = getActiveTab;
window.__RUNCTX_POPUP__.autoCollapseSidebar = autoCollapseSidebar;
window.__RUNCTX_POPUP__.toastInTab = toastInTab;
window.__RUNCTX_POPUP__.runInTab = runInTab;
window.__RUNCTX_POPUP__.injectContext = injectContext;
window.__RUNCTX_POPUP__.getCurrentInputContent = getCurrentInputContent;
window.__RUNCTX_POPUP__.getChatTranscript = getChatTranscript;
