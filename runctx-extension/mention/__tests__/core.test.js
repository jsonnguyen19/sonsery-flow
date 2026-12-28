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
  // Role registry drives the ID whitelist (dev.txt etc.); load it first.
  const registryCode = readFileSync(
    join(__dirname, "..", "..", "services", "role-registry.js"),
    "utf8"
  );
  new Function(registryCode)();
  const code = readFileSync(join(__dirname, "..", "core.js"), "utf8");
  new Function(code)();
  M = globalThis.window.__RUNCTX__.Mention;
});

describe("parseCommandTrigger", () => {
  it("triggers ! at start", () => {
    expect(M.parseCommandTrigger("!")).toEqual({
      active: true,
      query: "",
      atIndex: 0,
      kind: "command",
      atLen: 1,
    });
  });

  it("triggers !git status", () => {
    expect(M.parseCommandTrigger("hello !git status")).toEqual({
      active: true,
      query: "git status",
      atIndex: 6,
      kind: "command",
      atLen: 1,
    });
  });

  it("triggers partial command", () => {
    expect(M.parseCommandTrigger("!gi").query).toBe("gi");
    expect(M.parseCommandTrigger("!git sta").query).toBe("git sta");
  });

  it("does not trigger after a newline with unrelated text", () => {
    expect(M.parseCommandTrigger("!pwd\nhello").active).toBe(false);
  });
});

describe("filterCommands", () => {
  it("lists all supported commands", () => {
    expect(M.filterCommands("")).toEqual(["!pwd", "!ls", "!git status"]);
  });

  it("filters by prefix", () => {
    expect(M.filterCommands("git")).toEqual(["!git status"]);
    expect(M.filterCommands("git sta")).toEqual(["!git status"]);
    expect(M.filterCommands("p")).toEqual(["!pwd"]);
  });
});

describe("formatCommandForInsert", () => {
  it("formats command output as a text fence", () => {
    expect(M.formatCommandForInsert("!pwd", "/workspace/app")).toBe(
      "!pwd\n\n```text\n/workspace/app\n```"
    );
  });
});

