// ============================================================
// TERMINAL LOGS TAB — POLL GET /log, RENDER, AUTO-SCROLL
// ============================================================
// View-only log viewer for the watcher. No input, no Ctrl+C.
// Polling always runs while the popup is open (starts at init), not stopped
// when leaving the tab.
// When the terminal tab is inactive: lines accumulate in `pending` (memory),
// no DOM writes -> avoids jank and flooding when the user returns.
// On return: flush `pending` into the DOM once -> fresh logs appear instantly.

(() => {
  const POLL_INTERVAL_MS = 700; // when the terminal tab is active
  const POLL_INTERVAL_HIDDEN_MS = 1500; // when another tab is active (reduce CPU)
  const LIMIT = 200;
  const NEAR_BOTTOM_PX = 40;
  const PENDING_CAP_LINES = 2000; // cap RAM growth when left on another tab
  // Persist `since` via chrome.storage.local.
  // Do NOT use chrome.storage.session: it is cleared on extension reload in
  // practice (verified via console log: loadSince -> 0 after reload even
  // though saveSince runs consistently). chrome.storage.local survives
  // browser restarts -> guard by comparing `next < since` to detect a watcher
  // restart (buffer reset, _log_seq back to 0): then reset the view + since=0
  // to re-render from scratch (semantically fresh logs).
  const SINCE_KEY = "runctx_terminal_since";

  const termState = {
    since: 0,
    hydrated: false,
    timer: null,
    running: false,
    autoScroll: true,
    tabActive: false, // is the terminal tab currently visible?
    pending: [], // lines buffered for render while the terminal tab is hidden
    pendingDropped: false,
    inFlight: false, // guard against overlapping pollLog calls (avoid 2 concurrent RPCs)
    rerunRequested: false, // a poll was skipped while in-flight -> rerun afterwards
  };

  function $(id) {
    return document.getElementById(id);
  }

  async function loadSince() {
    try {
      const data = await chrome.storage.local.get([SINCE_KEY]);
      const v = data?.[SINCE_KEY];
      return Number.isInteger(v) && v >= 0 ? v : 0;
    } catch (e) {
      console.warn("[terminal] loadSince failed:", e);
      return 0;
    }
  }

  function saveSince(v) {
    if (!Number.isInteger(v) || v < 0) return;
    // Fire-and-forget: do not block the poll loop.
    chrome.storage.local.set({ [SINCE_KEY]: v }).catch((e) => {
      console.warn("[terminal] saveSince failed:", e);
    });
  }

  function setLive(kind, label) {
    const dot = $("termLiveDot");
    const lbl = $("termLiveLabel");
    if (dot) {
      dot.classList.remove("on", "off");
      dot.classList.add(kind === "on" ? "on" : "off");
    }
    if (lbl) lbl.textContent = label;
  }

  function isNearBottom(el) {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }

  // Classify a line by its prefix to assign a color class (semantic highlight).
  // Does NOT parse ANSI — the backend already strips it. See docs/architecture/tabs.md (Terminal tab).
  function classifyLine(line) {
    if (!line) return null;
    if (line.startsWith("✗ ")) return "term-line-error";
    if (line.startsWith("⚠ ")) return "term-line-warn";
    if (line.startsWith("▸ ")) return "term-line-info";
    if (line.startsWith("✓ ")) return "term-line-success";
    if (line.startsWith("┌─ RUNCTX PAYLOAD DETECTED")) return "term-line-payload";
    if (line.startsWith("┌─ RESULT [OK]")) return "term-line-result-ok";
    if (line.startsWith("┌─ RESULT [FAIL]")) return "term-line-result-fail";
    if (line.startsWith("┌─") || line.startsWith("└─")) return "term-line-box";
    // Status lines: "Bridge     ...", "Watching   ...", "Ready      ..."
    if (/^(Bridge|Watching|Ready|Shell|Mode)\s+\S/.test(line)) return "term-line-status";
    return null;
  }

  function appendLines(lines) {
    const out = $("termOutput");
    const empty = $("termEmpty");
    // Scroll target moved to #termScroll when the interactive shell was added.
    const viewport = $("termScroll");
    if (!out || !lines || !lines.length) return;

    const wasNearBottom = viewport ? isNearBottom(viewport) : true;

    const fragment = document.createDocumentFragment();
    for (const line of lines) {
      const cls = classifyLine(line);
      if (cls) {
        const span = document.createElement("span");
        span.className = cls;
        span.textContent = line + "\n";
        fragment.appendChild(span);
      } else {
        fragment.appendChild(document.createTextNode(line + "\n"));
      }
    }
    out.appendChild(fragment);

    if (empty) empty.style.display = "none";

    if (viewport && wasNearBottom && termState.autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }

  function appendBanner(text) {
    const out = $("termOutput");
    const empty = $("termEmpty");
    if (!out) return;
    const span = document.createElement("span");
    span.className = "term-line-dropped";
    span.textContent = text + "\n";
    out.appendChild(span);
    if (empty) empty.style.display = "none";
  }

  function bridgeGetLog(since, limit) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_GET_LOG", since, limit }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (res?.error) {
          reject(new Error(res.error));
        } else {
          resolve(res);
        }
      });
    });
  }

  async function pollLog() {
    if (!termState.running) return;
    // If another poll is already in flight (e.g. the user switched tabs ->
    // setTerminalTabActive calls pollLog immediately while scheduleNext also
    // fired) -> skip and mark for rerun after the current poll finishes.
    // Avoids two concurrent bridge RPCs blocking the main thread and possibly
    // double-rendering lines.
    if (termState.inFlight) {
      termState.rerunRequested = true;
      return;
    }
    termState.inFlight = true;
    try {
      const res = await bridgeGetLog(termState.since, LIMIT);
      // Race guard: pollLog() may have been cancelled (running=false) during
      // the await. Do not append/setLive after stopping (avoids flicker +
      // late renders).
      if (!termState.running) return;
      if (!res?.ok || !res?.data?.ok) {
        setLive("off", "OFFLINE");
        return;
      }
      const { lines, next, dropped } = res.data;
      // Detect watcher restart: the server returns `next` < `since` when
      // `since` exceeds the new buffer's _log_seq (buffer reset, _log_seq
      // back to 0). This happens when the watcher restarts but the popup does
      // not (storage.local survives). -> clear the view + reset since=0 to
      // re-render from scratch (semantically fresh logs). Re-poll immediately
      // within the same tick to grab the full buffer.
      //
      // Known limitation: if the watcher restarts and the new buffer has
      // already exceeded the old `since` (e.g. since=50, new buffer has 60
      // lines) then `next > since` -> NOT detected. The client will render
      // seq 51-60 of the new watcher as if it were a continuation. Acceptable:
      // a watcher restart usually comes with a "watchctx started" banner in
      // the new buffer -> user notices. A proper fix requires a server-exposed
      // sessionId.
      if (Number.isInteger(next) && next < termState.since) {
        console.warn(
          "[terminal] WATCHER RESTART detect: next=",
          next,
          "< since=",
          termState.since,
          "-> reset view + since=0"
        );
        const out = $("termOutput");
        const empty = $("termEmpty");
        if (out) out.textContent = "";
        if (empty) empty.style.display = "";
        // Also clear pending: if the watcher restarted while the user was on
        // another tab, pending holds lines from the OLD watcher. Without
        // clearing, returning to the tab would flush old logs mixed with new.
        // See review 2026-09-18.
        termState.pending = [];
        termState.pendingDropped = false;
        termState.since = 0;
        saveSince(0);
        // Re-poll now (no interval wait) — safe from flooding since it is once.
        pollLog();
        return;
      }
      if (dropped) {
        if (termState.tabActive) {
          appendBanner("…older log lines dropped (buffer cap)…");
        } else {
          termState.pending.push("…older log lines dropped (buffer cap)…");
          termState.pendingDropped = true;
          trimPending();
        }
      }
      if (lines && lines.length) {
        if (termState.tabActive) {
          appendLines(lines);
        } else {
          for (const ln of lines) termState.pending.push(ln);
          trimPending();
        }
      }
      if (Number.isInteger(next)) {
        termState.since = next;
        saveSince(next);
      }
      setLive("on", "LIVE");
    } catch {
      setLive("off", "OFFLINE");
    } finally {
      termState.inFlight = false;
      // If a poll was requested while in-flight -> rerun once.
      // Placed in finally so it always runs after inFlight=false.
      if (termState.rerunRequested) {
        termState.rerunRequested = false;
        if (termState.running) pollLog();
      }
    }
  }

  function trimPending() {
    if (termState.pending.length <= PENDING_CAP_LINES) return;
    const excess = termState.pending.length - PENDING_CAP_LINES;
    termState.pending.splice(0, excess);
    termState.pendingDropped = true;
  }

  function flushPending() {
    if (!termState.pending.length) return;
    const lines = termState.pending;
    termState.pending = [];
    const hadDropped = termState.pendingDropped;
    termState.pendingDropped = false;
    if (hadDropped) appendBanner("…older log lines dropped (buffer cap)…");
    appendLines(lines);
    // After flushing, always jump to the bottom so the user sees the latest.
    const viewport = $("termScroll");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }

  // Start background polling. Called when a tab is pinned (via the gate in
  // initPolling below) or when the user opens the terminal tab while pinned.
  // `since` is hydrated from storage BEFORE the first poll to avoid refetching
  // the whole buffer after an extension reload.
  async function startBackgroundPolling() {
    if (termState.running) return;
    if (!termState.hydrated) {
      termState.since = await loadSince();
      termState.hydrated = true;
    }
    if (termState.running) return;
    termState.running = true;
    setLive("off", "IDLE");
    await pollLog();
    if (!termState.running) return;
    scheduleNext();
  }

  // Cached pin state shared by the log + subrun gates. Updated by
  // syncTerminalGate(). Default null = not pinned.
  // Declared BEFORE syncTerminalGate() to avoid a temporal-dead-zone
  // ReferenceError on the first sync call.
  let _pinnedTabId = null;

  // True when a tab is currently pinned. Used by subrun polling + the
  // setTerminalTabActive wrapper to avoid issuing /subruns requests while
  // nothing is pinned.
  function isPinned() {
    return _pinnedTabId !== null && _pinnedTabId !== undefined;
  }

  // PERF GATE: stop polling completely. Used when the pin is removed so that
  // no /log requests hit the bridge while nothing is pinned. Safe to call
  // multiple times. Clears the pending timer + flips the in-flight guards.
  function stopBackgroundPolling() {
    termState.running = false;
    termState.tabActive = false;
    termState.inFlight = false;
    termState.rerunRequested = false;
    termState.pending = [];
    termState.pendingDropped = false;
    if (termState.timer) {
      clearTimeout(termState.timer);
      termState.timer = null;
    }
    setLive("off", "IDLE");
  }

  // Re-evaluate the polling gate from storage. Only starts polling when a tab
  // is pinned; stops it otherwise. Cheap: called on init + on every relevant
  // storage change (pinnedTabId).
  async function syncTerminalGate() {
    let pinnedTabId = null;
    try {
      const st = await chrome.storage.local.get(["pinnedTabId"]);
      pinnedTabId = st?.pinnedTabId ?? null;
    } catch {
      pinnedTabId = null;
    }
    _pinnedTabId = pinnedTabId;
    if (!pinnedTabId) {
      stopBackgroundPolling();
      stopSubrunPolling();
      return;
    }
    // Pinned: keep polling. If the terminal tab is active, use the fast mode.
    await startBackgroundPolling();
    const activeBtn = document.querySelector(".tab-btn.active");
    if (activeBtn && activeBtn.dataset.tab === "terminal") {
      setTerminalTabActive(true);
    }
  }

  function scheduleNext() {
    if (termState.timer) {
      clearTimeout(termState.timer);
      termState.timer = null;
    }
    if (!termState.running) return;
    const interval = termState.tabActive ? POLL_INTERVAL_MS : POLL_INTERVAL_HIDDEN_MS;
    termState.timer = setTimeout(async () => {
      await pollLog();
      scheduleNext();
    }, interval);
  }

  // Called by tabs.js on tab change. Does not start/stop polling — only
  // switches the mode and flushes.
  //
  // PERF: previously this function flushed pending + called pollLog()
  // IMMEDIATELY in the click handler. With a large pending buffer (up to 2000
  // lines) or an in-flight poll, the main thread was blocked -> the terminal
  // tab appeared frozen. Fix: defer the heavy part to requestAnimationFrame
  // so the browser can paint the new tab first, and guard against overlapping
  // polls with the `inFlight` flag.
  function setTerminalTabActive(active) {
    const wasActive = termState.tabActive;
    termState.tabActive = !!active;
    if (active && !wasActive) {
      // Enable autoScroll immediately (cheap for the UI), defer the heavy part.
      termState.autoScroll = true;
      // Doi interval ve nhanh NGAY (khong doi rAF) de lan poll ke tiep dung nhip.
      scheduleNext();
      // Defer flush + poll to the next frame: the browser paints the tab first, avoiding jank.
      const run = () => {
        if (!termState.tabActive) return; // user already switched to another tab
        flushPending();
        pollLog();
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(run);
      } else {
        setTimeout(run, 0);
      }
      return;
    }
    scheduleNext();
  }

  // Backward compat: keep the old name but only switch modes, no start/stop.
  function startTerminalPolling() {
    setTerminalTabActive(true);
  }

  function stopTerminalPolling() {
    setTerminalTabActive(false);
  }

  function bindControls() {
    // Clear/Kill/Collapse are bound once in bindInteractiveTerminal(). The
    // scroll listener is also bound there (against #termScroll). This function
    // is kept as a no-op hook so the DOMContentLoaded wiring below still has
    // a stable target if we add tab-level controls later.
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls);
  } else {
    bindControls();
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.startTerminalPolling = startTerminalPolling;
  window.__RUNCTX_POPUP__.stopTerminalPolling = stopTerminalPolling;
  window.__RUNCTX_POPUP__.setTerminalTabActive = setTerminalTabActive;
  window.__RUNCTX_POPUP__.startBackgroundPolling = startBackgroundPolling;
  window.__RUNCTX_POPUP__.stopBackgroundPolling = stopBackgroundPolling;
  window.__RUNCTX_POPUP__.syncTerminalGate = syncTerminalGate;

  // Do NOT start polling unconditionally: perf fix. Polling is only started
  // when a tab is pinned. `syncTerminalGate()` reads pinnedTabId and either
  // starts (pinned) or stays stopped (not pinned). Also subscribe to storage
  // changes so the gate reacts immediately to pin/unpin. As soon as the user
  // pins a tab, polling resumes exactly like the old behaviour.
  function initPolling() {
    syncTerminalGate();
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes.pinnedTabId) {
          syncTerminalGate();
        }
      });
    }
  }
  // ============================================================
  // SUB-RUN PANEL — POLL GET /subruns, RENDER, KILL, RESIZE
  // ============================================================
  // Shows running shell commands (backend subruns registry).
  // Polls only while the terminal tab is active. Kill one or all via the
  // background proxy.

  const SUBRUN_POLL_MS = 1000;
  // Panel height: default / min / max (max = 70% of the terminal tab height).
  const SUBRUN_HEIGHT_DEFAULT = 120;
  const SUBRUN_HEIGHT_MIN = 60;
  const SUBRUN_HEIGHT_MAX_RATIO = 0.7;
  // Key storing the height in chrome.storage.local (survives extension reload).
  const SUBRUN_HEIGHT_KEY = "runctx_subrun_panel_height";

  const subrunState = {
    timer: null,
    running: false,
    items: [], // cache to avoid re-rendering when unchanged
    snapshot: "", // cheap hash of items to skip render
  };

  function bridgeGetSubruns() {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_SUBRUNS" }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (res?.error) {
          reject(new Error(res.error));
        } else {
          resolve(res);
        }
      });
    });
  }

  function bridgeKillSubrun({ subId, all }) {
    return new Promise((resolve, reject) => {
      const msg = all
        ? { type: "RUNCTX_BRIDGE_SUBRUNS_KILL", all: true }
        : { type: "RUNCTX_BRIDGE_SUBRUNS_KILL", sub_id: subId };
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (res?.error) {
          reject(new Error(res.error));
        } else {
          resolve(res);
        }
      });
    });
  }

  // Timeout (ms) before the UI hides an entry from the list.
  // Done -> 10s, error/stuck -> 30s. Running/killing are never hidden.
  const DONE_HIDE_MS = 10_000;
  const ERROR_HIDE_MS = 30_000;
  // Statuses considered "active" (still visible in the panel, can be killed).
  const ACTIVE_STATUSES = new Set(["running", "killing", "queued"]);
  // Terminal statuses (finished, shown for a while then hidden).
  const TERMINAL_STATUSES = new Set(["done", "error", "stuck"]);

  // Time format: < 60s uses seconds rounded to nearest (4.98s -> 5s).
  // >= 60s uses 'XmYY' / 'XhYY' with seconds floored (more stable).
  function formatDuration(ms) {
    const totalSecs = Math.max(0, ms / 1000);
    if (totalSecs < 60) {
      const rounded = Math.round(totalSecs);
      // Edge: 59.6s -> round = 60 -> show '59s' to avoid jumping to 1m00 early.
      return Math.min(rounded, 59) + "s";
    }
    const secs = Math.floor(totalSecs);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m < 60) return m + "m" + String(s).padStart(2, "0");
    const h = Math.floor(m / 60);
    return h + "h" + String(m % 60).padStart(2, "0");
  }

  // Return the actual end time: prefer finished_at if present, otherwise now.
  function endTimestamp(item) {
    if (item.finished_at) return item.finished_at;
    return Date.now();
  }

  // True if a terminal entry has exceeded its display window -> should be hidden from the UI.
  function isExpired(item) {
    if (!TERMINAL_STATUSES.has(item.status)) return false;
    const hideMs = item.status === "done" ? DONE_HIDE_MS : ERROR_HIDE_MS;
    const elapsed = Date.now() - endTimestamp(item);
    return elapsed > hideMs;
  }

  // Show elapsed by status:
  // - running/killing/queued: from started_at to now (increasing).
  // - done: actual runtime (started_at -> finished_at), static.
  // - error/stuck: same as done plus the exit code.
  function formatElapsedFor(item) {
    if (!item.started_at) return "--";
    if (ACTIVE_STATUSES.has(item.status)) {
      return formatDuration(Date.now() - item.started_at);
    }
    const finished = item.finished_at || item.started_at;
    return formatDuration(finished - item.started_at);
  }

  // escapeHtml lives in popup/dom-utils.js (shared; loaded before this file).

  // Truncate a long label -> first 60 chars + ellipsis. Full label lives in the title.
  function shortenLabel(label, max = 60) {
    const s = String(label || "(no label)");
    if (s.length <= max) return s;
    return s.slice(0, max - 1) + "…";
  }

  // Status text for the right column (done/error/queued have a suffix).
  function statusText(item) {
    const status = item.status || "running";
    if (status === "running") return "running";
    if (status === "killing") return "killing";
    if (status === "queued") return "queued";
    if (status === "done") return "done";
    if (status === "error") {
      const code = item.exit_code;
      return code != null ? `exit ${code}` : "failed";
    }
    if (status === "stuck") return "stuck";
    return status;
  }

  function subrunRowHtml(item) {
    const status = item.status || "running";
    const subId = item.sub_id || "";
    const fullLabel = item.label || item.command || "(no label)";
    const shortLabel = shortenLabel(fullLabel, 60);
    const elapsed = formatElapsedFor(item);
    const statusLabel = statusText(item);
    const canKill = status === "running" || status === "queued";
    const killBtn = canKill
      ? `<button class="subrun-kill" data-sub-id="${subId}" title="Kill">⏹</button>`
      : "";
    return `<div class="subrun-row status-${status}" data-sub-id="${subId}" title="${escapeHtml(fullLabel)}">
      <span class="subrun-dot"></span>
      <span class="subrun-label">${escapeHtml(shortLabel)}</span>
      <span class="subrun-elapsed">${elapsed}</span>
      <span class="subrun-status">${escapeHtml(statusLabel)}</span>
      ${killBtn}
    </div>`;
  }

  // Parse the index from sub_id '<payload_id>:<index>'. Falls back to Infinity on bad format.
  function subrunIndex(item) {
    const sid = item.sub_id || "";
    const i = sid.lastIndexOf(":");
    if (i < 0) return Number.MAX_SAFE_INTEGER;
    const n = parseInt(sid.slice(i + 1), 10);
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
  }

  // Filter out terminal entries past their display window.
  // Sort terminal-log style: the NEWEST item (largest started_at) sits LAST so
  // a new running item pushes in at the bottom and auto-scrolls down.
  // For equal started_at: fall back to subrunIndex (order the user wrote commands).
  function filterVisible(items) {
    const visible = items.filter((i) => !isExpired(i));
    return visible.sort((a, b) => {
      const ta = a.started_at || 0;
      const tb = b.started_at || 0;
      if (ta !== tb) return ta - tb;
      return subrunIndex(a) - subrunIndex(b);
    });
  }

  // Count active (excluding done/error/stuck that are already expired).
  function countActive(items) {
    return items.filter((i) => ACTIVE_STATUSES.has(i.status)).length;
  }

  const EMPTY_HTML = `
    <div class="subrun-empty">
      <span class="subrun-empty-icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="1.6"
             stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"></rect>
          <path d="m7 9 3 3-3 3"></path>
          <path d="M12 15h5"></path>
        </svg>
      </span>
      <span class="subrun-empty-text">No active sub-runs</span>
      <span class="subrun-empty-hint">Shell commands will appear here</span>
    </div>`;

  function renderSubruns(rawItems) {
    const panel = $("subrunPanel");
    const list = $("subrunList");
    const count = $("subrunCount");
    const killAllBtn = $("subrunKillAllBtn");
    if (!panel || !list) return;

    const items = filterVisible(rawItems);

    // Panel is ALWAYS visible. When empty -> clean empty state (icon + text + hint).
    if (!items.length) {
      if (subrunState.snapshot === "__empty__") return;
      subrunState.snapshot = "__empty__";
      panel.hidden = false;
      list.innerHTML = EMPTY_HTML;
      if (count) count.textContent = "(0)";
      if (killAllBtn) killAllBtn.disabled = true;
      return;
    }

    // Snapshot only includes sub_id + status (NOT elapsed).
    // Reason: elapsed changes every second -> including it in the snapshot
    // would trigger an innerHTML rebuild every second -> flicker. Instead,
    // elapsed is updated separately via tickElapsed() (text-node only, no
    // DOM rebuild).
    const snap = items.map((i) => `${i.sub_id}|${i.status}`).join(";");

    panel.hidden = false;

    const active = countActive(items);
    if (count) count.textContent = `(${active})`;
    if (killAllBtn) killAllBtn.disabled = active === 0;

    if (subrunState.snapshot === snap) {
      // Snapshot unchanged -> only tick elapsed (no rebuild).
      tickElapsed();
      return;
    }
    subrunState.snapshot = snap;
    subrunState.items = items;

    // Preserve scroll position: if the user is near the bottom (or the list
    // is new) -> auto-scroll down to reveal the newest running item, matching
    // the terminal logs behavior.
    const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;

    list.innerHTML = items.map(subrunRowHtml).join("");

    if (wasNearBottom) {
      list.scrollTop = list.scrollHeight;
    }
  }

  // Update the elapsed text for each active row, NO DOM rebuild.
  // Called every poll (1s) when the snapshot is unchanged.
  function tickElapsed() {
    const list = $("subrunList");
    if (!list) return;
    const items = subrunState.items || [];
    if (!items.length) return;
    list.querySelectorAll(".subrun-row").forEach((row) => {
      const subId = row.dataset.subId;
      const item = items.find((i) => i.sub_id === subId);
      if (!item) return;
      const elapsedEl = row.querySelector(".subrun-elapsed");
      if (!elapsedEl) return;
      const newText = formatElapsedFor(item);
      if (elapsedEl.textContent !== newText) {
        elapsedEl.textContent = newText;
      }
    });
  }

  async function pollSubruns() {
    if (!subrunState.running) return;
    try {
      const res = await bridgeGetSubruns();
      if (!subrunState.running) return;
      // Response format: {success, data, error} (same as /rpc).
      if (!res?.ok || !res?.data?.success) {
        return;
      }
      const items = Array.isArray(res.data.data) ? res.data.data : [];
      subrunState.items = items;
      renderSubruns(items);
    } catch {
      // Bridge offline -> keep the panel as-is, do not clear
    }
  }

  function scheduleNextSubrun() {
    if (subrunState.timer) clearTimeout(subrunState.timer);
    if (!subrunState.running) return;
    subrunState.timer = setTimeout(async () => {
      await pollSubruns();
      scheduleNextSubrun();
    }, SUBRUN_POLL_MS);
  }

  function startSubrunPolling() {
    if (subrunState.running) return;
    subrunState.running = true;
    pollSubruns();
    scheduleNextSubrun();
  }

  function stopSubrunPolling() {
    subrunState.running = false;
    if (subrunState.timer) {
      clearTimeout(subrunState.timer);
      subrunState.timer = null;
    }
  }

  async function handleKillClick(subId) {
    try {
      await bridgeKillSubrun({ subId });
      // Force an immediate poll to reflect status killing -> done
      pollSubruns();
    } catch (e) {
      console.warn("[subrun] kill failed:", e);
    }
  }

  async function handleKillAll() {
    try {
      await bridgeKillSubrun({ all: true });
      pollSubruns();
    } catch (e) {
      console.warn("[subrun] kill all failed:", e);
    }
  }

  // Collapsed state is persisted to storage so it survives popup reloads.
  const SUBRUN_COLLAPSED_KEY = "runctx_subrun_panel_collapsed";

  // Height before collapsing — restored on expand.
  // No need to persist: SUBRUN_HEIGHT_KEY already stores the user-dragged height.
  let _expandedHeight = SUBRUN_HEIGHT_DEFAULT;

  function setCollapsed(collapsed) {
    const panel = $("subrunPanel");
    const collapseBtn = $("subrunCollapseBtn");
    if (!panel) return;

    if (collapsed) {
      // Save the current height (user-dragged) before collapsing.
      const h = parseInt(panel.style.height, 10);
      if (Number.isFinite(h) && h > 0) _expandedHeight = h;
      panel.classList.add("collapsed");
    } else {
      panel.classList.remove("collapsed");
      // Restore the user-dragged height (or default).
      applyPanelHeight(_expandedHeight);
    }

    if (collapseBtn) {
      // The icon is SVG (do not change textContent), only update the title.
      // The icon rotates via CSS: .subrun-panel.collapsed .subrun-collapse svg { rotate 180deg }.
      collapseBtn.title = collapsed ? "Expand" : "Collapse";
    }

    chrome.storage.local.set({ [SUBRUN_COLLAPSED_KEY]: !!collapsed }).catch(() => {});
  }

  async function loadCollapsedState() {
    try {
      const data = await chrome.storage.local.get([SUBRUN_COLLAPSED_KEY]);
      if (data?.[SUBRUN_COLLAPSED_KEY]) {
        setCollapsed(true);
      }
    } catch {
      // ignore
    }
  }

  function bindSubrunControls() {
    const list = $("subrunList");
    const killAllBtn = $("subrunKillAllBtn");
    const collapseBtn = $("subrunCollapseBtn");
    const panel = $("subrunPanel");

    if (list) {
      list.addEventListener("click", (e) => {
        const btn = e.target.closest(".subrun-kill");
        if (!btn) return;
        const subId = btn.dataset.subId;
        if (!subId) return;
        btn.disabled = true;
        handleKillClick(subId);
      });
    }

    if (killAllBtn) {
      killAllBtn.addEventListener("click", () => {
        if (killAllBtn.disabled) return;
        handleKillAll();
      });
    }

    if (collapseBtn && panel) {
      collapseBtn.addEventListener("click", () => {
        const isCollapsed = panel.classList.contains("collapsed");
        setCollapsed(!isCollapsed);
      });
    }
  }

  // Hook into setTerminalTabActive: poll subruns only when the terminal tab
  // is active. Do not reassign the function declaration (may break strict
  // mode). Instead, wrap it at re-expose time on window.__RUNCTX_POPUP__.
  (function wrapTerminalActive() {
    const orig = window.__RUNCTX_POPUP__.setTerminalTabActive;
    if (typeof orig !== "function") return;
    window.__RUNCTX_POPUP__.setTerminalTabActive = function (active) {
      orig(active);
      if (active) {
        // PERF GATE: do NOT poll /subruns while nothing is pinned. Only the
        // pinned workflow needs the subrun panel. When unpinned the panel
        // simply stays empty (no requests).
        if (!isPinned()) {
          stopSubrunPolling();
          return;
        }
        // PERF: defer the sub-run poll to the next frame to avoid an RPC
        // collision with pollLog() just scheduled by orig(). Previously
        // startSubrunPolling() called pollSubruns() IMMEDIATELY -> 2 concurrent
        // bridge RPCs -> tab froze.
        const start = () => {
          if (window.__RUNCTX_POPUP__ && termState.tabActive && isPinned()) {
            startSubrunPolling();
          }
        };
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(start);
        } else {
          setTimeout(start, 0);
        }
      } else {
        stopSubrunPolling();
      }
    };
  })();

  // ============================================================
  // RESIZE PANEL — user drags the handle at the bottom to change the height
  // ============================================================

  let _resizeStartY = 0;
  let _resizeStartHeight = 0;
  let _resizeActive = false;

  function getMaxHeight() {
    const tab = $("tab-terminal");
    if (!tab) return 600;
    const total = tab.clientHeight || 600;
    return Math.max(SUBRUN_HEIGHT_MIN, Math.floor(total * SUBRUN_HEIGHT_MAX_RATIO));
  }

  function clampHeight(h) {
    const max = getMaxHeight();
    return Math.max(SUBRUN_HEIGHT_MIN, Math.min(max, Math.round(h)));
  }

  function applyPanelHeight(h) {
    const panel = $("subrunPanel");
    if (!panel) return;
    panel.style.height = clampHeight(h) + "px";
  }

  async function loadPanelHeight() {
    try {
      const data = await chrome.storage.local.get([SUBRUN_HEIGHT_KEY]);
      const v = data?.[SUBRUN_HEIGHT_KEY];
      if (typeof v === "number" && v > 0) {
        _expandedHeight = v;
        applyPanelHeight(v);
        return;
      }
    } catch {
      // ignore — fallback default
    }
    _expandedHeight = SUBRUN_HEIGHT_DEFAULT;
    applyPanelHeight(SUBRUN_HEIGHT_DEFAULT);
  }

  function savePanelHeight(h) {
    chrome.storage.local.set({ [SUBRUN_HEIGHT_KEY]: clampHeight(h) }).catch(() => {});
  }

  function onResizeMove(e) {
    if (!_resizeActive) return;
    const delta = e.clientY - _resizeStartY;
    applyPanelHeight(_resizeStartHeight + delta);
  }

  function onResizeUp() {
    if (!_resizeActive) return;
    _resizeActive = false;
    document.body.classList.remove("subrun-resizing");
    document.removeEventListener("mousemove", onResizeMove);
    document.removeEventListener("mouseup", onResizeUp);
    const panel = $("subrunPanel");
    if (panel) {
      const h = parseInt(panel.style.height, 10);
      if (Number.isFinite(h)) savePanelHeight(h);
    }
  }

  function onResizeDown(e) {
    const panel = $("subrunPanel");
    if (!panel) return;
    // Drag is disabled while collapsed (height is auto, drag is meaningless).
    if (panel.classList.contains("collapsed")) return;
    _resizeActive = true;
    _resizeStartY = e.clientY;
    _resizeStartHeight = panel.getBoundingClientRect().height;
    document.body.classList.add("subrun-resizing");
    document.addEventListener("mousemove", onResizeMove);
    document.addEventListener("mouseup", onResizeUp);
    e.preventDefault();
  }

  function onResizeDoubleClick() {
    // Double-click the handle -> reset to default
    applyPanelHeight(SUBRUN_HEIGHT_DEFAULT);
    savePanelHeight(SUBRUN_HEIGHT_DEFAULT);
  }

  async function bindResizeHandle() {
    const handle = $("subrunResizeHandle");
    if (!handle) return;
    handle.addEventListener("mousedown", onResizeDown);
    handle.addEventListener("dblclick", onResizeDoubleClick);
    // Load height first (sets _expandedHeight), then load the collapsed state
    // so the correct height is restored while collapsed.
    await loadPanelHeight();
    await loadCollapsedState();
  }

  // If a window resize lowers the max height -> reclamp the panel height.
  window.addEventListener("resize", () => {
    const panel = $("subrunPanel");
    if (!panel) return;
    const h = parseInt(panel.style.height, 10);
    if (Number.isFinite(h)) applyPanelHeight(h);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindSubrunControls();
      bindResizeHandle();
    });
  } else {
    bindSubrunControls();
    bindResizeHandle();
  }

  // If the terminal tab is already active (popup restored the old state).
  // PERF GATE: only start subrun polling when a tab is pinned. The gate is
  // re-applied by syncTerminalGate() on init + on every pinnedTabId change.
  function initSubrun() {
    const activeBtn = document.querySelector(".tab-btn.active");
    if (activeBtn && activeBtn.dataset.tab === "terminal" && isPinned()) {
      startSubrunPolling();
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSubrun);
  } else {
    initSubrun();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPolling);
  } else {
    initPolling();
  }

  // ============================================================
  // INTERACTIVE TERMINAL — input, run, kill, history, collapse
  // ============================================================
  // MVP: non-streaming. We call the `term` RPC once per submit and render
  // the whole {stdout, stderr, code, duration_ms} response at the end. The
  // `● running · Xs` line is a client-side pulse while waiting. Streaming
  // (SSE) + stdin + PTY are phase 2 — see TODO below.
  //
  // Auth: none. The background only forwards term / term_kill from the side
  // panel (sender.tab undefined) and the bridge only accepts an extension
  // Origin for them. Pro-only: the whole tab is stripped from Community.
  //
  // Rehydrate: submit stores chrome.storage.session["termActiveSub"] = {
  //   sub_id, cmd, started_at}. On resolve/kill we remove it. On popup init
  //   we read it; if present we render a running state + poll term_kill on
  //   the kill button. If the backend no longer has the sub (not_found) we
  //   flip to idle + show a banner.

  // TODO phase 2: replace the single-response `term` call with an SSE /
  //   streaming endpoint that pushes stdout/stderr chunks as they arrive,
  //   plus a stdin channel + PTY alloc (so vim/top/ssh work).

  const TERM_HISTORY_KEY = "termHistory";
  const TERM_HISTORY_CAP = 100;
  const TERM_ACTIVE_SUB_KEY = "termActiveSub";
  const TERM_WARNED_KEY = "termWarned";
  const TERM_RUNNING_TICK_MS = 200;
  const TERM_INPUT_MAX_ROWS = 4;

  // idle | running | error | readonly
  const termUi = {
    state: "idle",
    activeSubId: null,
    activeStartedAt: 0,
    runningTimer: null,
    lastStatusText: "idle",
    lastStatusCls: "",
    history: [],
    historyIdx: -1, // -1 = editing a fresh line
    historyDraft: "", // saved in-progress line when navigating history
  };

  function termEl(id) {
    return document.getElementById(id);
  }

  function termIsRunning() {
    return termUi.state === "running";
  }

  function setStatus(text, cls) {
    const el = termEl("termStatus");
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    const base = "term-status";
    const want = cls ? base + " " + cls : base;
    if (el.className !== want) el.className = want;
    termUi.lastStatusText = text;
    termUi.lastStatusCls = cls || "";
  }

  // Append one styled line to #termOutput. `cls` is optional (semantic class).
  function termAppendLine(text, cls) {
    const out = termEl("termOutput");
    const empty = termEl("termEmpty");
    const scroll = termEl("termScroll");
    if (!out) return;
    const wasNearBottom = scroll ? isNearBottom(scroll) : true;
    const span = document.createElement("span");
    if (cls) span.className = cls;
    span.textContent = text + "\n";
    out.appendChild(span);
    if (empty) empty.style.display = "none";
    if (scroll && wasNearBottom) scroll.scrollTop = scroll.scrollHeight;
  }

  function termClearOutput() {
    const out = termEl("termOutput");
    const empty = termEl("termEmpty");
    if (out) out.textContent = "";
    if (empty) empty.style.display = "";
    // Clear does NOT touch the polling `since` or history — only the view.
  }

  function autoResizeInput() {
    const ta = termEl("termInput");
    if (!ta) return;
    const cs = getComputedStyle(ta);
    const lineHeight = parseFloat(cs.lineHeight) || 18;
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const oneLine = lineHeight + padTop + padBottom + borderY;
    const maxH = lineHeight * TERM_INPUT_MAX_ROWS + padTop + padBottom + borderY;
    // Measure the natural content height. Setting height to the 1-line value
    // first keeps scrollHeight honest (no leftover large height from a
    // previous multi-line value).
    ta.style.height = oneLine + "px";
    const natural = ta.scrollHeight;
    const next = Math.min(Math.max(natural, oneLine), maxH);
    ta.style.height = next + "px";
  }

  function syncControls() {
    const input = termEl("termInput");
    const runBtn = termEl("termRunBtn");
    const killBtn = termEl("termKillBtn");
    const running = termIsRunning();
    const readonly = termUi.state === "readonly";

    if (input) {
      input.disabled = running || readonly;
      input.placeholder = running
        ? "Running… Ctrl+C to stop"
        : readonly
          ? "Read-only (missing permission or token)"
          : "Enter command…";
    }
    if (runBtn) runBtn.disabled = running || readonly;
    if (killBtn) killBtn.disabled = !running;
  }

  function startRunningTick() {
    stopRunningTick();
    termUi.activeStartedAt = Date.now();
    const startedAt = termUi.activeStartedAt;
    setStatus("running", "is-running");
    termAppendLine("● running · 0.0s", "term-line-running");
    const tick = () => {
      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
      // Update the last running line in place (do not append every tick).
      const out = termEl("termOutput");
      if (!out) return;
      const last = out.lastElementChild;
      if (last && last.classList && last.classList.contains("term-line-running")) {
        last.textContent = `● running · ${secs}s\n`;
      }
    };
    termUi.runningTimer = setInterval(tick, TERM_RUNNING_TICK_MS);
  }

  function stopRunningTick() {
    if (termUi.runningTimer) {
      clearInterval(termUi.runningTimer);
      termUi.runningTimer = null;
    }
  }

  // Remove the trailing running line (the pulse) before appending the result.
  function stripRunningLine() {
    const out = termEl("termOutput");
    if (!out) return;
    const last = out.lastElementChild;
    if (last && last.classList && last.classList.contains("term-line-running")) {
      out.removeChild(last);
    }
  }

  function setStateIdle(opts) {
    stopRunningTick();
    stripRunningLine();
    termUi.state = "idle";
    termUi.activeSubId = null;
    termUi.activeStartedAt = 0;
    clearActiveSub();
    syncControls();
    const input = termEl("termInput");
    if (input && !(opts && opts.noFocus)) input.focus();
    if (!(opts && opts.keepStatus)) setStatus("idle", "");
  }

  function setStateError() {
    stopRunningTick();
    stripRunningLine();
    termUi.state = "error";
    termUi.activeSubId = null;
    termUi.activeStartedAt = 0;
    clearActiveSub();
    syncControls();
    setStatus("error", "is-error");
    const input = termEl("termInput");
    if (input) input.focus();
  }

  function setStateRunning(subId, cmd, startedAt) {
    termUi.state = "running";
    termUi.activeSubId = subId || null;
    termUi.activeStartedAt = startedAt || Date.now();
    syncControls();
    startRunningTick();
  }

  function setStateReadonly(msg) {
    stopRunningTick();
    termUi.state = "readonly";
    syncControls();
    setStatus("readonly", "is-error");
    if (msg) termAppendLine("⚠ " + msg, "term-line-warn");
  }

  // ---- Active sub rehydrate ---------------------------------------

  async function loadActiveSub() {
    try {
      const data = await chrome.storage.session.get([TERM_ACTIVE_SUB_KEY]);
      const v = data?.[TERM_ACTIVE_SUB_KEY];
      if (v && v.sub_id) return v;
    } catch {
      // ignore
    }
    return null;
  }

  function saveActiveSub(subId, cmd) {
    if (!subId) return;
    const payload = { sub_id: subId, cmd: cmd || "", started_at: Date.now() };
    try {
      chrome.storage.session.set({ [TERM_ACTIVE_SUB_KEY]: payload }).catch(() => {});
    } catch {
      // ignore
    }
  }

  function clearActiveSub() {
    try {
      chrome.storage.session.remove([TERM_ACTIVE_SUB_KEY]).catch(() => {});
    } catch {
      // ignore
    }
  }

  // ---- History -----------------------------------------------------

  async function loadHistory() {
    try {
      const data = await chrome.storage.local.get([TERM_HISTORY_KEY]);
      const v = data?.[TERM_HISTORY_KEY];
      if (Array.isArray(v)) {
        termUi.history = v.filter((x) => typeof x === "string");
      }
    } catch {
      termUi.history = [];
    }
  }

  function pushHistory(cmd) {
    const clean = String(cmd || "");
    if (!clean.trim()) return;
    // De-dupe consecutive duplicates to keep the list useful.
    if (termUi.history[termUi.history.length - 1] !== clean) {
      termUi.history.push(clean);
    }
    if (termUi.history.length > TERM_HISTORY_CAP) {
      termUi.history = termUi.history.slice(-TERM_HISTORY_CAP);
    }
    termUi.historyIdx = -1;
    termUi.historyDraft = "";
    try {
      chrome.storage.local
        .set({ [TERM_HISTORY_KEY]: termUi.history })
        .catch((e) => console.warn("[term] history save failed:", e));
    } catch (e) {
      console.warn("[term] history save failed:", e);
    }
  }

  function historyPrev(currentValue) {
    if (!termUi.history.length) return null;
    if (termUi.historyIdx === -1) {
      termUi.historyDraft = currentValue;
      termUi.historyIdx = termUi.history.length - 1;
    } else if (termUi.historyIdx > 0) {
      termUi.historyIdx--;
    } else {
      return null;
    }
    return termUi.history[termUi.historyIdx];
  }

  function historyNext() {
    if (termUi.historyIdx === -1) return null;
    if (termUi.historyIdx < termUi.history.length - 1) {
      termUi.historyIdx++;
      return termUi.history[termUi.historyIdx];
    }
    termUi.historyIdx = -1;
    return termUi.historyDraft;
  }

  // ---- RPC helpers -------------------------------------------------

  function rpcCall(tool, params) {
    // term / term_kill are side-panel only: the background rejects them
    // when sender.tab is set.
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "RUNCTX_BRIDGE_RPC", tool, params }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (res?.error) {
          reject(new Error(res.error));
          return;
        }
        resolve(res);
      });
    });
  }

  function callTerm(cmd, subId) {
    return rpcCall("term", { cmd, sub_id: subId });
  }

  function callTermKill(subId) {
    return rpcCall("term_kill", { sub_id: subId });
  }

  // ---- Submit / kill ----------------------------------------------

  // Open the confirm modal; resolves true if the user chose "Run anyway".
  function confirmDenylist(cmd, reason) {
    return new Promise((resolve) => {
      const modal = termEl("termConfirmModal");
      const cmdEl = termEl("termConfirmCmd");
      const reasonEl = termEl("termConfirmReason");
      const cancelBtn = termEl("termConfirmCancel");
      const runBtn = termEl("termConfirmRun");
      const closeBtn = termEl("termConfirmClose");
      if (!modal || !cancelBtn || !runBtn) {
        resolve(false);
        return;
      }
      if (cmdEl) cmdEl.textContent = cmd;
      if (reasonEl) {
        reasonEl.textContent =
          "Command bị chặn bởi denylist: " +
          (reason || "destructive pattern") +
          ". Chạy nếu bạn chắc chắn.";
      }
      modal.hidden = false;
      // Cancel focused by default (safer).
      cancelBtn.focus();

      const cleanup = () => {
        modal.hidden = true;
        cancelBtn.removeEventListener("click", onCancel);
        runBtn.removeEventListener("click", onRun);
        if (closeBtn) closeBtn.removeEventListener("click", onCancel);
        document.removeEventListener("keydown", onKey);
      };
      const onCancel = () => {
        cleanup();
        resolve(false);
      };
      const onRun = () => {
        cleanup();
        resolve(true);
      };
      const onKey = (e) => {
        if (e.key === "Escape") onCancel();
      };
      cancelBtn.addEventListener("click", onCancel);
      runBtn.addEventListener("click", onRun);
      if (closeBtn) closeBtn.addEventListener("click", onCancel);
      document.addEventListener("keydown", onKey);
    });
  }

  async function submitCommand(rawCmd) {
    const cmd = String(rawCmd || "").trim();
    if (!cmd) return;
    if (termIsRunning()) return;
    if (termUi.state === "readonly") return;

    // UI denylist check.
    const deny = window.__RUNCTX_TERM_DENYLIST__;
    if (deny && typeof deny.checkCommand === "function") {
      const verdict = deny.checkCommand(cmd);
      if (verdict && verdict.blocked) {
        const ok = await confirmDenylist(cmd, verdict.reason);
        if (!ok) return;
      }
    }

    const input = termEl("termInput");
    if (input) input.value = "";
    autoResizeInput();
    pushHistory(cmd);

    termAppendLine("❯ " + cmd, "term-line-echo");
    const newSubId =
      (typeof crypto !== "undefined" && crypto.randomUUID && crypto.randomUUID()) ||
      "term-" + Date.now();
    setStateRunning(newSubId, cmd);
    saveActiveSub(newSubId, cmd);
    syncControls();

    try {
      const res = await callTerm(cmd, newSubId);
      if (!res?.ok) {
        const errMsg = res?.data?.error || res?.error || "term call failed";
        stopRunningTick();
        stripRunningLine();
        termAppendLine("✗ " + errMsg, "term-line-error");
        setStateError();
        return;
      }

      const body = res.data || {};
      // The dispatcher returns {success, data:[result], error}. The background
      // proxy passes the raw bridge JSON, so pick the first item.
      let result = null;
      if (Array.isArray(body.data)) result = body.data[0];
      else if (body.data && typeof body.data === "object") result = body.data;
      else if (body.code !== undefined) result = body;

      if (!result) {
        stopRunningTick();
        stripRunningLine();
        termAppendLine("✗ empty term response", "term-line-error");
        setStateError();
        return;
      }

      // If the server returned a sub_id after we already started, record it
      // so a popup reload can rehydrate.
      if (result.sub_id) saveActiveSub(result.sub_id, cmd);

      stopRunningTick();
      stripRunningLine();

      const out = (result.stdout || "").replace(/\s+$/, "");
      const err = (result.stderr || "").replace(/\s+$/, "");
      if (out) termAppendLine(out, "term-line-stdout");
      if (err) termAppendLine(err + "  [stderr]", "term-line-stderr");

      const code = result.code;
      const dur = result.duration_ms || 0;
      const exitLine = `exit ${code} · ${dur}ms${result.timed_out ? " · timed out" : ""}${
        result.killed ? " · killed" : ""
      }`;
      if (code === 0) {
        termAppendLine(exitLine, "term-line-exit-ok");
        setStateIdle({ keepStatus: false });
        setStatus("ok", "is-ok");
        setTimeout(() => {
          if (termUi.state === "idle") setStatus("idle", "");
        }, 2000);
      } else {
        termAppendLine(exitLine, "term-line-exit-fail");
        setStateError();
      }
    } catch (e) {
      stopRunningTick();
      stripRunningLine();
      termAppendLine("✗ " + (e?.message || "network error"), "term-line-error");
      // Network error / proxy failure: setStateError clears activeSubId, so
      // the Kill button stops working even though the backend may still be
      // running the process (we lost the sub_id handle). Accepted MVP
      // behavior: the user must wait for the backend timeout (or reload the
      // popup and hit the Sub-runs panel directly). Phase 2 streaming will
      // keep a reconnectable sub_id, removing this limitation.
      setStateError();
    } finally {
      syncControls();
    }
  }

  async function killActive() {
    if (!termIsRunning()) return;
    const subId = termUi.activeSubId;
    try {
      if (subId) {
        const res = await callTermKill(subId);
        const notFound =
          res?.data?.error === "not_found" ||
          res?.data?.data?.[0]?.reason === "not_found" ||
          res?.data?.reason === "not_found";
        if (res?.ok === false || notFound) {
          if (!notFound) throw new Error("kill failed");
          termAppendLine("✗ Process no longer exists", "term-line-warn");
        }
      }
    } catch (e) {
      console.warn("[term] kill failed:", e);
    }
    stopRunningTick();
    stripRunningLine();
    termAppendLine("✗ killed", "term-line-exit-fail");
    setStateIdle({ keepStatus: true });
    setStatus("idle", "");
  }

  // ---- First-run warning ------------------------------------------

  async function maybeShowFirstRunBanner() {
    try {
      const data = await chrome.storage.local.get([TERM_WARNED_KEY]);
      if (data?.[TERM_WARNED_KEY]) return;
      termAppendLine(
        "⚠ Terminal runs real commands in the workspace. Verify before pressing Enter.",
        "term-line-warn"
      );
      await chrome.storage.local.set({ [TERM_WARNED_KEY]: true });
    } catch {
      // ignore
    }
  }

  // ---- Key handling ------------------------------------------------

  function onInputKeydown(e) {
    const ta = e.target;
    if (!ta || ta.id !== "termInput") return;
    if (termIsRunning()) {
      // Ctrl+C while running = kill.
      if (e.key === "c" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        killActive();
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCommand(ta.value);
      return;
    }
    if (e.key === "l" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      termClearOutput();
      return;
    }
    if (e.key === "c" && (e.ctrlKey || e.metaKey)) {
      // Idle Ctrl+C = clear input (terminal convention).
      if (ta.value) {
        e.preventDefault();
        ta.value = "";
        autoResizeInput();
      }
      return;
    }
    if (e.key === "ArrowUp") {
      const atFirstLine = ta.selectionStart === 0 && ta.selectionEnd === 0;
      if (!atFirstLine && ta.value.includes("\n")) return;
      const prev = historyPrev(ta.value);
      if (prev !== null) {
        e.preventDefault();
        ta.value = prev;
        // Place caret at end.
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = ta.value.length;
          autoResizeInput();
        });
      }
      return;
    }
    if (e.key === "ArrowDown") {
      const atLast = ta.selectionStart === ta.value.length;
      if (!atLast) return;
      const next = historyNext();
      if (next !== null) {
        e.preventDefault();
        ta.value = next;
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = ta.value.length;
          autoResizeInput();
        });
      }
      return;
    }
  }

  // Focus #termInput only when it is actually editable (idle, not running,
  // not readonly). An unfocused textarea shows no caret at all -> the input
  // looks broken after a reload.
  function focusInput() {
    const input = termEl("termInput");
    if (!input) return;
    if (input.disabled) return;
    if (termUi.state !== "idle" && termUi.state !== "error") return;
    // requestAnimationFrame: the popup may still be laying out right after
    // DOMContentLoaded; focusing too early can be dropped by the browser.
    const doFocus = () => {
      if (input.disabled) return;
      input.focus();
      // Place the caret at the end (empty -> start).
      const len = input.value.length;
      try {
        input.selectionStart = input.selectionEnd = len;
      } catch {
        // ignore (some browsers throw on detached elements)
      }
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(doFocus);
    } else {
      setTimeout(doFocus, 0);
    }
  }

  // ---- Bind -------------------------------------------------------

  function bindInteractiveTerminal() {
    const form = termEl("termInputBar");
    const input = termEl("termInput");
    const clearBtn = termEl("termClearBtn");
    const killBtn = termEl("termKillBtn");
    const scroll = termEl("termScroll");

    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (termIsRunning()) return;
        submitCommand(input ? input.value : "");
      });
    }
    if (input) {
      input.addEventListener("keydown", onInputKeydown);
      input.addEventListener("input", () => {
        autoResizeInput();
        // Reset history navigation on manual edit.
        termUi.historyIdx = -1;
      });
    }
    if (clearBtn) clearBtn.addEventListener("click", () => termClearOutput());
    if (killBtn) killBtn.addEventListener("click", () => killActive());

    // Track scroll position for auto-scroll: reuse the shared logic but on
    // #termScroll instead of #termViewport (the wrapper now owns the scroll).
    if (scroll) {
      scroll.addEventListener("scroll", () => {
        termState.autoScroll = isNearBottom(scroll);
      });
    }

    // visibilitychange: stop accepting input while the popup is hidden.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        // Do not kill the process; just refuse new submits until visible.
        // We only flip idle/error -> readonly; a running process keeps its
        // state (kill still reachable from the toolbar when visible).
        if (termUi.state === "idle" || termUi.state === "error") {
          termUi.wasReadonlyOnHide = termUi.state;
          setStateReadonly("Terminal locked while popup is hidden.");
        }
      } else if (termUi.state === "readonly" && termUi.wasReadonlyOnHide) {
        // Restore the state we were in before hiding (idle or error).
        if (termUi.wasReadonlyOnHide === "error") {
          setStateError();
        } else {
          setStateIdle({ noFocus: true });
        }
        termUi.wasReadonlyOnHide = null;
        // Re-focus so the caret is visible again after the popup is shown.
        focusInput();
      }
    });
  }

  async function initInteractiveTerminal() {
    bindInteractiveTerminal();
    await loadHistory();
    await maybeShowFirstRunBanner();

    // Rehydrate: if a sub was active, render running state and try to keep
    // the kill path alive. We cannot reattach stdout (MVP non-streaming), so
    // we just show the command + pulse + a note.
    const active = await loadActiveSub();
    if (active && active.sub_id) {
      termAppendLine("❯ " + (active.cmd || "(unknown)"), "term-line-echo");
      termUi.state = "running";
      termUi.activeSubId = active.sub_id;
      termUi.activeStartedAt = active.started_at || Date.now();
      syncControls();
      startRunningTick();
      // Probe the backend: if the sub is gone, term_kill returns not_found
      // only on kill. We do a cheap check by calling term_kill in a way that
      // only reflects existence — but that would kill it. So we only probe
      // when the user clicks Kill, and surface not_found then.
    }

    if (termUi.state === "idle") setStatus("idle", "");
    syncControls();
    autoResizeInput();
    // Focus the input on init so the blinking caret is visible immediately
    // after a reload (an unfocused textarea shows no caret at all).
    focusInput();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initInteractiveTerminal);
  } else {
    initInteractiveTerminal();
  }
})();
