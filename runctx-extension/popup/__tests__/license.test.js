// ============================================================
// license.test.js — vitest
// ============================================================
// Covers the Settings-tab license UI in popup/license.js:
//   - renderLicenseUI() toggles #licenseInputRow / #licenseStatusRow and the
//     #licenseUnlicensedHint based on the stored license.
//   - No key stored  -> input row visible, hint visible, status line EMPTY
//     (the hint is the single signal, no duplicated badge).
//   - invalid key    -> input row visible, hint hidden, red "Invalid key" line.
//   - active/expired -> input row hidden, status row visible, hint hidden,
//     key hint + status badge rendered.
//   - storage.onChanged -> re-renders when the `license` key changes.
//   - initLicenseUI() wires the activate button (empty input -> error).
//
// license.js is a browser IIFE that attaches to window.__RUNCTX_POPUP__, so it
// is loaded with vm into a sandbox that fakes chrome.storage + the handful of
// DOM nodes the UI touches.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { describe, it, expect } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(__dirname, "..", "license.js");
const SRC = readFileSync(SRC_PATH, "utf8");

// A DOM node stub with only the surface license.js touches.
function makeEl(id) {
  return {
    id,
    style: { display: "" },
    _innerHTML: "",
    _textContent: "",
    value: "",
    disabled: false,
    _handlers: {},
    get innerHTML() {
      return this._innerHTML;
    },
    set innerHTML(v) {
      this._innerHTML = v;
      this._textContent = v;
    },
    get textContent() {
      return this._textContent;
    },
    set textContent(v) {
      this._textContent = v;
      this._innerHTML = v;
    },
    addEventListener(ev, cb) {
      this._handlers[ev] = cb;
    },
  };
}

function makeSandbox({ storageBacking = {} } = {}) {
  const store = { ...storageBacking };
  const listeners = [];
  const state = { sets: [], removes: [], confirms: 0, confirmResult: true };

  // Elements the license UI resolves by id. Keep a stable registry so tests can
  // inspect style.display / innerHTML after a render.
  const els = {
    licenseInputRow: makeEl("licenseInputRow"),
    licenseStatusRow: makeEl("licenseStatusRow"),
    licenseKeyInput: makeEl("licenseKeyInput"),
    licenseActivateBtn: makeEl("licenseActivateBtn"),
    licenseDeactivateBtn: makeEl("licenseDeactivateBtn"),
    licenseStatusText: makeEl("licenseStatusText"),
    licenseKeyHint: makeEl("licenseKeyHint"),
    licenseMeta: makeEl("licenseMeta"),
    licenseUnlicensedHint: makeEl("licenseUnlicensedHint"),
  };

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) {
          state.sets.push({ ...obj });
          Object.assign(store, obj);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          state.removes.push(list);
          for (const k of list) delete store[k];
        },
      },
      onChanged: {
        addListener(fn) {
          listeners.push(fn);
        },
      },
    },
  };

  const sandbox = {
    chrome,
    console: { log: () => {} },
    // Deterministic instance id so assertions are stable.
    crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000000" },
    setTimeout: (fn) => {
      try {
        fn();
      } catch {
        /* noop */
      }
      return 0;
    },
    clearTimeout: () => {},
    confirm: () => {
      state.confirms += 1;
      return state.confirmResult;
    },
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.window.__RUNCTX_POPUP__ = {};

  // Emit a storage.onChanged event to every registered listener.
  sandbox._emitChange = (changes, area = "local") => {
    for (const fn of listeners) fn(changes, area);
  };
  sandbox._els = els;
  sandbox._state = state;
  sandbox._store = store;
  return sandbox;
}

