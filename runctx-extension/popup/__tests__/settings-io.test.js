// ============================================================
// settings-io.test.js — vitest
// ============================================================
// Covers popup/settings-io.js:
//   - Export:  fresh install / user override / partial envSettings merge.
//   - Import:  flat object, nested object, invalid JSON, empty, unknown keys,
//              customSkills via SkillStore, parsed.skills fallback.
//   - Guard:   SYNCABLE_KEYS never contains secret/runtime keys.
//
// settings-io.js is a browser script, so it is loaded with vm into a sandbox
// that fakes chrome.storage, document, URL, Blob, confirm, alert, console.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { describe, it, expect, vi } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(__dirname, "..", "settings-io.js");
const SRC = readFileSync(SRC_PATH, "utf8");

// Extract SYNCABLE_KEYS without executing the whole script (source-level guard).
const SYNCABLE_MATCH = SRC.match(/const SYNCABLE_KEYS = \[([^\]]+)\]/);
const SOURCE_SYNCABLE_KEYS = SYNCABLE_MATCH
  ? SYNCABLE_MATCH[1]
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""))
      .filter(Boolean)
  : [];

function makeSandbox({ storageBacking = {}, fileText = null, fileReadThrows = false } = {}) {
  const store = { ...storageBacking };
  const state = {
    confirmResult: true,
    toastCalls: [],
    storageSets: [],
    reloaded: false,
    importSkillsCalls: [],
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
          state.storageSets.push({ ...obj });
          Object.assign(store, obj);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) delete store[k];
        },
      },
    },
  };

  // Fake <input type="file"> that resolves to a fake File on click.
  const fakeFile =
    fileText === null
      ? null
      : {
          async text() {
            if (fileReadThrows) throw new Error("read failure");
            return fileText;
          },
        };

  const sandbox = {
    chrome,
    console: { log: () => {} },
    setTimeout: (fn) => {
      try {
        fn();
      } catch {
        /* noop */
      }
      return 0;
    },
    clearTimeout: () => {},
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: () => {} },
    Blob: class {
      constructor(parts) {
        state.blobText = parts[0];
      }
    },
    document: {
      readyState: "complete",
      getElementById: () => null, // init() early-returns, fine for tests
      createElement: (tag) => {
        if (tag === "a") {
          return { href: "", download: "", click() {}, remove() {}, setAttribute() {} };
        }
        if (tag === "input") {
          const input = {
            type: "",
            accept: "",
            style: {},
            value: "",
            files: fakeFile ? [fakeFile] : [],
            _handlers: {},
            addEventListener(ev, cb) {
              this._handlers[ev] = cb;
            },
            remove() {},
            click() {
              // Simulate the browser firing 'change' after the picker closes.
              const cb = this._handlers["change"];
              if (cb) cb();
            },
          };
          return input;
        }
        return {
          style: {},
          setAttribute() {},
          addEventListener() {},
          click() {},
          remove() {},
          appendChild() {},
        };
      },
      body: { appendChild() {} },
      addEventListener() {},
    },
    location: {
      reload() {
        state.reloaded = true;
      },
    },
    confirm: () => state.confirmResult,
  };
  sandbox.window = sandbox;
  sandbox.window.__RUNCTX_POPUP__ = {
    toastInTab: (msg, kind) => state.toastCalls.push({ msg, kind }),
  };

  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);

  return { sandbox, state, store };
}

async function exportAndCapture(storageBacking) {
  const { sandbox, state } = makeSandbox({ storageBacking });
  const io = sandbox.window.__RUNCTX_POPUP__.SettingsIO;
  expect(io).toBeTruthy();
  await io.exportSettings();
  expect(state.blobText).toBeTruthy();
  return JSON.parse(state.blobText);
}

async function importFrom(
  fileObj,
  { storageBacking = {}, confirmResult = true, store: storeStub } = {}
) {
  const { sandbox, state, store } = makeSandbox({
    storageBacking,
    fileText: fileObj.raw,
    fileReadThrows: !!fileObj.readThrows,
  });
  state.confirmResult = confirmResult;
  if (storeStub) sandbox.window.__RUNCTX_POPUP__.SkillStore = storeStub;
  const io = sandbox.window.__RUNCTX_POPUP__.SettingsIO;
  expect(io).toBeTruthy();
  await io.importSettings();
  return { state, store };
}

