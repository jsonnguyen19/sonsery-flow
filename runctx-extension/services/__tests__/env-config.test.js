import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync("runctx-extension/utils/env-config.js", "utf8");
const window = {};
new Function("window", "globalThis", "self", source)(window, window, window);
const { resolveMaxLines, getMaxLinesInstruction } = window.__RUNCTX_ENV__;

describe("resolveMaxLines", () => {
  it("defaults to 1800, including for a previously saved auto", () => {
    expect(resolveMaxLines(undefined)).toBe(1800);
    expect(resolveMaxLines("auto")).toBe(1800);
  });

  it("keeps an explicit user choice", () => {
    expect(resolveMaxLines(0)).toBe(0);
    expect(resolveMaxLines("400")).toBe(400);
  });

  it("tells the AI the default limit", () => {
    expect(getMaxLinesInstruction(resolveMaxLines(undefined))).toContain('"maxLines": 1800');
  });
});

describe("Max Result Lines select", () => {
  const html = readFileSync("runctx-extension/popup.html", "utf8");
  const select = html.match(/<select id="maxResponseLength">[\s\S]*?<\/select>/)[0];

  it("preselects 1800 and offers no auto option", () => {
    expect(select).toContain('<option value="1800" selected>');
    expect(select).not.toContain('value="auto"');
  });
});
