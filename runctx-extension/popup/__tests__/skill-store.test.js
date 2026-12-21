// ============================================================
// SKILL STORE — pure helper tests
// ============================================================
// Focus: handle derivation/normalisation, including the new 'context' kind
// whose handles must live in the 'context-' namespace.

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));

let S;

beforeAll(() => {
  const src = readFileSync(join(__dirname, "..", "skill-store.js"), "utf8");
  // Minimal sandbox: skill-store.js only touches window.__RUNCTX_POPUP__ at
  // load time; chrome.storage is used lazily inside getAll/_setAll (not in
  // the pure helpers under test).
  const sandbox = {
    window: { __RUNCTX_POPUP__: {} },
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    TextEncoder,
    console,
  };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(src, context, { filename: "skill-store.js" });
  S = sandbox.window.__RUNCTX_POPUP__.SkillStore;
});

describe("deriveHandle", () => {
  it("kebab-cases and strips accents for a normal skill", () => {
    expect(S.deriveHandle("Team Conventions")).toBe("team-conventions");
    // NFD strips combining marks (e.g. ộ -> o). Note: Đ/đ is a distinct
    // precomposed letter that NFD does not decompose, so it is dropped by the
    // [^a-z0-9] filter — assert the actual behaviour here.
    expect(S.deriveHandle("Đội Ngũ")).toBe("oi-ngu");
    expect(S.deriveHandle("Kế hoạch")).toBe("ke-hoach");
  });

  it("falls back to 'skill' for empty skill labels", () => {
    expect(S.deriveHandle("")).toBe("skill");
  });

  it("prefixes 'context-' for kind=context", () => {
    expect(S.deriveHandle("Refactor Auth", "context")).toBe("context-refactor-auth");
  });

  it("falls back to 'context-ctx' for empty context labels", () => {
    expect(S.deriveHandle("", "context")).toBe("context-ctx");
  });

  it("caps the handle to MAX_HANDLE_LEN even with the context prefix", () => {
    const h = S.deriveHandle("a".repeat(200), "context");
    expect(h.length).toBeLessThanOrEqual(S.MAX_HANDLE_LEN);
    expect(h.startsWith("context-")).toBe(true);
  });
});

describe("makeHandle", () => {
  it("dedups against existing handles with -2, -3 suffix", () => {
    const existing = [{ id: "user:a", handle: "team" }];
    expect(S.makeHandle("Team", existing, null)).toBe("team-2");
  });

  it("dedups context handles independently", () => {
    const existing = [{ id: "user:a", handle: "context-auth" }];
    expect(S.makeHandle("Auth", existing, null, "context")).toBe("context-auth-2");
  });
});

describe("validate — context namespace rules", () => {
  it("rejects a context whose explicit handle lacks the context- prefix", () => {
    const res = S.validate(
      { label: "Auth", handle: "auth", content: "x", kind: "context" },
      { existing: [] }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/context-/i);
  });

  it("accepts a context whose explicit handle has the context- prefix", () => {
    const res = S.validate(
      { label: "Auth", handle: "context-auth", content: "x", kind: "context" },
      { existing: [] }
    );
    expect(res.ok).toBe(true);
    expect(res.normalized.kind).toBe("context");
    expect(res.normalized.handle).toBe("context-auth");
  });

  it("auto-derives a context- handle when none is supplied", () => {
    const res = S.validate(
      { label: "Auth refactor", content: "x", kind: "context" },
      { existing: [] }
    );
    expect(res.ok).toBe(true);
    expect(res.normalized.handle).toBe("context-auth-refactor");
  });

  it("rejects a plain skill that tries to squat on the context- prefix", () => {
    const res = S.validate(
      { label: "Sneaky", handle: "context-sneaky", content: "x", kind: "skill" },
      { existing: [] }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/reserved/i);
  });

  it("defaults kind to 'skill' when omitted", () => {
    const res = S.validate({ label: "Plain", content: "x" }, { existing: [] });
    expect(res.ok).toBe(true);
    expect(res.normalized.kind).toBe("skill");
  });
});
