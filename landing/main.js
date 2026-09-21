// ============ SCROLLBAR WIDTH HELPER ============
function setScrollbarVar() {
  const w = window.innerWidth - document.documentElement.clientWidth;
  document.documentElement.style.setProperty("--scrollbar-w", w + "px");
}
setScrollbarVar();
window.addEventListener("resize", setScrollbarVar);

// ============ HERO TYPING ANIMATION ============
(function () {
  const el = document.getElementById("typeLine");
  if (!el) return;
  const text = "watchctx";
  let i = 0;
  el.textContent = "";
  function type() {
    if (i <= text.length) {
      el.textContent = text.slice(0, i);
      i++;
      setTimeout(type, 120);
    }
  }
  setTimeout(type, 400);
})();

// ============ HERO GLITCH ON FIRST HOVER ============
(function () {
  const h1 = document.getElementById("heroTitle");
  if (!h1) return;
  let done = false;
  h1.addEventListener("mouseenter", () => {
    if (done) return;
    done = true;
    h1.classList.add("glitch");
    setTimeout(() => h1.classList.remove("glitch"), 200);
  });
})();

// ============ FEATURE CARDS RENDER ============
(function () {
  const grid = document.getElementById("featureGrid");
  if (!grid || typeof ICONS === "undefined") return;
  const features = [
    {
      icon: "free",
      title: "Free core",
      desc: "Open source (MIT). Run the full automation flow forever, no key, no trial.",
    },
    {
      icon: "multiAi",
      title: "Multi-AI",
      desc: "ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi — 7+ sites.",
    },
    {
      icon: "multiAgent",
      title: "Multi-agent",
      desc: "Dev ↔ Reviewer on two tabs. Automatic switch, no manual copy.",
    },
    {
      icon: "selfHost",
      title: "Self-host",
      desc: "Your code never leaves your machine. Bridge binds 127.0.0.1 only.",
    },
    {
      icon: "openSource",
      title: "Open source",
      desc: "Fork it, extend it. Core is MIT, community can keep it alive.",
    },
    {
      icon: "noKey",
      title: "No API key",
      desc: "Uses free AI web. No OpenAI/Anthropic bills, no token counting.",
    },
  ];
  grid.innerHTML = features
    .map(
      (f) => `
    <div class="feature-card">
      <div class="feature-icon">${ICONS[f.icon] || ""}</div>
      <h3 class="feature-title">${f.title}</h3>
      <p class="feature-desc">${f.desc}</p>
    </div>
  `
    )
    .join("");
})();

// ============ GITHUB ICON INJECT ============
(function () {
  const el = document.getElementById("ghIcon");
  if (el && typeof ICONS !== "undefined" && ICONS.github) {
    el.innerHTML = ICONS.github;
    el.style.display = "inline-flex";
    el.style.width = "16px";
    el.style.height = "16px";
  }
})();

// ============ MOBILE NAV TOGGLE ============
(function () {
  const toggle = document.getElementById("navToggle");
  const menu = document.getElementById("navMenu");
  if (!toggle || !menu) return;
  const mq = window.matchMedia("(min-width: 768px)");

  function syncAria() {
    // Desktop: menu always visible → never hide from AT.
    // Mobile: mirror the open/closed state.
    if (mq.matches) {
      menu.removeAttribute("aria-hidden");
      toggle.setAttribute("aria-expanded", "false");
      menu.classList.remove("is-open");
    } else {
      const open = menu.classList.contains("is-open");
      menu.setAttribute("aria-hidden", open ? "false" : "true");
    }
  }

  function close() {
    toggle.setAttribute("aria-expanded", "false");
    menu.classList.remove("is-open");
    if (!mq.matches) menu.setAttribute("aria-hidden", "true");
    else menu.removeAttribute("aria-hidden");
  }

  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") === "true";
    if (open) {
      close();
    } else {
      toggle.setAttribute("aria-expanded", "true");
      menu.setAttribute("aria-hidden", "false");
      menu.classList.add("is-open");
    }
  });
  menu.querySelectorAll("a").forEach((a) => a.addEventListener("click", close));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  document.addEventListener("click", (e) => {
    if (e.target === toggle || toggle.contains(e.target)) return;
    if (!e.target.closest("nav")) close();
  });

  // Sync aria when the viewport crosses the mobile/desktop breakpoint.
  if (mq.addEventListener) mq.addEventListener("change", syncAria);
  else if (mq.addListener) mq.addListener(syncAria);
  syncAria();
})();

