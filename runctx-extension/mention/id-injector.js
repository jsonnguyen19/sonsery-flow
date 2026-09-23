// ============================================================
// ID INJECTOR
// ============================================================
// Sinh INIT_ID (unix ms tai thoi diem inject) va thay placeholder
// `<unix_ms_now>` trong prompt bang huong dan co so cu the.
//
// Muc dich: AI KHONG tu tinh Date.now() (hay bi ngao, sinh so sai/
// trung), ma doc INIT_ID co dinh + rule +N cho payload ke tiep.
//
// Pure function — testable trong Node, khong import chrome API.

(function () {
  "use strict";

  // Cac placeholder duoc ho tro (case-insensitive, co/khong dau <>).
  // Uu tien dang co angle bracket de tranh false-positive voi chu
  // 'unix_ms_now' xuat hien trong vi du khac.
  const PLACEHOLDER_PATTERNS = [/<unix_ms_now>/g, /<unix_ms>/g, /<unix_timestamp_ms>/g];

  /**
   * Tao huong dan ID dua tren base id co dinh.
   * @param {number} initId - unix ms
   * @returns {string}
   */
  function buildIdDirective(initId) {
    return ["", "========================================", "INIT_ID = " + initId, ""].join("\n");
  }

  /**
   * Thay moi placeholder trong text bang directive day du.
   * Neu text khong chua placeholder nao -> append directive xuong cuoi
   * (de AI luon co INIT_ID, tranh truong hop prompt quen placeholder).
   *
   * @param {string} text - noi dung prompt goc
   * @param {number} [initId] - override; mac dinh = Date.now()
   * @returns {string}
   */
  function injectInitId(text, initId) {
    const body = String(text == null ? "" : text);
    const id = Number.isInteger(initId) ? initId : Date.now();
    const directive = buildIdDirective(id);

    let out = body;
    for (const re of PLACEHOLDER_PATTERNS) {
      out = out.replace(re, String(id));
      // Reset lastIndex cho global regex (an toan khi reuse).
      re.lastIndex = 0;
    }

    // Luon append directive cuoi prompt (du da replace hay chua) — de
    // AI khong bao gio thieu ngu canh ve quy tac +N.
    return out + directive;
  }

  // Export
  window.__RUNCTX__ = window.__RUNCTX__ || {};
  window.__RUNCTX__.IdInjector = {
    injectInitId,
    buildIdDirective,
  };
})();
