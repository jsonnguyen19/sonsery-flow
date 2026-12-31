// ============================================================
// USAGE HISTORY - one row per usage cycle, for the Accounts stats
// ============================================================
// Data model (chrome.storage.local.aiUsageHistory):
// [{ accountId, email, adapter, startedAt, endsAt, percent, limitAt }]
// Pure functions only: AccountStore does the reading and writing.

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const STORAGE_KEY = "aiUsageHistory";
  const DAY_MS = 24 * 60 * 60 * 1000;
  const KEEP_DAYS = 90;
  const MAX_ROWS = 500;

  // Rows are appended in time order, so the newest ones are at the end.
  function prune(rows, now) {
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => r && r.startedAt >= now - KEEP_DAYS * DAY_MS)
      .slice(-MAX_ROWS);
  }

  // The cycle of this account that has not reset yet, or -1.
  function openIndex(rows, accountId, now) {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].accountId === accountId && rows[i].endsAt > now) return i;
    }
    return -1;
  }

  // Called after the slider is released. Usage does not drop inside a real
  // cycle, so a lower value is a correction: below 100% it cancels the limit
  // hit, and 0% drops the cycle.
  function record(rows, account, now) {
    const next = prune(rows, now);
    const index = openIndex(next, account.id, now);
    if (account.usedPercent === 0) {
      if (index >= 0) next.splice(index, 1);
      return next;
    }
    if (!account.resetAt) return next;
    const previous = next[index];
    const row = {
      accountId: account.id,
      email: account.email,
      adapter: account.adapter,
      startedAt: previous?.startedAt || now,
      endsAt: account.resetAt,
      percent: account.usedPercent,
      limitAt: account.usedPercent >= 100 ? previous?.limitAt || now : null,
    };
    if (previous) next[index] = row;
    else next.push(row);
    return prune(next, now);
  }

  // Called when the reset time is corrected by hand.
  function reschedule(rows, account, now) {
    const next = prune(rows, now);
    const index = openIndex(next, account.id, now);
    if (index >= 0) next[index] = { ...next[index], endsAt: account.resetAt };
    return next;
  }

  function tally(groups, key, seed, row) {
    const g = groups.get(key) || { ...seed, cycles: 0, hits: 0, total: 0, lastHit: null };
    g.cycles++;
    g.total += row.percent;
    if (row.limitAt) {
      g.hits++;
      g.lastHit = Math.max(g.lastHit || 0, row.limitAt);
    }
    groups.set(key, g);
  }

  // Most cycles first: a big plan is used a lot but rarely hits its limit.
  function ranked(groups) {
    return [...groups.values()]
      .map(({ total, ...g }) => ({ ...g, avg: Math.round(total / g.cycles) }))
      .sort((a, b) => b.cycles - a.cycles || b.hits - a.hits || b.avg - a.avg);
  }

  // days = 0 means everything kept. The AI filter applies to accounts only, so
  // the AI comparison always shows every AI.
  function summarize(rows, accounts, { now, days = 0, adapter = "" }) {
    const known = new Map(accounts.map((a) => [a.id, a]));
    const byAdapter = new Map();
    const byAccount = new Map();
    for (const row of prune(rows, now)) {
      if (days && row.startedAt < now - days * DAY_MS) continue;
      tally(byAdapter, row.adapter, { adapter: row.adapter }, row);
      if (adapter && row.adapter !== adapter) continue;
      const current = known.get(row.accountId);
      const seed = {
        adapter: row.adapter,
        email: current?.email || row.email,
        deleted: !current,
      };
      tally(byAccount, `${row.accountId}|${row.adapter}`, seed, row);
    }
    return { adapters: ranked(byAdapter), accounts: ranked(byAccount) };
  }

  window.__RUNCTX_POPUP__.UsageHistory = {
    STORAGE_KEY,
    KEEP_DAYS,
    MAX_ROWS,
    prune,
    record,
    reschedule,
    summarize,
  };
})();