// ============ SCROLL-SPY + BACK-TO-TOP ============
(function () {
  const navLinks = Array.from(document.querySelectorAll('.nav-menu a[href^="#"]'));
  const sectionLinks = navLinks.filter((a) => a.getAttribute("href").length > 1);
  const sections = sectionLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  if (sections.length && "IntersectionObserver" in window) {
    const visible = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) visible.set(e.target.id, e.intersectionRatio);
          else visible.delete(e.target.id);
        });
        let bestId = null;
        let bestRatio = 0;
        visible.forEach((ratio, id) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        });
        sectionLinks.forEach((a) => {
          a.classList.toggle("is-active", a.getAttribute("href") === "#" + bestId);
        });
      },
      { rootMargin: "-72px 0px -55% 0px", threshold: [0.1, 0.25, 0.5, 0.75] }
    );
    sections.forEach((s) => io.observe(s));
  }

  const toTop = document.getElementById("toTop");
  if (toTop) {
    const onScroll = () => {
      if (window.scrollY > 400) toTop.removeAttribute("hidden");
      else toTop.setAttribute("hidden", "");
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    toTop.addEventListener("click", () => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      if (history.replaceState) history.replaceState(null, "", location.pathname + location.search);
    });
  }

  // Logo: về đầu trang, URL sạch "/" (không ghi #hero)
  const homeLink = document.querySelector("a.nav-brand[data-home]");
  if (homeLink) {
    homeLink.addEventListener("click", (e) => {
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      if (history.replaceState) history.replaceState(null, "", location.pathname + location.search);
    });
  }

  // Fallback: chặn mọi href="#" còn sót → về top, URL sạch
  document.querySelectorAll('a[href="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      if (history.replaceState) history.replaceState(null, "", location.pathname + location.search);
    });
  });
})();

// ============ PRICING MODAL ============
(function () {
  const modal = document.getElementById("pricingModal");
  const openBtn = document.getElementById("compareBtn");
  const closeBtn = document.getElementById("modalClose");
  const overlay = document.getElementById("modalOverlay");
  if (!modal || !openBtn) return;
  let lastFocus = null;
  let focusables = [];
  let firstEl = null,
    lastEl = null;

  function collectFocusables() {
    focusables = modal.querySelectorAll(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusables.length) {
      firstEl = focusables[0];
      lastEl = focusables[focusables.length - 1];
    }
  }

  function open() {
    lastFocus = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    collectFocusables();
    if (closeBtn) closeBtn.focus();
  }
  function close() {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    if (lastFocus) lastFocus.focus();
  }

  openBtn.addEventListener("click", open);
  if (closeBtn) closeBtn.addEventListener("click", close);
  if (overlay) overlay.addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (!modal.classList.contains("is-open")) return;
    if (e.key === "Escape") {
      close();
      return;
    }
    if (e.key === "Tab") {
      if (!firstEl || !lastEl) return;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    }
  });
})();

// ============ YOUTUBE LAZY LOAD ============
(function () {
  const wrap = document.getElementById("ytWrap");
  const poster = document.getElementById("ytPoster");
  if (!wrap || !poster) return;
  poster.addEventListener("click", () => {
    const url = wrap.getAttribute("data-yt");
    if (!url) return;
    const iframe = document.createElement("iframe");
    iframe.src = url + "?autoplay=1";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    iframe.allowFullscreen = true;
    wrap.innerHTML = "";
    wrap.appendChild(iframe);
  });
})();

