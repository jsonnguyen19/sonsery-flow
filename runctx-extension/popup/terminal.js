// ============================================================
// TERMINAL LOGS TAB — POLL GET /log, RENDER, AUTO-SCROLL
// ============================================================
// View-only log viewer cua watcher. Khong input, khong Ctrl+C.
// Poll khi tab terminal active; dung khi roi tab (tabs.js goi).

(() => {
  const POLL_INTERVAL_MS = 700;
  const LIMIT = 200;
  const NEAR_BOTTOM_PX = 40;

  const termState = {
    since: 0,
    timer: null,
    running: false,
    autoScroll: true,
  };

  function $(id) {
    return document.getElementById(id);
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
      if (!res?.ok || !res?.data?.ok) {
        setLive("off", "OFFLINE");
        return;
      }
      const { lines, next, dropped } = res.data;
      if (dropped) appendBanner("…older log lines dropped (buffer cap)…");
      if (lines && lines.length) appendLines(lines);
      if (Number.isInteger(next)) termState.since = next;
      setLive("on", "LIVE");
    } catch {
      setLive("off", "OFFLINE");
    }
  }

  function startTerminalPolling() {
    if (termState.running) return;
    termState.running = true;
    termState.autoScroll = true;
    setLive("off", "IDLE");
    const viewport = $("termViewport");
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    pollLog();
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
