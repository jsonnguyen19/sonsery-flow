// ============================================================
// MENTION CORE
// ============================================================
// @mention files inside the chat input — site-agnostic.
// The adapter injects config (getChatInput/getCaretRect/insertText) via init().
//
// This file does NOT import chrome APIs: rpcFn is injected via init to stay
// testable in Node. Pure functions are exported via __RUNCTX__.Mention.* so
// vitest can test them directly.

window.__RUNCTX__ = window.__RUNCTX__ || {};

(function () {
  "use strict";

  // ===== Pure helpers (testable) =====

  const MAX_FILE_BYTES = 8 * 1024; // 8KB
  const MAX_INDEX_ENTRIES = 1500;
  // Number of results rendered per "page". The dropdown starts with one page
  // and grows by PAGE_SIZE each time the user scrolls near the bottom.
  // Kept well below MAX_INDEX_ENTRIES so the initial paint stays fast.
  const PAGE_SIZE = 50;
  // Hard timeout for the initial tree RPC. If the backend is slow (e.g. the
  // root is a multi-project folder) we bail out instead of showing
  // "Loading…" forever. The dropdown degrades to "No matching files" and the
  // user can still type to trigger the remote search fallback.
  const TREE_RPC_TIMEOUT_MS = 8000;
  const WARN_FILE_COUNT = 5;
  const WARN_TOTAL_BYTES = 50 * 1024;
  const WARN_TOTAL_CHARS = 30000; // ~7500 token
  const MAX_COMMAND_OUTPUT_CHARS = 20000;
  const COMMANDS = ["!pwd", "!ls", "!git status"];

  // Map extension -> markdown language tag (covers ~20 common extensions).
  const LANG_MAP = {
    js: "js",
    mjs: "js",
    cjs: "js",
    jsx: "jsx",
    ts: "ts",
    tsx: "tsx",
    py: "python",
    rb: "ruby",
    go: "go",
    rs: "rust",
    java: "java",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    hpp: "cpp",
    cs: "csharp",
    php: "php",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    json: "json",
    yml: "yaml",
    yaml: "yaml",
    md: "markdown",
    html: "html",
    css: "css",
    scss: "scss",
    sql: "sql",
    xml: "xml",
    toml: "toml",
  };

  function mapLangFromExt(path) {
    if (typeof path !== "string") return "";
    const base = path.split("/").pop() || "";
    const dot = base.lastIndexOf(".");
    if (dot < 0 || dot === base.length - 1) return "";
    const ext = base.slice(dot + 1).toLowerCase();
    return LANG_MAP[ext] || "";
  }

  /**
   * Format a file for insertion into the composer (Option B).
   * @param {string} path
   * @param {string} content
   * @returns {string}
   */
  function formatFileForInsert(path, content) {
    const p = String(path || "");
    const body = String(content == null ? "" : content);
    const sizeBytes = byteLength(body);

    // 8KB cap: only insert the path + note.
    if (sizeBytes > MAX_FILE_BYTES) {
      const kb = Math.round(sizeBytes / 1024);
      return `@${p}\n\n(file too large, ${kb} KB)`;
    }

    const lang = mapLangFromExt(p);
    const fence = pickFence(body);
    const header = `@${p}\n\n${fence}${lang}`;
    const footer = `${fence}`;
    // Empty file: skip the blank line between fences.
    if (body === "") {
      return `${header}\n${footer}`;
    }
    return `${header}\n${body}\n${footer}`;
  }

  /**
   * Pick a fence at least 1 backtick longer than the longest backtick run
   * in the content. CommonMark: the fence must exceed any backtick run inside.
   */
  function pickFence(content) {
    const matches = String(content || "").match(/`+/g) || [];
    let longest = 0;
    for (const m of matches) {
      if (m.length > longest) longest = m.length;
    }
    const len = Math.max(3, longest + 1);
    return "`".repeat(len);
  }

  /**
   * Format a prompt for insertion into the composer.
   * Prompt = raw content (no fence wrapping, no @path header).
   * @param {string} name - prompt name (e.g. "dev.txt")
   * @param {string} content
   * @returns {string}
   */
  // Only these 3 prompts get INIT_ID injected (avoids adding junk numbers
  // to skill/test prompts).
  const ID_PROMPT_WHITELIST = new Set([
    "agentctx.txt",
    "dev.txt",
    "reviewer.txt",
    "chat-dev.txt",
    "chat-reviewer.txt",
  ]);

  /**
   * Build the "[ENV: ...]" suffix from env settings — mirror of popup
   * buildEnvironmentContext. Pure function (hostname resolved by caller).
   * @param {object} settings - envSettings from chrome.storage
   * @param {string} hostname - current site hostname (for "auto" maxLines)
   * @returns {string} "\n\n[ENV: ...]" or "" when nothing to inject
   */
  function buildEnvContext(settings, hostname) {
    const parts = [];
    // Constants come from utils/env-config.js (shared with popup).
    // Fallback keeps Node tests (no window.__RUNCTX_ENV__) working.
    const env = window.__RUNCTX_ENV__ || {
      getShellDisplay: (v) => v,
      getTechDisplay: (v) => v,
      getPmDisplay: (v) => v,
      resolveMaxLines: (v) => (v === "auto" ? 0 : parseInt(v) || 0),
      getMaxLinesInstruction: (n) => `every payload must include "maxLines": ${n}`,
    };
    if (settings?.shell && settings.shell !== "auto") {
      const shellName = env.getShellDisplay(settings.shell);
      if (shellName) parts.push(`shell=${shellName}`);
    }
    if (settings?.techStack && settings.techStack !== "auto") {
      const techName = env.getTechDisplay(settings.techStack);
      if (techName) parts.push(`stack=${techName}`);
    }
    if (settings?.packageManager && settings.packageManager !== "auto") {
      const pmName = env.getPmDisplay(settings.packageManager);
      if (pmName) parts.push(`pm=${pmName}`);
    }
    const maxLines = env.resolveMaxLines(settings?.maxLines, hostname || "");
    if (maxLines > 0) parts.push(env.getMaxLinesInstruction(maxLines));
    if (parts.length === 0) return "";
    return `\n\n[ENV: ${parts.join(", ")}]`;
  }

  function formatPromptForInsert(name, content, envContext) {
    const raw = String(content == null ? "" : content).trimEnd();
    // Non-whitelisted prompts (skills/tests) never get INIT_ID or [ENV: ...].
    if (!ID_PROMPT_WHITELIST.has(String(name || ""))) {
      return raw;
    }
    // Chat-only prompts run no commands, so they get no [ENV: ...].
    const body = raw + (String(name).startsWith("chat-") ? "" : envContext || "");
    // Auto-generate INIT_ID (unix ms at insert time) and append the
    // "INIT_ID = ..." line to the end of the prompt. If IdInjector is not
    // loaded -> return the raw body.
    const injector = window.__RUNCTX__?.IdInjector;
    if (injector?.injectInitId) {
      try {
        return injector.addChatTitle(name, injector.injectInitId(body));
      } catch (e) {
        window.__RUNCTX__.Logger?.warn?.("[mention] IdInjector failed:", e);
      }
    }
    return body;
  }

  function byteLength(str) {
    // TextEncoder is available in the browser and Node >= 11
    try {
      return new TextEncoder().encode(str).length;
    } catch {
      return String(str).length;
    }
  }

  /**
   * Reject with a timeout error if `promise` does not settle within `ms`.
   * The underlying promise is NOT cancelled (fetch/RPC cannot be aborted
   * here); we simply stop waiting. Callers must tolerate a late resolve.
   * @param {Promise<any>} promise
   * @param {number} ms
   * @param {string} label
   * @returns {Promise<any>}
   */
  function withTimeout(promise, ms, label) {
    let timer = null;
    return new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(label || `timeout after ${ms}ms`));
      }, ms);
      Promise.resolve(promise).then(
        (v) => {
          if (timer) clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          if (timer) clearTimeout(timer);
          reject(e);
        }
      );
    });
  }

  /**
   * Find the position (node, offset) `count` characters before (node, offset).
   * Used for contenteditable when the `@@query` trigger spans multiple text
   * nodes (DOM split by <span>/<br>/...).
   *
   * Returns null if there are not enough characters to move back.
   * @param {Node} node
   * @param {number} offset
   * @param {number} count
   * @returns {{node: Node, offset: number}|null}
   */
  function findPositionBefore(node, offset, count) {
    const TEXT_NODE = 3; // Node.TEXT_NODE — constant so it stays testable in Node.
    let remaining = count;
    let cur = node;
    let curOff = offset;

    while (remaining > 0) {
      if (cur.nodeType === TEXT_NODE) {
        if (curOff >= remaining) {
          return { node: cur, offset: curOff - remaining };
        }
        remaining -= curOff;
      }
      // Move to the previous node in document order.
      let prev = cur.previousSibling;
      if (!prev) {
        // Walk up the parent chain to find an ancestor's previous sibling.
        let up = cur.parentNode;
        while (up && !up.previousSibling) {
          up = up.parentNode;
        }
        if (!up) return null; // no more nodes
        prev = up.previousSibling;
        cur = prev;
      } else {
        cur = prev;
      }
      // Descend to the deepest last child to grab the largest text run.
      while (cur.lastChild) cur = cur.lastChild;
      curOff = cur.nodeType === TEXT_NODE ? cur.length : 0;
    }

    return { node: cur, offset: curOff };
  }

  /**
   * Parse the @ trigger from the text BEFORE the caret.
   * @param {string} beforeText - text from node start to the caret
   * @returns {{active: boolean, query: string, atIndex: number, kind: "file"|"prompt", atLen: number}}
   *   atIndex = index of the first '@' (used to compute the delete range later)
   *   kind    = "prompt" for `@@`, "file" for `@`
   *   atLen   = trigger length (1 for `@`, 2 for `@@`)
   */
  function parseCommandTrigger(beforeText) {
    const text = String(beforeText || "");
    const lineStart = text.lastIndexOf("\n") + 1;
    const line = text.slice(lineStart);
    const match = line.match(/(?:^|\s)(![^\n]*)$/);
    if (!match) return { active: false, query: "", atIndex: -1, kind: "command", atLen: 0 };
    const token = match[1];
    const normalized = token.toLowerCase();
    if (!COMMANDS.some((command) => command.startsWith(normalized)))
      return { active: false, query: "", atIndex: -1, kind: "command", atLen: 0 };
    const atIndex = lineStart + line.lastIndexOf(token);
    return { active: true, query: token.slice(1), atIndex, kind: "command", atLen: 1 };
  }

  function filterCommands(query) {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    if (!q) return COMMANDS.slice();
    return COMMANDS.filter((cmd) => cmd.slice(1).toLowerCase().startsWith(q));
  }

  function formatCommandForInsert(command, output) {
    const name = String(command || "");
    let body = String(output == null ? "" : output).trimEnd();
    if (body.length > MAX_COMMAND_OUTPUT_CHARS) {
      body =
        body.slice(0, MAX_COMMAND_OUTPUT_CHARS) +
        "\n\n(output truncated at " +
        MAX_COMMAND_OUTPUT_CHARS +
        " characters)";
    }
    return name + "\n\n" + "```text\n" + body + "\n```";
  }
  function parseMentionTrigger(beforeText) {
    const text = String(beforeText || "");
    // Scan backward: find the first '@' (closest to the caret).
    for (let i = text.length - 1; i >= 0; i--) {
      const ch = text[i];
      if (ch === "@") {
        // Skip emails: the char immediately BEFORE '@' is a word char.
        const prev = i > 0 ? text[i - 1] : "";
        if (prev && /[A-Za-z0-9._%+-]/.test(prev)) {
          return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
        }
        // Detect `@@` -> prompt source. `atIndex` points at the FIRST '@'.
        // Do NOT apply the word-char rule to `@@`: an email only ever has one
        // '@', so blocking on the preceding char would only cause
        // false-negatives (e.g. `prompt.@@dev`, `xem@@dev` must both trigger).
        let kind = "file";
        let atIndex = i;
        let atLen = 1;
        if (i > 0 && text[i - 1] === "@") {
          kind = "prompt";
          atIndex = i - 1;
          atLen = 2;
        }
        const query = text.slice(i + 1);
        // Close the dropdown when the query contains whitespace.
        if (/\s/.test(query)) {
          return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
        }
        return { active: true, query, atIndex, kind, atLen };
      }
      // Stop when whitespace/newline is hit before any '@'.
      if (/\s/.test(ch)) {
        return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
      }
    }
    return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
  }

  /**
   * The bridge RPC response has 2 layers: `{ok, status, data}` (outer, from
   * background.sendResponse) wrapping `{id, success, data:[...]}` (inner,
   * the bridge JSON body). This helper returns the first entry of the inner
   * data[]. Returns null if the shape is wrong.
   */
  function unwrapRpcEntry(res) {
    const body = res?.data;
    const arr = body?.data;
    if (Array.isArray(arr)) return arr[0] ?? null;
    return null;
  }

  /**
   * Filter the index by query: prefix matches first, then substring matches.
   * @param {string[]} paths
   * @param {string} query
   * @param {number} limit
   * @returns {string[]}
   */
  function filterIndex(paths, query, limit = 20) {
    const q = String(query || "").toLowerCase();
    const list = Array.isArray(paths) ? paths : [];
    if (!q) return list.slice(0, limit);

    const prefix = [];
    const sub = [];
    for (const p of list) {
      const lower = String(p).toLowerCase();
      const base = lower.split("/").pop() || lower;
      if (base.startsWith(q) || lower.startsWith(q)) {
        prefix.push(p);
      } else if (lower.includes(q)) {
        sub.push(p);
      }
      if (prefix.length >= limit) break;
    }
    return prefix.concat(sub).slice(0, limit);
  }

  /**
   * Get the text from node start to the caret (to parse @).
   * Returns "" if the selection is not inside the composer.
   */
  function getTextBeforeCaret(composer) {
    if (!composer) return null;

    // TEXTAREA: use selectionStart.
    if (composer.tagName === "TEXTAREA") {
      const pos = composer.selectionStart;
      if (typeof pos !== "number") return null;
      return composer.value.slice(0, pos);
    }

    // contenteditable: use window.getSelection().
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      const range = sel.getRangeAt(0);
      if (!composer.contains(range.startContainer)) return null;

      const node = range.startContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.slice(0, range.startOffset);
      }
      // Caret on an element node: collect text from children before the offset.
      let text = "";
      for (let i = 0; i < range.startOffset; i++) {
        const child = node.childNodes[i];
        if (child) text += child.textContent || "";
      }
      return text;
    } catch {
      return null;
    }
  }

  // ===== Default implementations =====

  function defaultGetCaretRect() {
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width || rect.height) return rect;
      // Caret at an empty position: use the collapsed range's rect.
      return rect;
    } catch {
      return null;
    }
  }

  function defaultInsertText(composer, text) {
    // TEXTAREA: execCommand is unsupported -> set value + dispatch input.
    if (composer?.tagName === "TEXTAREA") {
      try {
        const start = composer.selectionStart ?? composer.value.length;
        const end = composer.selectionEnd ?? start;
        composer.value = composer.value.slice(0, start) + text + composer.value.slice(end);
        const caret = start + text.length;
        composer.selectionStart = caret;
        composer.selectionEnd = caret;
        composer.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
        );
        return true;
      } catch {
        return false;
      }
    }

    // contenteditable: prefer execCommand.
    try {
      if (document.execCommand("insertText", false, text)) return true;
    } catch {
      /* fallthrough */
    }
    // Fallback to a plain Range.
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return false;
      const range = sel.getRangeAt(0);
      if (!composer.contains(range.startContainer)) return false;
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      composer.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
      );
      return true;
    } catch {
      return false;
    }
  }

  // ===== Dropdown =====

  class MentionDropdown {
    constructor({ onSelect, cssText, onLoadMore }) {
      this.onSelect = onSelect;
      this.onLoadMore = onLoadMore || null;
      this.cssText = cssText || "";
      this.host = null;
      this.shadow = null;
      this.listEl = null;
      this.items = [];
      this.activeIndex = 0;
      this.visible = false;
      this._repositionRaf = null;
      this._onReposition = () => this.scheduleReposition();
      // Fired when the list is scrolled near the bottom -> ask for the next page.
      this._onListScroll = () => this._maybeLoadMore();
      this._loadingMore = false;
      this._hasMore = true;
    }

    _ensureHost() {
      if (this.host) return;
      const host = document.createElement("div");
      host.id = "runctx-mention-dropdown-host";
      host.style.cssText = "position:absolute;top:0;left:0;z-index:2147483646;pointer-events:none;";
      const shadow = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = this.cssText;
      shadow.appendChild(style);
      const list = document.createElement("div");
      list.className = "runctx-mention-list";
      list.style.pointerEvents = "auto";
      shadow.appendChild(list);
      list.addEventListener("scroll", this._onListScroll, { passive: true });
      document.body.appendChild(host);
      this.host = host;
      this.shadow = shadow;
      this.listEl = list;
    }

    /**
     * Called when the user scrolls near the bottom of the list. Guards against
     * re-entrancy (loadingMore) and against re-asking when there is nothing
     * left (hasMore).
     */
    _maybeLoadMore() {
      if (!this.onLoadMore || this._loadingMore || !this._hasMore) return;
      const el = this.listEl;
      if (!el) return;
      // Threshold: load the next page when within ~40px of the bottom.
      const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
      if (!nearBottom) return;
      this._loadingMore = true;
      Promise.resolve(this.onLoadMore())
        .then((more) => {
          // more=false -> no more pages; stop firing.
          if (more === false) this._hasMore = false;
        })
        .catch(() => {})
        .finally(() => {
          this._loadingMore = false;
        });
    }

    render(items, { loading = false, kind = "file", keepActiveIndex = false } = {}) {
      this._ensureHost();
      this.items = items || [];
      if (!keepActiveIndex) {
        this.activeIndex = 0;
        // A fresh render (new query/kind) means paging restarts: allow
        // load-more to fire again even if the previous query hit the end.
        this._hasMore = true;
      }
      // Clamp activeIndex to the new list length.
      if (this.activeIndex >= this.items.length) {
        this.activeIndex = Math.max(0, this.items.length - 1);
      }
      this.listEl.textContent = "";
      this.listEl.dataset.kind = kind;

      if (this.items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "runctx-mention-empty";
        empty.textContent = loading
          ? "Loading…"
          : kind === "prompt"
            ? "No matching prompts"
            : kind === "command"
              ? "No matching commands"
              : "No matching files";
        this.listEl.appendChild(empty);
        return;
      }

      this.items.forEach((path, idx) => {
        const row = document.createElement("div");
        row.className = "runctx-mention-item";
        if (kind === "prompt") {
          // User skill has a "skill:" prefix -> distinct color + clean lowercase handle.
          // Contexts live in the same namespace but carry the "context-" handle
          // prefix, so they get the green `--context` style instead.
          if (typeof path === "string" && path.startsWith("skill:")) {
            const handle = path.slice("skill:".length);
            const isContext = /^context-/i.test(handle);
            row.classList.add("runctx-mention-item--prompt", "runctx-mention-item--user-skill");
            if (isContext) row.classList.add("runctx-mention-item--context");
            row.textContent = `@${handle}`;
          } else {
            row.classList.add("runctx-mention-item--prompt");
            // Show the prompt name with an @ prefix to distinguish it.
            row.textContent = `@${path}`;
          }
        } else if (kind === "command") {
          row.classList.add("runctx-mention-item--command");
          row.textContent = path;
        } else {
          row.textContent = path;
        }
        if (idx === this.activeIndex) row.classList.add("active");
        // mousedown + preventDefault is REQUIRED to keep the composer focused.
        row.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this._select(idx);
        });
        this.listEl.appendChild(row);
      });
    }

    _select(idx) {
      const path = this.items[idx];
      if (!path) return;
      this.onSelect?.(path);
    }

    moveActive(delta) {
      if (!this.items.length) return;
      const n = this.items.length;
      this.activeIndex = (this.activeIndex + delta + n) % n;
      const rows = this.listEl.querySelectorAll(".runctx-mention-item");
      rows.forEach((r, i) => r.classList.toggle("active", i === this.activeIndex));
      const active = rows[this.activeIndex];
      active?.scrollIntoView?.({ block: "nearest" });
    }

    selectActive() {
      this._select(this.activeIndex);
    }

    show() {
      this._ensureHost();
      this.visible = true;
      this.host.style.display = "block";
      window.addEventListener("scroll", this._onReposition, true);
      window.addEventListener("resize", this._onReposition);
    }

    hide() {
      if (!this.host) return;
      this.visible = false;
      this.host.style.display = "none";
      // Reset paging state so the next open starts fresh from page 1.
      this._loadingMore = false;
      this._hasMore = true;
      window.removeEventListener("scroll", this._onReposition, true);
      window.removeEventListener("resize", this._onReposition);
      if (this._repositionRaf) {
        cancelAnimationFrame(this._repositionRaf);
        this._repositionRaf = null;
      }
    }

    isVisible() {
      return this.visible;
    }

    scheduleReposition() {
      if (this._repositionRaf) return;
      this._repositionRaf = requestAnimationFrame(() => {
        this._repositionRaf = null;
        this.reposition();
      });
    }

    reposition() {
      if (!this.host || !this.visible) return;
      const rect = this._caretRect;
      if (!rect) return;

      const listRect = this.listEl.getBoundingClientRect();
      const dropH = listRect.height || 220;
      const dropW = listRect.width || 320;
      const gap = 6;

      let top = rect.bottom + gap;
      // Flip upward if it would overflow the viewport bottom.
      if (top + dropH > window.innerHeight) {
        top = rect.top - dropH - gap;
        if (top < 0) top = Math.max(0, window.innerHeight - dropH - gap);
      }

      let left = rect.left;
      if (left + dropW > window.innerWidth) {
        left = Math.max(0, window.innerWidth - dropW - 8);
      }

      const scrollX = window.scrollX || 0;
      const scrollY = window.scrollY || 0;
      this.host.style.transform = `translate(${left + scrollX}px, ${top + scrollY}px)`;
    }

    setCaretRect(rect) {
      this._caretRect = rect;
      this.scheduleReposition();
    }

    destroy() {
      this.hide();
      if (this.host?.parentNode) this.host.parentNode.removeChild(this.host);
      this.host = null;
      this.shadow = null;
      this.listEl = null;
    }
  }

  // ===== File index =====

  class MentionFileIndex {
    constructor({ rpcFn, onReady }) {
      this.rpcFn = rpcFn;
      this.onReady = onReady;
      this.paths = [];
      this.loading = false;
      this.loaded = false;
      this.failed = false;
      this._pendingQuery = null;
    }

    async load({ force = false } = {}) {
      if (this.loading) return;
      if (this.loaded && !force) return;
      this.loading = true;
      try {
        // Race the RPC against a hard timeout so a slow/huge tree never leaves
        // the dropdown stuck on "Loading…".
        const res = await withTimeout(
          this.rpcFn("tree", { path: "." }),
          TREE_RPC_TIMEOUT_MS,
          "tree RPC timeout"
        );
        const entry = unwrapRpcEntry(res);
        const entries = entry?.entries;
        if (Array.isArray(entries)) {
          this.paths = entries
            .filter((e) => typeof e === "string" && !e.endsWith("/"))
            .slice(0, MAX_INDEX_ENTRIES);
        } else {
          this.failed = true;
          window.__RUNCTX__.Logger?.warn?.(
            "[mention] tree RPC returned unexpected shape:",
            res && JSON.stringify(res).slice(0, 200)
          );
        }
      } catch (e) {
        this.failed = true;
        window.__RUNCTX__.Logger?.warn?.("[mention] tree RPC failed:", e?.message || e);
      } finally {
        // Whether it succeeds, fails or times out, mark it "done" so the UI
        // is not stuck on Loading…
        this.loaded = true;
        this.loading = false;
        this.onReady?.();
      }
    }

    filter(query, limit = PAGE_SIZE) {
      return filterIndex(this.paths, query, limit);
    }

    /**
     * Force reload the index from the server. Called when the dropdown opens
     * from a closed state to pick up a new cwd (watchctx may have changed pwd
     * between two opens). Not awaited to avoid blocking the UI: onReady will
     * refresh the dropdown when done.
     */
    reload() {
      // Clear the cache + treat as not loaded. Keep old paths so the UI still
      // shows something while the RPC is in flight (avoids flashing
      // "No matching files").
      this.loaded = false;
      this.failed = false;
      return this.load({ force: true });
    }

    /**
     * Fallback: call RPC search(name) on cache miss or when the query is long
     * with few results.
     */
    async searchRemote(query) {
      try {
        const res = await withTimeout(
          this.rpcFn("search", { query, path: ".", mode: "name" }),
          TREE_RPC_TIMEOUT_MS,
          "search RPC timeout"
        );
        const entry = unwrapRpcEntry(res);
        const matches = entry?.matches;
        if (Array.isArray(matches)) {
          return matches.filter((e) => typeof e === "string").slice(0, 20);
        }
      } catch {
        /* ignore: fall back to cache-only results */
      }
      return [];
    }
  }

  /**
   * Index the prompt templates in the project's `prompts/` directory.
   * Reuses the `tree` RPC (path="prompts") — no new endpoint needed.
   * Displayed items are file names (e.g. "dev.txt"); selecting one reads its
   * raw content.
   */
  const USER_SKILL_PREFIX = "skill:";

  class MentionPromptIndex {
    constructor({ rpcFn, onReady, promptDir = "prompts", getCustomSkills }) {
      this.rpcFn = rpcFn;
      this.onReady = onReady;
      this.promptDir = promptDir;
      // Callback returning Promise<Array<{id,label,content}>> from chrome.storage.
      // If absent (content script lacks chrome.storage access) -> skip.
      this.getCustomSkills = getCustomSkills || null;
      this.paths = []; // built-in prompt file names (e.g. "dev.txt")
      this.userSkills = []; // [{id,label,content}] user skills
      this.loading = false;
      this.loaded = false;
      this.failed = false;
    }

    async load({ force = false } = {}) {
      if (this.loading) return;
      if (this.loaded && !force) return;
      this.loading = true;
      try {
        // root="package": prompts/ is a tool resource and must always be
        // read from the tool root regardless of watchctx's pwd.
        const res = await this.rpcFn("tree", { path: this.promptDir, root: "package" });
        const entry = unwrapRpcEntry(res);
        const entries = entry?.entries;
        if (Array.isArray(entries)) {
          // Only take .txt files in prompts/, displayed as <name>.txt
          this.paths = entries
            .filter(
              (e) =>
                typeof e === "string" && !e.endsWith("/") && /\.txt$/i.test(e) && !e.includes("/")
            )
            .slice(0, MAX_INDEX_ENTRIES);
        } else {
          this.failed = true;
        }
      } catch (e) {
        this.failed = true;
        window.__RUNCTX__.Logger?.warn?.("[mention] prompts tree RPC failed:", e?.message || e);
      }

      // No bridge (watchctx not running): list the prompts bundled in the
      // extension (popup/prompts.js) instead.
      if (this.failed) {
        this.paths = Object.keys(window.__RUNCTX_PROMPTS__ || {}).map((n) => `${n}.txt`);
      }

      // Load user custom skills from chrome.storage (if permitted).
      if (this.getCustomSkills) {
        try {
          const arr = await this.getCustomSkills();
          this.userSkills = Array.isArray(arr)
            ? arr
                .filter((s) => s && typeof s.id === "string" && typeof s.label === "string")
                .map((s) => ({
                  id: s.id,
                  label: s.label,
                  // Handle is the lowercase @@ key. Older skills (no handle) fall
                  // back to their label so the trigger still works.
                  handle: typeof s.handle === "string" && s.handle ? s.handle : s.label,
                  // 'context' = captured chat transcript; used for styling.
                  kind: s.kind === "context" ? "context" : "skill",
                  content: s.content || "",
                }))
            : [];
        } catch (e) {
          window.__RUNCTX__.Logger?.warn?.("[mention] load custom skills failed:", e?.message || e);
          this.userSkills = [];
        }
      }

      this.loaded = true;
      this.loading = false;
      this.onReady?.();
    }

    /**
     * Return an array of strings for the dropdown:
     * - Built-in: file name (e.g. "dev.txt")
     * - User skill: "skill:<label>" (id is not used, easier for users to read)
     * Sorted: user skills first, then built-ins; each group alphabetically.
     */
    filter(query, limit = PAGE_SIZE) {
      const q = String(query || "").toLowerCase();
      const userItems = this.userSkills
        .map((s) => ({ item: USER_SKILL_PREFIX + s.handle, label: s.handle }))
        .filter((x) => !q || String(x.label).toLowerCase().includes(q))
        .sort((a, b) => a.label.localeCompare(b.label));
      const builtinItems = filterIndex(this.paths, query, limit).map((p) => ({
        item: p,
        label: p,
      }));

      const combined = [...userItems, ...builtinItems].slice(0, limit);
      return combined.map((x) => x.item);
    }

    reload() {
      this.loaded = false;
      this.failed = false;
      return this.load({ force: true });
    }

    /**
     * Absolute path (relative to project root) of a prompt item.
     * @param {string} name - e.g. "dev.txt"
     */
    pathOf(name) {
      return `${this.promptDir}/${name}`;
    }

    /**
     * Find a user skill by handle (used when the item has USER_SKILL_PREFIX).
     * @param {string} handle
     * @returns {{id:string,label:string,handle:string,content:string}|null}
     */
    findUserSkillByHandle(handle) {
      const h = String(handle || "").toLowerCase();
      return this.userSkills.find((s) => String(s.handle).toLowerCase() === h) || null;
    }

    /**
     * Back-compat alias: old callers looked skills up by label.
     * Matches handle first (new key), then label (legacy skills).
     */
    findUserSkillByLabel(label) {
      const l = String(label || "").toLowerCase();
      return (
        this.userSkills.find((s) => String(s.handle).toLowerCase() === l) ||
        this.userSkills.find((s) => String(s.label).toLowerCase() === l) ||
        null
      );
    }

    isUserSkillItem(item) {
      return typeof item === "string" && item.startsWith(USER_SKILL_PREFIX);
    }

    userSkillLabelOf(item) {
      return String(item).slice(USER_SKILL_PREFIX.length);
    }
  }

  // ===== Controller =====

  class MentionController {
    constructor() {
      this.adapter = null;
      this.composer = null;
      this.dropdown = null;
      this.index = null;
      this.promptIndex = null;
      this.rpcFn = null;
      this.cssText = "";
      this.sessionWarned = false;
      this.fileCount = 0;
      this.totalBytes = 0;
      this.totalChars = 0;
      this._savedRange = null;
      this._savedQuery = null;
      this._savedKind = "file";
      this._savedAtLen = 1;
      // Paging: how many results the dropdown currently shows. Reset to
      // PAGE_SIZE whenever the query/kind changes; grown by _loadMore().
      this._visibleCount = PAGE_SIZE;
      this._lastRemoteQuery = null;
      this._onInput = this._onInput.bind(this);
      this._onKeydown = this._onKeydown.bind(this);
      this._onDocMouseDown = this._onDocMouseDown.bind(this);
      this._active = false;
      this._destroyed = false;
    }

    async init({ adapter, rpcFn, cssUrl }) {
      this.adapter = adapter;
      this.rpcFn = rpcFn;

      // Load CSS once and cache it.
      if (cssUrl) {
        try {
          const r = await fetch(cssUrl);
          this.cssText = await r.text();
        } catch {
          this.cssText = "";
        }
      }

      const composer = adapter.getChatInput?.();
      if (!composer) {
        window.__RUNCTX__.Logger?.warn?.("[mention] no composer found");
        return false;
      }
      this.composer = composer;

      this.dropdown = new MentionDropdown({
        onSelect: (item) => this._onDropdownSelect(item),
        onLoadMore: () => this._loadMore(),
        cssText: this.cssText,
      });

      this.index = new MentionFileIndex({
        rpcFn: this.rpcFn,
        onReady: () => this._refreshDropdownIfActive(),
      });
      this.promptIndex = new MentionPromptIndex({
        rpcFn: this.rpcFn,
        onReady: () => this._refreshDropdownIfActive(),
        // Content scripts lack chrome.storage -> getCustomSkills may be null.
        // The popup/other tabs may provide it via window.__RUNCTX__.getCustomSkills
        // (optional) — mention degrades gracefully.
        getCustomSkills:
          typeof window.__RUNCTX__?.getCustomSkills === "function"
            ? window.__RUNCTX__.getCustomSkills
            : null,
      });
      // Load indexes in parallel; do not block typing.
      this.index.load();
      this.promptIndex.load();

      this.composer.addEventListener("input", this._onInput);
      // Keydown is bound at the DOCUMENT capture phase: DeepSeek (React) may
      // intercept Enter in its own listener before it bubbles to the composer.
      // The capture phase runs first -> we get a chance to preventDefault
      // and handle it.
      document.addEventListener("keydown", this._onKeydown, true);
      document.addEventListener("mousedown", this._onDocMouseDown, true);

      this._active = true;
      return true;
    }

    destroy() {
      this._destroyed = true;
      this._active = false;
      if (this.composer) {
        this.composer.removeEventListener("input", this._onInput);
      }
      document.removeEventListener("keydown", this._onKeydown, true);
      document.removeEventListener("mousedown", this._onDocMouseDown, true);
      this.dropdown?.destroy();
      this.dropdown = null;
      this.composer = null;
      this.index = null;
      this.promptIndex = null;
    }

    /**
     * Route the dropdown selection based on the current `kind`.
     * @param {string} item - file path OR prompt file name (e.g. "dev.txt")
     */
    _onDropdownSelect(item) {
      if (this._savedKind === "prompt") return this._insertPrompt(item);
      if (this._savedKind === "command") return this._insertCommand(item);
      return this._insertFile(item);
    }

    _onDocMouseDown(e) {
      if (!this.dropdown?.isVisible()) return;
      // Click outside the dropdown host -> close.
      if (this.dropdown.host && !this.dropdown.host.contains(e.target)) {
        this._closeDropdown();
      }
    }

    _onInput() {
      if (!this._active) return;
      const before = getTextBeforeCaret(this.composer);
      if (before == null) {
        this._closeDropdown();
        return;
      }
      const parsed = parseMentionTrigger(before);
      const command = parsed.active ? { active: false } : parseCommandTrigger(before);
      const trigger = parsed.active ? parsed : command;
      if (!trigger.active) {
        this._closeDropdown();
        return;
      }
      this._openDropdown(trigger.query, trigger.kind, trigger.atLen);
    }

    /**
     * @param {string} query
     * @param {"file"|"prompt"|"command"} kind
     * @param {number} atLen - trigger length (1 for '@', '@@', or '!')
     */
    _openDropdown(query, kind = "file", atLen = 1) {
      const wasVisible = this.dropdown?.isVisible();
      const wasKind = this._savedKind;
      const prevQuery = this._savedQuery;
      const isPrompt = kind === "prompt";
      const isCommand = kind === "command";

      this._savedQuery = query;
      this._savedKind = kind;
      this._savedAtLen = atLen;
      this._savedRange = this._captureRange();

      if (isCommand) {
        this.dropdown.render(filterCommands(query), { kind });
        const rect = (this.adapter.getCaretRect || defaultGetCaretRect)(this.composer);
        this.dropdown.setCaretRect(rect);
        this.dropdown.show();
        if (!wasVisible) this.adapter?.onDropdownOpen?.();
        return;
      }

      // cwd may have changed (watchctx) since the previous open -> force reload.
      // Only on a closed->open transition, to avoid spamming RPC per keystroke.
      // Reload when:
      // - closed->open transition (cwd may have changed), or
      // - kind changed (@ <-> @@) while the dropdown is open.
      // Do NOT reload when already open with the same kind: avoid the loop
      // reload->onReady->_refreshDropdownIfActive->_openDropdown->reload
      // (which causes a stuck "Loading…" if prompts/ is missing at the new pwd).
      if (!wasVisible || kind !== wasKind) {
        if (isPrompt) this.promptIndex?.reload?.();
        else this.index?.reload?.();
      }

      // Save query + kind + atLen to remove the trigger (@query or @@query) on select.
      this._savedQuery = query;
      this._savedKind = kind;
      this._savedAtLen = atLen;

      // Save the caret range RIGHT when the dropdown opens (selection still valid).
      // Needed because _insertFile/_insertPrompt() await an RPC before inserting,
      // and during that window the selection may be cleared by React re-render.
      this._savedRange = this._captureRange();

      // Reset paging when the query or kind changes so the list does not stay
      // scrolled deep from a previous search. Uses prevQuery (captured BEFORE
      // this._savedQuery was overwritten above) — comparing to the freshly
      // saved value would always be equal.
      const queryChanged = query !== prevQuery || kind !== wasKind;
      if (queryChanged) {
        this._visibleCount = PAGE_SIZE;
        this._lastRemoteQuery = null;
      }

      const activeIndex = isPrompt ? this.promptIndex : this.index;
      const loaded = Boolean(activeIndex?.loaded);
      const isLoading = Boolean(activeIndex?.loading);
      // During reload (loaded=false, loading=true): still filter on old paths
      // so the dropdown does not flash "Loading…" on every open.
      const hasCachedPaths = Array.isArray(activeIndex?.paths) && activeIndex.paths.length > 0;
      const items = hasCachedPaths || loaded ? activeIndex.filter(query, this._visibleCount) : [];

      // "Loading…" only when there is nothing to show (true first load).
      this.dropdown.render(items, { loading: isLoading && !hasCachedPaths, kind });

      const rect = (this.adapter.getCaretRect || defaultGetCaretRect)(this.composer);
      this.dropdown.setCaretRect(rect);
      this.dropdown.show();

      // Only call onDropdownOpen on a closed->open transition (avoid spam).
      if (!wasVisible) {
        this.adapter?.onDropdownOpen?.();
      }

      // Server fallback search (only applies to files).
      if (!isPrompt && query.length >= 1 && (!loaded || (query.length > 3 && items.length < 5))) {
        this._remoteSearch(query, { replaceItems: !loaded });
      }
    }

    /**
     * Grow the visible list by one page. Called by the dropdown when the user
     * scrolls near the bottom. Returns false when there is nothing more to
     * show (so the dropdown stops asking) — true otherwise.
     */
    _loadMore() {
      const isPrompt = this._savedKind === "prompt";
      const activeIndex = isPrompt ? this.promptIndex : this.index;
      if (!activeIndex) return false;

      const query = this._savedQuery || "";
      // How many results are available for the current query? Cap by the
      // actual index size so we do not loop forever when the filtered set is
      // smaller than _visibleCount + PAGE_SIZE.
      const totalAvailable = activeIndex.filter(query, MAX_INDEX_ENTRIES).length;
      if (totalAvailable <= this._visibleCount) {
        // Nothing left in the cache. Try a remote search once for this query
        // (files only) — it may surface names that are not in the local index
        // (e.g. the tree was truncated by MAX_TREE_ENTRIES on the server).
        if (!isPrompt && this._lastRemoteQuery !== query) {
          this._lastRemoteQuery = query;
          this._remoteSearch(query, { replaceItems: false, keepCount: true });
        }
        return false;
      }

      this._visibleCount = Math.min(MAX_INDEX_ENTRIES, this._visibleCount + PAGE_SIZE);
      const items = activeIndex.filter(query, this._visibleCount);
      this.dropdown.render(items, { kind: isPrompt ? "prompt" : "file", keepActiveIndex: true });
      return true;
    }

    /**
     * Save the caret inside the composer.
     * - TEXTAREA: save {start, end} (selectionStart/End).
     * - contenteditable: save the Range (cloneRange).
     * Returns null if the caret cannot be captured.
     */
    _captureRange() {
      const composer = this.composer;
      if (!composer) return null;
      if (composer.tagName === "TEXTAREA") {
        const start = composer.selectionStart;
        const end = composer.selectionEnd;
        if (typeof start !== "number") return null;
        return { kind: "textarea", start, end: typeof end === "number" ? end : start };
      }
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (!composer.contains(range.startContainer)) return null;
        return { kind: "range", range: range.cloneRange() };
      } catch {
        return null;
      }
    }

    /**
     * Restore the saved caret. Returns true on success.
     */
    _restoreRange() {
      const saved = this._savedRange;
      const composer = this.composer;
      if (!saved || !composer) return false;

      if (saved.kind === "textarea") {
        if (composer.tagName !== "TEXTAREA") return false;
        try {
          composer.selectionStart = saved.start;
          composer.selectionEnd = saved.end;
          return true;
        } catch {
          return false;
        }
      }

      // range
      const range = saved.range;
      if (!range) return false;
      try {
        if (!composer.contains(range.startContainer)) return false;
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        return true;
      } catch {
        return false;
      }
    }

    _refreshDropdownIfActive() {
      if (!this.dropdown?.isVisible()) return;
      const before = getTextBeforeCaret(this.composer);
      if (before == null) return;
      const mention = parseMentionTrigger(before);
      const parsed = mention.active ? mention : parseCommandTrigger(before);
      if (!parsed.active) return;
      if (parsed.kind === "command") {
        this.dropdown.render(filterCommands(parsed.query), { kind: "command" });
        const rect = (this.adapter.getCaretRect || defaultGetCaretRect)(this.composer);
        this.dropdown.setCaretRect(rect);
        return;
      }
      this._openDropdown(parsed.query, parsed.kind, parsed.atLen);
    }

    async _remoteSearch(query, { replaceItems = false, keepCount = false } = {}) {
      const results = await this.index.searchRemote(query);
      if (this._destroyed) return;
      // Verify the query is still valid.
      const before = getTextBeforeCaret(this.composer);
      const parsed = before != null ? parseMentionTrigger(before) : { active: false };
      if (!parsed.active || parsed.query !== query) return;
      const limit = keepCount ? MAX_INDEX_ENTRIES : this._visibleCount;
      const merged = Array.from(
        new Set([...(replaceItems ? [] : this.index.filter(query, limit) || []), ...results])
      ).slice(0, limit);
      // Keep the active item when this was a load-more triggered refresh.
      this.dropdown.render(merged, { kind: "file", keepActiveIndex: keepCount });
      this.dropdown.reposition();
    }

    _onKeydown(e) {
      if (!this.dropdown?.isVisible()) return;
      // Only handle when the composer is focused (avoid hijacking keys elsewhere).
      const ae = document.activeElement;
      if (ae !== this.composer && !this.composer?.contains?.(ae)) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        this.dropdown.moveActive(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        this.dropdown.moveActive(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        this.dropdown.selectActive();
      } else if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        this.dropdown.selectActive();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this._closeDropdown();
      }
    }

    _closeDropdown() {
      this.dropdown?.hide();
      this.adapter?.onDropdownClose?.();
    }

    /**
     * Remove the `@query` trigger (query = this._savedQuery) right before the
     * caret. Call after restoring the caret to its position at dropdown-open.
     */
    _removeTrigger() {
      const query = this._savedQuery;
      const atLen = this._savedAtLen || 1;
      this._savedQuery = null;
      this._savedKind = "file";
      this._savedAtLen = 1;
      if (query == null) return;
      const composer = this.composer;
      if (!composer) return;

      const removeLen = query.length + atLen; // +atLen for '@' or '@@'

      if (composer.tagName === "TEXTAREA") {
        try {
          const caret = composer.selectionStart ?? composer.value.length;
          const from = Math.max(0, caret - removeLen);
          // Confirm the char at `from` is '@' (avoid deleting by mistake).
          if (composer.value[from] !== "@" && composer.value[from] !== "!") return;
          composer.setRangeText("", from, caret, "end");
          composer.dispatchEvent(
            new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" })
          );
        } catch {
          /* ignore */
        }
        return;
      }

      // contenteditable: delete `removeLen` chars IMMEDIATELY BEFORE the caret.
      // Must handle the trigger spanning multiple text nodes (e.g. the composer
      // wraps each chunk in its own <span>) — offset math within one node is wrong.
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const caret = sel.getRangeAt(0);
        if (!composer.contains(caret.startContainer)) return;

        const start = findPositionBefore(caret.startContainer, caret.startOffset, removeLen);
        if (!start) return;

        const range = document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(caret.startContainer, caret.startOffset);
        // Guard: the first char of the range must be '@' (avoid deleting by mistake).
        const first = range.toString()[0];
        if (first !== "@" && first !== "!") return;
        range.deleteContents();
        composer.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" })
        );
      } catch {
        /* ignore */
      }
    }

    /**
     * Read the content of a file/prompt via the `read` RPC.
     * Returns {ok, content}. Toasts an error + clears savedRange on failure.
     * @param {string} path
     * @param {{root?: string, errorLabel?: string}} [opts]
     */
    async _readContentViaRpc(path, { root, errorLabel } = {}) {
      const params = root ? { path, root } : { path };
      const label = errorLabel || path;
      try {
        const res = await this.rpcFn("read", params);
        const entry = unwrapRpcEntry(res);
        if (!entry?.success) {
          window.__RUNCTX__.showToast?.(`Cannot read ${label} (directory?)`, "warn");
          this._savedRange = null;
          return { ok: false, content: "" };
        }
        return { ok: true, content: entry.content || "" };
      } catch {
        window.__RUNCTX__.showToast?.(`Cannot read ${label}`, "warn");
        this._savedRange = null;
        return { ok: false, content: "" };
      }
    }

    /**
     * Commit formatted text into the composer: restore caret -> remove trigger -> insert.
     * Restore is required because the awaited RPC may have lost the selection
     * (React re-render). Remove the trigger before inserting to avoid `@@path`.
     * @param {string} formatted
     * @param {string} label - used for logging when insert fails
     * @returns {boolean} whether the insert succeeded
     */
    _commitInsert(formatted, label) {
      this.composer?.focus?.({ preventScroll: true });
      this._restoreRange();
      this._savedRange = null;
      this._removeTrigger();

      const insertFn = this.adapter.insertText || defaultInsertText;
      const ok = insertFn(this.composer, formatted);
      if (!ok) {
        window.__RUNCTX__.Logger?.warn?.("[mention] insert failed for", label);
      }
      return ok;
    }

    async _insertFile(path) {
      this._closeDropdown();
      if (!path) return;

      // Read file content via RPC. On failure (e.g. path is a directory —
      // search RPC does not distinguish dir/file), abort; do NOT insert junk.
      const { ok, content } = await this._readContentViaRpc(path, {
        errorLabel: `${path} (directory?)`,
      });
      if (!ok) return;
      const sizeBytes = byteLength(content);

      const formatted = formatFileForInsert(path, content);
      this._commitInsert(formatted, path);

      // Soft warning (non-blocking).
      this.fileCount += 1;
      this.totalBytes += sizeBytes;
      this.totalChars += content.length;
      this._maybeWarn();
    }

    /**
     * Insert a prompt template's content into the composer.
     * Differs from _insertFile: no fence, no @path header — insert raw content
     * so the prompt is sent to the AI verbatim.
     * @param {string} name - prompt file name in prompts/ (e.g. "dev.txt")
     */
    async _insertCommand(command) {
      this._closeDropdown();
      if (!command || !this.rpcFn) return;

      const specs = {
        "!pwd": ["pwd", {}],
        "!ls": ["list", { path: "." }],
        "!git status": ["git", { action: "status" }],
      };
      const spec = specs[command];
      if (!spec) return;

      try {
        const res = await this.rpcFn(spec[0], spec[1]);
        const entry = unwrapRpcEntry(res);
        if (!entry?.success) {
          window.__RUNCTX__.showToast?.(`Cannot run ${command}`, "warn");
          this._savedRange = null;
          return;
        }
        let output = "";
        if (command === "!pwd") output = entry.path || "";
        else if (command === "!ls")
          output = Array.isArray(entry.entries) ? entry.entries.join("\n") : "";
        else output = entry.output || "";
        this._commitInsert(formatCommandForInsert(command, output), command);
      } catch {
        window.__RUNCTX__.showToast?.(`Cannot run ${command}`, "warn");
        this._savedRange = null;
      }
    }

    async _insertPrompt(item) {
      this._closeDropdown();
      if (!item || !this.promptIndex) return;

      // User skill: item has the "skill:<label>" prefix -> read content from the
      // index, do NOT call the read RPC on prompts/. Inject raw content (no fence).
      if (this.promptIndex.isUserSkillItem?.(item)) {
        const handle = this.promptIndex.userSkillLabelOf(item);
        const skill = this.promptIndex.findUserSkillByHandle?.(handle);
        if (!skill) {
          window.__RUNCTX__.showToast?.(`Skill not found: ${handle}`, "warn");
          this._savedRange = null;
          return;
        }
        const rawUser = String(skill.content || "").trimEnd();
        this._commitInsert(rawUser, handle);
        return;
      }

      const name = item;
      const fullPath = this.promptIndex.pathOf(name);
      const bundled = window.__RUNCTX_PROMPTS__?.[name.replace(/\.txt$/i, "")];
      const { ok, content } =
        this.promptIndex.failed && bundled !== undefined
          ? { ok: true, content: bundled }
          : await this._readContentViaRpc(fullPath, {
              root: "package",
              errorLabel: `prompt ${name}`,
            });
      if (!ok) return;

      // Env context (shell/stack/pm/maxLines) for agent prompts — mirrors
      // the popup inject button. Only whitelisted prompts get it (skills/tests
      // stay clean). Content scripts have the "storage" permission.
      let envContext = "";
      if (ID_PROMPT_WHITELIST.has(String(name || ""))) {
        try {
          const data = await chrome.storage?.local?.get?.(["envSettings"]);
          const envSettings = data?.envSettings;
          if (envSettings) {
            envContext = buildEnvContext(envSettings, location.hostname);
          }
        } catch {
          envContext = "";
        }
      }
      const formatted = formatPromptForInsert(name, content, envContext);
      this._commitInsert(formatted, name);
    }

    _maybeWarn() {
      if (this.sessionWarned) return;
      const tooManyFiles = this.fileCount > WARN_FILE_COUNT;
      const tooBig = this.totalBytes > WARN_TOTAL_BYTES;
      const tooManyChars = this.totalChars > WARN_TOTAL_CHARS;
      if (tooManyFiles || tooBig || tooManyChars) {
        this.sessionWarned = true;
        const reason = tooManyChars
          ? `${this.totalChars} chars`
          : `${Math.round(this.totalBytes / 1024)} KB`;
        window.__RUNCTX__.showToast?.(
          `Large context: ${this.fileCount} files / ${reason} inserted`,
          "warn"
        );
      }
    }
  }

  // ===== Export =====

  window.__RUNCTX__.Mention = {
    // Pure (testable)
    parseMentionTrigger,
    formatFileForInsert,
    formatPromptForInsert,
    buildEnvContext,
    mapLangFromExt,
    filterIndex,
    pickFence,
    unwrapRpcEntry,
    findPositionBefore,
    withTimeout,
    parseCommandTrigger,
    filterCommands,
    formatCommandForInsert,
    // Classes
    MentionController,
    MentionDropdown,
    MentionFileIndex,
    MentionPromptIndex,
    // Defaults
    defaultGetCaretRect,
    defaultInsertText,
  };
})();
