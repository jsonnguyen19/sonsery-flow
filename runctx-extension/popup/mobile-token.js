/* ============================================================
 * MOBILE REMOTE — Ext token management (tab Settings)
 * ============================================================
 *
 * Ô nhập ext-token cho mobile/server. Thay vì user phải vào DevTools
 * Application -> Local Storage -> thêm key `mobile_ext_token` thủ công,
 * chỉ cần dán token vào đây và bấm Save.
 *
 * Khi save/clear -> mobile-bridge.js (content script) nhận qua
 * chrome.storage.onChanged và tự reconnect.
 */

(function () {
  "use strict";

  const TOKEN_KEY = "mobile_ext_token";
  const WS_URL = "ws://127.0.0.1:8899/ext";

  function log(...args) {
    try {
      console.log("[mobile-token]", ...args);
    } catch {
      /* noop */
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function maskToken(t) {
    if (!t) return "";
    if (t.length <= 10) return t;
    return `${t.slice(0, 6)}…${t.slice(-4)}`;
  }

  async function loadToken() {
    try {
      const data = await chrome.storage.local.get([TOKEN_KEY]);
      const token = data?.[TOKEN_KEY];
      const input = $("mobileExtTokenInput");
      if (typeof token === "string" && token) {
        if (input && !input.value) input.value = token;
      }
    } catch (e) {
      log("load failed:", e);
    }
  }

  async function saveToken() {
    const input = $("mobileExtTokenInput");
    if (!input) return;
    const value = input.value.trim();
    if (!value) return;
    try {
      await chrome.storage.local.set({ [TOKEN_KEY]: value });
      log("saved token", maskToken(value));
    } catch (e) {
      log("save failed:", e);
    }
  }

  async function clearToken() {
    try {
      await chrome.storage.local.remove([TOKEN_KEY]);
      const input = $("mobileExtTokenInput");
      if (input) input.value = "";
      log("cleared token");
    } catch (e) {
      log("clear failed:", e);
    }
  }

  function bindUI() {
    const saveBtn = $("mobileExtTokenSave");
    const clearBtn = $("mobileExtTokenClear");
    const input = $("mobileExtTokenInput");
    if (saveBtn) saveBtn.addEventListener("click", saveToken);
    if (clearBtn) clearBtn.addEventListener("click", clearToken);
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveToken();
        }
      });
    }
  }

  function init() {
    if (!document.getElementById("mobileExtTokenInput")) return;
    bindUI();
    loadToken();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Expose để debug
  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.mobileToken = {
    loadToken,
    saveToken,
    clearToken,
    WS_URL,
  };
})();
