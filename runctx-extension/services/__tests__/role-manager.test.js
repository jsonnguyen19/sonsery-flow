import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const code = readFileSync(new URL("../role-manager.js", import.meta.url), "utf8");
const event = () => ({ addListener: vi.fn() });

let store;
let tabs;
let api;
let chrome;

beforeEach(() => {
  store = {};
  tabs = {};
  for (const id of [1, 2, 3, 4]) tabs[id] = { id, windowId: 1, url: `https://x.test/c/${id}` };
  chrome = {
    storage: {
      local: {
        get: async () => structuredClone(store),
        set: async (value) => Object.assign(store, structuredClone(value)),
        remove: async () => {},
      },
    },
    tabs: {
      get: async (id) => tabs[id],
      update: async (id) => {
        if (!tabs[id]) throw new Error("No tab");
        return tabs[id];
      },
      onUpdated: event(),
      onReplaced: event(),
    },
    runtime: { sendMessage: async () => {}, onStartup: event(), onMessage: event() },
    scripting: { executeScript: vi.fn(async () => [{ result: true }]) },
  };
  const self = { getSpeedScaledMs: async () => 0 };
  new Function("chrome", "self", code)(chrome, self);
  api = self.__RUNCTX_ROLE__;
});

it("does not pair with a tab that no longer exists", async () => {
  store.tabRoles = { 99: { role: "reviewer", pairId: null, sessionUrl: null } };
  expect((await api.setRole(1, "dev")).pairId).toBeNull();
  expect(store.tabRoles[99]).toBeUndefined();
});

async function setTwoPairs() {
  await api.setRole(1, "dev");
  await api.setRole(2, "reviewer");
  await api.setRole(3, "dev");
  await api.setRole(4, "reviewer");
}

describe("role pairs", () => {
  it("keeps the old pair working while and after a second pair exists", async () => {
    await setTwoPairs();
    expect((await api.handleSwitchTab("reviewer", "", 1)).tabId).toBe(2);
    expect((await api.handleSwitchTab("reviewer", "", 3)).tabId).toBe(4);

    delete tabs[3];
    delete tabs[4];
    await Promise.all([api.handleTabRemoved(3), api.handleTabRemoved(4)]);

    expect(Object.keys(store.tabRoles)).toEqual(["1", "2"]);
    expect((await api.handleSwitchTab("reviewer", "hi", 1)).ok).toBe(true);
    expect((await api.handleSwitchTab("dev", "", 2)).tabId).toBe(1);
  });

  it("never jumps to another pair when the partner is gone", async () => {
    await setTwoPairs();
    await api.handleTabRemoved(2);
    expect((await api.handleSwitchTab("reviewer", "", 1)).ok).toBe(false);
  });

  it("reports a failed injection", async () => {
    await setTwoPairs();
    chrome.scripting.executeScript.mockResolvedValueOnce([{ result: false }]);
    expect((await api.handleSwitchTab("reviewer", "hi", 1)).ok).toBe(false);
  });

  it("keeps the role when a fresh chat gets its URL, unsets it on a new chat", async () => {
    tabs[1].url = "https://x.test/new";
    await api.setRole(1, "dev");
    await api.handleTabUrlChange(1, "https://x.test/chat/abc");
    expect(store.tabRoles[1].role).toBe("dev");
    await api.handleTabUrlChange(1, "https://x.test/new");
    expect(store.tabRoles[1]).toBeUndefined();
  });
});
