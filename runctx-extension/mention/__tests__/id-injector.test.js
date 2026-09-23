// ============================================================
// ID INJECTOR — PURE FUNCTION TESTS
// ============================================================

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

let Inj;

beforeAll(() => {
  if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
  }
  globalThis.window.__RUNCTX__ = globalThis.window.__RUNCTX__ || {};
  const code = readFileSync(join(__dirname, "..", "id-injector.js"), "utf8");
  new Function(code)();
  Inj = globalThis.window.__RUNCTX__.IdInjector;
});

describe("injectInitId", () => {
  it("replaces <unix_ms_now> with provided initId", () => {
    const out = Inj.injectInitId('{ "id": <unix_ms_now> }', 1700000000000);
    expect(out).toContain('{ "id": 1700000000000 }');
    expect(out).not.toContain("<unix_ms_now>");
  });

  it("appends INIT_ID line with provided id", () => {
    const out = Inj.injectInitId("hello", 1700000000000);
    expect(out).toContain("INIT_ID = 1700000000000");
  });

  it("appends directive even when no placeholder present", () => {
    const out = Inj.injectInitId("plain text", 1700000000000);
    expect(out.startsWith("plain text")).toBe(true);
    expect(out).toContain("INIT_ID = 1700000000000");
  });

  it("handles multiple placeholders in same text", () => {
    const out = Inj.injectInitId(
      "a <unix_ms_now> b <unix_ms> c <unix_timestamp_ms>",
      1700000000000
    );
    expect(out).not.toContain("<unix_ms_now>");
    expect(out).not.toContain("<unix_ms>");
    expect(out).not.toContain("<unix_timestamp_ms>");
    expect(out).toContain("a 1700000000000 b 1700000000000 c 1700000000000");
  });

  it("uses Date.now() when initId omitted", () => {
    const before = Date.now();
    const out = Inj.injectInitId("x");
    const after = Date.now();
    const m = out.match(/INIT_ID = (\d+)/);
    expect(m).not.toBeNull();
    const used = Number(m[1]);
    expect(used).toBeGreaterThanOrEqual(before);
    expect(used).toBeLessThanOrEqual(after);
  });

  it("handles null/undefined content", () => {
    expect(() => Inj.injectInitId(null, 1)).not.toThrow();
    expect(() => Inj.injectInitId(undefined, 1)).not.toThrow();
  });
});
