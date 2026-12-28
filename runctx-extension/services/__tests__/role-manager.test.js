import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const code = readFileSync(new URL("../role-manager.js", import.meta.url), "utf8");
const registryCode = readFileSync(new URL("../role-registry.js", import.meta.url), "utf8");
const event = () => ({ addListener: vi.fn() });

let store;
let tabs;
let chrome;
let api;

beforeEach(() => {
  store = {};
  tabs = {};
  for (const id of [1, 2, 3, 4, 5]) tabs[id] = { id, windowId: 1, url: `https://x.test/c/${id}` };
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
  globalThis.window = globalThis;
  new Function("self", "window", registryCode)(self, globalThis);
  new Function("chrome", "self", code)(chrome, self);
  api = self.__RUNCTX_ROLE__;
});

it("drops entries left behind by dead tabs", async () => {
  store.tabRoles = { 99: { role: "reviewer", teamId: 1, seat: 1, sessionUrl: null } };
  expect((await api.setRole(1, "dev")).ok).toBe(true);
  expect(store.tabRoles[99]).toBeUndefined();
});

async function setTwoPairs() {
  await api.setRole(1, "dev");
  await api.setRole(2, "reviewer");
  await api.setRole(3, "dev");
  await api.setRole(4, "reviewer");
}

describe("teams", () => {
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

  it("never jumps to another team when the target is gone", async () => {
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

  it("builds a ba+dev+reviewer team", async () => {
    await api.setRole(1, "ba");
    await api.setRole(2, "dev");
    await api.setRole(3, "reviewer");
    const teamIds = new Set(Object.values(store.tabRoles).map((e) => e.teamId));
    expect(teamIds.size).toBe(1);
    expect(store.tabRoles[1].seat).toBe(1);
    expect(store.tabRoles[2].seat).toBe(1);
    expect(store.tabRoles[3].seat).toBe(1);
  });

  it("rejects an ambiguous target and accepts role#n", async () => {
    await api.setRole(1, "ba");
    await api.setRole(2, "dev");
    await api.setRole(3, "dev");
    // Two devs: auto-join puts them in separate teams, so move tab 3 into
    // tab 2's team to make the 'dev' target ambiguous.
    await api.moveToTeam(3, store.tabRoles[2].teamId);
    const ambiguous = await api.handleSwitchTab("dev", "", 1);
    expect(ambiguous.ok).toBe(false);
    expect(ambiguous.error).toMatch(/dev#1/);
    expect((await api.handleSwitchTab("dev#2", "", 1)).tabId).toBe(3);
    expect((await api.handleSwitchTab("dev#1", "", 1)).tabId).toBe(2);
  });

  it("excludes the source tab from the switch target", async () => {
    await api.setRole(1, "dev");
    await api.setRole(2, "dev");
    await api.moveToTeam(2, store.tabRoles[1].teamId);
    const res = await api.handleSwitchTab("dev", "", 1);
    expect(res.ok).toBe(true);
    expect(res.tabId).toBe(2);
  });

  it("moves a tab to another team and re-seats it", async () => {
    await setTwoPairs();
    const res = await api.moveToTeam(1, 2);
    expect(res.ok).toBe(true);
    expect(store.tabRoles[1].teamId).toBe(2);
    expect((await api.handleSwitchTab("reviewer", "", 1)).tabId).toBe(4);
  });

  it("does not change the seat when moving to the same team", async () => {
    await setTwoPairs();
    const before = store.tabRoles[1].seat;
    const res = await api.moveToTeam(1, store.tabRoles[1].teamId);
    expect(res.ok).toBe(true);
    expect(store.tabRoles[1].seat).toBe(before);
  });

  it("creates a new team on move", async () => {
    await setTwoPairs();
    const res = await api.moveToTeam(1, "new");
    expect(res.ok).toBe(true);
    expect(store.tabRoles[1].teamId).toBe(3);
  });

  it("migrates legacy pairId entries into teams", async () => {
    store.tabRoles = {
      1: { role: "dev", pairId: 7, sessionUrl: null },
      2: { role: "reviewer", pairId: 7, sessionUrl: null },
      3: { role: "dev", pairId: null, sessionUrl: null },
    };
    await api.migrateLegacyEntries();
    expect(store.tabRoles[1].teamId).toBe(store.tabRoles[2].teamId);
    expect(store.tabRoles[3].teamId).not.toBe(store.tabRoles[1].teamId);
    expect(store.tabRoles[1].seat).toBe(1);
  });

  it("keeps lone legacy devs in their own teams (no id collision)", async () => {
    store.tabRoles = {
      1: { role: "dev", pairId: 2, sessionUrl: null },
      2: { role: "reviewer", pairId: 2, sessionUrl: null },
      3: { role: "dev", pairId: null, sessionUrl: null },
      4: { role: "dev", pairId: null, sessionUrl: null },
    };
    await api.migrateLegacyEntries();
    const t1 = store.tabRoles[1].teamId;
    expect(store.tabRoles[2].teamId).toBe(t1);
    expect(store.tabRoles[3].teamId).not.toBe(t1);
    expect(store.tabRoles[4].teamId).not.toBe(t1);
    expect(store.tabRoles[4].teamId).not.toBe(store.tabRoles[3].teamId);
    expect(store.tabRoles[4].seat).toBe(1);
  });
});
