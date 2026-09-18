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
  function setTerminalTabActive(active) {
    const wasActive = termState.tabActive;
    termState.tabActive = !!active;
    if (active && !wasActive) {
      // Quay lai tab terminal: render ngay pending (logs moi) + nhay xuong day.
      termState.autoScroll = true;
      flushPending();
      // Doi interval ve nhanh + poll ngay 1 lan de bat kip log moi nhat.
      pollLog();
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
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPolling);
  } else {
    initPolling();
  }
})();