function loadLicense(sandbox) {
  const context = vm.createContext(sandbox);
  vm.runInContext(SRC, context, { filename: "license.js" });
  return sandbox.window.__RUNCTX_POPUP__;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// Helper: run initLicenseUI() and wait for the async read/render to settle.
async function initWith(sandbox) {
  const api = loadLicense(sandbox);
  await api.initLicenseUI();
  await flush();
  return { api, els: sandbox._els };
}

describe("license UI — renderLicenseUI", () => {
  it("no key stored: shows input row + hint, status line empty", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);

    expect(els.licenseInputRow.style.display).toBe("");
    expect(els.licenseStatusRow.style.display).toBe("none");
    expect(els.licenseUnlicensedHint.style.display).toBe("");
    // Hint is the single signal — no duplicated status badge.
    expect(els.licenseStatusText.textContent).toBe("");
    expect(els.licenseStatusText.innerHTML).toBe("");
  });

  it("invalid key: shows input row + red error, hint hidden", async () => {
    // lastCheck=now so initLicenseUI() skips validateKey() (which would
    // re-derive status via simulateValidate and flip invalid -> active).
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-PR-x", status: "invalid", lastCheck: Date.now() },
      },
    });
    const { els } = await initWith(sandbox);

    expect(els.licenseInputRow.style.display).toBe("");
    expect(els.licenseStatusRow.style.display).toBe("none");
    // hasKey=true -> hint must be hidden even though the input row is shown.
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
    expect(els.licenseStatusText.innerHTML).toMatch(/Invalid key/i);
  });

  it("active key: shows status row with badge, hint hidden", async () => {
    // lastCheck=now so initLicenseUI() does NOT trigger validateKey() (which
    // would re-derive status via simulateValidate).
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-PR-1234-5678", status: "active", lastCheck: Date.now() },
      },
    });
    const { els } = await initWith(sandbox);

    expect(els.licenseInputRow.style.display).toBe("none");
    expect(els.licenseStatusRow.style.display).toBe("");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
    expect(els.licenseStatusText.innerHTML).toMatch(/Active/);
    // Key longer than 10 chars -> masked with bullets.
    expect(els.licenseKeyHint.textContent).toContain("••••");
  });

  it("expired key: status row visible, hint hidden", async () => {
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-MT-1234-5678", status: "expired", lastCheck: Date.now() },
      },
    });
    const { els } = await initWith(sandbox);

    expect(els.licenseInputRow.style.display).toBe("none");
    expect(els.licenseStatusRow.style.display).toBe("");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
    expect(els.licenseStatusText.innerHTML).toMatch(/Maintenance expired/);
  });

  it("storage.onChanged re-renders on license change (unlicensed -> active)", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);

    expect(els.licenseUnlicensedHint.style.display).toBe("");

    sandbox._emitChange({
      license: { newValue: { key: "SF-PR-1234-5678", status: "active" } },
    });

    expect(els.licenseInputRow.style.display).toBe("none");
    expect(els.licenseStatusRow.style.display).toBe("");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
  });

  it("storage.onChanged ignores non-license keys and other areas", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);
    const before = els.licenseUnlicensedHint.style.display;

    sandbox._emitChange({ somethingElse: { newValue: 1 } });
    sandbox._emitChange({ license: { newValue: { key: "SF-PR-x", status: "active" } } }, "sync");

    // Untouched by unrelated changes.
    expect(els.licenseUnlicensedHint.style.display).toBe(before);
    expect(els.licenseInputRow.style.display).toBe("");
  });

  it("stale status: status row with 'Unverified' badge + reconnect meta", async () => {
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-MT-1234-5678", status: "stale", lastCheck: Date.now() },
      },
    });
    const { els } = await initWith(sandbox);

    expect(els.licenseInputRow.style.display).toBe("none");
    expect(els.licenseStatusRow.style.display).toBe("");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
    expect(els.licenseStatusText.innerHTML).toMatch(/Unverified/);
    expect(els.licenseMeta.textContent).toMatch(/Reconnect to verify/i);
  });

  it("storage.onChanged calls refreshAnalytics()", async () => {
    const sandbox = makeSandbox();
    // Spy exposed on the popup namespace, as stats.js would define it.
    let refreshCalls = 0;
    sandbox.window.__RUNCTX_POPUP__.refreshAnalytics = () => {
      refreshCalls += 1;
    };
    await initWith(sandbox);
    const callsAfterInit = refreshCalls;

    sandbox._emitChange({
      license: { newValue: { key: "SF-PR-1234-5678", status: "active" } },
    });

    // At least one extra call from the storage listener.
    expect(refreshCalls).toBeGreaterThan(callsAfterInit);
  });
});

describe("license UI — activate handler", () => {
  it("empty input: shows 'Enter a key first.' and does not call storage.set", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);

    els.licenseKeyInput.value = "   ";
    await els.licenseActivateBtn._handlers.click();

    expect(els.licenseStatusText.innerHTML).toMatch(/Enter a key first/i);
    expect(sandbox._state.sets.length).toBe(0);
  });

  it("valid key: activates, stores license, input row hides", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);

    els.licenseKeyInput.value = "SF-PR-1234-5678";
    await els.licenseActivateBtn._handlers.click();

    // activateKey() awaited inside handleActivate -> allow microtasks + timer.
    await flush();

    const stored = sandbox._store.license;
    expect(stored).toBeTruthy();
    expect(stored.key).toBe("SF-PR-1234-5678");
    expect(stored.status).toBe("active");
    expect(els.licenseInputRow.style.display).toBe("none");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
  });

  it("unknown prefix: stored as invalid, red error shown", async () => {
    const sandbox = makeSandbox();
    const { els } = await initWith(sandbox);

    els.licenseKeyInput.value = "WRONG-PREFIX";
    await els.licenseActivateBtn._handlers.click();
    await flush();

    expect(sandbox._store.license.status).toBe("invalid");
    expect(els.licenseStatusText.innerHTML).toMatch(/Invalid key/i);
    // hasKey=true -> hint stays hidden.
    expect(els.licenseUnlicensedHint.style.display).toBe("none");
  });

  it("deactivate: confirm -> storage cleared -> hint visible again", async () => {
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-PR-1234-5678", status: "active", lastCheck: Date.now() },
      },
    });
    const { els } = await initWith(sandbox);

    // Sanity: active state first.
    expect(els.licenseStatusRow.style.display).toBe("");
    expect(els.licenseUnlicensedHint.style.display).toBe("none");

    await els.licenseDeactivateBtn._handlers.click();
    await flush();

    expect(sandbox._state.confirms).toBe(1);
    expect(sandbox._store.license).toBeUndefined();
    expect(els.licenseInputRow.style.display).toBe("");
    expect(els.licenseStatusRow.style.display).toBe("none");
    expect(els.licenseUnlicensedHint.style.display).toBe("");
    // Input cleared after deactivate.
    expect(els.licenseKeyInput.value).toBe("");
  });

  it("deactivate: cancel confirm -> state untouched", async () => {
    const sandbox = makeSandbox({
      storageBacking: {
        license: { key: "SF-PR-1234-5678", status: "active", lastCheck: Date.now() },
      },
    });
    sandbox._state.confirmResult = false;
    const { els } = await initWith(sandbox);

    await els.licenseDeactivateBtn._handlers.click();
    await flush();

    expect(sandbox._state.confirms).toBe(1);
    expect(sandbox._store.license).toBeTruthy();
    expect(els.licenseStatusRow.style.display).toBe("");
  });
});
