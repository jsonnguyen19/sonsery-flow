// ============================================================
// LICENSE GATE — UNIT TESTS
// ============================================================
// Tests the logic in services/license-gate.js:
//   - isBlocked() by status (active/expired = run, invalid/unlicensed = block)
//   - shouldNotifyBlocked() returns true only once per "session"
//   - storage.onChanged updates the cache and resets the notified flag
//   - before hydration -> never blocked (conservative)
//
// How to run: load license-gate.js in Node with a chrome.* stub
// (the chrome API is not available in Node). The source file is an IIFE
// that attaches to `window.__RUNCTX__.LicenseGate`, so the test only needs
// to fake `window` + `chrome`.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(__dirname, "..", "license-gate.js");

// Minimal chrome.storage stub with onChanged listener registry.
function makeChrome(initial = {}) {
  const store = { ...initial };
  const listeners = [];
  return {
    storage: {
      local: {
        get: vi.fn(async (keys) => {
          const out = {};
          for (const k of keys) if (k in store) out[k] = store[k];
          return out;
        }),
        set: vi.fn(async (obj) => Object.assign(store, obj)),
        remove: vi.fn(async (keys) => {
          for (const k of keys) delete store[k];
        }),
      },
      onChanged: {
        addListener: (fn) => listeners.push(fn),
      },
    },
    _emitChange(changes, area = "local") {
      for (const fn of listeners) fn(changes, area);
    },
    _store: store,
  };
}

// Load the IIFE with a fresh window + chrome. Returns the LicenseGate API.
function loadGate(chromeStub) {
  const src = readFileSync(SRC_PATH, "utf8");
  const windowStub = {};
  // eslint-disable-next-line no-new-func
  const fn = new Function("window", "chrome", src + "\n//# sourceURL=license-gate.js");
  fn(windowStub, chromeStub);
  return windowStub.__RUNCTX__.LicenseGate;
}

// Small helper to flush microtasks (hydrate() is async).
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("license-gate", () => {
  let chromeStub;
  let gate;

  beforeEach(() => {
    chromeStub = makeChrome();
    gate = loadGate(chromeStub);
  });

  it("does NOT block before hydration (conservative)", () => {
    expect(gate.isBlocked()).toBe(false);
  });

  it("blocks when unlicensed (no key in storage)", async () => {
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(true);
    expect(gate.reason()).toMatch(/No license key/i);
  });

  it("blocks when status is invalid", async () => {
    chromeStub = makeChrome({ license: { key: "SF-PR-x", status: "invalid" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(true);
    expect(gate.reason()).toMatch(/invalid/i);
  });

  it("does NOT block when status is active", async () => {
    chromeStub = makeChrome({ license: { key: "SF-PR-x", status: "active" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(false);
  });

  it("does NOT block when status is expired (maintenance, key still valid)", async () => {
    chromeStub = makeChrome({ license: { key: "SF-MT-x", status: "expired" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(false);
  });

  it("BLOCKS when status is stale (offline grace exhausted)", async () => {
    chromeStub = makeChrome({ license: { key: "SF-MT-x", status: "stale" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(true);
    expect(gate.reason()).toMatch(/14 days/i);
  });

  it("treats status-less key as unlicensed (blocked)", async () => {
    chromeStub = makeChrome({ license: { key: "SF-PR-x" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(true);
  });

  it("shouldNotifyBlocked returns true only once per session", async () => {
    gate.init();
    await flush();
    expect(gate.shouldNotifyBlocked()).toBe(true);
    expect(gate.shouldNotifyBlocked()).toBe(false);
    expect(gate.shouldNotifyBlocked()).toBe(false);
  });

  it("storage.onChanged updates cache in real time", async () => {
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(true);

    chromeStub._emitChange({
      license: { newValue: { key: "SF-PR-x", status: "active" } },
    });
    expect(gate.isBlocked()).toBe(false);
  });

  it("storage.onChanged resets the notified flag", async () => {
    gate.init();
    await flush();
    expect(gate.shouldNotifyBlocked()).toBe(true);
    expect(gate.shouldNotifyBlocked()).toBe(false);

    chromeStub._emitChange({
      license: { newValue: { key: "SF-PR-x", status: "invalid" } },
    });
    // After a license change the user should be told again.
    expect(gate.shouldNotifyBlocked()).toBe(true);
  });

  it("ignores onChanged from other areas (sync)", async () => {
    chromeStub = makeChrome({ license: { key: "SF-PR-x", status: "active" } });
    gate = loadGate(chromeStub);
    gate.init();
    await flush();
    expect(gate.isBlocked()).toBe(false);

    chromeStub._emitChange({ license: { newValue: null } }, "sync");
    // sync area -> cache untouched, still active
    expect(gate.isBlocked()).toBe(false);
  });
});
