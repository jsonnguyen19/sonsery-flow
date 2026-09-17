// ============================================================
// MENTION CORE — PURE FUNCTION TESTS
// ============================================================
// Test cac pure function cua core.js (parse, format, filter, lang).
// core.js gan vao window.__RUNCTX__.Mention — bootstrap window toi thieu.

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

let M;

beforeAll(() => {
  // Minimal window/document de core.js load duoc (pure funcs khong dung DOM).
  if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
  }
  globalThis.window.__RUNCTX__ = globalThis.window.__RUNCTX__ || {};
  const code = readFileSync(join(__dirname, "..", "core.js"), "utf8");
  new Function(code)();
  M = globalThis.window.__RUNCTX__.Mention;
});

describe("parseMentionTrigger", () => {
  it("triggers on @ at start", () => {
    expect(M.parseMentionTrigger("@")).toEqual({ active: true, query: "", atIndex: 0 });
  });

  it("triggers on @ with query", () => {
    expect(M.parseMentionTrigger("hello @aut")).toEqual({
      active: true,
      query: "aut",
      atIndex: 6,
    });
  });

  it("triggers on @ mid-text", () => {
    expect(M.parseMentionTrigger("foo bar @x").active).toBe(true);
  });

  it("does NOT trigger on email (prev char is word char)", () => {
    expect(M.parseMentionTrigger("user@example").active).toBe(false);
  });

  it("does NOT trigger when @ followed by whitespace", () => {
    expect(M.parseMentionTrigger("@foo bar").active).toBe(false);
  });

  it("does NOT trigger without @", () => {
    expect(M.parseMentionTrigger("hello world").active).toBe(false);
  });

  it("uses nearest @ (stops at first @ going backward)", () => {
    const r = M.parseMentionTrigger("@a @b");
    expect(r.active).toBe(true);
    expect(r.query).toBe("b");
    expect(r.atIndex).toBe(3);
  });

  it("stops at whitespace before @", () => {
    // 'foo @bar' — @ with query 'bar', no whitespace after @
    expect(M.parseMentionTrigger("foo @bar").active).toBe(true);
  });

  it("ignores @ after a newline boundary when query has space", () => {
    expect(M.parseMentionTrigger("line1\n@foo bar").active).toBe(false);
  });
});

describe("mapLangFromExt", () => {
  it("maps .js -> js", () => expect(M.mapLangFromExt("src/a.js")).toBe("js"));
  it("maps .py -> python", () => expect(M.mapLangFromExt("a.py")).toBe("python"));
  it("maps .md -> markdown", () => expect(M.mapLangFromExt("docs/readme.md")).toBe("markdown"));
  it("maps .json -> json", () => expect(M.mapLangFromExt("package.json")).toBe("json"));
  it("returns empty for unknown ext", () => expect(M.mapLangFromExt("a.xyz")).toBe(""));
  it("returns empty for no ext", () => expect(M.mapLangFromExt("Makefile")).toBe(""));
  it("is case-insensitive", () => expect(M.mapLangFromExt("A.JS")).toBe("js"));
});

describe("pickFence", () => {
  it("returns ``` for plain content", () => expect(M.pickFence("hello")).toBe("```"));
  it("widens fence when content has ```", () => {
    expect(M.pickFence("a\n```\nb")).toBe("````");
  });
  it("widens fence when content has ````", () => {
    expect(M.pickFence("a\n````\nb")).toBe("`````");
  });
  it("uses longest run + 1", () => {
    expect(M.pickFence("`` x ``` y ``")).toBe("````");
  });
});

describe("formatFileForInsert (Option B)", () => {
  it("formats a normal file with lang fence", () => {
    const out = M.formatFileForInsert("src/a.js", "const x = 1;");
    expect(out).toBe("@src/a.js\n\n```js\nconst x = 1;\n```");
  });

  it("uses empty lang for unknown ext", () => {
    const out = M.formatFileForInsert("README", "hi");
    expect(out).toBe("@README\n\n```\nhi\n```");
  });

  it("widens fence when content contains ```", () => {
    const out = M.formatFileForInsert("a.md", "text\n```\ncode\n```");
    expect(out).toContain("````markdown");
    expect(out).toContain("\n````");
  });

  it("caps at 8KB -> only path + note", () => {
    const big = "a".repeat(9 * 1024);
    const out = M.formatFileForInsert("big.js", big);
    expect(out).toMatch(/^@big\.js\n\n\(file too large, \d+ KB\)$/);
    expect(out).not.toContain("```");
  });

  it("handles empty content (no blank line inside fence)", () => {
    const out = M.formatFileForInsert("e.js", "");
    expect(out).toBe("@e.js\n\n```js\n```");
  });

  it("handles null content as empty", () => {
    const out = M.formatFileForInsert("e.js", null);
    expect(out).toBe("@e.js\n\n```js\n```");
  });
});

describe("unwrapRpcEntry", () => {
  it("unwraps 2-layer RPC response", () => {
    const res = { ok: true, status: 200, data: { id: 1, success: true, data: [{ path: "a" }] } };
    expect(M.unwrapRpcEntry(res)).toEqual({ path: "a" });
  });

  it("returns first entry only", () => {
    const res = { data: { data: [{ n: 1 }, { n: 2 }] } };
    expect(M.unwrapRpcEntry(res)).toEqual({ n: 1 });
  });

  it("returns null when inner data is empty array", () => {
    expect(M.unwrapRpcEntry({ data: { data: [] } })).toBe(null);
  });

  it("returns null when data is null", () => {
    expect(M.unwrapRpcEntry({ data: null })).toBe(null);
  });

  it("returns null on empty object", () => {
    expect(M.unwrapRpcEntry({})).toBe(null);
  });

  it("returns null on null/undefined", () => {
    expect(M.unwrapRpcEntry(null)).toBe(null);
    expect(M.unwrapRpcEntry(undefined)).toBe(null);
  });

  it("returns null when inner data is not an array", () => {
    expect(M.unwrapRpcEntry({ data: { data: { foo: 1 } } })).toBe(null);
  });
});

describe("filterIndex", () => {
  const paths = [
    "src/auth.js",
    "src/auth/login.js",
    "src/db.js",
    "docs/auth.md",
    "src/server/index.js",
  ];

  it("returns first N on empty query", () => {
    expect(M.filterIndex(paths, "")).toEqual(paths.slice(0, 20));
  });

  it("prefix matches ranked first", () => {
    const out = M.filterIndex(paths, "src");
    expect(out[0].startsWith("src")).toBe(true);
  });

  it("substring match works", () => {
    const out = M.filterIndex(paths, "auth");
    expect(out).toContain("src/auth.js");
    expect(out).toContain("src/auth/login.js");
    expect(out).toContain("docs/auth.md");
    expect(out).not.toContain("src/db.js");
  });

  it("basename prefix prioritized", () => {
    const out = M.filterIndex(paths, "log");
    expect(out[0]).toBe("src/auth/login.js");
  });

  it("respects limit", () => {
    const out = M.filterIndex(paths, "", 2);
    expect(out.length).toBe(2);
  });

  it("case-insensitive", () => {
    expect(M.filterIndex(paths, "AUTH")).toContain("src/auth.js");
  });
});
