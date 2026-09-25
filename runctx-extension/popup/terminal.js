// ============================================================
// TERMINAL LOGS TAB — POLL GET /log, RENDER, AUTO-SCROLL
// ============================================================
// View-only log viewer cua watcher. Khong input, khong Ctrl+C.
// Polling LUON chay khi popup mo (bat dau tu init), khong dung khi roi tab.
// Khi tab terminal khong active: lines duoc tich vao `pending` (memory),
// KHONG dung DOM -> tranh giat + tranh flood khi user quay lai tab.
// Khi quay lai tab: flush `pending` vao DOM 1 lan -> hien logs moi ngay.

(() => {
  const POLL_INTERVAL_MS = 700; // khi tab terminal active
  const POLL_INTERVAL_HIDDEN_MS = 1500; // khi tab khac dang active (do ton CPU)
  const LIMIT = 200;
  const NEAR_BOTTOM_PX = 40;
  const PENDING_CAP_LINES = 2000; // tranh phinh RAM khi o tab khac qua lau
  // Persist `since` qua chrome.storage.local.
  // KHONG dung chrome.storage.session: thuc te bi clear khi reload extension
  // (da verify bang console log: loadSince -> 0 sau reload du saveSince chay deu).
  // chrome.storage.local survive ca browser restart -> can guard bang cach so
  // sanh `next < since` de detect watcher restart (buffer reset, _log_seq ve 0):
  // khi do reset view + since=0 de render lai tu dau (dung ngu nghia log moi).
  const SINCE_KEY = "runctx_terminal_since";

  const termState = {
    since: 0,
    hydrated: false,
    timer: null,
    running: false,
    autoScroll: true,
    tabActive: false, // tab terminal co dang hien khong
    pending: [], // lines cho render khi tab terminal an
    pendingDropped: false,
    inFlight: false, // guard chong chay trung pollLog (tranh 2 RPC cung luc)
    rerunRequested: false, // co 1 lan poll bi skip trong khi in-flight -> chay lai sau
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
    // Fire-and-forget: khong block poll loop.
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

  // Phân loại dòng theo prefix để gán class màu (semantic highlight).
  // KHÔNG parse ANSI — backend đã strip. Xem docs/ui-terminal-logs.md §5.1.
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
    const viewport = $("termViewport");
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
    // Neu 1 poll khac dang bay (vd user vua doi tab -> setTerminalTabActive goi
    // pollLog ngay, trong khi scheduleNext cung vua fire) -> skip va danh dau
    // de chay lai sau khi poll hien tai xong. Tranh 2 RPC bridge chong nhau
    // lam nghen main thread + co the render trung lines.
    if (termState.inFlight) {
      termState.rerunRequested = true;
      return;
    }
    termState.inFlight = true;
    try {
      const res = await bridgeGetLog(termState.since, LIMIT);
      // Guard race: pollLog() co the da bi huy (running=false) trong luc await.
      // Khong duoc append/setLive sau khi da stop (tranh nhay dot + render muon).
      if (!termState.running) return;
      if (!res?.ok || !res?.data?.ok) {
        setLive("off", "OFFLINE");
        return;
      }
      const { lines, next, dropped } = res.data;
      // Detect watcher restart: server tra `next` < `since` khi `since` vuot qua
      // _log_seq cua buffer moi (buffer reset, _log_seq ve 0). Truong hop nay
      // xay ra khi watcher restart nhung popup khong (storage.local survive).
      // -> clear view + reset since=0 de render lai tu dau (dung ngu nghia:
      // watcher moi, log moi). Re-poll ngay trong cung tick de lay full buffer.
      //
      // Known limitation: neu watcher restart va buffer moi da vuot `since` cu
      // (vd since=50, buffer moi co 60 dong) thi `next > since` -> KHONG detect
      // duoc. Client se render seq 51-60 cua watcher moi nhu the la tiep noi.
      // Chap nhan duoc: watcher restart thuong keo theo banner "watchctx started"
      // trong buffer moi -> user thay ro. Fix triet de can server expose sessionId.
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
        // Clear ca pending: neu watcher restart khi user dang o tab khac,
        // pending dang giu lines cua watcher CU. Khong clear -> khi quay lai
        // tab se flush log cu tron lan log moi. Xem review 2026-09-18.
        termState.pending = [];
        termState.pendingDropped = false;
        termState.since = 0;
        saveSince(0);
        // Re-poll ngay (khong doi interval) — khong lo flood vi chi 1 lan.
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
      // Neu co yeu cau poll bi skip trong khi dang bay -> chay lai 1 lan.
      // Dat trong finally de dam bao luon chay sau khi inFlight=false.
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
    // Sau flush luon nhay xuong day de user thay log moi nhat.
    const viewport = $("termViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }

  // Bat dau polling nen. Goi 1 lan tu init (khong doi tab terminal active).
  // `since` duoc hydrate tu storage TRUOC khi poll lan dau de tranh fetch lai
  // toan bo buffer sau khi reload extension.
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

  // Duoc tabs.js goi khi doi tab. Khong dung polling — chi doi che do + flush.
  //
  // PERF: truoc day ham nay flush pending + pollLog() NGAY trong click handler.
  // Voi pending lon (toi 2000 dong) hoac poll dang bay, main thread bi block
  // -> tab terminal hien ra bi "khung". Fix: doi phan nang sang requestAnimationFrame
  // de browser kip paint tab moi truoc, va chong chay trung poll bang co `inFlight`.
  function setTerminalTabActive(active) {
    const wasActive = termState.tabActive;
    termState.tabActive = !!active;
    if (active && !wasActive) {
      // Bat autoScroll ngay (re re cho UI), nhung defer phan nang.
      termState.autoScroll = true;
      // Doi interval ve nhanh NGAY (khong doi rAF) de lan poll ke tiep dung nhip.
      scheduleNext();
      // Defer flush + poll sang frame ke tiep: browser paint tab truoc, tranh khung.
      const run = () => {
        if (!termState.tabActive) return; // user da doi di tab khac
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

  // Tuong thich nguoc: giu ten cu nhung chi doi che do, khong start/stop.
  function startTerminalPolling() {
    setTerminalTabActive(true);
  }

  function stopTerminalPolling() {
    setTerminalTabActive(false);
  }

  function forceRefresh() {
    pollLog();
  }

  function scrollToBottom() {
    const viewport = $("termViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    termState.autoScroll = true;
  }

  function clearView() {
    const out = $("termOutput");
    const empty = $("termEmpty");
    if (out) out.textContent = "";
    if (empty) empty.style.display = "";
    // Khong reset termState.since — tranh fetch lai toan bo buffer.
    // Va khong xoa SINCE_KEY trong local storage — cung ly do.
  }

  function bindControls() {
    const refresh = $("termRefreshBtn");
    const bottom = $("termBottomBtn");
    const clear = $("termClearBtn");
    const viewport = $("termViewport");

    if (refresh) refresh.addEventListener("click", forceRefresh);
    if (bottom) bottom.addEventListener("click", scrollToBottom);
    if (clear) clear.addEventListener("click", clearView);

    if (viewport) {
      viewport.addEventListener("scroll", () => {
        // Neu user keo len (khong con o gan day) -> tat auto-scroll
        termState.autoScroll = isNearBottom(viewport);
      });
    }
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

  // Khoi dong polling nen ngay khi script load (popup mo). Neu tab terminal
  // dang active san (vi du popup luu tab cu), set active luon.
  function initPolling() {
    startBackgroundPolling();
    const activeBtn = document.querySelector(".tab-btn.active");
    if (activeBtn && activeBtn.dataset.tab === "terminal") {
      setTerminalTabActive(true);
    }
  }
  // ============================================================
  // SUB-RUN PANEL — POLL GET /subruns, RENDER, KILL, RESIZE
  // ============================================================
  // Hien thi cac shell command dang chay (backend subruns registry).
  // Poll chi khi tab terminal active. Kill 1 hoac all qua background proxy.

  const SUBRUN_POLL_MS = 1000;
  // Chieu cao panel: mac dinh / min / max (max = 70% chieu cao tab terminal).
  const SUBRUN_HEIGHT_DEFAULT = 120;
  const SUBRUN_HEIGHT_MIN = 60;
  const SUBRUN_HEIGHT_MAX_RATIO = 0.7;
  // Key luu chieu cao vao chrome.storage.local (persist qua reload extension).
  const SUBRUN_HEIGHT_KEY = "runctx_subrun_panel_height";

  const subrunState = {
    timer: null,
    running: false,
    items: [], // cache de tranh render lai khi khong doi
    snapshot: "", // hash nhanh cua items de skip render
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

  // Timeout (ms) truoc khi UI an entry khoi danh sach.
  // Done -> 10s, error/stuck -> 30s. Running/killing khong bao gio bi an.
  const DONE_HIDE_MS = 10_000;
  const ERROR_HIDE_MS = 30_000;
  // Cac status duoc coi la "active" (con hien trong panel, co the kill).
  const ACTIVE_STATUSES = new Set(["running", "killing", "queued"]);
  // Cac status terminal (da xong, chi hien 1 thoi gian roi an).
  const TERMINAL_STATUSES = new Set(["done", "error", "stuck"]);

  // Format thoi gian: < 60s dung giay lam tron gan nhat (4.98s -> 5s).
  // >= 60s dung format 'XmYY' / 'XhYY' voi giay lam tron xuong (on dinh hon).
  function formatDuration(ms) {
    const totalSecs = Math.max(0, ms / 1000);
    if (totalSecs < 60) {
      const rounded = Math.round(totalSecs);
      // Edge: 59.6s -> round = 60 -> hien '59s' de tranh nhay sang 1m00 som.
      return Math.min(rounded, 59) + "s";
    }
    const secs = Math.floor(totalSecs);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m < 60) return m + "m" + String(s).padStart(2, "0");
    const h = Math.floor(m / 60);
    return h + "h" + String(m % 60).padStart(2, "0");
  }

  // Tra ve thoi diem ket thuc thuc te: neu co finished_at dung no, khong thi now.
  function endTimestamp(item) {
    if (item.finished_at) return item.finished_at;
    return Date.now();
  }

  // Tra ve true neu entry terminal da qua thoi gian hien thi -> nen an khoi UI.
  function isExpired(item) {
    if (!TERMINAL_STATUSES.has(item.status)) return false;
    const hideMs = item.status === "done" ? DONE_HIDE_MS : ERROR_HIDE_MS;
    const elapsed = Date.now() - endTimestamp(item);
    return elapsed > hideMs;
  }

  // Chi hien elapsed theo status:
  // - running/killing/queued: thoi gian tu started_at den now (tang dan).
  // - done: thoi gian chay thuc (started_at -> finished_at), dung yen.
  // - error/stuck: nhu done nhung them exit code.
  function formatElapsedFor(item) {
    if (!item.started_at) return "--";
    if (ACTIVE_STATUSES.has(item.status)) {
      return formatDuration(Date.now() - item.started_at);
    }
    const finished = item.finished_at || item.started_at;
    return formatDuration(finished - item.started_at);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Cat label dai -> giu 60 ky tu dau + ellipsis. Full label nam trong title.
  function shortenLabel(label, max = 60) {
    const s = String(label || "(no label)");
    if (s.length <= max) return s;
    return s.slice(0, max - 1) + "…";
  }

  // Icon trang thai cho cot phai (done/error/queued co suffix).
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

  // Parse index tu sub_id '<payload_id>:<index>'. Fallback Infinity neu sai format.
  function subrunIndex(item) {
    const sid = item.sub_id || "";
    const i = sid.lastIndexOf(":");
    if (i < 0) return Number.MAX_SAFE_INTEGER;
    const n = parseInt(sid.slice(i + 1), 10);
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
  }

  // Loc bo entry terminal da het thoi gian hien thi.
  // Sort kieu terminal log: item MOI NHAT (started_at lon nhat) nam CUOI cung,
  // de khi co running moi push vao se hien o day va auto-scroll xuong.
  // Trong cung started_at: fallback theo subrunIndex (thu tu command user viet).
  function filterVisible(items) {
    const visible = items.filter((i) => !isExpired(i));
    return visible.sort((a, b) => {
      const ta = a.started_at || 0;
      const tb = b.started_at || 0;
      if (ta !== tb) return ta - tb;
      return subrunIndex(a) - subrunIndex(b);
    });
  }

  // Dem so active (khong tinh done/error/stuck da het han).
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

    // Panel LUON hien. Khi rong -> empty state dep (icon + text + hint).
    if (!items.length) {
      if (subrunState.snapshot === "__empty__") return;
      subrunState.snapshot = "__empty__";
      panel.hidden = false;
      list.innerHTML = EMPTY_HTML;
      if (count) count.textContent = "(0)";
      if (killAllBtn) killAllBtn.disabled = true;
      return;
    }

    // Snapshot chi gom sub_id + status (KHONG gom elapsed).
    // Ly do: elapsed doi moi giay -> neu nam trong snapshot se trigger
    // innerHTML rebuild moi giay -> nhay nhay. Thay vao do, elapsed duoc
    // cap nhat rieng qua tickElapsed() (chi sua text node, khong rebuild DOM).
    const snap = items.map((i) => `${i.sub_id}|${i.status}`).join(";");

    panel.hidden = false;

    const active = countActive(items);
    if (count) count.textContent = `(${active})`;
    if (killAllBtn) killAllBtn.disabled = active === 0;

    if (subrunState.snapshot === snap) {
      // Snapshot khong doi -> chi tick elapsed (khong rebuild).
      tickElapsed();
      return;
    }
    subrunState.snapshot = snap;
    subrunState.items = items;

    // Giu vi tri scroll: neu user dang o gan day (hoac list moi) -> auto-scroll
    // xuong cuoi de thay running moi nhat, giong logs terminal.
    const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;

    list.innerHTML = items.map(subrunRowHtml).join("");

    if (wasNearBottom) {
      list.scrollTop = list.scrollHeight;
    }
  }

  // Cap nhat text elapsed cho tung row dang active, KHONG rebuild DOM.
  // Goi moi lan poll (1s) khi snapshot khong doi.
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
      // Response format: {success, data, error} (giong /rpc).
      if (!res?.ok || !res?.data?.success) {
        return;
      }
      const items = Array.isArray(res.data.data) ? res.data.data : [];
      subrunState.items = items;
      renderSubruns(items);
    } catch {
      // Bridge offline -> panel giu nguyen, khong clear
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
      // Force poll ngay de cap nhat status killing -> done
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

  // Trang thai collapse duoc luu vao storage de giu qua reload popup.
  const SUBRUN_COLLAPSED_KEY = "runctx_subrun_panel_collapsed";

  // Height truoc khi collapse — de restore khi expand lai.
  // Khong can luu storage vi SUBRUN_HEIGHT_KEY da luu height user keo.
  let _expandedHeight = SUBRUN_HEIGHT_DEFAULT;

  function setCollapsed(collapsed) {
    const panel = $("subrunPanel");
    const collapseBtn = $("subrunCollapseBtn");
    if (!panel) return;

    if (collapsed) {
      // Luu height hien tai (user da keo) truoc khi collapse.
      const h = parseInt(panel.style.height, 10);
      if (Number.isFinite(h) && h > 0) _expandedHeight = h;
      panel.classList.add("collapsed");
    } else {
      panel.classList.remove("collapsed");
      // Restore height user da keo truoc do (hoac default).
      applyPanelHeight(_expandedHeight);
    }

    if (collapseBtn) {
      // Icon la SVG (khong doi textContent), chi doi title. Icon tu xoay
      // qua CSS .subrun-panel.collapsed .subrun-collapse svg { rotate 180deg }.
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

  // Hook vao setTerminalTabActive: chi poll subruns khi terminal tab active.
  // Khong reassign function declaration (co the vo strict mode). Thay vao do
  // boc qua wrapper tai thoi diem re-expose len window.__RUNCTX_POPUP__.
  (function wrapTerminalActive() {
    const orig = window.__RUNCTX_POPUP__.setTerminalTabActive;
    if (typeof orig !== "function") return;
    window.__RUNCTX_POPUP__.setTerminalTabActive = function (active) {
      orig(active);
      if (active) {
        // PERF: defer sub-run poll sang frame ke tiep de tranh RPC chong voi
        // pollLog() vua duoc orig() schedule. Truoc day startSubrunPolling()
        // goi pollSubruns() NGAY -> 2 RPC bridge cung luc -> tab khung.
        const start = () => {
          if (window.__RUNCTX_POPUP__ && termState.tabActive) startSubrunPolling();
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
  // RESIZE PANEL — user keo handle o day panel de thay doi chieu cao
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
    // Khong cho drag khi dang collapsed (height auto, drag vo nghia).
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
    // Double-click handle -> reset ve default
    applyPanelHeight(SUBRUN_HEIGHT_DEFAULT);
    savePanelHeight(SUBRUN_HEIGHT_DEFAULT);
  }

  async function bindResizeHandle() {
    const handle = $("subrunResizeHandle");
    if (!handle) return;
    handle.addEventListener("mousedown", onResizeDown);
    handle.addEventListener("dblclick", onResizeDoubleClick);
    // Load height truoc (set _expandedHeight), roi moi load collapsed state
    // de restore dung height neu dang collapsed.
    await loadPanelHeight();
    await loadCollapsedState();
  }

  // Neu window resize lam max height giam -> clamp lai panel height.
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

  // Neu tab terminal dang active san (popup vua mo tu state cu).
  function initSubrun() {
    const activeBtn = document.querySelector(".tab-btn.active");
    if (activeBtn && activeBtn.dataset.tab === "terminal") {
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
})();
