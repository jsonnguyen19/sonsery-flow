// ============================================================
// ACCOUNT STORE - usage limits of web AI accounts
// ============================================================
// Data model (chrome.storage.local.aiAccounts):
// [{ id, email, adapter, usedPercent, resetHours, resetAt, blockedUntil }]
// resetAt / blockedUntil are epoch ms or null. Expiry is computed on read,
// so no background timer is needed. No passwords, cookies or tokens here.

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const STORAGE_KEY = "aiAccounts";
  const HOUR_MS = 60 * 60 * 1000;
  const DEFAULT_RESET_HOURS = 5;
  const MAX_RESET_HOURS = 720;
  const MAX_DATE_MS = 8.64e15;

  // Keys match window.__RUNCTX__.AppAdapters (fallback excluded).
  const ADAPTERS = [
    { id: "claude", label: "Claude", hosts: ["claude.ai"] },
    { id: "chatgpt", label: "ChatGPT", hosts: ["chatgpt.com"] },
    { id: "deepseek", label: "DeepSeek", hosts: ["chat.deepseek.com"] },
    { id: "gemini", label: "Gemini", hosts: ["gemini.google.com"] },
    { id: "aistudio", label: "AI Studio", hosts: ["aistudio.google.com"] },
    { id: "qwen", label: "Qwen", hosts: ["chat.qwen.ai"] },
    { id: "zai", label: "Z.ai", hosts: ["chat.z.ai"] },
    { id: "kimi", label: "Kimi", hosts: ["kimi.ai", "kimi.com"] },
    { id: "huggingface", label: "HuggingFace", hosts: ["huggingface.co"] },
    { id: "ptero", label: "Ptero", hosts: ["ptero.pro"] },
    { id: "duck", label: "Duck.ai", hosts: ["duck.ai"] },
    { id: "arena", label: "Arena", hosts: ["arena.ai"] },
  ];

  function adapterForUrl(url) {
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return null;
    }
    const found = ADAPTERS.find((a) => a.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
    return found ? found.id : null;
  }

  function clampPercent(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, n));
  }

  // A usable epoch-ms value, or null.
  function timestamp(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 && n <= MAX_DATE_MS ? n : null;
  }

  // Account as it stands at `now`: expired windows are cleared.
  function effective(account, now) {
    const a = { ...account };
    if (a.resetAt && now >= a.resetAt) {
      a.usedPercent = 0;
      a.resetAt = null;
    }
    if (a.blockedUntil && now >= a.blockedUntil) a.blockedUntil = null;
    return a;
  }

  function isBlocked(account) {
    return Boolean(account.blockedUntil) || account.usedPercent >= 100;
  }

  function availableAt(account) {
    const session = account.usedPercent >= 100 ? account.resetAt || Infinity : 0;
    return Math.max(session, account.blockedUntil || 0);
  }

  // Usable first (least used, then soonest reset), blocked last (soonest free).
  function sortAccounts(list, now) {
    return list
      .map((a) => effective(a, now))
      .sort((a, b) => {
        const blockedA = isBlocked(a);
        const blockedB = isBlocked(b);
        if (blockedA !== blockedB) return blockedA ? 1 : -1;
        const diff = blockedA
          ? availableAt(a) - availableAt(b)
          : a.usedPercent - b.usedPercent || (a.resetAt || Infinity) - (b.resetAt || Infinity);
        return diff || a.email.localeCompare(b.email);
      });
  }

  // The window starts at the first non-zero value and is not pushed back later.
  // Setting 0 means "fresh again", so it also lifts a long lock.
  function applyUsage(account, percent, now) {
    const a = effective(account, now);
    a.usedPercent = clampPercent(percent);
    if (a.usedPercent === 0) {
      a.resetAt = null;
      a.blockedUntil = null;
    } else if (!a.resetAt) {
      a.resetAt = now + a.resetHours * HOUR_MS;
    }
    return a;
  }

  // Accepts "3", "3:20", "3h20", "3h 20m", "45m". Returns minutes or null.
  function parseDuration(text) {
    const s = String(text || "")
      .trim()
      .toLowerCase();
    let minutes;
    let m = s.match(/^(\d+)\s*m$/);
    if (m) {
      minutes = Number(m[1]);
    } else {
      m = s.match(/^(\d+)\s*(?:(?:h|:)\s*(?:([0-5]?\d)\s*m?)?)?$/);
      if (!m) return null;
      minutes = Number(m[1]) * 60 + Number(m[2] || 0);
    }
    return minutes > 0 && minutes <= MAX_RESET_HOURS * 60 ? minutes : null;
  }

  function validate(input, existing, editingId) {
    const email = String(input?.email || "").trim();
    const adapter = String(input?.adapter || "");
    const resetHours = Number(input?.resetHours ?? DEFAULT_RESET_HOURS);
    if (!email) return { ok: false, error: "Email is required" };
    if (!ADAPTERS.some((a) => a.id === adapter)) return { ok: false, error: "Unknown AI" };
    if (!(resetHours >= 1 && resetHours <= MAX_RESET_HOURS)) {
      return { ok: false, error: `Reset hours must be 1-${MAX_RESET_HOURS}` };
    }
    const clash = existing.some(
      (a) =>
        a.id !== editingId && a.adapter === adapter && a.email.toLowerCase() === email.toLowerCase()
    );
    if (clash) return { ok: false, error: "This account already exists for that AI" };
    const blockedUntil = timestamp(input?.blockedUntil);
    return { ok: true, value: { email, adapter, resetHours, blockedUntil } };
  }

  async function getAll() {
    const data = await chrome.storage.local.get([STORAGE_KEY]);
    return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
  }

  async function setAll(list) {
    await chrome.storage.local.set({ [STORAGE_KEY]: list });
  }

  // Writes are read-modify-write, so run them one at a time.
  let queue = Promise.resolve();
  function serialized(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

  function newId() {
    return `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // Create (no id) or edit (with id). Usage and reset time are kept on edit,
  // and so is the lock unless the input carries blockedUntil.
  function save(input, id) {
    return serialized(async () => {
      const list = await getAll();
      const v = validate(input, list, id);
      if (!v.ok) return v;
      if (!id) {
        const account = { id: newId(), usedPercent: 0, resetAt: null, ...v.value };
        await setAll([...list, account]);
        return { ok: true, account };
      }
      const index = list.findIndex((a) => a.id === id);
      if (index < 0) return { ok: false, error: "Account not found" };
      const value = { ...v.value };
      if (!Object.hasOwn(input, "blockedUntil")) delete value.blockedUntil;
      list[index] = { ...list[index], ...value };
      await setAll(list);
      return { ok: true, account: list[index] };
    });
  }

  function patch(id, change) {
    return serialized(async () => {
      const list = await getAll();
      const index = list.findIndex((a) => a.id === id);
      if (index < 0) return null;
      list[index] = change(list[index]);
      await setAll(list);
      return list[index];
    });
  }

  function setUsage(id, percent, now = Date.now()) {
    return patch(id, (a) => applyUsage(a, percent, now));
  }

  function setResetIn(id, minutes, now = Date.now()) {
    return patch(id, (a) => ({ ...effective(a, now), resetAt: now + minutes * 60 * 1000 }));
  }

  function remove(id) {
    return serialized(async () => {
      const list = await getAll();
      await setAll(list.filter((a) => a.id !== id));
    });
  }

  // An imported row, made consistent: expired usage is 0, running usage always
  // has a reset time and 0% never shows a countdown.
  function importedAccount(item, value, previous, now) {
    const account = effective(
      {
        id: previous?.id || newId(),
        ...value,
        blockedUntil: value.blockedUntil || previous?.blockedUntil || null,
        usedPercent: clampPercent(item.usedPercent),
        resetAt: timestamp(item.resetAt),
      },
      now
    );
    if (account.usedPercent === 0) account.resetAt = null;
    else if (!account.resetAt) account.resetAt = now + account.resetHours * HOUR_MS;
    return account;
  }

  // Merge from a settings file, matched by email + AI. Invalid rows are skipped.
  function importAccounts(items, now = Date.now()) {
    return serialized(async () => {
      const list = await getAll();
      let imported = 0;
      for (const item of Array.isArray(items) ? items : []) {
        const v = validate(item, [], null);
        if (!v.ok) continue;
        const index = list.findIndex(
          (a) =>
            a.adapter === v.value.adapter && a.email.toLowerCase() === v.value.email.toLowerCase()
        );
        const account = importedAccount(item, v.value, list[index], now);
        if (index < 0) list.push(account);
        else list[index] = account;
        imported++;
      }
      if (imported > 0) await setAll(list);
      return imported;
    });
  }

  window.__RUNCTX_POPUP__.AccountStore = {
    ADAPTERS,
    DEFAULT_RESET_HOURS,
    adapterForUrl,
    effective,
    isBlocked,
    availableAt,
    sortAccounts,
    applyUsage,
    parseDuration,
    validate,
    getAll,
    save,
    setUsage,
    setResetIn,
    remove,
    importAccounts,
  };
})();
