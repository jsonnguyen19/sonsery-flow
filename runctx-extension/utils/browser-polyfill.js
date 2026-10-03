// ============================================================
// BROWSER POLYFILL (Firefox only)
// ============================================================
// Firefox exposes `browser.*` (Promise-native) AND a legacy `chrome.*`
// (callback-based). The extension code uses `await chrome.x.y()` everywhere,
// which works on Chrome (MV3 chrome.* returns Promises) but fails on Firefox
// (legacy chrome.* is callback-only).
//
// This file aliases `chrome` -> `browser` on Firefox so every awaited call
// becomes Promise-native. It is loaded ONLY on Firefox (via
// manifest.firefox.json) — Chrome never sees this file.
(function () {
  "use strict";

  const g = typeof globalThis !== "undefined" ? globalThis : self;

  const hasBrowser = typeof g.browser !== "undefined" && g.browser && g.browser.runtime;
  const hasChrome = typeof g.chrome !== "undefined" && g.chrome && g.chrome.runtime;

  // Firefox (with or without a chrome shim): prefer `browser` for Promise
  // support. We expose it under `chrome` so the extension code is uniform.
  if (hasBrowser) {
    try {
      g.chrome = g.browser;
    } catch {
      try {
        Object.defineProperty(g, "chrome", {
          configurable: true,
          get() {
            return g.browser;
          },
        });
      } catch {
        // Give up silently — call sites already handle missing APIs.
      }
    }
  }

  // ---------- Callback-compatibility shim ----------
  // The extension code (written for Chrome MV3) calls several runtime APIs
  // with a trailing callback, e.g.:
  //
  //     chrome.runtime.sendMessage(msg, (res) => { ... })
  //     chrome.tabs.sendMessage(tabId, msg, (res) => { ... })
  //     chrome.tabs.query(query, (tabs) => { ... })
  //
  // Chrome MV3 supports both the callback form AND the Promise form.
  // Firefox's `browser.*` is Promise-ONLY: passing a callback is silently
  // ignored, so the caller's Promise wrapper (in http-bridge.js etc.) never
  // resolves and the result watcher stalls — the classic "sometimes the result
  // never arrives" bug on Firefox.
  //
  // We fix this WITHOUT touching Chrome code: wrap the Promise-native APIs so
  // that if the LAST argument is a function, we call the Promise and invoke
  // that callback in Chrome's (res, lastError-like) style.
  function wrapCallbackStyleAsync(target, methodName) {
    if (!target || typeof target[methodName] !== "function") return;
    const original = target[methodName].bind(target);
    target[methodName] = function wrapped(...args) {
      const last = args[args.length - 1];
      const hasCallback = typeof last === "function";
      if (!hasCallback) {
        // Promise form — pass straight through.
        return original(...args);
      }
      const callback = args.pop();
      return original(...args)
        .then((result) => callback(result))
        .catch((err) => {
          // Mimic Chrome's runtime.lastError contract: populate it so callers
          // that check `chrome.runtime.lastError` see something truthy, then
          // still invoke the callback with undefined.
          try {
            const rt = g.chrome && g.chrome.runtime;
            if (rt) {
              rt.lastError = err ? { message: String((err && err.message) || err) } : undefined;
              if (rt.lastError) {
                setTimeout(() => {
                  if (rt.lastError) rt.lastError = undefined;
                }, 0);
              }
            }
          } catch {
            /* ignore */
          }
          callback(undefined);
        });
    };
  }

  if (hasBrowser) {
    const br = g.browser;
    // runtime.sendMessage: (message, options?, callback?)
    wrapCallbackStyleAsync(br.runtime, "sendMessage");
    // tabs.sendMessage: (tabId, message, options?, callback?)
    wrapCallbackStyleAsync(br.tabs, "sendMessage");
    // tabs.query: (queryInfo, callback?)
    wrapCallbackStyleAsync(br.tabs, "query");
    // storage.local.get/set/remove: (keys?, callback?) — callers may use
    // either form; wrapping keeps both working.
    if (br.storage && br.storage.local) {
      wrapCallbackStyleAsync(br.storage.local, "get");
      wrapCallbackStyleAsync(br.storage.local, "set");
      wrapCallbackStyleAsync(br.storage.local, "remove");
    }
  }

  g.__RUNCTX_BROWSER__ = {
    isFirefox: hasBrowser,
    hasSidePanel: Boolean(hasChrome && g.chrome && g.chrome.sidePanel),
    hasSidebarAction: Boolean(hasBrowser && g.browser && g.browser.sidebarAction),
  };
})();
