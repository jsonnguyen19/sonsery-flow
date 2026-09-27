// ============================================================
// LICENSE CHECK (Pro) — background service worker
// ============================================================
// Owns the license state in chrome.storage.local and broadcasts plan
// changes. The popup and content scripts read the current plan from
// storage / via RUNCTX_GET_PLAN message; they never call LemonSqueezy
// directly.
//
// This file is loaded by background.js via `importScripts("services/
// license-check.js")`. The whole Pro license subsystem lives here so the
// free repo can drop a single import line + this file without touching
// background.js. See docs/split-3-workflow.md.

const LS_API = "https://api.lemonsqueezy.com/v1/licenses";
const CHECK_ALARM = "runctx-license-check";
const CHECK_INTERVAL_DAYS = 7;
const OFFLINE_GRACE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

// Register the periodic re-validation alarm once. chrome.alarms is not
// available on every channel (older MV3 dev builds) so guard it.
// Note: this module re-executes every time the service worker wakes up, so
// we must NOT call addListener unconditionally — that would stack a new
// listener per wake-up and re-fire initLicense N times per alarm.
if (chrome.alarms?.create) {
  chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_INTERVAL_DAYS * 24 * 60 });
}
if (chrome.alarms?.onAlarm && typeof initLicense === "function") {
  const _onAlarm = (alarm) => {
    if (alarm.name === CHECK_ALARM) initLicense();
  };
  // hasListener() takes the exact same function reference, which we cannot
  // guarantee across SW wake-ups. Use a global flag instead.
  if (!self.__RUNCTX_LICENSE_ALARM_BOUND__) {
    self.__RUNCTX_LICENSE_ALARM_BOUND__ = true;
    chrome.alarms.onAlarm.addListener(_onAlarm);
  }
}

// initLicense is triggered by:
//   - browser startup (onStartup)
//   - extension install (onInstalled reason === 'install')
//   - the periodic re-validation alarm
//   - explicit activate/deactivate from Settings
//
// It is deliberately NOT triggered on every extension reload: Chrome fires
// onInstalled with reason 'update' when the extension is reloaded from
// chrome://extensions, and running initLicense there would wipe a manually
// set currentPlan (e.g. when a developer toggles plan via DevTools console).
chrome.runtime.onStartup.addListener(initLicense);
chrome.runtime.onInstalled.addListener((details) => {
  if (details?.reason === "install") initLicense();
});

async function initLicense() {
  try {
    const { license, currentPlan } = await chrome.storage.local.get(["license", "currentPlan"]);
    if (!license?.key) {
      // No license stored. Do NOT force 'community' if a plan is already set
      // — that would overwrite a manually toggled currentPlan used for
      // dev/test (see popup/features.js). Only default to 'community' when
      // nothing has ever been set.
      if (!currentPlan) await setPlan("community");
      return;
    }
    await validateLicense(license.key, license.instanceId);
  } catch (e) {
    console.warn("initLicense failed:", e);
  }
}

async function validateLicense(key, instanceId) {
  try {
    const resp = await fetch(`${LS_API}/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ license_key: key, instance_id: instanceId }),
    });
    const data = await resp.json();

    if (data.valid) {
      await saveLicense(key, instanceId, "active", data.license_key?.expires_at || null);
      await setPlan("pro");
    } else {
      // Key revoked or invalid -> downgrade.
      await saveLicense(key, instanceId, "invalid", null);
      await setPlan("community");
    }
  } catch {
    // Offline — check grace period against last successful check.
    const { license } = await chrome.storage.local.get("license");
    const lastCheck = license?.lastCheck || 0;
    const inGrace = Date.now() - lastCheck < OFFLINE_GRACE_MS;
    const rawPlan = license?.plan || "community";
    const plan = rawPlan === "free" ? "community" : rawPlan;
    await setPlan(plan, !inGrace ? "offline-warning" : null);
  }
}

async function saveLicense(key, instanceId, status, expiresAt) {
  await chrome.storage.local.set({
    license: { key, instanceId, status, plan: "pro", lastCheck: Date.now(), expiresAt },
  });
}

async function setPlan(plan, warning = null) {
  await chrome.storage.local.set({ currentPlan: plan });
  // Broadcast to any open popup / content script. Best-effort: popup may
  // be closed which causes the promise to reject — swallow it.
  chrome.runtime.sendMessage({ type: "RUNCTX_PLAN_CHANGED", plan, warning }).catch(() => {});
}

// Message handlers live in their own listener so we don't touch the
// existing onMessage listeners in background.js (bridge + token tracking).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "RUNCTX_GET_PLAN") {
    chrome.storage.local.get("currentPlan").then(({ currentPlan }) => {
      // Normalize legacy 'free' value from older installs.
      const plan = currentPlan === "free" ? "community" : currentPlan || "community";
      sendResponse({ plan });
    });
    return true; // async response
  }

  if (msg?.type === "RUNCTX_LICENSE_ACTIVATE") {
    activateLicense(msg.key).then(sendResponse);
    return true;
  }

  if (msg?.type === "RUNCTX_LICENSE_DEACTIVATE") {
    deactivateLicense().then(sendResponse);
    return true;
  }
});

async function activateLicense(key) {
  const instanceId = crypto.randomUUID();
  try {
    const resp = await fetch(`${LS_API}/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        license_key: key,
        instance_name: `sonsery-flow-${navigator.platform}`,
      }),
    });
    const data = await resp.json();
    if (data.activated) {
      await saveLicense(key, data.instance?.id || instanceId, "active", null);
      await setPlan("pro");
      return { success: true };
    }
    return { success: false, error: data.error || "Activation failed" };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function deactivateLicense() {
  const { license } = await chrome.storage.local.get("license");
  if (!license?.key) return { success: true };
  try {
    await fetch(`${LS_API}/deactivate`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        license_key: license.key,
        instance_id: license.instanceId,
      }),
    });
  } catch {
    // best effort — clear locally regardless
  }
  await chrome.storage.local.remove("license");
  await setPlan("community");
  return { success: true };
}