describe("parseMentionTrigger", () => {
  it("triggers on @ at start", () => {
    expect(M.parseMentionTrigger("@")).toEqual({
      active: true,
      query: "",
      atIndex: 0,
      kind: "file",
      atLen: 1,
    });
  });

  it("triggers on @ with query", () => {
    expect(M.parseMentionTrigger("hello @aut")).toEqual({
      active: true,
      query: "aut",
      atIndex: 6,
      kind: "file",
      atLen: 1,
    });
  });

  it("triggers on @@ as prompt kind", () => {
    expect(M.parseMentionTrigger("@@")).toEqual({
      active: true,
      query: "",
      atIndex: 0,
      kind: "prompt",
      atLen: 2,
    });
  });

  it("triggers on @@ with query (atIndex points to first @)", () => {
    expect(M.parseMentionTrigger("hi @@dev")).toEqual({
      active: true,
      query: "dev",
      atIndex: 3,
      kind: "prompt",
      atLen: 2,
    });
  });

  it("@@ mid-text after whitespace triggers prompt", () => {
    const r = M.parseMentionTrigger("text @@x");
    expect(r.active).toBe(true);
    expect(r.kind).toBe("prompt");
    expect(r.query).toBe("x");
  });

  it("triggers on a@@b (a@@b is NOT an email — email has only one @)", () => {
    const r = M.parseMentionTrigger("a@@b");
    expect(r.active).toBe(true);
    expect(r.kind).toBe("prompt");
    expect(r.query).toBe("b");
  });

  it("triggers on user@@example (not an email — email is user@example)", () => {
    const r = M.parseMentionTrigger("user@@example");
    expect(r.active).toBe(true);
    expect(r.kind).toBe("prompt");
    expect(r.query).toBe("example");
  });

  it("triggers on @@ after non-word boundary (open paren)", () => {
    expect(M.parseMentionTrigger("foo(@@x").active).toBe(true);
  });

  it("triggers on @@ when '.' precedes (word-char rule removed for @@)", () => {
    // `@@` khong bao gio la email -> khong ap rule word-char.
    const r = M.parseMentionTrigger("foo.@@x");
    expect(r.active).toBe(true);
    expect(r.kind).toBe("prompt");
    expect(r.query).toBe("x");
  });

  it("@@ at very start has atIndex 0, atLen 2", () => {
    expect(M.parseMentionTrigger("@@dev")).toEqual({
      active: true,
      query: "dev",
      atIndex: 0,
      kind: "prompt",
      atLen: 2,
    });
  });

  it("@@ followed by whitespace does NOT trigger", () => {
    expect(M.parseMentionTrigger("@@foo bar").active).toBe(false);
  });

  it("single @ still file kind (regression)", () => {
    const r = M.parseMentionTrigger("@dev");
    expect(r.kind).toBe("file");
    expect(r.atLen).toBe(1);
    expect(r.atIndex).toBe(0);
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

describe("findPositionBefore", () => {
  // Mock DOM node toi thieu: nodeType/length/previousSibling/parentNode/lastChild.
  const TEXT = 3;
  const ELEM = 1;
  function textNode(str) {
    return {
      nodeType: TEXT,
      length: str.length,
      _s: str,
      previousSibling: null,
      parentNode: null,
      lastChild: null,
    };
  }
  function elemNode(children) {
    const el = { nodeType: ELEM, previousSibling: null, parentNode: null, lastChild: null };
    for (let i = 0; i < children.length; i++) {
      const c = children[i];
      c.parentNode = el;
      c.previousSibling = i > 0 ? children[i - 1] : null;
      el.lastChild = c;
    }
    return el;
  }

  it("walks backward within a single text node", () => {
    const t = textNode("@dev");
    const pos = M.findPositionBefore(t, 4, 3);
    expect(pos).toEqual({ node: t, offset: 1 });
  });

  it("returns exact offset when count equals available", () => {
    const t = textNode("@dev");
    expect(M.findPositionBefore(t, 4, 4)).toEqual({ node: t, offset: 0 });
  });

  it("crosses multiple text nodes (trigger split across spans)", () => {
    // Simulate: <span>@@de</span><span>v</span>, caret cuoi node b.
    // Lui 4 ky tu: 1 ("v") + 3 trong a -> con lai "e" -> offset 1 trong a.
    const a = textNode("@@de");
    const b = textNode("v");
    elemNode([a, b]);
    expect(M.findPositionBefore(b, 1, 4)).toEqual({ node: a, offset: 1 });
    // Lui 5 ky tu: 1 + 4 -> offset 0 trong a.
    expect(M.findPositionBefore(b, 1, 5)).toEqual({ node: a, offset: 0 });
  });

  it("crosses nodes with partial remaining", () => {
    const a = textNode("@");
    const b = textNode("dev");
    elemNode([a, b]);
    // caret at b offset 3 (end), lui 3 -> offset 0 cua b.
    expect(M.findPositionBefore(b, 3, 3)).toEqual({ node: b, offset: 0 });
    // lui 4 -> ve offset 0 cua a.
    expect(M.findPositionBefore(b, 3, 4)).toEqual({ node: a, offset: 0 });
  });

  it("returns null when not enough characters", () => {
    const a = textNode("@");
    elemNode([a]);
    expect(M.findPositionBefore(a, 1, 5)).toBeNull();
  });

  it("handles zero count (returns same position)", () => {
    const t = textNode("@dev");
    expect(M.findPositionBefore(t, 4, 0)).toEqual({ node: t, offset: 4 });
  });
});

describe("formatPromptForInsert", () => {
  it("returns raw content without fence or header", () => {
    const out = M.formatPromptForInsert("dev.txt", "You are Dev.\nImplement code.");
    expect(out).toBe("You are Dev.\nImplement code.");
    expect(out).not.toContain("```");
    expect(out).not.toContain("@dev.txt");
  });

  it("trims trailing whitespace/newlines", () => {
    expect(M.formatPromptForInsert("a.txt", "hi\n\n\n")).toBe("hi");
  });

  it("handles null content as empty string", () => {
    expect(M.formatPromptForInsert("a.txt", null)).toBe("");
  });

  it("preserves leading content and internal blank lines", () => {
    const src = "line1\n\nline3";
    expect(M.formatPromptForInsert("x.txt", src)).toBe(src);
  });

  it("appends envContext to whitelisted prompt", () => {
    const out = M.formatPromptForInsert("dev.txt", "You are Dev.", "\n\n[ENV: shell=Bash]");
    expect(out).toBe("You are Dev.\n\n[ENV: shell=Bash]");
  });

  it("does NOT append envContext to non-whitelisted prompt (skill)", () => {
    const out = M.formatPromptForInsert("dev-skill.txt", "hello", "\n\n[ENV: shell=Bash]");
    expect(out).toBe("hello");
    expect(out).not.toContain("[ENV:");
  });

  it("envContext empty -> no suffix added", () => {
    const out = M.formatPromptForInsert("dev.txt", "You are Dev.", "");
    expect(out).toBe("You are Dev.");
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

describe("MentionFileIndex.reload (cwd change bug)", () => {
  // Regression test: index tung cache `paths` vinh vien sau lan load dau,
  // nen khi watchctx doi pwd thi dropdown van hien file cua pwd cu.

  function makeRpc(responses) {
    // responses: mang cac `entries` tra ve theo tung lan goi (FIFO).
    let i = 0;
    return async (tool, _params) => {
      if (tool !== "tree") throw new Error("unexpected tool: " + tool);
      const entries = responses[Math.min(i, responses.length - 1)];
      i++;
      return { ok: true, status: 200, data: { id: 1, success: true, data: [{ entries }] } };
    };
  }

  it("load() only fetches once (baseline cache behavior)", async () => {
    const rpc = makeRpc([["old/a.js"], ["new/b.js"]]);
    const idx = new M.MentionFileIndex({ rpcFn: rpc, onReady: () => {} });
    await idx.load();
    await idx.load(); // phai bi chan boi guard loaded
    expect(idx.paths).toEqual(["old/a.js"]);
  });

  it("reload() forces refetch and updates paths to new cwd", async () => {
    const rpc = makeRpc([["old/a.js"], ["new/b.js", "new/c.js"]]);
    const idx = new M.MentionFileIndex({ rpcFn: rpc, onReady: () => {} });
    await idx.load();
    expect(idx.paths).toEqual(["old/a.js"]);

    await idx.reload();
    expect(idx.paths).toEqual(["new/b.js", "new/c.js"]);
  });

  it("reload() invokes onReady after refetch", async () => {
    const rpc = makeRpc([["old/a.js"], ["new/b.js"]]);
    let readyCalls = 0;
    const idx = new M.MentionFileIndex({ rpcFn: rpc, onReady: () => readyCalls++ });
    await idx.load();
    const afterFirst = readyCalls;
    await idx.reload();
    expect(readyCalls).toBe(afterFirst + 1);
  });

  it("reload() while loading is a no-op (no concurrent fetch)", async () => {
    let calls = 0;
    let release;
    const gate = new Promise((r) => (release = r));
    const rpc = async () => {
      calls++;
      await gate;
      return { ok: true, status: 200, data: { id: 1, success: true, data: [{ entries: ["x"] }] } };
    };
    const idx = new M.MentionFileIndex({ rpcFn: rpc, onReady: () => {} });
    const p1 = idx.load();
    idx.reload(); // dang loading -> khong fetch them
    release();
    await p1;
    expect(calls).toBe(1);
  });

  it("reload() keeps old paths on RPC failure", async () => {
    let call = 0;
    const rpc = async () => {
      call++;
      if (call === 1) {
        return {
          ok: true,
          status: 200,
          data: { id: 1, success: true, data: [{ entries: ["old/a.js"] }] },
        };
      }
      throw new Error("network down");
    };
    const idx = new M.MentionFileIndex({ rpcFn: rpc, onReady: () => {} });
    await idx.load();
    await idx.reload();
    // paths cu van con nguyen, failed=true
    expect(idx.paths).toEqual(["old/a.js"]);
    expect(idx.failed).toBe(true);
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
