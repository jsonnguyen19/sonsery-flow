window.__RUNCTX__ = window.__RUNCTX__ || {};
window.__RUNCTX__.AppAdapters = window.__RUNCTX__.AppAdapters || {};

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
  );
}

// Ptero may render a code block as a file card, so the payload never reaches the DOM.
// The raw message is still in Ptero's IndexedDB: read the blocks from there.
const pteroStoredBlocks = (() => {
  const DB_NAME = "mlp_ai_chat_db";
  const STORE = "conversations";
  let cache = { key: "", blocks: [] };
  let pending = false;

  const norm = (text) =>
    String(text || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");

  const wait = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  async function readConversations() {
    // Opening a missing database would create it, so check first.
    const known = await indexedDB.databases();
    if (!known.some((db) => db.name === DB_NAME)) return [];
    const db = await wait(indexedDB.open(DB_NAME));
    try {
      return await wait(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
    } finally {
      db.close();
    }
  }

  // Prose of the latest reply, only when that reply holds a file card.
  function domKey() {
    const last = Array.from(document.querySelectorAll(".chat-msg.assistant")).at(-1);
    if (!last?.querySelector(".chat-artifact-card")) return "";
    const body = (last.querySelector(".chat-msg-text") || last).cloneNode(true);
    body.querySelectorAll(".chat-artifact-card").forEach((card) => card.remove());
    return norm(body.textContent);
  }

  async function refresh(key) {
    const matches = (await readConversations())
      .map((chat) => ({ updated: +new Date(chat.updated_at), message: chat.messages?.at(-1) }))
      .filter(({ message }) => {
        if (message?.role !== "assistant") return false;
        const prose = norm(String(message.text).split("```")[0]);
        return prose !== "" && key.startsWith(prose);
      })
      .sort((a, b) => b.updated - a.updated);

    const text = String(matches[0]?.message.text || "");
    const fences = text.matchAll(/^```[\w-]*[ \t]*\n([\s\S]*?)\n```/gm);
    cache = { key, blocks: Array.from(fences, (match) => match[1].trim()) };
  }

  // Synchronous for the detector: returns the last result and refreshes it for the next tick.
  return () => {
    const key = domKey();
    if (!key) return [];
    if (!pending) {
      pending = true;
      refresh(key)
        .catch((error) => console.warn("Ptero stored message read failed:", error))
        .finally(() => {
          pending = false;
        });
    }
    return cache.key === key ? cache.blocks : [];
  };
})();

window.__RUNCTX__.AppAdapters.ptero = {
  matches: () => location.hostname.includes("ptero.pro"),

  getCodeBlocks: pteroStoredBlocks,

  getChatInput: () => {
    const selectors = [
      "textarea#chat-input.chat-input",
      "#chat-input",
      "#chat-input-area textarea[placeholder]",
      "textarea",
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);
  },

  getBusyReason: () => {
    // Ptero swaps the send button's icon to a stop icon while generating.
    // Detect by checking whether the stop icon inside #chat-send-btn is visible.
    const sendBtn = document.getElementById("chat-send-btn");
    if (sendBtn) {
      const stopIcon = sendBtn.querySelector(".chat-icon-stop");
      if (stopIcon && isVisible(stopIcon)) {
        return "Ptero is still processing input";
      }
    }

    const busySelectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="Cancel"]',
      'button[aria-label*="Abort"]',
      '[class*="stop-button"]',
    ];

    const isBusy = busySelectors.some((selector) =>
      Array.from(document.querySelectorAll(selector)).some(isVisible)
    );
    return isBusy ? "Ptero is still processing input" : "";
  },

  getSendButton: () => {
    // Primary: the exact composer send button.
    const btn = document.getElementById("chat-send-btn");
    if (btn) {
      const stopIcon = btn.querySelector(".chat-icon-stop");
      const isGenerating = stopIcon && isVisible(stopIcon);
      const disabled =
        btn.disabled ||
        btn.getAttribute("aria-disabled") === "true" ||
        btn.classList.contains("disabled");
      if (!disabled && !isGenerating) return btn;
    }

    const selectors = [
      "button#chat-send-btn.chat-send-btn",
      '.chat-send-btn[title="Send"]',
      'button[aria-label*="Send"]',
      'button[type="submit"]',
    ];

    return selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(
        (el) =>
          el &&
          !el.disabled &&
          el.getAttribute("aria-disabled") !== "true" &&
          !el.classList.contains("disabled")
      );
  },

  // Ptero sidebar collapse is not implemented yet.
  collapseSidebar: () => false,
};
