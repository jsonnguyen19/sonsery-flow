// ============ SCROLLBAR WIDTH HELPER ============
function setScrollbarVar() {
  const w = window.innerWidth - document.documentElement.clientWidth;
  document.documentElement.style.setProperty('--scrollbar-w', w + 'px');
}
setScrollbarVar();
window.addEventListener('resize', setScrollbarVar);

// ============ HERO TYPING ANIMATION ============
(function () {
  const el = document.getElementById('typeLine');
  if (!el) return;
  const text = 'watchctx';
  let i = 0;
  el.textContent = '';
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
  const h1 = document.getElementById('heroTitle');
  if (!h1) return;
  let done = false;
  h1.addEventListener('mouseenter', () => {
    if (done) return;
    done = true;
    h1.classList.add('glitch');
    setTimeout(() => h1.classList.remove('glitch'), 200);
  });
})();

// ============ FEATURE CARDS RENDER ============
(function () {
  const grid = document.getElementById('featureGrid');
  if (!grid || typeof ICONS === 'undefined') return;
  const features = [
    { icon: 'free', title: 'Free core', desc: 'Open source (MIT). Run the full automation flow forever, no key, no trial.' },
    { icon: 'multiAi', title: 'Multi-AI', desc: 'ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi — 7+ sites.' },
    { icon: 'multiAgent', title: 'Multi-agent', desc: 'Dev ↔ Reviewer on two tabs. Automatic switch, no manual copy.' },
    { icon: 'selfHost', title: 'Self-host', desc: 'Your code never leaves your machine. Bridge binds 127.0.0.1 only.' },
    { icon: 'openSource', title: 'Open source', desc: 'Fork it, extend it. Core is MIT, community can keep it alive.' },
    { icon: 'noKey', title: 'No API key', desc: 'Uses free AI web. No OpenAI/Anthropic bills, no token counting.' }
  ];
  grid.innerHTML = features.map(f => `
    <div class="feature-card">
      <div class="feature-icon">${ICONS[f.icon] || ''}</div>
      <h3 class="feature-title">${f.title}</h3>
      <p class="feature-desc">${f.desc}</p>
    </div>
  `).join('');
})();

// ============ GITHUB ICON INJECT ============
(function () {
  const el = document.getElementById('ghIcon');
  if (el && typeof ICONS !== 'undefined' && ICONS.github) {
    el.innerHTML = ICONS.github;
    el.style.display = 'inline-flex';
    el.style.width = '16px';
    el.style.height = '16px';
  }
})();

// ============ MOBILE NAV TOGGLE ============
(function () {
  const toggle = document.getElementById('navToggle');
  const menu = document.getElementById('navMenu');
  if (!toggle || !menu) return;
  function close() {
    toggle.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-hidden', 'true');
    menu.classList.remove('is-open');
  }
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    if (open) { close(); }
    else {
      toggle.setAttribute('aria-expanded', 'true');
      menu.setAttribute('aria-hidden', 'false');
      menu.classList.add('is-open');
    }
  });
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.addEventListener('click', (e) => {
    // Guard: click on toggle itself already handled by toggle listener
    if (e.target === toggle || toggle.contains(e.target)) return;
    if (!e.target.closest('nav')) close();
  });
})();

// ============ PRICING MODAL ============
(function () {
  const modal = document.getElementById('pricingModal');
  const openBtn = document.getElementById('compareBtn');
  const closeBtn = document.getElementById('modalClose');
  const overlay = document.getElementById('modalOverlay');
  if (!modal || !openBtn) return;
  let lastFocus = null;
  let focusables = [];
  let firstEl = null, lastEl = null;

  function collectFocusables() {
    focusables = modal.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusables.length) {
      firstEl = focusables[0];
      lastEl = focusables[focusables.length - 1];
    }
  }

  function open() {
    lastFocus = document.activeElement;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    collectFocusables();
    if (closeBtn) closeBtn.focus();
  }
  function close() {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (lastFocus) lastFocus.focus();
  }

  openBtn.addEventListener('click', open);
  if (closeBtn) closeBtn.addEventListener('click', close);
  if (overlay) overlay.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('is-open')) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Tab') {
      if (!firstEl || !lastEl) return;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault(); lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault(); firstEl.focus();
      }
    }
  });
})();

// ============ YOUTUBE LAZY LOAD ============
(function () {
  const wrap = document.getElementById('ytWrap');
  const poster = document.getElementById('ytPoster');
  if (!wrap || !poster) return;
  poster.addEventListener('click', () => {
    const url = wrap.getAttribute('data-yt');
    if (!url) return;
    const iframe = document.createElement('iframe');
    iframe.src = url + '?autoplay=1';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    wrap.innerHTML = '';
    wrap.appendChild(iframe);
  });
})();

// ============ VIDEO CLICK TO PLAY ============
(function () {
  document.querySelectorAll('video.demo-video').forEach((v) => {
    v.addEventListener('click', (e) => {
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
  const modal = document.getElementById('demoModal');
  const trigger = document.getElementById('demoTrigger');
  const closeBtn = document.getElementById('demoModalClose');
  const overlay = document.getElementById('demoModalOverlay');
  const video = modal ? modal.querySelector('video') : null;
  if (!modal || !trigger) return;
  let lastFocus = null;

  function open() {
    lastFocus = document.activeElement;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    if (closeBtn) closeBtn.focus();
  }
  function close() {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (video) video.pause();
    if (lastFocus) lastFocus.focus();
  }

  trigger.addEventListener('click', open);
  if (closeBtn) closeBtn.addEventListener('click', close);
  if (overlay) overlay.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('is-open')) return;
    if (e.key === 'Escape') close();
  });
})();

// ============ TERMINAL TYPING (Section 3) ============
(function () {
  const el = document.getElementById('termCmd');
  if (!el) return;
  const text = 'watchctx';
  let played = false;
  function type() {
    if (played) return;
    played = true;
    el.textContent = '';
    let i = 0;
    (function step() {
      if (i <= text.length) {
        el.textContent = text.slice(0, i);
        i++;
        setTimeout(step, 90);
      }
    })();
  }
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach(en => { if (en.isIntersecting) { type(); io.disconnect(); } });
    }, { threshold: 0.4 });
    io.observe(el);
  } else {
    type();
  }
})();

// ============ PRO BUY (placeholder) ============
(function () {
  const btn = document.getElementById('buyPro');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    // TODO: replace with Gumroad URL
    alert('Gumroad link coming soon. Star the GitHub repo to get notified.');
  });
})();
