// ============================================================
// ID INJECTOR
// ============================================================
// Generates an INIT_ID (unix ms at inject time) and replaces the
// `<unix_ms_now>` placeholder in the prompt with a concrete value + directive.
//
// Purpose: the AI should NOT compute Date.now() itself (it tends to be
// unreliable, producing wrong/duplicate numbers). Instead it reads a fixed
// INIT_ID and applies the +N rule for each subsequent payload.
//
// Pure function — testable in Node, no chrome API imports.

(function () {
  "use strict";

  // Supported placeholders (case-insensitive, with/without angle brackets).
  // The bracketed form is preferred to avoid false positives when the text
  // 'unix_ms_now' appears in some other example.
  const PLACEHOLDER_PATTERNS = [/<unix_ms_now>/g, /<unix_ms>/g, /<unix_timestamp_ms>/g];

  /**
   * Build the ID directive from a fixed base id.
   * @param {number} initId - unix ms
   * @returns {string}
   */
  function buildIdDirective(initId) {
    return ["", "========================================", "INIT_ID = " + initId, ""].join("\n");
  }

  /**
   * Replace every placeholder in the text with the full directive.
   * If no placeholder is present, the directive is appended at the end
   * (so the AI always has an INIT_ID, even for prompts missing the placeholder).
   *
   * @param {string} text - original prompt content
   * @param {number} [initId] - override; defaults to Date.now()
   * @returns {string}
   */
  function injectInitId(text, initId) {
    const body = String(text == null ? "" : text);
    const id = Number.isInteger(initId) ? initId : Date.now();
    const directive = buildIdDirective(id);

    let out = body;
    for (const re of PLACEHOLDER_PATTERNS) {
      out = out.replace(re, String(id));
      // Reset lastIndex on the global regex (safe when reused).
      re.lastIndex = 0;
    }

    // Always append the directive at the end (whether or not a replacement
    // happened) so the AI never lacks context for the +N rule.
    return out + directive;
  }

  /**
   * Put a chat-title line (role + date/time) on top of the prompt.
   * Mirrored in popup/actions-inject.js.
   *
   * @param {string} name - prompt name (e.g. "dev.txt" or "dev")
   * @param {string} text - prompt body
   * @param {Date} [now]
   * @returns {string}
   */
  function addChatTitle(name, text, now = new Date()) {
    const key = String(name).replace(/\.txt$/, "");
    // Community has no registry: fall back to Agent.
    const role = window.__RUNCTX_ROLES__?.roleForPrompt?.(key)?.label || "Agent";
    const pad = (n) => String(n).padStart(2, "0");
    const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}`;
    const hint =
      "(Đặt tên chat theo mẫu trong <> ở dòng trên: giữ vai trò và ngày, tự thay {tên task} bằng tóm tắt ngắn 3-8 từ của todo task hoặc chủ đề trong ngữ cảnh. Tự đặt luôn, không hỏi lại, không chờ xác nhận.)";
    return `<tên_chat ${role} ${date}: {tên task}>\n${hint}\n\n${text}`;
  }

  // Export
  window.__RUNCTX__ = window.__RUNCTX__ || {};
  window.__RUNCTX__.IdInjector = {
    injectInitId,
    buildIdDirective,
    addChatTitle,
  };
})();