describe("settings-io export", () => {
  it("fresh install (empty storage) still exports defaults", async () => {
    const p = await exportAndCapture({});
    expect(p.type).toBe("sonsery-settings");
    expect(p.version).toBe(1);
    expect(Object.keys(p.settings).sort()).toEqual([
      "diffPreviewMode",
      "envSettings",
      "playResultSound",
      "showToasts",
      "speedMode",
      "theme",
    ]);
    expect(p.settings.theme).toBe("system");
    expect(p.settings.speedMode).toBe("normal");
    expect(p.settings.showToasts).toBe(true);
    expect(p.settings.playResultSound).toBe(false);
    expect(p.settings.diffPreviewMode).toBe(true);
    expect(p.settings.envSettings).toEqual({
      shell: "auto",
      techStack: "auto",
      packageManager: "auto",
      autoInject: true,
    });
  });

  it("user data overrides defaults", async () => {
    const p = await exportAndCapture({
      envSettings: { shell: "zsh", techStack: "node", packageManager: "pnpm", maxLines: 400 },
      theme: "dark",
      speedMode: "fast",
      showToasts: false,
      playResultSound: true,
      diffPreviewMode: false,
    });
    expect(p.settings.theme).toBe("dark");
    expect(p.settings.speedMode).toBe("fast");
    expect(p.settings.showToasts).toBe(false);
    expect(p.settings.playResultSound).toBe(true);
    expect(p.settings.diffPreviewMode).toBe(false);
    expect(p.settings.envSettings).toEqual({
      shell: "zsh",
      techStack: "node",
      packageManager: "pnpm",
      autoInject: true,
      maxLines: 400,
    });
  });

  it("partial envSettings keeps missing defaults", async () => {
    const p = await exportAndCapture({ envSettings: { shell: "bash" } });
    expect(p.settings.envSettings).toEqual({
      shell: "bash",
      techStack: "auto",
      packageManager: "auto",
      autoInject: true,
    });
  });
});