// ============ VIDEO CLICK TO PLAY ============
(function () {
  document.querySelectorAll("video.demo-video").forEach((v) => {
    v.addEventListener("click", (e) => {
      // Don't hijack clicks on native controls (bottom bar area)
      const rect = v.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const controlsZone = rect.height - 48;
      if (y >= controlsZone) return;
      if (v.paused) v.play();
      else v.pause();
    });
  });
})();

// ============ DEMO VIDEO MODAL ============
(function () {
  const modal = document.getElementById("demoModal");
  const trigger = document.getElementById("demoTrigger");
  const closeBtn = document.getElementById("demoModalClose");
  const overlay = document.getElementById("demoModalOverlay");
  const video = modal ? modal.querySelector("video") : null;
  if (!modal || !trigger) return;
  let lastFocus = null;
  let firstEl = null,
    lastEl = null;

  function collectFocusables() {
    const focusables = modal.querySelectorAll(
      'a[href], button:not([disabled]), video, [tabindex]:not([tabindex="-1"])'
    );
    if (focusables.length) {
      firstEl = focusables[0];
      lastEl = focusables[focusables.length - 1];
    }
  }

  function open() {
    lastFocus = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    collectFocusables();
    if (closeBtn) closeBtn.focus();
  }
  function close() {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    if (video) video.pause();
    if (lastFocus) lastFocus.focus();
  }

  trigger.addEventListener("click", open);
  if (closeBtn) closeBtn.addEventListener("click", close);
  if (overlay) overlay.addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (!modal.classList.contains("is-open")) return;
    if (e.key === "Escape") {
      close();
      return;
    }
    if (e.key === "Tab") {
      if (!firstEl || !lastEl) return;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    }
  });
})();

