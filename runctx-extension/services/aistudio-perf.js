// AI Studio lag reduction: show only recent exchanges, collapse long prompts,
// cap code block height and dismiss the animated composer overlay.
(function () {
  if (location.hostname !== "aistudio.google.com") return;

  const PAGE_SIZE = 5;
  const LONG_CHARS = 600;
  const LONG_LINES = 10;
  const TOGGLE_HEIGHT = 28;
  const RUN_DELAY_MS = 400;

  const style = document.createElement("style");
  style.textContent = `
    .sf-hidden { display: none !important; }
    ms-code-block pre { max-height: 320px; overflow: auto; contain: content; }
    .sf-long { display: block; position: relative; cursor: auto; }
    .sf-long:not(.sf-open) { max-height: 160px; overflow: hidden; }
    .sf-long::after {
      display: block; height: ${TOGGLE_HEIGHT}px; line-height: ${TOGGLE_HEIGHT}px;
      text-align: center; cursor: pointer; font-size: 12px;
      color: #8ab4f8; background: #1e1f20;
    }
    .sf-long:not(.sf-open)::after {
      content: "▼ Mở rộng"; position: absolute; left: 0; right: 0; bottom: 0;
    }
    .sf-long.sf-open::after { content: "▲ Thu gọn"; }
    .sf-more { display: block; margin: 8px auto; padding: 6px 14px; cursor: pointer; }
  `;
  document.head.appendChild(style);

  let visibleCount = PAGE_SIZE;
  let path = location.pathname;
  let timer = null;

  const moreButton = document.createElement("button");
  moreButton.type = "button";
  moreButton.className = "sf-more";
  moreButton.addEventListener("click", () => {
    visibleCount += PAGE_SIZE;
    run();
  });

  function limitExchanges() {
    const exchanges = document.querySelectorAll(".chat-turn-exchange");
    const hidden = Math.max(0, exchanges.length - visibleCount);
    exchanges.forEach((el, i) => el.classList.toggle("sf-hidden", i < hidden));

    if (!hidden) {
      moreButton.remove();
      return;
    }
    const label = `Xem thêm lượt cũ (đang ẩn ${hidden})`;
    if (moreButton.textContent !== label) moreButton.textContent = label;
    const parent = exchanges[0].parentElement;
    if (moreButton.parentElement !== parent) parent.prepend(moreButton);
  }

  function collapseLongPrompts() {
    const selector =
      ".chat-turn-exchange:not(.sf-hidden) ms-chat-turn.user-turn ms-prompt-chunk:not(.sf-long)";
    document.querySelectorAll(selector).forEach((el) => {
      const text = el.textContent || "";
      if (text.length > LONG_CHARS || text.split("\n").length > LONG_LINES) {
        el.classList.add("sf-long");
      }
    });
  }

  function run() {
    if (location.pathname !== path) {
      path = location.pathname;
      visibleCount = PAGE_SIZE;
    }
    limitExchanges();
    collapseLongPrompts();
    document.querySelector('button[aria-label="Hide frozen lake"]')?.click();
  }

  // Throttle (not debounce) so it still runs while a response is streaming.
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, RUN_DELAY_MS);
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest?.(".sf-long");
    if (el && e.clientY >= el.getBoundingClientRect().bottom - TOGGLE_HEIGHT) {
      el.classList.toggle("sf-open");
    }
  });

  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  run();
})();
