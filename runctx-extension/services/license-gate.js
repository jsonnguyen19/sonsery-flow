/* ============================================================
 * LICENSE GATE — shared runtime check for content scripts
 * ============================================================
 *
 * Reads the `license` key from chrome.storage.local and exposes a
 * synchronous `isBlocked()` predicate backed by a cached value.
 *
 * Rules:
 *   active     -> NOT blocked (run normally)
 *   expired    -> NOT blocked (maintenance expired, key still valid)
 *   stale      -> BLOCKED (offline grace exhausted — could not confirm the
 *                 key with the server for too long; treated like invalid)
 *   invalid    -> BLOCKED
 *   unlicensed -> BLOCKED (Pro build requires a key)
 *
 * The cache is hydrated once at startup and kept in sync via
 * chrome.storage.onChanged. This avoids a storage read on every
 * payload/result tick (poll runs every ~700ms).
 *
 * Loaded via importScripts in the content script bundle (content.js)
 * and referenced through `window.__RUNCTX__.LicenseGate`.
 */

(function () {
  "use strict";

  const STORAGE_KEY = "license";
  const BLOCKED_STATUSES = new Set(["invalid", "unlicensed", "stale"]);

  // Cached license object (null = unlicensed).
  let _license = null;
  let _hydrated = false;
  let _notifiedThisSession = false;

  function statusOf(license) {
    if (!license || !license.key) return "unlicensed";
    return license.status || "unlicensed";
  }

  function computeBlocked(license) {
    return BLOCKED_STATUSES.has(statusOf(license));
  }

  function isBlocked() {
    // Before hydration, be conservative: do NOT block (avoid breaking
    // content scripts that start their tick before the first read resolves).
    if (!_hydrated) return false;
    return computeBlocked(_license);
  }

  function reason() {
    const st = statusOf(_license);
    if (st === "invalid") return "License key is invalid. Update it in Settings.";
    if (st === "unlicensed") return "No license key. Activate one in Settings to run automation.";
    if (st === "stale")
      return "License could not be verified for over 14 days. Reconnect to restore automation.";
    return "";
  }

  async function hydrate() {
    try {
      const data = await chrome.storage.local.get([STORAGE_KEY]);
      _license = data?.[STORAGE_KEY] || null;
    } catch {
      _license = null;
    }
    _hydrated = true;
    return _license;
  }

  function init() {
    if (typeof chrome === "undefined" || !chrome?.storage?.onChanged) return;
    // Hydrate once, then keep in sync.
    hydrate();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (!(STORAGE_KEY in changes)) return;
      _license = changes[STORAGE_KEY].newValue || null;
      _hydrated = true;
      // Reset the "notified" flag whenever the license changes so the
      // user sees a fresh toast after fixing / breaking the key.
      _notifiedThisSession = false;
    });
  }

  // Returns true the FIRST time the gate blocks in this session, then false.
  // Used to fire a single toast instead of spamming every tick.
  function shouldNotifyBlocked() {
    if (_notifiedThisSession) return false;
    _notifiedThisSession = true;
    return true;
  }

  window.__RUNCTX__ = window.__RUNCTX__ || {};
  window.__RUNCTX__.LicenseGate = {
    init,
    isBlocked,
    reason,
    shouldNotifyBlocked,
  };
})();
