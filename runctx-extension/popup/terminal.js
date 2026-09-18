// ============================================================
// TERMINAL LOGS TAB — POLL GET /log, RENDER, AUTO-SCROLL
// ============================================================
// View-only log viewer cua watcher. Khong input, khong Ctrl+C.
// Poll khi tab terminal active; dung khi roi tab (tabs.js goi).

(() => {
  const POLL_INTERVAL_MS = 700;
  const LIMIT = 200;
  const NEAR_BOTTOM_PX = 40;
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
      // Guard race: stopTerminalPolling() co the da chay trong luc await.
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
        termState.since = 0;
        saveSince(0);
        // Re-poll ngay (khong doi interval) — khong lo flood vi chi 1 lan.
        pollLog();
        return;
      }
      if (dropped) appendBanner("…older log lines dropped (buffer cap)…");
      if (lines && lines.length) appendLines(lines);
      if (Number.isInteger(next)) {
        termState.since = next;
        saveSince(next);
      }
      setLive("on", "LIVE");
    } catch {
      setLive("off", "OFFLINE");
    }
  }

  async function startTerminalPolling() {
    if (termState.running) return;
    // Hydrate `since` tu local storage TRUOC khi poll lan dau, de tranh
    // fetch lai toan bo buffer sau khi reload extension.
    if (!termState.hydrated) {
      termState.since = await loadSince();
      termState.hydrated = true;
    }
    // Re-check sau await: neu stopTerminalPolling() da chay trong luc await
    // (user doi tab nhanh), khong duoc start lai.
    if (termState.running) return;
    termState.running = true;
    termState.autoScroll = true;
    setLive("off", "IDLE");
    const viewport = $("termViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    await pollLog();
    // Race check lan 2: neu running da bi clear trong luc await pollLog,
    // khong set interval.
    if (!termState.running) return;
    termState.timer = setInterval(pollLog, POLL_INTERVAL_MS);
  }

  function stopTerminalPolling() {
    termState.running = false;
    if (termState.timer) {
      clearInterval(termState.timer);
      termState.timer = null;
    }
    setLive("off", "IDLE");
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
})();
