import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const code = readFileSync(new URL("../role-registry.js", import.meta.url), "utf8");

let api;

beforeAll(() => {
  new Function(code)();
  api = globalThis.__RUNCTX_ROLES__;
});

describe("role registry", () => {
  it("exposes roles in order ba, dev, reviewer", () => {
    expect(api.roles.map((r) => r.id)).toEqual(["ba", "dev", "reviewer"]);
  });

  it("maps prompts to their role", () => {
    expect(api.roleForPrompt("dev")?.id).toBe("dev");
    expect(api.roleForPrompt("chat-dev.txt")?.id).toBe("dev");
    expect(api.roleForPrompt("ba.txt")?.id).toBe("ba");
    expect(api.roleForPrompt("dev-skill")).toBeNull();
  });

  it("parses and formats addresses", () => {
    expect(api.parseAddress("DEV#2")).toEqual({ role: "dev", seat: 2 });
    expect(api.parseAddress("reviewer")).toEqual({ role: "reviewer", seat: null });
    expect(api.parseAddress("nope")).toBeNull();
    expect(api.parseAddress("dev#0")).toBeNull();
    expect(api.formatAddress("dev", 3)).toBe("dev#3");
    expect(api.formatAddress("dev", null)).toBe("dev");
  });

  it("normalizes legacy entries (string / pairId)", () => {
    expect(api.normalizeRoleEntry("dev")).toEqual({
      role: "dev",
      teamId: null,
      seat: null,
      sessionUrl: null,
    });
    expect(api.normalizeRoleEntry({ role: "dev", pairId: 4, sessionUrl: "u" })).toEqual({
      role: "dev",
      teamId: 4,
      seat: null,
      sessionUrl: "u",
    });
  });

  it("has a prompt file for every registered prompt", () => {
    const prompts = api.roles.flatMap((r) => r.prompts);
    for (const name of prompts) {
      const file = new URL(`../../../prompts/${name}.txt`, import.meta.url);
      expect(readFileSync(file, "utf8").length).toBeGreaterThan(0);
    }
  });
});