// ============ INTERACTIVE DEMO (Section 3) ============
(function () {
  const picker = document.getElementById("promptPicker");
  const chatStream = document.getElementById("chatStream");
  const termStream = document.getElementById("termStream");
  const skipBtn = document.getElementById("pickerSkip");
  const stage = document.querySelector(".flow-stage");
  if (!picker || !chatStream || !termStream || !stage) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let isScriptRunning = false;

  const SCRIPTS = {
    refactor: [
      { side: "browser", type: "user", text: "refactor src/auth.ts, add JWT verify" },
      { side: "browser", type: "ai-thinking", delay: 500 },
      {
        side: "browser",
        type: "ai-replace",
        delay: 700,
        text: "On it — reading the file, then patching.",
        code: '{\n  "tools": [\n    {"tool":"read","files":[{"path":"src/auth.ts"}]},\n    {"tool":"replace","files":[{"path":"src/auth.ts","search":"app.use(authHandler)","replace":"app.use(verifyJwt, authHandler)"}]}\n  ]\n}',
      },
      { side: "term", type: "cmd", text: "watchctx", delay: 700 },
      { side: "term", type: "dim", text: "→ payload received (2 tools)", delay: 300 },
      { side: "term", type: "step", text: "✓ [1/2] read src/auth.ts (142 lines)", delay: 400 },
      {
        side: "term",
        type: "step",
        text: "✓ [2/2] replace src/auth.ts: 1 hunk applied",
        delay: 400,
      },
      { side: "term", type: "info", text: "→ verifyJwt middleware attached", delay: 300 },
      { side: "term", type: "ok", text: "✓ result copied to clipboard", delay: 300 },
      {
        side: "browser",
        type: "ai-final",
        delay: 400,
        text: "Done. JWT verify added — paste back to commit?",
      },
    ],
    bugfix: [
      { side: "browser", type: "user", text: "fix memory leak in stream handler" },
      { side: "browser", type: "ai-thinking", delay: 500 },
      {
        side: "browser",
        type: "ai-replace",
        delay: 700,
        text: "Scanning for unremoved listeners, then patching.",
        code: '{\n  "tools": [\n    {"tool":"shell","commands":["grep -rn \'addEventListener\' src/stream/"]},\n    {"tool":"replace","files":[{"path":"src/stream/socket.ts","search":"socket.on(\'data\', handler)","replace":"socket.on(\'data\', handler); cleanup.push(() => socket.off(\'data\', handler))"}]}\n  ]\n}',
      },
      { side: "term", type: "cmd", text: "watchctx", delay: 700 },
      { side: "term", type: "dim", text: "→ payload received (2 tools)", delay: 300 },
      {
        side: "term",
        type: "step",
        text: "⚡ [1/2] grep -rn 'addEventListener' src/stream/",
        delay: 400,
      },
      {
        side: "term",
        type: "sub",
        text: "→ src/stream/socket.ts:42 (uncleaned listener)",
        delay: 300,
      },
      {
        side: "term",
        type: "step",
        text: "✓ [2/2] replace src/stream/socket.ts: 1 hunk applied",
        delay: 400,
      },
      { side: "term", type: "ok", text: "✓ socket leak patched & cleanup registered", delay: 300 },
      {
        side: "browser",
        type: "ai-final",
        delay: 400,
        text: "Fixed. Listener cleanup now runs on close.",
      },
    ],
    tests: [
      { side: "browser", type: "user", text: "generate Vitest for src/utils.ts" },
      { side: "browser", type: "ai-thinking", delay: 500 },
      {
        side: "browser",
        type: "ai-replace",
        delay: 700,
        text: "Reading utils, writing the suite, then running it.",
        code: '{\n  "tools": [\n    {"tool":"read","files":[{"path":"src/utils.ts"}]},\n    {"tool":"write","files":[{"path":"src/utils.test.ts","content":"..."}]},\n    {"tool":"shell","commands":["pnpm test src/utils.test.ts"]}\n  ]\n}',
      },
      { side: "term", type: "cmd", text: "watchctx", delay: 700 },
      { side: "term", type: "dim", text: "→ payload received (3 tools)", delay: 300 },
      {
        side: "term",
        type: "step",
        text: "✓ [1/3] read src/utils.ts (exports: clamp, slugify)",
        delay: 400,
      },
      {
        side: "term",
        type: "step",
        text: "✓ [2/3] write src/utils.test.ts (32 lines)",
        delay: 400,
      },
      { side: "term", type: "step", text: "⚡ [3/3] pnpm test src/utils.test.ts", delay: 400 },
      { side: "term", type: "sub", text: "✓ utils.test.ts (3/3 passed in 0.38s)", delay: 400 },
      { side: "term", type: "ok", text: "✓ result copied to clipboard", delay: 300 },
      { side: "browser", type: "ai-final", delay: 400, text: "All 3 tests pass. Ship it." },
    ],
  };

  function wait(ms) {
    return new Promise((r) => setTimeout(r, reducedMotion ? 10 : ms));
  }
  function scrollTerm() {
    termStream.scrollTop = termStream.scrollHeight;
  }
  function scrollChat() {
    chatStream.scrollTop = chatStream.scrollHeight;
  }

  function clearPanels() {
    chatStream.innerHTML = "";
    termStream.innerHTML = "";
  }

  function appendUser(text) {
    const el = document.createElement("div");
    el.className = "chat-bubble chat-user";
    el.innerHTML = '<span class="chat-role">You</span>' + text;
    chatStream.appendChild(el);
    scrollChat();
  }
  function appendAiPlaceholder() {
    const el = document.createElement("div");
    el.className = "chat-bubble chat-ai";
    el.innerHTML =
      '<span class="chat-role ai">AI</span><span class="typing-dots"><span></span><span></span><span></span></span>';
    chatStream.appendChild(el);
    scrollChat();
    return el;
  }
  function replaceAi(el, text, code) {
    el.innerHTML =
      '<span class="chat-role ai">AI</span>' +
      text +
      (code ? '<pre class="chat-code">' + code + "</pre>" : "");
    scrollChat();
  }
  function appendTerm(cls, text) {
    const el = document.createElement("div");
    el.className = "term-line" + (cls ? " " + cls : "");
    el.textContent = text;
    termStream.appendChild(el);
    scrollTerm();
  }
  function appendTermCmd(text) {
    const el = document.createElement("div");
    el.className = "term-line";
    el.innerHTML = '<span class="term-prompt">$</span> ' + text;
    termStream.appendChild(el);
    scrollTerm();
  }

  async function runScript(key) {
    if (isScriptRunning) return;
    isScriptRunning = true;
    document.querySelectorAll(".picker-chip").forEach((b) => (b.disabled = true));
    clearPanels();

    const steps = SCRIPTS[key] || SCRIPTS.refactor;
    let lastAi = null;
    for (const step of steps) {
      if (step.delay) await wait(step.delay);
      if (step.side === "browser") {
        if (step.type === "user") appendUser(step.text);
        else if (step.type === "ai-thinking") lastAi = appendAiPlaceholder();
        else if (step.type === "ai-replace" && lastAi) replaceAi(lastAi, step.text, step.code);
        else if (step.type === "ai-final") appendFinalAi(step.text);
      } else if (step.side === "term") {
        if (step.type === "cmd") appendTermCmd(step.text);
        else if (step.type === "dim") appendTerm("term-dim", step.text);
        else if (step.type === "ok") appendTerm("term-ok", step.text);
        else if (step.type === "step") appendTerm("term-step", step.text);
        else if (step.type === "info") appendTerm("term-info", step.text);
        else if (step.type === "sub") appendTerm("term-sub", step.text);
      }
    }
    isScriptRunning = false;
    document.querySelectorAll(".picker-chip").forEach((b) => (b.disabled = false));
  }

  function appendFinalAi(text) {
    const el = document.createElement("div");
    el.className = "chat-bubble chat-ai";
    el.innerHTML = '<span class="chat-role ai">AI</span>' + text;
    chatStream.appendChild(el);
    scrollChat();
  }

  picker.addEventListener("click", (e) => {
    const chip = e.target.closest(".picker-chip");
    if (!chip) return;
    if (isScriptRunning) return;
    runScript(chip.dataset.option);
  });
  if (skipBtn)
    skipBtn.addEventListener("click", () => {
      if (isScriptRunning) return;
      runScript("refactor");
    });

  function showPicker() {
    picker.hidden = false;
    requestAnimationFrame(() => picker.classList.add("is-visible"));
  }

  // On first entry: run the default script to completion, then reveal the
  // picker 1s later so the user can replay or try other tasks.
  let booted = false;
  async function boot() {
    if (booted) return;
    booted = true;
    await runScript("refactor");
    setTimeout(showPicker, 1000);
  }

  if ("IntersectionObserver" in window) {
    let dwellTimer = null;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting && en.intersectionRatio >= 0.5) {
            clearTimeout(dwellTimer);
            dwellTimer = setTimeout(boot, 300);
          } else {
            clearTimeout(dwellTimer);
          }
        });
      },
      { threshold: [0, 0.5, 0.75] }
    );
    io.observe(stage);
  } else {
    boot();
  }
})();

// ============ FAQ ACCORDION ============
(function () {
  const items = document.querySelectorAll(".faq-item");
  if (!items.length) return;

  items.forEach((item) => {
    const btn = item.querySelector(".faq-q");
    const panel = item.querySelector(".faq-a");
    if (!btn || !panel) return;

    btn.addEventListener("click", () => {
      const isOpen = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", String(!isOpen));
      panel.setAttribute("aria-hidden", String(isOpen));
      item.classList.toggle("is-open", !isOpen);
    });
  });
})();

// ============ PRO BUY (placeholder) ============
(function () {
  const btn = document.getElementById("buyPro");
  if (!btn) return;
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    // TODO: replace with Gumroad URL
    alert("Gumroad link coming soon. Star the GitHub repo to get notified.");
  });
})();
