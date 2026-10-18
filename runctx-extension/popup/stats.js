// ============================================================
// STATS TAB — sub-tab Analytics (By Tool / By AI / Timeline)
// ============================================================
// Mirrors tabs.js pattern for the main tab, project.js pattern for sub-tabs.
// Data comes from the bridge GET /analytics (via background RUNCTX_BRIDGE_ANALYTICS).

(function () {
  const SUBTABS = ["overview", "windows", "bytool", "byai", "timeline"];
  const PRO_ONLY_SUBTABS = ["windows", "bytool", "byai", "timeline"];

  const _state = { activeSubtab: "overview", data: null, isPro: false };

  // ------------------------------------------------------------
  // Pro gating
  // ------------------------------------------------------------
  // The analytics sub-tabs (Windows / By Tool / By AI / Timeline) are Pro-only.
  // Community build has no license.js loaded OR an unlicensed state -> hide
  // every Pro sub-tab and force Overview. This keeps a single source file for
  // both editions (the split scripts only differ by which <script> is present).
  async function detectPro() {
    try {
      if (typeof chrome === "undefined" || !chrome.storage?.local) return false;
      const data = await chrome.storage.local.get(["license"]);
      const lic = data?.license;
      if (!lic?.key) return false;
      return lic.status === "active" || lic.status === "expired";
    } catch {
      return false;
    }
  }

  function applyProGating() {
    const isPro = _state.isPro;
    document.querySelectorAll(".stats-subtab-btn").forEach((btn) => {
      const isProTab = PRO_ONLY_SUBTABS.includes(btn.dataset.subtab);
      btn.style.display = isPro || !isProTab ? "" : "none";
    });
    // Actions row (export/reset) is Pro-only too.
    // Only the Pro actions block (Export/Reset analytics). Target by ID to
    // avoid ambiguity with the session-reset block, which shares the
    // `.stats-actions` class but must stay visible for every user.
    // (Prior selector relied on DOM structure/order and would silently break
    // if the markup were reordered.)
    const actions = document.getElementById("statsActionsPro");
    if (actions) actions.style.display = isPro ? "" : "none";
    if (!isPro && _state.activeSubtab !== "overview") {
      switchSubtab("overview");
    }
  }

  // ------------------------------------------------------------
  // Bridge helpers
  // ------------------------------------------------------------

  function bridgeAnalytics() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_ANALYTICS" }, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          // res = {ok, status, data} from proxyBridgeJson; res.data = bridge body
          // {success, data: <aggregate>, error}. Take res.data.data = aggregate.
          resolve(res?.data?.data || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function bridgeExport(format) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_ANALYTICS_EXPORT", format }, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          // res.data = {success, data: {format, text}, error} -> take .data.data
          resolve(res?.data?.data || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function bridgeReset() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_ANALYTICS_RESET" }, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res?.data?.data || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  // ------------------------------------------------------------
  // Sub-tab switching
  // ------------------------------------------------------------

  function switchSubtab(name) {
    if (!SUBTABS.includes(name)) return;
    _state.activeSubtab = name;
    document.querySelectorAll(".stats-subtab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.subtab === name);
    });
    document.querySelectorAll(".stats-panel").forEach((p) => {
      p.classList.toggle("active", p.dataset.panel === name);
    });
  }

  // ------------------------------------------------------------
  // Render helpers
  // ------------------------------------------------------------

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pct(n, total) {
    if (!total) return 0;
    return Math.round((n / total) * 100);
  }

  const EMPTY_ICONS = {
    chart:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"></path><rect x="7" y="12" width="3" height="6"></rect><rect x="12" y="8" width="3" height="10"></rect><rect x="17" y="5" width="3" height="13"></rect></svg>',
    check:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
    clock:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>',
  };

  function emptyState(iconKey, title, sub) {
    return `<div class="stats-empty">
      <div class="stats-empty-icon">${EMPTY_ICONS[iconKey] || EMPTY_ICONS.chart}</div>
      <div class="stats-empty-title">${esc(title)}</div>
      <div class="stats-empty-sub">${esc(sub)}</div>
    </div>`;
  }

  function fmtMs(ms) {
    const n = Number(ms) || 0;
    if (n < 1000) return `${n}ms`;
    return `${(n / 1000).toFixed(1)}s`;
  }

  function renderWindows(data) {
    const w = data?.windows || {};
    Object.keys(w).forEach((label) => {
      const cell = document.querySelector(`[data-win="${label}"]`);
      const rate = document.querySelector(`[data-winrate="${label}"]`);
      const info = w[label] || { count: 0, rate_per_sec: 0 };
      if (cell) cell.textContent = (info.count || 0).toLocaleString();
      if (rate) {
        const rps = Number(info.rate_per_sec) || 0;
        rate.textContent = rps >= 1 ? `${rps.toFixed(1)}/s` : `${rps.toFixed(3)}/s`;
      }
    });
    const s = data?.sessions || {};
    const cEl = document.getElementById("statsSessionCount");
    const aEl = document.getElementById("statsSessionAvg");
    const mEl = document.getElementById("statsSessionMax");
    if (cEl) cEl.textContent = (s.count || 0).toLocaleString();
    if (aEl) aEl.textContent = s.avg_payloads == null ? "—" : String(s.avg_payloads);
    if (mEl) mEl.textContent = (s.max_payloads || 0).toLocaleString();
  }

  function renderSummary(data) {
    const totalEl = document.getElementById("statsSummaryTotal");
    const successEl = document.getElementById("statsSummarySuccess");
    const pillEl = document.getElementById("statsSummaryPill");
    const total = data?.total || 0;
    const rate = data?.success_rate || 0;
    if (totalEl) totalEl.textContent = total.toLocaleString();
    if (successEl) successEl.textContent = `${rate}%`;
    if (pillEl) {
      let label = "healthy";
      if (total === 0) label = "idle";
      else if (rate < 50) label = "critical";
      else if (rate < 80) label = "degraded";
      pillEl.textContent = label;
      pillEl.classList.toggle("critical", label === "critical");
      pillEl.classList.toggle("degraded", label === "degraded");
      pillEl.classList.toggle("idle", label === "idle");
    }
  }

  function renderByTool(data) {
    const rows = data?.by_tool || [];
    const total = data?.total || 0;
    const list = document.getElementById("statsByToolList");
    const failures = document.getElementById("statsFailureList");
    if (list) {
      if (!rows.length) {
        list.innerHTML = emptyState(
          "chart",
          "No tool activity yet",
          "Run a payload to see per-tool breakdown."
        );
      } else {
        list.innerHTML = rows
          .map((r) => {
            const p = pct(r.count, total);
            return `
              <div class="stats-bar-row">
                <span class="stats-bar-label">${esc(r.tool)}</span>
                <div class="stats-bar-track"><div class="stats-bar-fill" style="width:${p}%"></div></div>
                <span class="stats-bar-count">${r.count} (${p}%)</span>
                <span class="stats-bar-avg">${fmtMs(r.avg_ms)}</span>
              </div>`;
          })
          .join("");
      }
    }
    if (failures) {
      const fb = data?.failure_breakdown || [];
      if (!fb.length) {
        failures.innerHTML = emptyState(
          "check",
          "No failures",
          "Every operation succeeded. Nice work."
        );
      } else {
        failures.innerHTML = fb
          .map(
            (f) =>
              `<div class="stats-fail-row"><span class="stats-fail-dot"></span><span class="stats-fail-type">${esc(
                f.error_type
              )}</span><span class="stats-fail-count">×${f.count}</span></div>`
          )
          .join("");
      }
    }
  }

  function renderByAi(data) {
    const rows = data?.by_ai || [];
    const total = data?.total || 0;
    const list = document.getElementById("statsByAiList");
    if (!list) return;
    if (!rows.length) {
      list.innerHTML = emptyState(
        "chart",
        "No AI activity yet",
        "Copy a payload from a chat tab to start tracking origin."
      );
      return;
    }
    list.innerHTML = rows
      .map((r) => {
        const p = pct(r.count, total);
        return `
          <div class="stats-bar-row stats-bar-row--ai">
            <span class="stats-bar-label">${esc(r.role)}</span>
            <div class="stats-bar-track"><div class="stats-bar-fill stats-bar-fill--ai" style="width:${p}%"></div></div>
            <span class="stats-bar-count">${r.count} ops</span>
            <span class="stats-bar-avg">${r.success_rate}% · ${fmtMs(r.avg_ms)}</span>
          </div>`;
      })
      .join("");
  }

  function renderTimeline(data) {
    const buckets = data?.timeline || [];
    const chart = document.getElementById("statsTimelineChart");
    if (!chart) return;
    const hasData = buckets.some((b) => b.count > 0);
    if (!buckets.length || !hasData) {
      chart.innerHTML = emptyState(
        "clock",
        "No activity in 24h",
        "Payloads from the last 24 hours will appear here."
      );
      return;
    }
    const max = Math.max(1, ...buckets.map((b) => b.count));
    const cols = buckets
      .map((b) => {
        const h = b.count ? Math.max(4, Math.round((b.count / max) * 100)) : 0;
        const failedH = b.count ? Math.round((b.failed / b.count) * h) : 0;
        const emptyClass = b.count === 0 ? " is-empty" : "";
        return `
          <div class="stats-tl-col" title="${b.count} payloads · ${b.failed} failed">
            <div class="stats-tl-stack${emptyClass}" style="height:${h}%">
              <div class="stats-tl-failed" style="height:${failedH}%"></div>
            </div>
          </div>`;
      })
      .join("");
    chart.innerHTML = `<div class="stats-tl-bars">${cols}</div><div class="stats-tl-axis"><span>24h ago</span><span>18h</span><span>12h</span><span>6h</span><span>now</span></div>`;
  }

  function skeletonRows(n) {
    let html = "";
    for (let i = 0; i < n; i++) {
      html += `<div class="stats-skel-row"><span class="stats-skel-bar"></span></div>`;
    }
    return html;
  }

  function renderSkeleton() {
    const totalEl = document.getElementById("statsSummaryTotal");
    const successEl = document.getElementById("statsSummarySuccess");
    const pillEl = document.getElementById("statsSummaryPill");
    if (totalEl) totalEl.textContent = "—";
    if (successEl) successEl.textContent = "—";
    if (pillEl) {
      pillEl.textContent = "loading";
      pillEl.classList.remove("critical", "degraded", "idle");
    }
    const byTool = document.getElementById("statsByToolList");
    if (byTool) byTool.innerHTML = skeletonRows(4);
    const failures = document.getElementById("statsFailureList");
    if (failures) failures.innerHTML = skeletonRows(2);
    const byAi = document.getElementById("statsByAiList");
    if (byAi) byAi.innerHTML = skeletonRows(3);
    const tl = document.getElementById("statsTimelineChart");
    if (tl) tl.innerHTML = `<div class="stats-skel-timeline"></div>`;
    const winGrid = document.getElementById("statsWindowsGrid");
    if (winGrid) {
      winGrid.querySelectorAll(".stats-win-value").forEach((el) => (el.textContent = "—"));
      winGrid.querySelectorAll(".stats-win-rate").forEach((el) => (el.textContent = "—"));
    }
    const sCount = document.getElementById("statsSessionCount");
    const sAvg = document.getElementById("statsSessionAvg");
    const sMax = document.getElementById("statsSessionMax");
    if (sCount) sCount.textContent = "—";
    if (sAvg) sAvg.textContent = "—";
    if (sMax) sMax.textContent = "—";
  }

  function render(data) {
    _state.data = data;
    renderSummary(data);
    renderWindows(data);
    renderByTool(data);
    renderByAi(data);
    renderTimeline(data);
  }

  // ------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------

  async function refresh() {
    // First load (no data yet) -> show skeleton to avoid a "janky box".
    if (!_state.data) renderSkeleton();
    // Re-detect Pro on every refresh so activation/deactivation (and
    // cross-context license changes) toggle the Pro sub-tabs immediately
    // without requiring a popup reload.
    _state.isPro = await detectPro();
    applyProGating();
    const data = await bridgeAnalytics();
    render(data);
  }

  async function downloadExport(format) {
    const res = await bridgeExport(format);
    const text = res?.text;
    if (!text) return;
    const mime = format === "csv" ? "text/csv" : "application/json";
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const ymd = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `sonsery-analytics-${ymd}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function resetAnalytics() {
    if (
      !confirm(
        "Reset ALL analytics data? This clears every counter across all sub-tabs (Windows, By Tool, By AI, Timeline). This cannot be undone."
      )
    )
      return;
    await bridgeReset();
    await refresh();
  }

  // ------------------------------------------------------------
  // Init
  // ------------------------------------------------------------

  function init() {
    const subtabsEl = document.getElementById("statsSubtabs");
    if (subtabsEl) {
      subtabsEl.addEventListener("click", (e) => {
        const btn = e.target.closest(".stats-subtab-btn");
        if (!btn) return;
        // Pro gate: refuse to switch to a Pro-only sub-tab when not licensed.
        if (!_state.isPro && PRO_ONLY_SUBTABS.includes(btn.dataset.subtab)) return;
        switchSubtab(btn.dataset.subtab);
      });
    }

    // Detect Pro status, then apply gating. Async — the click handler reads
    // _state.isPro at click time, so a late resolve is safe.
    detectPro().then((isPro) => {
      _state.isPro = isPro;
      applyProGating();
    });

    const exportCsv = document.getElementById("statsExportCsv");
    if (exportCsv) exportCsv.addEventListener("click", () => downloadExport("csv"));

    const exportJson = document.getElementById("statsExportJson");
    if (exportJson) exportJson.addEventListener("click", () => downloadExport("json"));

    const resetBtn = document.getElementById("statsResetAnalytics");
    if (resetBtn) resetBtn.addEventListener("click", () => resetAnalytics());

    // NOTE: #statsResetSession is wired inside popup/tokens.js (self-contained)
    // because stats.js is Pro-only and is stripped from the Community build,
    // while the Reset session button ships in both editions.

    switchSubtab("overview");

    // Show skeleton as soon as the popup opens — do not wait for the user to visit the tab.
    if (!_state.data) renderSkeleton();
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.refreshAnalytics = refresh;
  window.__RUNCTX_POPUP__.initStatsAnalytics = init;
})();
