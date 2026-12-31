import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOUR = 60 * 60 * 1000;
const NOW = 1_000_000_000_000;

let S;
const memory = {};
let writes = 0;

beforeAll(() => {
  const src = readFileSync(join(__dirname, "..", "account-store.js"), "utf8");
  const sandbox = {
    window: { __RUNCTX_POPUP__: {} },
    chrome: {
      storage: {
        local: {
          // Copies, like real storage, so unserialized writes would lose data.
          get: async () => structuredClone(memory),
          set: async (value) => {
            writes++;
            Object.assign(memory, structuredClone(value));
          },
        },
      },
    },
    URL,
  };
  vm.runInContext(src, vm.createContext(sandbox), { filename: "account-store.js" });
  S = sandbox.window.__RUNCTX_POPUP__.AccountStore;
});

beforeEach(() => {
  delete memory.aiAccounts;
  writes = 0;
});

const account = (extra) => ({
  id: "a",
  email: "a@x.com",
  adapter: "claude",
  usedPercent: 0,
  resetHours: 5,
  resetAt: null,
  blockedUntil: null,
  ...extra,
});

const input = { email: "a@x.com", adapter: "claude" };

describe("usage window", () => {
  it("starts on first use and is not pushed back", () => {
    const first = S.applyUsage(account(), 70, NOW);
    expect(first.resetAt).toBe(NOW + 5 * HOUR);
    const second = S.applyUsage(first, 90, NOW + HOUR);
    expect(second.resetAt).toBe(NOW + 5 * HOUR);
  });

  it("returns to 0% once the reset time has passed", () => {
    const used = account({ usedPercent: 70, resetAt: NOW + 3 * HOUR });
    const later = S.effective(used, NOW + 4 * HOUR);
    expect(later.usedPercent).toBe(0);
    expect(later.resetAt).toBe(null);
  });

  it("clears the timer but keeps a ban when set to 0", () => {
    const used = account({ usedPercent: 70, resetAt: NOW + HOUR, blockedUntil: NOW + HOUR });
    const fresh = S.applyUsage(used, 0, NOW);
    expect(fresh.resetAt).toBe(null);
    expect(fresh.blockedUntil).toBe(NOW + HOUR);
  });

  it("stays blocked by the long lock after the window resets", () => {
    const locked = account({ usedPercent: 100, resetAt: NOW, blockedUntil: NOW + 24 * HOUR });
    expect(S.isBlocked(S.effective(locked, NOW + HOUR))).toBe(true);
  });
});

describe("sortAccounts", () => {
  it("puts the least used first and blocked accounts last", () => {
    const list = [
      account({ email: "full-late", usedPercent: 100, resetAt: NOW + 4 * HOUR }),
      account({ email: "used-70", usedPercent: 70, resetAt: NOW + HOUR }),
      account({ email: "full-soon", usedPercent: 100, resetAt: NOW + HOUR }),
      account({ email: "used-10-late", usedPercent: 10, resetAt: NOW + 2 * HOUR }),
      account({ email: "used-10-soon", usedPercent: 10, resetAt: NOW + HOUR }),
    ];
    const order = S.sortAccounts(list, NOW).map((a) => a.email);
    expect(order.join()).toBe("used-10-soon,used-10-late,used-70,full-soon,full-late");
  });
});

describe("helpers", () => {
  it("parses durations and rejects bad ones", () => {
    expect(S.parseDuration("3")).toBe(180);
    expect(S.parseDuration("3:20")).toBe(200);
    expect(S.parseDuration("3h 20m")).toBe(200);
    expect(S.parseDuration("45m")).toBe(45);
    for (const bad of ["abc", "1:99", "0", "9999h"]) expect(S.parseDuration(bad)).toBe(null);
  });

  it("validates reset hours and the AI", () => {
    for (const resetHours of [0, "", -1, 721, "abc"]) {
      expect(S.validate({ ...input, resetHours }, []).ok).toBe(false);
    }
    expect(S.validate(input, []).value.resetHours).toBe(5);
    expect(S.validate({ ...input, adapter: "nope" }, []).ok).toBe(false);
  });

  it("maps a tab URL to an adapter", () => {
    expect(S.adapterForUrl("https://claude.ai/chat/1")).toBe("claude");
    expect(S.adapterForUrl("https://www.kimi.com/")).toBe("kimi");
    expect(S.adapterForUrl("https://example.com/")).toBe(null);
    expect(S.adapterForUrl(undefined)).toBe(null);
  });
});

describe("storage", () => {
  it("saves, rejects duplicates, updates usage and removes", async () => {
    const created = await S.save(input);
    expect(created.ok).toBe(true);
    expect((await S.save(input)).ok).toBe(false);
    expect((await S.save({ ...input, adapter: "deepseek" })).ok).toBe(true);
    const updated = await S.setUsage(created.account.id, 40, NOW);
    expect(updated.usedPercent).toBe(40);
    await S.remove(created.account.id);
    expect((await S.getAll()).length).toBe(1);
  });

  it("keeps the lock and the running window on edit", async () => {
    const { account: created } = await S.save({ ...input, blockedUntil: NOW + 9 * HOUR });
    await S.setUsage(created.id, 50, NOW);
    const edited = await S.save({ ...input, resetHours: 8 }, created.id);
    expect(edited.account.blockedUntil).toBe(NOW + 9 * HOUR);
    expect(edited.account.resetAt).toBe(NOW + 5 * HOUR);
    const moved = await S.setResetIn(created.id, 30, NOW);
    expect(moved.resetAt).toBe(NOW + HOUR / 2);
  });

  it("bans until a future time and lifts the ban", async () => {
    const { account: created } = await S.save(input);
    expect((await S.setBan(created.id, NOW + HOUR, NOW)).blockedUntil).toBe(NOW + HOUR);
    for (const bad of [NOW - HOUR, 0, NaN]) {
      expect(await S.setBan(created.id, bad, NOW)).toBe(null);
    }
    expect((await S.getAll())[0].blockedUntil).toBe(NOW + HOUR);
    expect((await S.setBan(created.id, null, NOW)).blockedUntil).toBe(null);
  });

  it("does not lose concurrent writes", async () => {
    const first = await S.save(input);
    const second = await S.save({ ...input, email: "b@x.com" });
    await Promise.all([
      S.setUsage(first.account.id, 30, NOW),
      S.setUsage(second.account.id, 60, NOW),
    ]);
    const used = (await S.getAll()).map((a) => a.usedPercent);
    expect(used.join()).toBe("30,60");
  });

  it("cleans up imported rows", async () => {
    const rows = [
      { email: "over@x.com", adapter: "claude", usedPercent: 250, resetAt: Infinity },
      { email: "idle@x.com", adapter: "claude", usedPercent: 0, resetAt: NOW + HOUR },
      { email: "old@x.com", adapter: "claude", usedPercent: 80, resetAt: NOW - HOUR },
      { email: "", adapter: "claude" },
      null,
    ];
    expect(await S.importAccounts(rows, NOW)).toBe(3);
    const [over, idle, old] = await S.getAll();
    expect(over.usedPercent).toBe(100);
    expect(over.resetAt).toBe(NOW + 5 * HOUR);
    expect(idle.resetAt).toBe(null);
    expect(old.usedPercent).toBe(0);
  });

  it("does not write when nothing is imported", async () => {
    expect(await S.importAccounts([null], NOW)).toBe(0);
    expect(writes).toBe(0);
  });
});
