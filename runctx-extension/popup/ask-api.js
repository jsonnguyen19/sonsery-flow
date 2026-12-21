/* ============================================================
 * ASK API — config UI (tab Settings)
 * ============================================================
 *
 * Writes chrome.storage.local keys consumed by ask-bridge.js:
 *   - askApiEnabled : boolean
 *   - askApiUrl     : ws://... (default ws://127.0.0.1:8791/ext, the WS listener)
 *   - askApiToken   : ext token from ask-api/.state/ext-token
 *
 * ask-bridge.js watches chrome.storage.onChanged and reconnects on change.
 */

(function () {
  "use strict";

  const DEFAULT_URL = "ws://127.0.0.1:8791/ext";
  const KEYS = ["askApiEnabled", "askApiUrl", "askApiToken"];

  function $(id) {
    return document.getElementById(id);
  }

  async function loadConfig() {
    try {
      const state = await chrome.storage.local.get(KEYS);
      const enabledEl = $("askApiEnabled");
      const urlEl = $("askApiUrlInput");
      const tokenEl = $("askApiTokenInput");
      if (enabledEl) enabledEl.checked = Boolean(state.askApiEnabled);
      if (urlEl && !urlEl.value) urlEl.value = state.askApiUrl || DEFAULT_URL;
      if (tokenEl && !tokenEl.value && typeof state.askApiToken === "string") {
        tokenEl.value = state.askApiToken;
      }
    } catch {
      /* noop */
    }
  }

  async function saveConfig() {
    const enabledEl = $("askApiEnabled");
    const urlEl = $("askApiUrlInput");
    const tokenEl = $("askApiTokenInput");
    const patch = {
      askApiEnabled: Boolean(enabledEl?.checked),
      askApiUrl: (urlEl?.value || "").trim() || DEFAULT_URL,
      askApiToken: (tokenEl?.value || "").trim(),
    };
    try {
      await chrome.storage.local.set(patch);
    } catch {
      /* noop */
    }
  }

  async function clearConfig() {
    try {
      await chrome.storage.local.set({ askApiEnabled: false, askApiToken: "" });
      const enabledEl = $("askApiEnabled");
      const tokenEl = $("askApiTokenInput");
      if (enabledEl) enabledEl.checked = false;
      if (tokenEl) tokenEl.value = "";
    } catch {
      /* noop */
    }
  }

  function bindUI() {
    const enabledEl = $("askApiEnabled");
    const saveBtn = $("askApiSave");
    const clearBtn = $("askApiClear");
    const tokenEl = $("askApiTokenInput");

    if (enabledEl) enabledEl.addEventListener("change", saveConfig);
    if (saveBtn) saveBtn.addEventListener("click", saveConfig);
    if (clearBtn) clearBtn.addEventListener("click", clearConfig);
    if (tokenEl) {
      tokenEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveConfig();
        }
      });
    }
  }

  function init() {
    if (!document.getElementById("askApiTokenInput")) return;
    bindUI();
    loadConfig();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.askApi = { loadConfig, saveConfig, clearConfig, DEFAULT_URL };
})();
