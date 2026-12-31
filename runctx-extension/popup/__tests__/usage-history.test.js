import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_000_000_000_000;

let S;
let H;
const memory = {};

beforeAll(() => {
  const sandbox = {
    window: { __RUNCTX_POPUP__: {} },
    chrome: {
      storage: {
        local: {
          get: async () => structuredClone(memory),
          set: async (value) => {
            Object.assign(memory, structuredClone(value));
          },
          remove: async (keys) => {
            for (const key of keys) delete memory[key];
          },
        },
      },
    },
    URL,
  };
  const context = vm.createContext(sandbox);
  for (const file of ["usage-history.js", "account-store.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "..", file), "utf8"), context, { filename: file });
  }
  S = sandbox.window.__RUNCTX_POPUP__.AccountStore;
  H = sandbox.window.__RUNCTX_POPUP__.UsageHistory;
});

beforeEach(() => {
  delete memory.aiAccounts;
  delete memory.aiUsageHistory;
});

const create = async (email = "a@x.com", adapter = "claude") =>
  (await S.save({ email, adapter })).account;

describe("recording", () => {
  it("keeps one row per cycle and starts a new one after the reset", async () => {
    const { id } = await create();
    await S.setUsage(id, 30, NOW);
    await S.setUsage(id, 100, NOW + HOUR);
    await S.setUsage(id, 100, NOW + 2 * HOUR);
    let rows = await S.getHistory(NOW);
    expect(rows.length).toBe(1);
    expect(rows[0].limitAt).toBe(NOW + HOUR);
    await S.setUsage(id, 20, NOW + 6 * HOUR);
    rows = await S.getHistory(NOW);
    expect(rows.length).toBe(2);
    expect(rows[1].limitAt).toBe(null);
  });

  it("treats a lower value as a correction", async () => {
    const { id } = await create();
    await S.setUsage(id, 100, NOW);
    await S.setUsage(id, 70, NOW);
    const [row] = await S.getHistory(NOW);
    expect([row.percent, row.limitAt]).toEqual([70, null]);
    await S.setUsage(id, 0, NOW);
    expect((await S.getHistory(NOW)).length).toBe(0);
  });

  it("follows a corrected reset time", async () => {
    const { id } = await create();
    await S.setUsage(id, 50, NOW);
    await S.setResetIn(id, 30, NOW);
    expect((await S.getHistory(NOW))[0].endsAt).toBe(NOW + HOUR / 2);
    await S.setUsage(id, 10, NOW + HOUR);
    expect((await S.getHistory(NOW)).length).toBe(2);
  });

  it("keeps history of a deleted account until cleared", async () => {
    const { id } = await create();
    await S.setUsage(id, 50, NOW);
    await S.remove(id);
    const stats = H.summarize(await S.getHistory(NOW), await S.getAll(), { now: NOW });
    expect(stats.accounts[0]).toMatchObject({ email: "a@x.com", deleted: true });
    await S.clearHistory();
    expect((await S.getHistory(NOW)).length).toBe(0);
  });
});

describe("summarize and prune", () => {
  const row = (extra) => ({
    accountId: "a",
    email: "a@x.com",
    adapter: "claude",
    startedAt: NOW,
    endsAt: NOW + HOUR,
    percent: 50,
    limitAt: null,
    ...extra,
  });

  it("ranks by cycles, then filters by range and AI", () => {
    const rows = [
      row({ accountId: "b", adapter: "chatgpt", percent: 100, limitAt: NOW }),
      row({ startedAt: NOW - 10 * DAY }),
      row({ percent: 100, limitAt: NOW }),
    ];
    const all = H.summarize(rows, [], { now: NOW });
    expect(all.adapters.map((a) => a.adapter).join()).toBe("claude,chatgpt");
    expect(all.adapters[0]).toMatchObject({ cycles: 2, hits: 1, avg: 75, lastHit: NOW });
    const week = H.summarize(rows, [], { now: NOW, days: 7, adapter: "claude" });
    expect(week.accounts.length).toBe(1);
    expect(week.accounts[0].cycles).toBe(1);
    expect(week.adapters.length).toBe(2);
  });

  it("drops old rows and caps the size", () => {
    expect(H.prune([row({ startedAt: NOW - 91 * DAY })], NOW).length).toBe(0);
    const many = Array.from({ length: H.MAX_ROWS + 5 }, () => row());
    expect(H.prune(many, NOW).length).toBe(H.MAX_ROWS);
  });
});
