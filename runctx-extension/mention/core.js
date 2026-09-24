// ============================================================
// MENTION CORE
// ============================================================
// @mention file trong chat input — KHONG biet gi ve site.
// Adapter inject config (getChatInput/getCaretRect/insertText) qua init().
//
// File nay KHONG import chrome API: nhan `rpcFn` qua init de testable
// trong Node. Cac pure function duoc export qua __RUNCTX__.Mention.* de
// vitest test truc tiep.

window.__RUNCTX__ = window.__RUNCTX__ || {};

(function () {
  "use strict";

  // ===== Pure helpers (testable) =====

  const MAX_FILE_BYTES = 8 * 1024; // 8KB
  const MAX_INDEX_ENTRIES = 2000;
  const WARN_FILE_COUNT = 5;
  const WARN_TOTAL_BYTES = 50 * 1024;
  const WARN_TOTAL_CHARS = 30000; // ~7500 token

  // Map extension -> markdown language tag (rut gon ~20 ext).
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
   * Format file de chen vao composer (Option B).
   * @param {string} path
   * @param {string} content
   * @returns {string}
   */
  function formatFileForInsert(path, content) {
    const p = String(path || "");
    const body = String(content == null ? "" : content);
    const sizeBytes = byteLength(body);

    // Cap 8KB: chi chen path + note.
    if (sizeBytes > MAX_FILE_BYTES) {
      const kb = Math.round(sizeBytes / 1024);
      return `@${p}\n\n(file too large, ${kb} KB)`;
    }

    const lang = mapLangFromExt(p);
    const fence = pickFence(body);
    const header = `@${p}\n\n${fence}${lang}`;
    const footer = `${fence}`;
    // File rong: bo dong trong giua fence.
    if (body === "") {
      return `${header}\n${footer}`;
    }
    return `${header}\n${body}\n${footer}`;
  }

  /**
   * Chon fence dai hon so backtick dai nhat trong content it nhat 1.
   * CommonMark: fence phai dai hon bat ky chuoi backtick nao trong content.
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
   * Format prompt de chen vao composer.
   * Prompt = raw content (khong boc fence, khong @path header).
   * @param {string} name - ten prompt (vd "dev.txt")
   * @param {string} content
   * @returns {string}
   */
  // Chi 3 prompt nay moi duoc chen INIT_ID (tranh prompt skill/test bi
  // them so rac vao cuoi).
  const ID_PROMPT_WHITELIST = new Set(["agentctx.txt", "dev.txt", "reviewer.txt"]);

  function formatPromptForInsert(name, content) {
    const body = String(content == null ? "" : content).trimEnd();
    if (!ID_PROMPT_WHITELIST.has(String(name || ""))) {
      return body;
    }
    // Tu dong sinh INIT_ID (unix ms tai thoi diem insert) va chen
    // dong "INIT_ID = ..." vao cuoi prompt. Neu IdInjector chua load ->
    // tra raw body.
    const injector = window.__RUNCTX__?.IdInjector;
    if (injector?.injectInitId) {
      try {
        return injector.injectInitId(body);
      } catch (e) {
        window.__RUNCTX__.Logger?.warn?.("[mention] IdInjector failed:", e);
      }
    }
    return body;
  }

  function byteLength(str) {
    // TextEncoder co trong browser + Node >= 11
    try {
      return new TextEncoder().encode(str).length;
    } catch {
      return String(str).length;
    }
  }

  /**
   * Tim position (node, offset) lui `count` ky tu tu (node, offset).
   * Dung cho contenteditable khi trigger `@@query` co the trai qua nhieu
   * text node (DOM bi chia boi <span>/<br>/...).
   *
   * Tra null neu khong du ky tu (khong lui duoc).
   * @param {Node} node
   * @param {number} offset
   * @param {number} count
   * @returns {{node: Node, offset: number}|null}
   */
  function findPositionBefore(node, offset, count) {
    const TEXT_NODE = 3; // Node.TEXT_NODE — hang so de testable trong Node env.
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
      // Lui sang node truoc trong document order.
      let prev = cur.previousSibling;
      if (!prev) {
        // Di len parent, tim sibling truoc cua to tien.
        let up = cur.parentNode;
        while (up && !up.previousSibling) {
          up = up.parentNode;
        }
        if (!up) return null; // het node
        prev = up.previousSibling;
        cur = prev;
      } else {
        cur = prev;
      }
      // Xuong node cuoi cung (deepest last child) de lay text dai nhat.
      while (cur.lastChild) cur = cur.lastChild;
      curOff = cur.nodeType === TEXT_NODE ? cur.length : 0;
    }

    return { node: cur, offset: curOff };
  }

  /**
   * Parse @ trigger tu text TRUOC caret.
   * @param {string} beforeText - text tu dau node den caret
   * @returns {{active: boolean, query: string, atIndex: number, kind: "file"|"prompt", atLen: number}}
   *   atIndex = index cua '@' dau tien (de tinh range xoa sau nay)
   *   kind    = "prompt" khi go `@@`, "file" khi go `@`
   *   atLen   = so ky tu trigger (1 cho `@`, 2 cho `@@`)
   */
  function parseMentionTrigger(beforeText) {
    const text = String(beforeText || "");
    // Quet nguoc tu cuoi: tim '@' dau tien (gan caret nhat).
    for (let i = text.length - 1; i >= 0; i--) {
      const ch = text[i];
      if (ch === "@") {
        // Skip email: ky tu ngay TRUOC '@' la word char.
        const prev = i > 0 ? text[i - 1] : "";
        if (prev && /[A-Za-z0-9._%+-]/.test(prev)) {
          return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
        }
        // Phat hien `@@` -> prompt source. `atIndex` tro ve '@' DAU TIEN.
        // KHONG ap rule word-char cho `@@`: `@@` khong bao gio la email (email
        // chi co 1 dau `@`), nen chan theo ky tu truoc chi gay false-negative
        // (vd `prompt.@@dev`, `xem@@dev` deu phai trigger).
        let kind = "file";
        let atIndex = i;
        let atLen = 1;
        if (i > 0 && text[i - 1] === "@") {
          kind = "prompt";
          atIndex = i - 1;
          atLen = 2;
        }
        const query = text.slice(i + 1);
        // Dong dropdown khi query chua whitespace.
        if (/\s/.test(query)) {
          return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
        }
        return { active: true, query, atIndex, kind, atLen };
      }
      // Dung khi gap whitespace/newline truoc khi gap '@'.
      if (/\s/.test(ch)) {
        return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
      }
    }
    return { active: false, query: "", atIndex: -1, kind: "file", atLen: 0 };
  }

  /**
   * RPC response tu bridge co 2 lop: `{ok, status, data}` (outer, tu
   * background.sendResponse) boc `{id, success, data:[...]}` (inner, body
   * bridge JSON). Helper nay tra ve entry dau tien cua inner data[].
   * Tra null neu shape sai.
   */
  function unwrapRpcEntry(res) {
    const body = res?.data;
    const arr = body?.data;
    if (Array.isArray(arr)) return arr[0] ?? null;
    return null;
  }

  /**
   * Filter index theo query: prefix uu tien, sau do substring.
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
   * Lay text tu dau node den caret (de parse @).
   * Tra "" neu selection khong nam trong composer.
   */
  function getTextBeforeCaret(composer) {
    if (!composer) return null;

    // TEXTAREA: dung selectionStart.
    if (composer.tagName === "TEXTAREA") {
      const pos = composer.selectionStart;
      if (typeof pos !== "number") return null;
      return composer.value.slice(0, pos);
    }

    // contenteditable: dung window.getSelection().
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      const range = sel.getRangeAt(0);
      if (!composer.contains(range.startContainer)) return null;

      const node = range.startContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.slice(0, range.startOffset);
      }
      // Caret o element node: lay text cua con truoc offset.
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
      // Caret o vi tri trong: dung rect cua range collapse.
      return rect;
    } catch {
      return null;
    }
  }

  function defaultInsertText(composer, text) {
    // TEXTAREA: execCommand khong ho tro -> set value + dispatch input.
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

    // contenteditable: uu tien execCommand.
    try {
      if (document.execCommand("insertText", false, text)) return true;
    } catch {
      /* fallthrough */
    }
    // Fallback Range thuan.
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
    constructor({ onSelect, cssText }) {
      this.onSelect = onSelect;
      this.cssText = cssText || "";
      this.host = null;
      this.shadow = null;
      this.listEl = null;
      this.items = [];
      this.activeIndex = 0;
      this.visible = false;
      this._repositionRaf = null;
      this._onReposition = () => this.scheduleReposition();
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
      document.body.appendChild(host);
      this.host = host;
      this.shadow = shadow;
      this.listEl = list;
    }

    render(items, { loading = false, kind = "file" } = {}) {
      this._ensureHost();
      this.items = items || [];
      this.activeIndex = 0;
      this.listEl.textContent = "";
      this.listEl.dataset.kind = kind;

      if (this.items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "runctx-mention-empty";
        empty.textContent = loading
          ? "Loading…"
          : kind === "prompt"
            ? "No matching prompts"
            : "No matching files";
        this.listEl.appendChild(empty);
        return;
      }

      this.items.forEach((path, idx) => {
        const row = document.createElement("div");
        row.className = "runctx-mention-item";
        if (kind === "prompt") {
          // User skill co prefix "skill:" -> mau rieng + hien label sach.
          if (typeof path === "string" && path.startsWith("skill:")) {
            row.classList.add("runctx-mention-item--prompt", "runctx-mention-item--user-skill");
            row.textContent = `@${path.slice("skill:".length)}  (user)`;
          } else {
            row.classList.add("runctx-mention-item--prompt");
            // Hien thi ten prompt voi tien to de phan biet.
            row.textContent = `@${path}`;
          }
        } else {
          row.textContent = path;
        }
        if (idx === this.activeIndex) row.classList.add("active");
        // mousedown + preventDefault la BAT BUOC de giu focus composer.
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
      // Flip len tren neu tran day.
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
        const res = await this.rpcFn("tree", { path: "." });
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
        // Du thanh cong hay fail, coi nhu da "xong" de UI khong ket Loading…
        this.loaded = true;
        this.loading = false;
        this.onReady?.();
      }
    }

    filter(query) {
      return filterIndex(this.paths, query, 20);
    }

    /**
     * Force reload index tu server. Goi khi dropdown mo tu trang thai dong
     * de bat kip cwd moi (watchctx co the da doi pwd giua 2 lan mo).
     * Khong await de khong chan UI: onReady se refresh dropdown khi xong.
     */
    reload() {
      // Clear cache + coi nhu chua load. Giu nguyen paths cu de UI con hien
      // tam trong khi cho RPC (tranh nhay sang "No matching files").
      this.loaded = false;
      this.failed = false;
      return this.load({ force: true });
    }

    /**
     * Fallback: goi RPC search(name) khi cache miss hoac query dai + it ket qua.
     */
    async searchRemote(query) {
      try {
        const res = await this.rpcFn("search", { query, path: ".", mode: "name" });
        const entry = unwrapRpcEntry(res);
        const matches = entry?.matches;
        if (Array.isArray(matches)) {
          return matches.filter((e) => typeof e === "string").slice(0, 20);
        }
      } catch {
        /* ignore */
      }
      return [];
    }
  }

  /**
   * Index cac prompt template trong thu muc `prompts/` cua project.
   * Dung lai RPC `tree` (path="prompts") — khong can them endpoint moi.
   * Item hien thi = ten file (vd "dev.txt"); khi chon -> read raw content.
   */
  const USER_SKILL_PREFIX = "skill:";

  class MentionPromptIndex {
    constructor({ rpcFn, onReady, promptDir = "prompts", getCustomSkills }) {
      this.rpcFn = rpcFn;
      this.onReady = onReady;
      this.promptDir = promptDir;
      // Callback tra ve Promise<Array<{id,label,content}>> tu chrome.storage.
      // Neu khong co (content script khong co quyen chrome.storage) -> bo qua.
      this.getCustomSkills = getCustomSkills || null;
      this.paths = []; // built-in prompt file names (vd "dev.txt")
      this.userSkills = []; // [{id,label,content}] user skill
      this.loading = false;
      this.loaded = false;
      this.failed = false;
    }

    async load({ force = false } = {}) {
      if (this.loading) return;
      if (this.loaded && !force) return;
      this.loading = true;
      try {
        // root="package": prompts/ la tai nguyen cua chinh tool, phai luon
        // lay tu tool root bat ke watchctx dang o pwd nao.
        const res = await this.rpcFn("tree", { path: this.promptDir, root: "package" });
        const entry = unwrapRpcEntry(res);
        const entries = entry?.entries;
        if (Array.isArray(entries)) {
          // Chi lay file .txt trong prompts/, hien thi dang <name>.txt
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

      // Load user custom skills tu chrome.storage (neu co quyen).
      if (this.getCustomSkills) {
        try {
          const arr = await this.getCustomSkills();
          this.userSkills = Array.isArray(arr)
            ? arr
                .filter((s) => s && typeof s.id === "string" && typeof s.label === "string")
                .map((s) => ({ id: s.id, label: s.label, content: s.content || "" }))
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
     * Tra ve mang string de hien thi trong dropdown:
     * - Built-in: ten file (vd "dev.txt")
     * - User skill: "skill:<label>" (khong dung id de de doc cho user)
     * Duoc sort: user skill truoc, roi built-in; moi nhom giu thu tu alphabet.
     */
    filter(query) {
      const q = String(query || "").toLowerCase();
      const limit = 20;
      const userItems = this.userSkills
        .map((s) => ({ item: USER_SKILL_PREFIX + s.label, label: s.label }))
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
     * Duong dan tuyet doi (relative project root) cua 1 prompt item.
     * @param {string} name - vd "dev.txt"
     */
    pathOf(name) {
      return `${this.promptDir}/${name}`;
    }

    /**
     * Tra user skill theo label (dung khi item co prefix USER_SKILL_PREFIX).
     * @param {string} label
     * @returns {{id:string,label:string,content:string}|null}
     */
    findUserSkillByLabel(label) {
      const l = String(label || "").toLowerCase();
      return this.userSkills.find((s) => String(s.label).toLowerCase() === l) || null;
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
      this._onInput = this._onInput.bind(this);
      this._onKeydown = this._onKeydown.bind(this);
      this._onDocMouseDown = this._onDocMouseDown.bind(this);
      this._active = false;
      this._destroyed = false;
    }

    async init({ adapter, rpcFn, cssUrl }) {
      this.adapter = adapter;
      this.rpcFn = rpcFn;

      // Load CSS 1 lan, cache lai.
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
        cssText: this.cssText,
      });

      this.index = new MentionFileIndex({
        rpcFn: this.rpcFn,
        onReady: () => this._refreshDropdownIfActive(),
      });
      this.promptIndex = new MentionPromptIndex({
        rpcFn: this.rpcFn,
        onReady: () => this._refreshDropdownIfActive(),
        // Content script KHONG co chrome.storage -> getCustomSkills co the null.
        // Popup/tab khac co the cung cap qua window.__RUNCTX__.getCustomSkills
        // (khong bat buoc) — mention se degrade gracefully.
        getCustomSkills:
          typeof window.__RUNCTX__?.getCustomSkills === "function"
            ? window.__RUNCTX__.getCustomSkills
            : null,
      });
      // Load index song song, khong chan go.
      this.index.load();
      this.promptIndex.load();

      this.composer.addEventListener("input", this._onInput);
      // Keydown gan o DOCUMENT capture phase: DeepSeek (React) co the chan
      // Enter o listener rieng truoc khi no bubble toi composer. Capture
      // phase chay truoc -> chung ta kip preventDefault + xu ly.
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
     * Route select cua dropdown theo `kind` hien tai.
     * @param {string} item - path file HOAC ten prompt file (vd "dev.txt")
     */
    _onDropdownSelect(item) {
      if (this._savedKind === "prompt") {
        return this._insertPrompt(item);
      }
      return this._insertFile(item);
    }

    _onDocMouseDown(e) {
      if (!this.dropdown?.isVisible()) return;
      // Click ngoai dropdown host -> dong.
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
      if (!parsed.active) {
        this._closeDropdown();
        return;
      }
      this._openDropdown(parsed.query, parsed.kind, parsed.atLen);
    }

    /**
     * @param {string} query
     * @param {"file"|"prompt"} kind
     * @param {number} atLen - so ky tu trigger (1 cho '@', 2 cho '@@')
     */
    _openDropdown(query, kind = "file", atLen = 1) {
      const wasVisible = this.dropdown?.isVisible();
      const isPrompt = kind === "prompt";

      // Cwd co the da doi (watchctx) tu lan mo truoc -> force reload index.
      // Chi lam khi transition closed->open de tranh spam RPC moi keystroke.
      // Reload index khi:
      // - transition closed->open (cwd co the da doi giua 2 lan mo), hoac
      // - kind doi (@ <-> @@) khi dropdown dang mo.
      // KHONG reload khi dropdown da mo san cung kind: tranh vong lap
      // reload->onReady->_refreshDropdownIfActive->_openDropdown->reload
      // (gay ket "Loading…" khi prompts/ khong ton tai o pwd moi).
      if (!wasVisible || kind !== this._savedKind) {
        if (isPrompt) this.promptIndex?.reload?.();
        else this.index?.reload?.();
      }

      // Luu query + kind + atLen de xoa trigger (@query hoac @@query) khi chon.
      this._savedQuery = query;
      this._savedKind = kind;
      this._savedAtLen = atLen;

      // Luu caret range NGAY khi dropdown mo (selection con valid).
      // Can thiet vi _insertFile/_insertPrompt() await RPC truoc khi insert,
      // trong thoi gian do selection co the bi clear boi React re-render.
      this._savedRange = this._captureRange();

      const activeIndex = isPrompt ? this.promptIndex : this.index;
      const loaded = Boolean(activeIndex?.loaded);
      const isLoading = Boolean(activeIndex?.loading);
      // Trong luc reload (loaded=false, loading=true): van filter tren paths cu
      // de dropdown khong nhay sang "Loading…" moi lan mo.
      const hasCachedPaths = Array.isArray(activeIndex?.paths) && activeIndex.paths.length > 0;
      const items = hasCachedPaths || loaded ? activeIndex.filter(query) : [];

      // "Loading…" chi khi chua co gi de hien (lan dau load that su).
      this.dropdown.render(items, { loading: isLoading && !hasCachedPaths, kind });

      const rect = (this.adapter.getCaretRect || defaultGetCaretRect)(this.composer);
      this.dropdown.setCaretRect(rect);
      this.dropdown.show();

      // Chi goi onDropdownOpen khi chuyen tu dong -> mo (tranh spam).
      if (!wasVisible) {
        this.adapter?.onDropdownOpen?.();
      }

      // Fallback server search (chi ap dung cho file).
      if (!isPrompt && query.length >= 1 && (!loaded || (query.length > 3 && items.length < 5))) {
        this._remoteSearch(query, { replaceItems: !loaded });
      }
    }

    /**
     * Luu caret trong composer.
     * - TEXTAREA: luu {start, end} (selectionStart/End).
     * - contenteditable: luu Range (cloneRange).
     * Tra null neu khong lay duoc caret.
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
     * Restore caret da luu. Tra true neu thanh cong.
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
      if (this.dropdown?.isVisible()) {
        const before = getTextBeforeCaret(this.composer);
        const parsed =
          before != null ? parseMentionTrigger(before) : { active: false, kind: "file", atLen: 1 };
        if (parsed.active) this._openDropdown(parsed.query, parsed.kind, parsed.atLen);
      }
    }

    async _remoteSearch(query, { replaceItems = false } = {}) {
      const results = await this.index.searchRemote(query);
      if (this._destroyed) return;
      // Verify query van con hieu luc.
      const before = getTextBeforeCaret(this.composer);
      const parsed = before != null ? parseMentionTrigger(before) : { active: false };
      if (!parsed.active || parsed.query !== query) return;
      const merged = Array.from(
        new Set([...(replaceItems ? [] : this.index.filter(query) || []), ...results])
      ).slice(0, 20);
      this.dropdown.render(merged, { kind: "file" });
      this.dropdown.reposition();
    }

    _onKeydown(e) {
      if (!this.dropdown?.isVisible()) return;
      // Chi xu ly khi composer dang focus (tranh cuop phim o noi khac).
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
     * Xoa trigger `@query` (query = this._savedQuery) ngay truoc caret.
     * Goi sau khi da restore caret ve vi tri luc mo dropdown.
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

      const removeLen = query.length + atLen; // +atLen cho '@' hoac '@@'

      if (composer.tagName === "TEXTAREA") {
        try {
          const caret = composer.selectionStart ?? composer.value.length;
          const from = Math.max(0, caret - removeLen);
          // Xac nhan ky tu tai `from` la '@' (tranh xoa nham).
          if (composer.value[from] !== "@") return;
          composer.setRangeText("", from, caret, "end");
          composer.dispatchEvent(
            new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" })
          );
        } catch {
          /* ignore */
        }
        return;
      }

      // contenteditable: xoa `removeLen` ky tu NGAY TRUOC caret.
      // Phai xu ly truong hop trigger trai qua nhieu text node (vd composer
      // boc moi doan trong <span> rieng) — lui offset trong 1 node se sai.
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
        // Guard: ky tu dau range phai la '@' (tranh xoa nham).
        if (range.toString()[0] !== "@") return;
        range.deleteContents();
        composer.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" })
        );
      } catch {
        /* ignore */
      }
    }

    async _insertFile(path) {
      this._closeDropdown();
      if (!path) return;

      // Doc file content qua RPC. Neu fail (vd path la directory — RPC search
      // khong phan biet dir/file) thi abort, KHONG chen prompt rac.
      let content = "";
      let sizeBytes = 0;
      try {
        const res = await this.rpcFn("read", { path });
        const entry = unwrapRpcEntry(res);
        if (!entry?.success) {
          window.__RUNCTX__.showToast?.(`Cannot read ${path} (directory?)`, "warn");
          this._savedRange = null;
          return;
        }
        content = entry.content || "";
        sizeBytes = byteLength(content);
      } catch {
        window.__RUNCTX__.showToast?.(`Cannot read ${path}`, "warn");
        this._savedRange = null;
        return;
      }

      const formatted = formatFileForInsert(path, content);

      // Restore caret ve dung vi tri truoc khi dropdown mo. Bat buoc vi
      // await RPC o tren co the da lam mat selection (React re-render).
      this.composer?.focus?.({ preventScroll: true });
      this._restoreRange();
      this._savedRange = null;

      // Xoa trigger `@query` user da go truoc khi chen `@path\n...`.
      // Neu khong xoa -> ket qua bi `@@path` (xem bug thuc te).
      this._removeTrigger();

      const insertFn = this.adapter.insertText || defaultInsertText;
      const ok = insertFn(this.composer, formatted);
      if (!ok) {
        window.__RUNCTX__.Logger?.warn?.("[mention] insert failed for", path);
      }

      // Warn nhe (khong block).
      this.fileCount += 1;
      this.totalBytes += sizeBytes;
      this.totalChars += content.length;
      this._maybeWarn();
    }

    /**
     * Chen noi dung 1 prompt template vao composer.
     * Khac _insertFile: KHONG boc fence, KHONG header @path — chen raw content
     * de prompt duoc gui nguyen van cho AI.
     * @param {string} name - ten prompt file trong prompts/ (vd "dev.txt")
     */
    async _insertPrompt(item) {
      this._closeDropdown();
      if (!item || !this.promptIndex) return;

      // User skill: item co prefix "skill:<label>" -> doc content tu index,
      // KHONG goi RPC read prompts/. Inject raw content (khong boc fence).
      if (this.promptIndex.isUserSkillItem?.(item)) {
        const label = this.promptIndex.userSkillLabelOf(item);
        const skill = this.promptIndex.findUserSkillByLabel?.(label);
        if (!skill) {
          window.__RUNCTX__.showToast?.(`Skill not found: ${label}`, "warn");
          this._savedRange = null;
          return;
        }

        const rawUser = String(skill.content || "").trimEnd();
        this.composer?.focus?.({ preventScroll: true });
        this._restoreRange();
        this._savedRange = null;
        this._removeTrigger();

        const insertFnUser = this.adapter.insertText || defaultInsertText;
        const okUser = insertFnUser(this.composer, rawUser);
        if (!okUser) {
          window.__RUNCTX__.Logger?.warn?.("[mention] insert user skill failed for", label);
        }
        return;
      }

      const name = item;
      const fullPath = this.promptIndex.pathOf(name);
      let content = "";
      try {
        const res = await this.rpcFn("read", { path: fullPath, root: "package" });
        const entry = unwrapRpcEntry(res);
        if (!entry?.success) {
          window.__RUNCTX__.showToast?.(`Cannot read prompt ${name}`, "warn");
          this._savedRange = null;
          return;
        }
        content = entry.content || "";
      } catch {
        window.__RUNCTX__.showToast?.(`Cannot read prompt ${name}`, "warn");
        this._savedRange = null;
        return;
      }

      const formatted = formatPromptForInsert(name, content);

      // Restore caret ve dung vi tri truoc khi dropdown mo.
      this.composer?.focus?.({ preventScroll: true });
      this._restoreRange();
      this._savedRange = null;

      // Xoa trigger `@@query` user da go truoc khi chen prompt.
      this._removeTrigger();

      const insertFn = this.adapter.insertText || defaultInsertText;
      const ok = insertFn(this.composer, formatted);
      if (!ok) {
        window.__RUNCTX__.Logger?.warn?.("[mention] insert prompt failed for", name);
      }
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
          `⚠️ Large context: ${this.fileCount} files / ${reason} inserted`,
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
    mapLangFromExt,
    filterIndex,
    pickFence,
    unwrapRpcEntry,
    findPositionBefore,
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
