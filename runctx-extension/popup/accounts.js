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
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }

  function statusText(account) {
    if (account.blockedUntil) return `Locked until ${formatTime(account.blockedUntil)}`;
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

  function renderItem(initial, isNext) {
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
    status.title = "Click to correct the reset time";

    const paint = (value) => {
      percent.textContent = `${value}%`;
      usage.dataset.level = usageLevel(Number(value));
      slider.style.setProperty("--pct", `${value}%`);
    };
    const refresh = () => {
      paint(account.usedPercent);
      status.textContent = statusText(account);
      status.disabled = !account.resetAt;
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

  // detect: preselect the AI of the active tab (used when opening the tab).
  async function renderAccounts({ detect = false } = {}) {
    const filter = byId("accountsFilter");
    if (detect) {
      closeForm();
      try {
        const tab = await getActiveTab();
        filter.value = Store.adapterForUrl(tab?.url) || "";
      } catch {
        filter.value = "";
      }
    }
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
  }

  setup();
  window.__RUNCTX_POPUP__.renderAccounts = renderAccounts;
})();
