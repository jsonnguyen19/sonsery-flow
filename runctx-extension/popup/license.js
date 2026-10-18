/* ============================================================
 * LICENSE — Key management (tab Settings)
 * ============================================================
 *
 * Currently SIMULATED. No real backend.
 * Swap `SIMULATE` -> `false` + fill `VALIDATE_URL` when the real API is ready.
 *
 * State shape (chrome.storage.local key = "license"):
 *   {
 *     key: "SF-PR-xxxx-xxxx",
 *     instanceId: "uuid-v4-per-machine",
 *     status: "active" | "expired" | "stale" | "invalid" | "unlicensed",
 *     lastCheck: 1234567890000,
 *     expiresAt: null | 1234567890000,
 *     activatedAt: 1234567890000
 *   }
 *
 * Status semantics:
 *   active     -> valid, running
 *   expired    -> maintenance expired but the key is still valid (runs)
 *   stale      -> could not be verified with the server for too long (blocks)
 *   invalid    -> rejected / revoked (blocks)
 *   unlicensed -> no key stored (blocks)
 *
 * Key prefixes:
 *   SF-PR-  Pro lifetime
 *   SF-MT-  Maintenance (1 year expiry)
 *   SF-POC- Demo/test (30-90 days)
 *
 * Offline grace: 14 days without a successful check -> status = stale (blocked).
 */

