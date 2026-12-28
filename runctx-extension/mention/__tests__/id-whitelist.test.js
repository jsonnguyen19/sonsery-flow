// ============================================================
// ID WHITELIST — formatPromptForInsert
// ============================================================

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

let M;

beforeAll(() => {
  if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
  }
  globalThis.window.__RUNCTX__ = globalThis.window.__RUNCTX__ || {};
  // Load the role registry first: core.js derives its ID whitelist from it.
  const registryCode = readFileSync(
    join(__dirname, "..", "..", "services", "role-registry.js"),
    "utf8"
  );
  new Function(registryCode)();
  // Load id-injector truoc (core.js phu thuoc window.__RUNCTX__.IdInjector).
  const injCode = readFileSync(join(__dirname, "..", "id-injector.js"), "utf8");
  new Function(injCode)();
  const coreCode = readFileSync(join(__dirname, "..", "core.js"), "utf8");
  new Function(coreCode)();
  M = globalThis.window.__RUNCTX__.Mention;
});

describe("formatPromptForInsert — ID whitelist", () => {
  it("injects INIT_ID for agentctx.txt", () => {
    const out = M.formatPromptForInsert("agentctx.txt", "hello");
    expect(out).toMatch(/INIT_ID = \d+/);
  });

  it("injects INIT_ID for dev.txt", () => {
    const out = M.formatPromptForInsert("dev.txt", "hello");
    expect(out).toMatch(/INIT_ID = \d+/);
  });

  it("injects INIT_ID for reviewer.txt", () => {
    const out = M.formatPromptForInsert("reviewer.txt", "hello");
    expect(out).toMatch(/INIT_ID = \d+/);
  });

  it("injects INIT_ID for ba.txt", () => {
    const out = M.formatPromptForInsert("ba.txt", "hello");
    expect(out).toMatch(/INIT_ID = \d+/);
  });

  it.each([
    ["agentctx.txt", "Agent"],
    ["ba.txt", "BA"],
    ["dev.txt", "Dev"],
    ["reviewer.txt", "Reviewer"],
  ])("puts the role title on the first line for %s", (name, role) => {
    const [title, hint] = M.formatPromptForInsert(name, "hello").split("\n");
    expect(title.replace(/\d/g, "0")).toBe(`<tên_chat ${role} 00/00: {tên task}>`);
    expect(hint).toContain("Đặt tên chat");
  });

  it.each([
    ["chat-dev.txt", "Dev"],
    ["chat-reviewer.txt", "Reviewer"],
  ])("gives %s an INIT_ID and a title but no ENV", (name, role) => {
    const out = M.formatPromptForInsert(name, "hello", "\n\n[ENV: shell=Bash]");
    expect(out).toMatch(/INIT_ID = \d+/);
    expect(out).toContain(`<tên_chat ${role} `);
    expect(out).not.toContain("[ENV:");
  });

  it("does NOT inject for dev-skill.txt", () => {
    const out = M.formatPromptForInsert("dev-skill.txt", "hello");
    expect(out).not.toMatch(/INIT_ID/);
    expect(out).toBe("hello");
  });

  it("does NOT inject for reviewer-skill.txt", () => {
    const out = M.formatPromptForInsert("reviewer-skill.txt", "hello");
    expect(out).not.toMatch(/INIT_ID/);
  });

  it("does NOT inject for e2e-switch-agents.txt", () => {
    const out = M.formatPromptForInsert("e2e-switch-agents.txt", "hello");
    expect(out).not.toMatch(/INIT_ID/);
  });

  it("lists the bundled prompts when the bridge is down", async () => {
    window.__RUNCTX_PROMPTS__ = { "chat-dev": "hello" };
    const index = new M.MentionPromptIndex({
      rpcFn: async () => {
        throw new Error("bridge down");
      },
    });
    await index.load();
    expect(index.filter("chat")).toEqual(["chat-dev.txt"]);
    delete window.__RUNCTX_PROMPTS__;
  });

  it("does NOT inject for empty/undefined name", () => {
    expect(M.formatPromptForInsert("", "hello")).toBe("hello");
    expect(M.formatPromptForInsert(undefined, "hello")).toBe("hello");
  });
});
