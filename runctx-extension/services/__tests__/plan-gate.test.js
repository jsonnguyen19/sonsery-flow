// ============================================================
// PLAN GATE — PURE FUNCTION TESTS
// ============================================================
// Test logic gate cua Community/Pro split:
//   - shouldRemoveTab(name, isPro, chatEnabled)  (popup/tabs.js)
//   - _computeVisibleAdapters(all, isContentScript, plan)  (adapters/index.js)
//
// Cach chay: extract ham pure tu file nguon + eval trong sandbox, khong
// phu thuoc DOM/chrome.* API (khong co trong Node env cua vitest).

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");

function extractFunction(src, name) {
  // Match `function <name>(...)` or `async function <name>(...)` and capture
  // the balanced body via a brace counter.
  const re = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`, "m");
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  const start = m.index;
  let i = src.indexOf("{", m.index);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  return src.slice(start, i);
}

function loadTabsHarness() {
  const src = readFileSync(join(ROOT, "popup", "tabs.js"), "utf8");
  const communityTabsSrc = src.match(/const COMMUNITY_TABS = new Set\(\[([^\]]*)\]\);/);
  if (!communityTabsSrc) throw new Error("COMMUNITY_TABS not found");
  const communityTabs = communityTabsSrc[1]
    .split(",")
    .map((s) => s.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  const fnSrc = extractFunction(src, "shouldRemoveTab");
  const factory = new Function(
    `const COMMUNITY_TABS = new Set(${JSON.stringify(communityTabs)});\n${fnSrc}\nreturn shouldRemoveTab;`
  );
  return { shouldRemoveTab: factory(), communityTabs: new Set(communityTabs) };
}

function loadAdapterHarness() {
  const src = readFileSync(join(ROOT, "adapters", "index.js"), "utf8");
  const communityAdaptersSrc = src.match(/const _COMMUNITY_ADAPTERS = new Set\(\[([^\]]*)\]\);/);
  if (!communityAdaptersSrc) throw new Error("_COMMUNITY_ADAPTERS not found");
  const communityAdapters = communityAdaptersSrc[1]
    .split(",")
    .map((s) => s.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  const fnSrc = extractFunction(src, "_computeVisibleAdapters");
  const factory = new Function(
    `const _COMMUNITY_ADAPTERS = new Set(${JSON.stringify(communityAdapters)});\n${fnSrc}\nreturn _computeVisibleAdapters;`
  );
  return { compute: factory(), communityAdapters };
}

// ----------------------------------------------------------
// shouldRemoveTab — popup/tabs.js
// ----------------------------------------------------------
describe("shouldRemoveTab (plan gate)", () => {
  const { shouldRemoveTab } = loadTabsHarness();

  const ALL_TABS = [
    "flow",
    "stats",
    "history",
    "settings",
    "project",
    "terminal",
    "chat",
    "skills",
  ];
  const COMMUNITY = ["flow", "stats", "history", "settings"];

  it("Community plan removes every Pro tab", () => {
    for (const name of ALL_TABS) {
      const removed = shouldRemoveTab(name, false, true);
      if (COMMUNITY.includes(name)) expect(removed).toBe(false);
      else expect(removed).toBe(true);
    }
  });

  it("Community plan removes chat even when chatEnabled=true", () => {
    expect(shouldRemoveTab("chat", false, true)).toBe(true);
  });

  it("Pro plan keeps all Pro tabs when chatEnabled=true", () => {
    for (const name of ALL_TABS) {
      expect(shouldRemoveTab(name, true, true)).toBe(false);
    }
  });

  it("Pro plan keeps Pro tabs but removes chat when chatEnabled=false", () => {
    expect(shouldRemoveTab("flow", true, false)).toBe(false);
    expect(shouldRemoveTab("project", true, false)).toBe(false);
    expect(shouldRemoveTab("terminal", true, false)).toBe(false);
    expect(shouldRemoveTab("skills", true, false)).toBe(false);
    expect(shouldRemoveTab("chat", true, false)).toBe(true);
  });
});

// ----------------------------------------------------------
// _computeVisibleAdapters — adapters/index.js
// ----------------------------------------------------------
describe("_computeVisibleAdapters (plan gate)", () => {
  const { compute } = loadAdapterHarness();

  const ALL = {
    chatgpt: { name: "chatgpt" },
    claude: { name: "claude" },
    fallback: { name: "fallback" },
    gemini: { name: "gemini" },
    deepseek: { name: "deepseek" },
    qwen: { name: "qwen" },
    zai: { name: "zai" },
    kimi: { name: "kimi" },
    huggingface: { name: "huggingface" },
    ptero: { name: "ptero" },
    duck: { name: "duck" },
    arena: { name: "arena" },
    aistudio: { name: "aistudio" },
  };

  it("content script bypasses the gate — sees all adapters regardless of plan", () => {
    const out = compute(ALL, true, "community");
    expect(Object.keys(out).sort()).toEqual(Object.keys(ALL).sort());
    const out2 = compute(ALL, true, undefined);
    expect(Object.keys(out2).sort()).toEqual(Object.keys(ALL).sort());
  });

  it("popup on Pro plan sees all adapters", () => {
    const out = compute(ALL, false, "pro");
    expect(Object.keys(out).sort()).toEqual(Object.keys(ALL).sort());
  });

  it("popup on Community plan sees only chatgpt/claude/gemini/deepseek/fallback", () => {
    const out = compute(ALL, false, "community");
    expect(Object.keys(out).sort()).toEqual([
      "chatgpt",
      "claude",
      "deepseek",
      "fallback",
      "gemini",
    ]);
  });

  it("popup with unknown plan falls back to Community set", () => {
    const out = compute(ALL, false, undefined);
    expect(Object.keys(out).sort()).toEqual([
      "chatgpt",
      "claude",
      "deepseek",
      "fallback",
      "gemini",
    ]);
    const out2 = compute(ALL, false, "weird");
    expect(Object.keys(out2).sort()).toEqual([
      "chatgpt",
      "claude",
      "deepseek",
      "fallback",
      "gemini",
    ]);
  });

  // Legacy value 'free' must still hit the Community branch — the plan gate
  // is strict equality on 'pro', so any other value (including legacy 'free')
  // falls through to Community. Add an explicit test to lock that in.
  it("legacy plan value 'free' is treated as Community", () => {
    const out = compute(ALL, false, "free");
    expect(Object.keys(out).sort()).toEqual([
      "chatgpt",
      "claude",
      "deepseek",
      "fallback",
      "gemini",
    ]);
  });
});
