// ============================================================
// FIREFOX SHIM (loaded before background.js on Firefox only)
// ============================================================
// Minimal compatibility layer so the UNMODIFIED Chrome background.js runs on
// Firefox. This file is loaded ONLY on Firefox (see manifest.firefox.json).
//
// Two Chrome-only APIs are provided:
//
//   1. `importScripts()` — not available in a Firefox MV3 background script.
//      background.js calls it to pull in utils/speed-config.js and
//      services/role-manager.js. On Firefox those files are already loaded as
//      siblings (see background.scripts[] in manifest.firefox.json), so a
//      no-op is enough.
//
//   2. `chrome.sidePanel` — Firefox has no Side Panel API (it uses
//      `browser.sidebarAction`). We install a shim that accepts the calls
//      background.js makes. Opening the sidebar is wired via
//      action.onClicked -> sidebarAction.open().
(function () {
  "use strict";

  const g = typeof globalThis !== "undefined" ? globalThis : self;
  const browserNs = typeof g.browser !== "undefined" ? g.browser : null;
  if (!browserNs || !browserNs.runtime) return;

  const chromeNs = (g.chrome = g.chrome || {});

  // ---- 1. importScripts no-op ----
  if (typeof g.importScripts !== "function") {
    g.importScripts = function importScripts() {
      /* no-op on Firefox */
    };
  }

  // ---- 2. chrome.sidePanel shim ----
  if (!chromeNs.sidePanel) {
    chromeNs.sidePanel = {
      async setPanelBehavior() {
        return undefined;
      },
      async open() {
        if (browserNs.sidebarAction && browserNs.sidebarAction.open) {
          return browserNs.sidebarAction.open();
        }
        return undefined;
      },
      async setOptions() {
        return undefined;
      },
      async getOptions() {
        return {};
      },
      async getLayout() {
        return {};
      },
    };
  }

  // ---- 3. toolbar icon click -> open sidebar ----
  // Emulates Chrome sidePanel's openPanelOnActionClick. The action in
  // manifest.firefox.json has no default_popup, so onClicked fires.
  try {
    if (chromeNs.action && chromeNs.action.onClicked && browserNs.sidebarAction) {
      chromeNs.action.onClicked.addListener(() => {
        try {
          const ret = browserNs.sidebarAction.open();
          if (ret && typeof ret.catch === "function") {
            ret.catch((err) => console.error("sidebarAction.open failed:", err));
          }
        } catch (err) {
          console.error("sidebarAction.open threw:", err);
        }
      });
    }
  } catch {
    /* ignore */
  }

  g.__RUNCTX_FIREFOX_SHIM__ = true;
})();
