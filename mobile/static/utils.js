/* Pure helper — copy từ runctx-extension/content.js (sanitizeChatHtml).
 * KHÔNG phụ thuộc chrome.* — chạy được trên mobile browser.
 * SYNC khi content.js đổi whitelist. */

(function (global) {
  "use strict";

  const ALLOWED_TAGS = new Set([
    "P",
    "BR",
    "HR",
    "STRONG",
    "B",
    "EM",
    "I",
    "U",
    "S",
    "DEL",
    "INS",
    "MARK",
    "CODE",
    "PRE",
    "UL",
    "OL",
    "LI",
    "BLOCKQUOTE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "TABLE",
    "THEAD",
    "TBODY",
    "TR",
    "TH",
    "TD",
    "A",
    "IMG",
    "SPAN",
    "DIV",
  ]);

  const ALLOWED_ATTRS = {
    A: ["href", "title", "target", "rel"],
    IMG: ["src", "alt", "title", "width", "height"],
  };

  /**
   * Sanitize HTML string. Dùng DOMParser (an toàn, không execute script).
   * @param {string} html
   * @returns {string}
   */
  function sanitizeHtmlString(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const clone = doc.body;

    clone
      .querySelectorAll(
        ".ds-flex._0a3d93b, svg, script, style, iframe, noscript, button, [role='button'], [role='toolbar']"
      )
      .forEach((el) => el.remove());

    const walker = doc.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, null);
    const toUnwrap = [];
    while (walker.nextNode()) {
      const el = walker.currentNode;
      const tag = el.tagName;
      if (!ALLOWED_TAGS.has(tag)) {
        toUnwrap.push(el);
        continue;
      }
      const allowed = ALLOWED_ATTRS[tag] || [];
      for (const attr of Array.from(el.attributes)) {
        if (!allowed.includes(attr.name)) {
          el.removeAttribute(attr.name);
        }
      }
      if (tag === "A" && el.hasAttribute("href")) {
        const href = el.getAttribute("href") || "";
        // Allowlist scheme. Bỏ ký tự điều khiển/khoảng trắng trước khi test vì
        // trình duyệt bỏ qua chúng trong scheme (vd "java\tscript:").
        // eslint-disable-next-line no-control-regex -- intentional: strip control chars from href scheme
        const norm = href.replace(/[\u0000-\u0020\u007f-\u009f]/g, "");
        if (!/^(https?:|mailto:|#)/i.test(norm)) el.removeAttribute("href");
        if (el.hasAttribute("href")) {
          el.setAttribute("target", "_blank");
          el.setAttribute("rel", "noopener noreferrer");
        }
      }
      if (tag === "IMG" && el.hasAttribute("src")) {
        const src = el.getAttribute("src") || "";
        if (!/^(https?:|data:image\/)/i.test(src)) el.removeAttribute("src");
      }
    }
    for (let i = toUnwrap.length - 1; i >= 0; i--) {
      const el = toUnwrap[i];
      const parent = el.parentNode;
      if (!parent) continue;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
    }
    return clone.innerHTML;
  }

  /**
   * Kiểm tra viewport có đang gần đáy không (auto-scroll).
   * @param {HTMLElement} el
   * @param {number} [threshold=60]
   */
  function isNearBottom(el, threshold = 60) {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
  }

  global.__SF_MOBILE_UTILS__ = { sanitizeHtmlString, isNearBottom };
})(window);