(function () {
  "use strict";

  const STORAGE_KEY = "license";
  const INSTANCE_KEY = "license_instance_id";
  const GRACE_DAYS = 14;
  const CHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

  // --- Simulate switch ----------------------------------------
  // When real API is ready:
  //   1. set SIMULATE = false
  //   2. set VALIDATE_URL / ACTIVATE_URL / DEACTIVATE_URL
  const SIMULATE = true;
  const ACTIVATE_URL = "";
  const VALIDATE_URL = "";
  const DEACTIVATE_URL = "";
  // ------------------------------------------------------------

  const PREFIX_EXPIRY_DAYS = {
    "SF-PR-": null, // lifetime
    "SF-MT-": 365, // 1 year
    "SF-POC-": 60, // demo, mid of 30-90
  };

  function log(...args) {
    try {
      console.log("[license]", ...args);
    } catch {
      /* noop */
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function now() {
    return Date.now();
  }

  function uuid() {
    try {
      if (crypto?.randomUUID) return crypto.randomUUID();
    } catch {
      /* noop */
    }
    // Fallback (not cryptographic — fine for a machine id)
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // Cached promise so concurrent callers never race to create 2 different ids.
  let _instanceIdPromise = null;

  function getInstanceId() {
    if (_instanceIdPromise) return _instanceIdPromise;
    _instanceIdPromise = (async () => {
      const data = await chrome.storage.local.get([INSTANCE_KEY]);
      let id = data?.[INSTANCE_KEY];
      if (!id) {
        id = uuid();
        await chrome.storage.local.set({ [INSTANCE_KEY]: id });
      }
      return id;
    })();
    return _instanceIdPromise;
  }

  async function readLicense() {
    const data = await chrome.storage.local.get([STORAGE_KEY]);
    return data?.[STORAGE_KEY] || null;
  }

  async function writeLicense(obj) {
    if (obj === null) {
      await chrome.storage.local.remove([STORAGE_KEY]);
    } else {
      await chrome.storage.local.set({ [STORAGE_KEY]: obj });
    }
  }

  // --- Key format helpers ------------------------------------

  function detectPrefix(key) {
    if (typeof key !== "string") return null;
    const upper = key.trim().toUpperCase();
    for (const p of Object.keys(PREFIX_EXPIRY_DAYS)) {
      if (upper.startsWith(p)) return p;
    }
    return null;
  }

  function formatKeyHint(key) {
    if (!key) return "";
    const s = String(key);
    if (s.length <= 10) return s;
    return `${s.slice(0, 6)}••••${s.slice(-4)}`;
  }

  function formatDate(ts) {
    if (!ts) return "—";
    try {
      return new Date(ts).toLocaleDateString();
    } catch {
      return "—";
    }
  }

  // --- Simulated backend -------------------------------------

  async function simulateActivate(key) {
    const prefix = detectPrefix(key);
    // Simulate a short network delay
    await new Promise((r) => setTimeout(r, 500));

    if (!prefix) {
      return { ok: false, status: "invalid", reason: "Unknown key prefix" };
    }

    const expiryDays = PREFIX_EXPIRY_DAYS[prefix];
    const activatedAt = now();
    const expiresAt = expiryDays ? activatedAt + expiryDays * 24 * 60 * 60 * 1000 : null;

    // POC keys expire fast; mark expired if already past (can't happen on fresh activate)
    return {
      ok: true,
      status: "active",
      activatedAt,
      expiresAt,
      lastCheck: activatedAt,
    };
  }

  async function simulateValidate(license) {
    await new Promise((r) => setTimeout(r, 300));
    if (!license?.key) return { ok: false, status: "unlicensed" };

    const prefix = detectPrefix(license.key);
    if (!prefix) return { ok: false, status: "invalid" };

    const lastCheck = now();
    let status = "active";
    if (license.expiresAt && lastCheck > license.expiresAt) status = "expired";

    return { ok: true, status, lastCheck };
  }

  // --- Real backend stubs (ready for swap) -------------------

  async function realActivate(key) {
    const instanceId = await getInstanceId();
    const res = await fetch(ACTIVATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ license_key: key, instance_name: instanceId }),
    });
    if (!res.ok) return { ok: false, status: "invalid", reason: `HTTP ${res.status}` };
    const data = await res.json();
    return {
      ok: true,
      status: data?.license_key?.status || "active",
      activatedAt: now(),
      expiresAt: data?.license_key?.expires_at ? Date.parse(data.license_key.expires_at) : null,
      lastCheck: now(),
    };
  }

  async function realValidate(license) {
    let res;
    try {
      const instanceId = await getInstanceId();
      res = await fetch(VALIDATE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ license_key: license.key, instance_id: instanceId }),
      });
    } catch {
      // Network error -> let the caller apply the offline grace period.
      return { ok: false, reason: "network" };
    }
    if (!res.ok) {
      // Server responded but rejected / errored.
      // 5xx and transient statuses (408 timeout, 425 too-early, 429 rate
      // limit) are treated as network-ish -> the caller applies grace.
      // Only 401/403/404/422 mean the key itself is rejected -> hard invalid.
      if (res.status >= 500) return { ok: false, reason: "network" };
      if ([408, 425, 429].includes(res.status)) return { ok: false, reason: "network" };
      if ([401, 403, 404, 422].includes(res.status))
        return { ok: false, status: "invalid", reason: "invalid" };
      // Any other unexpected status: be conservative, treat as network.
      return { ok: false, reason: "network" };
    }
    const data = await res.json();
    return {
      ok: true,
      status: data?.valid ? "active" : "invalid",
      lastCheck: now(),
      expiresAt: data?.license_key?.expires_at
        ? Date.parse(data.license_key.expires_at)
        : license.expiresAt,
    };
  }

  async function realDeactivate(license) {
    const instanceId = await getInstanceId();
    try {
      await fetch(DEACTIVATE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ license_key: license.key, instance_id: instanceId }),
      });
    } catch (e) {
      log("deactivate failed (ignored):", e);
    }
  }

  // --- Public API --------------------------------------------

  async function activateKey(rawKey) {
    const key = String(rawKey || "").trim();
    if (!key) return { ok: false, status: "unlicensed", reason: "Empty key" };

    const result = SIMULATE ? await simulateActivate(key) : await realActivate(key);
    if (!result.ok) {
      const invalid = {
        key,
        instanceId: await getInstanceId(),
        status: result.status || "invalid",
        lastCheck: now(),
        expiresAt: null,
        activatedAt: null,
        reason: result.reason || null,
      };
      await writeLicense(invalid);
      return invalid;
    }

    const license = {
      key,
      instanceId: await getInstanceId(),
      status: result.status,
      lastCheck: result.lastCheck || now(),
      expiresAt: result.expiresAt ?? null,
      activatedAt: result.activatedAt || now(),
      reason: null,
    };
    await writeLicense(license);
    return license;
  }

  async function validateKey() {
    const license = await readLicense();
    if (!license?.key) return null;

    const result = SIMULATE ? await simulateValidate(license) : await realValidate(license);
    if (!result.ok) {
      // Hard invalid (server said no, or key malformed) -> set invalid immediately.
      if (result.reason === "invalid") {
        const updated = { ...license, status: "invalid" };
        await writeLicense(updated);
        return updated;
      }
      // Network / server error -> offline grace check.
      // Within grace: keep the old status (the key stays usable).
      // Beyond grace: mark 'stale' (NOT 'expired') so the gate blocks it —
      // an unconfirmed key must not keep running automation indefinitely.
      const last = license.lastCheck || 0;
      const ageDays = (now() - last) / (24 * 60 * 60 * 1000);
      if (ageDays > GRACE_DAYS) {
        const updated = { ...license, status: "stale" };
        await writeLicense(updated);
        return updated;
      }
      return license; // keep old status within grace
    }

    const updated = {
      ...license,
      status: result.status,
      lastCheck: result.lastCheck || now(),
      expiresAt: result.expiresAt ?? license.expiresAt,
    };
    await writeLicense(updated);
    return updated;
  }

  async function deactivateKey() {
    const license = await readLicense();
    if (license?.key && !SIMULATE) {
      await realDeactivate(license);
    }
    await writeLicense(null);
    return null;
  }

  // --- UI ----------------------------------------------------

  function statusBadge(status) {
    const map = {
      active: { cls: "license-badge is-active", text: "Active" },
      expired: { cls: "license-badge is-expired", text: "Maintenance expired" },
      stale: { cls: "license-badge is-expired", text: "Unverified" },
      invalid: { cls: "license-badge is-invalid", text: "Invalid key" },
      unlicensed: { cls: "license-badge is-unlicensed", text: "Not activated" },
    };
    return map[status] || map.unlicensed;
  }

  function renderLicenseUI(license) {
    const inputRow = $("licenseInputRow");
    const statusRow = $("licenseStatusRow");
    const input = $("licenseKeyInput");
    const activateBtn = $("licenseActivateBtn");
    const deactivateBtn = $("licenseDeactivateBtn");
    const statusEl = $("licenseStatusText");
    const keyHintEl = $("licenseKeyHint");
    const metaEl = $("licenseMeta");
    const unlicensedHint = $("licenseUnlicensedHint");

    if (!inputRow || !statusRow) return;

    const hasKey = !!(license && license.key);

    // Input row: show when unlicensed or invalid (to allow re-entry)
    const showInput = !hasKey || license.status === "invalid";
    inputRow.style.display = showInput ? "" : "none";
    statusRow.style.display = showInput ? "none" : "";

    // Extra hint under the input when no key is stored at all.
    if (unlicensedHint) {
      const showUnlicensedHint = !hasKey;
      unlicensedHint.style.display = showUnlicensedHint ? "" : "none";
    }

    if (showInput) {
      if (input && license?.key && !input.value) input.value = license.key;
      if (activateBtn) activateBtn.disabled = false;
      if (statusEl) {
        if (license?.status === "invalid") {
          statusEl.innerHTML =
            '<span style="color:var(--danger,#e06c6c)">Invalid key — check and try again.</span>';
        } else {
          // No key stored yet: the #licenseUnlicensedHint below the input is the
          // primary signal (action-oriented), so keep the status line empty here
          // to avoid duplicating the same message in two places.
          statusEl.textContent = "";
        }
      }
      return;
    }

    // Status row
    const badge = statusBadge(license.status);
    if (keyHintEl) keyHintEl.textContent = formatKeyHint(license.key);
    if (statusEl) {
      statusEl.innerHTML = `<span class="${badge.cls}">${badge.text}</span>`;
    }
    if (metaEl) {
      const parts = [];
      if (license.status === "expired") {
        parts.push("Pro still usable — auto-update disabled.");
      }
      if (license.status === "stale") {
        parts.push("Reconnect to verify. Automation is paused.");
      }
      if (license.expiresAt) parts.push(`Expires ${formatDate(license.expiresAt)}`);
      parts.push(`Last check ${formatDate(license.lastCheck)}`);
      metaEl.textContent = parts.join(" · ");
    }
    if (deactivateBtn) deactivateBtn.disabled = false;
  }

  async function handleActivate() {
    const input = $("licenseKeyInput");
    const activateBtn = $("licenseActivateBtn");
    const statusEl = $("licenseStatusText");
    if (!input) return;

    const key = input.value.trim();
    if (!key) {
      if (statusEl)
        statusEl.innerHTML = '<span style="color:var(--danger,#e06c6c)">Enter a key first.</span>';
      return;
    }

    if (activateBtn) activateBtn.disabled = true;
    if (statusEl) statusEl.textContent = "Activating…";

    const license = await activateKey(key);
    renderLicenseUI(license);
    window.__RUNCTX_POPUP__?.refreshAnalytics?.();
  }

  async function handleDeactivate() {
    if (!confirm("Deactivate this machine? The key stays valid on other machines.")) return;
    await deactivateKey();
    const input = $("licenseKeyInput");
    if (input) input.value = "";
    renderLicenseUI(null);
    window.__RUNCTX_POPUP__?.refreshAnalytics?.();
  }

  async function initLicenseUI() {
    const activateBtn = $("licenseActivateBtn");
    const deactivateBtn = $("licenseDeactivateBtn");

    if (activateBtn) activateBtn.addEventListener("click", handleActivate);
    if (deactivateBtn) deactivateBtn.addEventListener("click", handleDeactivate);

    // Keep the license section in sync if another context (or another popup
    // instance) changes the stored license while this popup is open.
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes[STORAGE_KEY]) return;
        renderLicenseUI(changes[STORAGE_KEY].newValue || null);
        window.__RUNCTX_POPUP__?.refreshAnalytics?.();
      });
    } catch {
      /* storage.onChanged unavailable — ignore */
    }

    const input = $("licenseKeyInput");
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleActivate();
        }
      });
    }

    const license = await readLicense();
    renderLicenseUI(license);

    // Background periodic validate (best-effort; harmless when no key)
    if (license?.key) {
      const age = now() - (license.lastCheck || 0);
      if (age > CHECK_INTERVAL_MS) {
        const updated = await validateKey();
        if (updated) renderLicenseUI(updated);
      }
    }
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.initLicenseUI = initLicenseUI;
})();