describe("settings-io import", () => {
  it("imports nested {settings:{...}} and only writes known keys", async () => {
    const { state, store } = await importFrom({
      raw: JSON.stringify({ type: "sonsery-settings", version: 1, settings: { theme: "dark" } }),
    });
    expect(state.storageSets).toHaveLength(1);
    expect(state.storageSets[0]).toEqual({ theme: "dark" });
    expect(store.theme).toBe("dark");
    expect(state.reloaded).toBe(true);
  });

  it("imports flat object with multiple keys", async () => {
    const { state, store } = await importFrom({
      raw: JSON.stringify({ theme: "light", speedMode: "fast", showToasts: false }),
    });
    expect(state.storageSets[0]).toEqual({ theme: "light", speedMode: "fast", showToasts: false });
    expect(store.theme).toBe("light");
    expect(store.speedMode).toBe("fast");
    expect(store.showToasts).toBe(false);
  });

  it("does not wipe keys not present in the file (merge-only)", async () => {
    const { store } = await importFrom(
      { raw: JSON.stringify({ theme: "dark" }) },
      { storageBacking: { speedMode: "slow", showToasts: false } }
    );
    expect(store.theme).toBe("dark");
    expect(store.speedMode).toBe("slow");
    expect(store.showToasts).toBe(false);
  });

  it("invalid JSON → toast error, no write", async () => {
    const { state } = await importFrom({ raw: "{ not json" });
    expect(state.storageSets).toHaveLength(0);
    expect(state.toastCalls.some((t) => t.kind === "error" && /Invalid JSON/.test(t.msg))).toBe(
      true
    );
  });

  it("empty object → toast error, no write", async () => {
    const { state } = await importFrom({ raw: "{}" });
    expect(state.storageSets).toHaveLength(0);
    expect(state.toastCalls.some((t) => t.kind === "error")).toBe(true);
  });

  it("unknown keys are dropped and warned about", async () => {
    const { state } = await importFrom({
      raw: JSON.stringify({ theme: "dark", licenseKey: "SF-PR-leak", mobile_ext_token: "secret" }),
    });
    expect(state.storageSets[0]).toEqual({ theme: "dark" });
    expect(state.storageSets[0]).not.toHaveProperty("licenseKey");
    expect(state.storageSets[0]).not.toHaveProperty("mobile_ext_token");
  });

  it("does not write anything when user cancels confirm", async () => {
    const { state } = await importFrom(
      { raw: JSON.stringify({ theme: "dark" }) },
      { confirmResult: false }
    );
    expect(state.storageSets).toHaveLength(0);
  });

  it("forwards customSkills to SkillStore.importSkills", async () => {
    const importSkills = vi.fn(async () => ({ ok: true, imported: 2, skipped: 1 }));
    const { state } = await importFrom(
      {
        raw: JSON.stringify({
          settings: { theme: "dark" },
          customSkills: [
            { id: "user:a", label: "A", content: "x" },
            { id: "user:b", label: "B", content: "y" },
          ],
        }),
      },
      { store: { importSkills } }
    );
    expect(importSkills).toHaveBeenCalledTimes(1);
    const [arr, opts] = importSkills.mock.calls[0];
    expect(arr).toHaveLength(2);
    expect(opts).toEqual({ overwrite: true });
    expect(state.toastCalls.some((t) => /skills \+2\/skip 1/.test(t.msg))).toBe(true);
  });

  it("accepts legacy `skills` top-level array", async () => {
    const importSkills = vi.fn(async () => ({ ok: true, imported: 1, skipped: 0 }));
    await importFrom(
      {
        raw: JSON.stringify({
          settings: { theme: "dark" },
          skills: [{ id: "user:x", label: "X", content: "z" }],
        }),
      },
      { store: { importSkills } }
    );
    expect(importSkills).toHaveBeenCalledTimes(1);
    expect(importSkills.mock.calls[0][0]).toHaveLength(1);
  });

  it("filters malformed skill entries before forwarding", async () => {
    const importSkills = vi.fn(async () => ({ ok: true, imported: 1, skipped: 0 }));
    await importFrom(
      {
        raw: JSON.stringify({
          settings: { theme: "dark" },
          customSkills: ["not-an-object", 42, { id: "user:ok", label: "OK", content: "c" }],
        }),
      },
      { store: { importSkills } }
    );
    const [arr] = importSkills.mock.calls[0];
    expect(arr).toHaveLength(1);
    expect(arr[0].id).toBe("user:ok");
  });

  it("imports settings even when SkillStore is not loaded", async () => {
    const { state, store } = await importFrom({
      raw: JSON.stringify({
        settings: { theme: "dark" },
        customSkills: [{ id: "user:a", label: "A", content: "x" }],
      }),
    });
    expect(store.theme).toBe("dark");
    expect(state.storageSets[0]).toEqual({ theme: "dark" });
  });

  it("empty customSkills array → SkillStore.importSkills NOT called", async () => {
    const importSkills = vi.fn(async () => ({ ok: true, imported: 0, skipped: 0 }));
    const { state, store } = await importFrom(
      {
        raw: JSON.stringify({
          settings: { theme: "dark" },
          customSkills: [],
        }),
      },
      { store: { importSkills } }
    );
    expect(importSkills).not.toHaveBeenCalled();
    expect(store.theme).toBe("dark");
    expect(state.storageSets[0]).toEqual({ theme: "dark" });
  });

  it("file.text() throws → toast error, no storage write", async () => {
    const { state } = await importFrom({ raw: "", readThrows: true });
    expect(state.storageSets).toHaveLength(0);
    expect(state.toastCalls.some((t) => t.kind === "error" && /Invalid JSON/.test(t.msg))).toBe(
      true
    );
  });
});

describe("settings-io secret guard", () => {
  it("SYNCABLE_KEYS never contains secret/runtime keys", () => {
    const forbidden = [
      "licenseKey",
      "mobile_ext_token",
      "pinnedTabId",
      "tabRoles",
      "enabled",
      "historyCap",
    ];
    for (const key of forbidden) {
      expect(SOURCE_SYNCABLE_KEYS).not.toContain(key);
    }
  });

  it("SYNCABLE_KEYS contains the 6 expected public keys", () => {
    expect(new Set(SOURCE_SYNCABLE_KEYS)).toEqual(
      new Set([
        "envSettings",
        "theme",
        "speedMode",
        "showToasts",
        "playResultSound",
        "diffPreviewMode",
      ])
    );
  });

  it("storage writes never include a key outside SYNCABLE_KEYS", async () => {
    const { state } = await importFrom({
      raw: JSON.stringify({
        settings: { theme: "dark" },
        licenseKey: "SF-PR-leak",
        mobile_ext_token: "secret",
        pinnedTabId: 999,
      }),
    });
    for (const write of state.storageSets) {
      for (const k of Object.keys(write)) {
        expect(SOURCE_SYNCABLE_KEYS).toContain(k);
      }
    }
  });
});
