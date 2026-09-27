window.__RUNCTX__ = window.__RUNCTX__ || {};

// Community plan only exposes the core adapter set. Pro unlocks the rest.
// Keep in sync with the Community/Pro split documented in docs/split-*.md.
const _COMMUNITY_ADAPTERS = new Set(["chatgpt", "claude", "gemini", "deepseek", "fallback"]);

// Pure filter: given the full adapter map and the current context, return
// the adapters that should be visible. Extracted so it can be unit-tested
// (see services/__tests__/plan-gate.test.js).
//
//   isContentScript = true  -> no gate (automation core, all adapters)
//   plan = 'pro'            -> no gate (all adapters)
//   otherwise (community)   -> only _COMMUNITY_ADAPTERS
function _computeVisibleAdapters(all, isContentScript, plan) {
  if (isContentScript) return all;
  if (plan === "pro") return all;
  return Object.fromEntries(Object.entries(all).filter(([k]) => _COMMUNITY_ADAPTERS.has(k)));
}

window.__RUNCTX__.AdapterRegistry = {
  // Return the adapter map visible for the current plan. Community plan
  // filters down to _COMMUNITY_ADAPTERS; Pro (or unknown) returns everything.
  //
  // Content scripts (window.__RUNCTX_IS_CONTENT_SCRIPT__ === true) bypass
  // the gate entirely: the automation core must run on every supported site
  // regardless of plan — Community/Pro only limits which adapter the user
  // can pick in the popup UI. See docs/split-0-overview.md §3.2.
  _getVisibleAdapters() {
    return _computeVisibleAdapters(
      window.__RUNCTX__.AppAdapters || {},
      Boolean(window.__RUNCTX_IS_CONTENT_SCRIPT__),
      window.__RUNCTX_PLAN__
    );
  },
  // Exposed for unit tests.
  _computeVisibleAdapters,
  _COMMUNITY_ADAPTERS,

  getCurrentAdapter() {
    const adapters = this._getVisibleAdapters();
    return Object.values(adapters).find((adapter) => adapter.matches()) || adapters.fallback;
  },

  // Tra ve key adapter dang match (vd "chatgpt", "claude"). Fallback -> "unknown".
  // Dung cho analytics attribution: payload copy tu tab AI nao.
  getCurrentRole() {
    const adapters = this._getVisibleAdapters();
    for (const [key, adapter] of Object.entries(adapters)) {
      if (key === "fallback") continue;
      try {
        if (adapter.matches?.()) return key;
      } catch {
        // ignore adapter error, thu tiep
      }
    }
    return "unknown";
  },

  getChatInput() {
    const adapter = this.getCurrentAdapter();
    const adapterInput = adapter.getChatInput?.();

    if (adapterInput) return adapterInput;

    const selectors = [
      'div.ProseMirror[contenteditable="true"]',
      '[data-testid="prompt-textarea"]',
      "#prompt-textarea",
      "textarea",
      '[contenteditable="true"]',
    ];

    return selectors.map((selector) => document.querySelector(selector)).find(Boolean);
  },

  pasteTextToChat(text) {
    const target = this.getChatInput();
    if (!target) return false;

    // Force focus for contenteditable elements (Claude) even without tab focus
    target.scrollIntoView?.({ block: "center", inline: "nearest" });
    target.focus?.({ preventScroll: true });

    // For Claude's contenteditable, trigger click to activate composer
    if (target.isContentEditable) {
      target.click();
    }

    if (target.tagName === "TEXTAREA") {
      target.value = text;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }

    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", text);

    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    });

    const accepted = target.dispatchEvent(pasteEvent);

    if (!target.textContent?.includes(text.slice(0, 20))) {
      target.textContent = text;
      target.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text,
        })
      );
    }

    // Ensure input event fires after paste for Claude
    target.dispatchEvent(new Event("input", { bubbles: true }));

    return accepted || Boolean(target.textContent?.trim());
  },

  async waitForSendButton({ timeoutMs = 15000, intervalMs = 500 } = {}) {
    const adapter = this.getCurrentAdapter();
    const startedAt = Date.now();
    let hasShownWaitingToast = false;
    // Scale the poll interval with the speed setting. The hard timeout is
    // intentionally NOT scaled to avoid premature false negatives on Fast.
    const scaledIntervalMs = window.__RUNCTX__.Speed?.scale(intervalMs) ?? intervalMs;

    while (Date.now() - startedAt < timeoutMs) {
      const busyReason = adapter.getBusyReason?.() || "";

      if (busyReason) {
        if (!hasShownWaitingToast) {
          if (await window.__RUNCTX__.shouldShowToasts()) {
            window.__RUNCTX__.showToast(`${busyReason}. Waiting to send...`, "warn");
          }
          hasShownWaitingToast = true;
        }
        await window.__RUNCTX__.sleep(scaledIntervalMs);
        continue;
      }

      const button = adapter.getSendButton?.();
      if (button) return button;

      await window.__RUNCTX__.sleep(scaledIntervalMs);
    }

    return null;
  },

  async clickSendButtonWhenReady() {
    const button = await this.waitForSendButton();
    if (!button) return false;

    button.click();
    return true;
  },

  // Collapse the site sidebar if the current adapter supports it.
  // Returns true if a collapse click was performed.
  collapseSidebar() {
    const adapter = this.getCurrentAdapter();
    if (typeof adapter.collapseSidebar !== "function") return false;
    try {
      return Boolean(adapter.collapseSidebar());
    } catch (e) {
      window.__RUNCTX__.Logger?.warn("collapseSidebar failed:", e);
      return false;
    }
  },
};
