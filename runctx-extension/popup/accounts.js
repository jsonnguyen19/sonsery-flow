// ============================================================
// ACCOUNTS TAB - usage sliders and rotation order
// ============================================================
// No timers on purpose: the list is rebuilt only when the tab is opened, on
// Reload, or after add / edit / delete. Dragging a slider never reorders it.
// Reuses the Skills tab section / list / button styles so both tabs match.

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  const Store = window.__RUNCTX_POPUP__.AccountStore;
  const byId = (id) => document.getElementById(id);
  let editingId = null;
  let view = "list";

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function iconButton(icon, title, onClick) {
    const el = make("button", "skill-icon-btn", icon);
    el.type = "button";
    el.title = title;
    el.setAttribute("aria-label", title);
    el.addEventListener("click", onClick);
    return el;
  }

  const adapterLabel = (id) => Store.ADAPTERS.find((a) => a.id === id)?.label || id;

  function formatTime(ts) {
    const date = new Date(ts);
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const sameDay = date.toDateString() === new Date().toDateString();
    return sameDay ? time : `${time} ${date.toLocaleDateString()}`;
  }

  function formatLeft(ts) {
    const minutes = Math.max(0, Math.ceil((ts - Date.now()) / 60000));
    if (minutes >= 24 * 60) {
      return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
    }
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }

  function statusText(account) {
    if (!account.resetAt) return "Ready";
    return `Resets ${formatTime(account.resetAt)} · ${formatLeft(account.resetAt)} left`;
  }

  function usageLevel(percent) {
    if (percent >= 90) return "high";
    return percent >= 70 ? "mid" : "low";
  }

  // Click the reset text to type the real time left shown by the AI site.
  function editResetTime(account, statusEl, onSaved) {
    const input = make("input", "accounts-reset-input");
    input.type = "text";
    input.placeholder = "Time left, e.g. 3:20 then Enter";
    input.title = "Examples: 3:20, 3h, 45m";
    statusEl.replaceWith(input);
    input.focus();
    input.addEventListener("input", () => input.classList.remove("invalid"));
    input.addEventListener("blur", () => input.replaceWith(statusEl), { once: true });
    input.addEventListener("keydown", async (event) => {
      if (event.key === "Escape") input.blur();
      if (event.key !== "Enter") return;
      const minutes = Store.parseDuration(input.value);
      if (!minutes) {
        input.classList.add("invalid");
        return;
      }
      const saved = await Store.setResetIn(account.id, minutes);
      input.blur();
      if (saved) onSaved(saved);
      else await renderAccounts();
    });
  }

  // Value for a datetime-local input, in local time.
  function toLocalInput(ts) {
    const offset = new Date(ts).getTimezoneOffset() * 60000;
    return new Date(ts - offset).toISOString().slice(0, 16);
  }

  function textButton(text, className, onClick) {
    const el = make("button", className, text);
    el.type = "button";
    el.addEventListener("click", onClick);
    return el;
  }

  function editBan(account, statusEl) {
    // Already replaced by an open editor.
    if (!statusEl.isConnected) return;
    const box = make("div", "accounts-ban");
    const input = make("input", "accounts-ban-input");
    input.type = "datetime-local";
    input.min = toLocalInput(Date.now());
    input.setAttribute("aria-label", `Banned until, for ${account.email}`);
    input.addEventListener("input", () => input.classList.remove("invalid"));

    const finish = async (until) => {
      const saved = await Store.setBan(account.id, until);
      // Re-render so the account moves and "Use next" follows.
      if (saved) await renderAccounts();
      else input.classList.add("invalid");
    };
    const save = () => finish(new Date(input.value).getTime() || 0);
    const cancel = () => box.replaceWith(statusEl);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save();
      if (event.key === "Escape") cancel();
    });

    box.append(
      make("span", "accounts-stat-line", "Banned until"),
      input,
      textButton("Save", "action-btn primary accounts-tool-btn", save)
    );
    box.append(textButton("Cancel", "action-btn accounts-tool-btn", cancel));
    statusEl.replaceWith(box);
    input.focus();
  }

  // A banned account is read-only: only Unban and the time left.
  function renderBanned(account) {
    const item = make("div", "accounts-item blocked");
    const head = make("div", "accounts-item-head");
    const name = make("span", "accounts-email", account.email);
    name.title = account.email;
    const unban = textButton("Unban", "action-btn accounts-tool-btn accounts-unban", async () => {
      unban.disabled = true;
      await Store.setBan(account.id, null);
      await renderAccounts();
    });
    head.append(name, unban);
    const until = account.blockedUntil;
    item.append(
      head,
      make("div", "accounts-ban-left", `Banned · ${formatLeft(until)} left`),
      make("div", "accounts-stat-line", `Opens ${formatTime(until)}`)
    );
    return item;
  }

  function renderItem(initial, isNext) {
    if (initial.blockedUntil) return renderBanned(initial);
    let account = initial;
    const item = make("div", "accounts-item");

    const head = make("div", "accounts-item-head");
    const name = make("span", "accounts-email", account.email);
    name.title = account.email;
    const badge = make("span", "accounts-badge", "Use next");
    badge.hidden = !isNext;
    const remove = iconButton("✕", "Delete", async () => {
      // Two clicks to delete, so a stray click does nothing.
      if (!remove.classList.contains("confirm")) {
        remove.classList.add("confirm");
        remove.textContent = "Delete?";
        return;
      }
      await Store.remove(account.id);
      if (editingId === account.id) closeForm();
      await renderAccounts();
    });
    remove.classList.add("danger");
    remove.addEventListener("blur", () => {
      remove.classList.remove("confirm");
      remove.textContent = "✕";
    });
    head.append(
      name,
      badge,
      iconButton("⊘", "Ban until…", () => editBan(account, status)),
      iconButton("✎", "Edit", () => openForm(account)),
      remove
    );

    const usage = make("div", "accounts-usage");
    const slider = make("input", "accounts-slider");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "5";
    slider.value = String(account.usedPercent);
    slider.setAttribute("aria-label", `Used percent for ${account.email}`);
    const percent = make("span", "accounts-percent");
    usage.append(slider, percent);

    const status = make("button", "accounts-status");
    status.type = "button";

    const paint = (value) => {
      percent.textContent = `${value}%`;
      usage.dataset.level = usageLevel(Number(value));
      slider.style.setProperty("--pct", `${value}%`);
    };
    const refresh = () => {
      paint(account.usedPercent);
      status.textContent = statusText(account);
      status.disabled = !account.resetAt;
      status.title = "Click to correct the reset time";
      item.classList.toggle("blocked", Store.isBlocked(account));
      if (Store.isBlocked(account)) badge.hidden = true;
    };
    const apply = (saved) => {
      account = saved;
      refresh();
    };

    slider.addEventListener("input", () => paint(slider.value));
    slider.addEventListener("change", async () => {
      const saved = await Store.setUsage(account.id, slider.value);
      if (saved) apply(saved);
    });
    status.addEventListener("click", () => editResetTime(account, status, apply));

    item.append(head, usage, status);
    refresh();
    return item;
  }

  function renderSection(adapter, accounts) {
    const section = make("div");
    const header = make("div", "skill-section-header");
    const title = make("span", "skill-section-title", adapterLabel(adapter));
    title.append(make("span", "skill-section-count", String(accounts.length)));
    header.append(title);

    const list = make("div", "skill-section-list");
    const next = accounts.find((a) => !Store.isBlocked(a));
    accounts.forEach((a) => list.append(renderItem(a, a === next)));

    section.append(header, list);
    return section;
  }

  function statItem(name, row) {
    const item = make("div", "accounts-item");
    const head = make("div", "accounts-item-head");
    const label = make("span", "accounts-email", name);
    label.title = name;
    head.append(label);
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const counts = `${plural(row.cycles, "cycle")} · ${plural(row.hits, "limit hit")} · avg ${row.avg}%`;
    const last = row.lastHit ? `Last limit ${formatTime(row.lastHit)}` : "No limit hit";
    item.append(
      head,
      make("div", "accounts-stat-line", counts),
      make("div", "accounts-stat-line", last)
    );
    return item;
  }

  function statSection(title, items) {
    const section = make("div");
    const header = make("div", "skill-section-header");
    header.append(make("span", "skill-section-title", title));
    const list = make("div", "skill-section-list");
    if (items.length) list.append(...items);
    else list.append(make("div", "skill-empty", "No usage recorded yet."));
    section.append(header, list);
    return section;
  }

  function clearButton() {
    const el = make("button", "action-btn", "Clear stats");
    el.type = "button";
    // Two clicks, like Delete.
    el.addEventListener("click", async () => {
      if (!el.classList.contains("confirm")) {
        el.classList.add("confirm");
        el.textContent = "Clear all history?";
        return;
      }
      await Store.clearHistory();
      await renderAccounts();
    });
    el.addEventListener("blur", () => {
      el.classList.remove("confirm");
      el.textContent = "Clear stats";
    });
    return el;
  }

  async function renderStats() {
    const stats = window.__RUNCTX_POPUP__.UsageHistory.summarize(
      await Store.getHistory(),
      await Store.getAll(),
      {
        now: Date.now(),
        days: Number(byId("accountsRange").value),
        adapter: byId("accountsFilter").value,
      }
    );
    const box = byId("accountsStats");
    box.textContent = "";
    box.append(
      statSection(
        "By AI",
        stats.adapters.map((row) => statItem(adapterLabel(row.adapter), row))
      ),
      statSection(
        "By account",
        stats.accounts.map((row) => {
          const gone = row.deleted ? " (deleted)" : "";
          return statItem(`${row.email} · ${adapterLabel(row.adapter)}${gone}`, row);
        })
      ),
      make("div", "accounts-stat-line", "Counted from your slider changes only."),
      clearButton()
    );
  }

  function setView(next) {
    view = next;
    const stats = view === "stats";
    if (stats) closeForm();
    byId("accountsList").hidden = stats;
    byId("accountsAdd").hidden = stats;
    byId("accountsStats").hidden = !stats;
    byId("accountsRange").hidden = !stats;
    for (const [id, active] of [
      ["accountsViewList", !stats],
      ["accountsViewStats", stats],
    ]) {
      byId(id).classList.toggle("primary", active);
      byId(id).setAttribute("aria-pressed", String(active));
    }
  }

  // detect: preselect the AI of the active tab (used when opening the tab).
  async function renderAccounts({ detect = false } = {}) {
    const filter = byId("accountsFilter");
    if (detect) {
      setView("list");
      closeForm();
      try {
        const tab = await getActiveTab();
        filter.value = Store.adapterForUrl(tab?.url) || "";
      } catch {
        filter.value = "";
      }
    }
    if (view === "stats") return renderStats();
    const all = Store.sortAccounts(await Store.getAll(), Date.now());
    const groups = new Map();
    all
      .filter((a) => !filter.value || a.adapter === filter.value)
      .forEach((a) => groups.set(a.adapter, [...(groups.get(a.adapter) || []), a]));

    const list = byId("accountsList");
    list.textContent = "";
    if (groups.size === 0) {
      const empty = make("div", "skill-section-list");
      empty.append(make("div", "skill-empty", "No accounts yet. Press + Add."));
      list.append(empty);
      return;
    }
    groups.forEach((accounts, adapter) => list.append(renderSection(adapter, accounts)));
  }

  function closeForm() {
    editingId = null;
    byId("accountsForm").hidden = true;
  }

  function openForm(account) {
    editingId = account?.id || null;
    byId("accountsFormTitle").textContent = account ? "Edit account" : "New account";
    byId("accountsEmail").value = account?.email || "";
    byId("accountsAdapter").value = account?.adapter || byId("accountsFilter").value || "claude";
    byId("accountsHours").value = account?.resetHours || Store.DEFAULT_RESET_HOURS;
    byId("accountsError").textContent = "";
    byId("accountsForm").hidden = false;
    byId("accountsForm").scrollIntoView({ block: "nearest" });
    byId("accountsEmail").focus();
  }

  async function submitForm(event) {
    event.preventDefault();
    const result = await Store.save(
      {
        email: byId("accountsEmail").value,
        adapter: byId("accountsAdapter").value,
        resetHours: byId("accountsHours").value,
      },
      editingId
    );
    if (!result.ok) {
      byId("accountsError").textContent = result.error;
      return;
    }
    closeForm();
    await renderAccounts();
  }

  function setup() {
    const filter = byId("accountsFilter");
    if (!filter) return;
    filter.append(new Option("All AIs", ""));
    Store.ADAPTERS.forEach((a) => {
      filter.append(new Option(a.label, a.id));
      byId("accountsAdapter").append(new Option(a.label, a.id));
    });
    filter.addEventListener("change", () => renderAccounts());
    byId("accountsReload").addEventListener("click", () => renderAccounts());
    byId("accountsAdd").addEventListener("click", () => openForm(null));
    byId("accountsCancel").addEventListener("click", closeForm);
    byId("accountsForm").addEventListener("submit", submitForm);
    byId("accountsRange").addEventListener("change", () => renderAccounts());
    for (const [id, next] of [
      ["accountsViewList", "list"],
      ["accountsViewStats", "stats"],
    ]) {
      byId(id).addEventListener("click", () => {
        setView(next);
        renderAccounts();
      });
    }
  }

  setup();
  window.__RUNCTX_POPUP__.renderAccounts = renderAccounts;
})();
