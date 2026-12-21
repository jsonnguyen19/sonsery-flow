// ============================================================
// PROJECT TAB — VISUAL INTERACTIVE UI & NAVIGATION
// ============================================================
// Consumes Bridge RPC (RpcClient) without needing external editor (VSCode).
// Features:
// - Full History Stack (Back & Forward) between list views & detail views
// - Visual Git Status / Diff / Log / Branch
// - File Tree with depth filtering & directory expand/collapse
// - File Search (name glob) & Grep (keyword snippet)
// - Code & Diff Viewer with line numbers

(() => {
  // State
  const state = {
    activePanel: "git", // 'git' | 'files' | 'search' | 'viewer'
    activeDepth: 1, // 1, 2, 3, 0=all
    isRawMode: false,
    mdPreview: false, // markdown preview mode (only for .md files)
    lastRawText: "No output yet.",
    lastCopiedText: "",
    treeEntries: [],
    treeCollapsedDirs: new Set(),
    activeTreePath: ".",
    activeFilePath: "",
    diffCollapsed: new Set(), // paths collapsed in multi-file diff
    statusCollapsed: new Set(), // git status group keys collapsed
    statusSelected: new Map(), // `${group}:${path}` -> checked override
    statusDiffOpen: new Set(), // `${group}:${path}` rows with inline diff expanded
    statusDiffCache: new Map(), // `${group}:${path}` -> diff text
    gitDiffMode: null, // last git-diff options: { all?:bool, staged?:bool, path?:string }
    // Monotonic epoch for loadGitStatus — bumped whenever the user switches to
    // another subtab, so a stale RPC result cannot drag the user back to the
    // git tab (race guard).
    _gitStatusEpoch: 0,
    // Root Bar
    activeRoot: ".", // path relative to base root; "." = base root
    rootList: [], // [{path, name, kind, is_git, branch}]
    rootChangeSeq: 0, // incremented on each root change; used as a race guard
    // In-viewer find (Ctrl+F)
    findOpen: false,
    findQuery: "", // current find input value
    findIndex: 0, // active match index (0-based)
    findTotal: 0, // total matches for the active find query
    // Raw content of the file currently shown in the code viewer.
    viewerFilePath: "",
    viewerContent: "",
    viewerHighlightQuery: null, // search highlight to restore when find closes
    // Image preview state for the code viewer (base64 payload from read_image).
    viewerImage: null, // { mime, base64, size } | null
    // Edit mode
    isEditing: false,
    editDirty: false,
    editSaving: false,
    editError: null, // inline save error shown in the editor banner
  };

  // History Navigation Stack
  const historyStack = [];
  const forwardStack = [];
  let currentState = null;

  // Cache for quick tab switching without re-fetch
  const cache = {
    gitStatus: null,
    gitLog: null,
    gitBranch: null,
    gitStash: null,
    tree: null, // { root: string, entries: string[] }
    searchResult: null,
  };

  // Utility helpers — escapeHtml / escapeRegExp live in popup/dom-utils.js
  // (shared with terminal.js; loaded before this file in popup.html).

  // Highlight every case-insensitive occurrence of `query` inside RAW `text`,
  // returning HTML-safe output. We escape each segment separately so keyword
  // containing HTML special chars still matches, and injected markup is safe.
  function highlightRaw(text, query, markClass) {
    const raw = String(text == null ? "" : text);
    if (!query) return escapeHtml(raw);
    let re;
    try {
      re = new RegExp(escapeRegExp(query), "gi");
    } catch {
      return escapeHtml(raw);
    }
    const cls = markClass ? ` class="${markClass}"` : "";
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
      out += escapeHtml(raw.slice(last, m.index));
      out += `<mark${cls}>${escapeHtml(m[0])}</mark>`;
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++; // guard against zero-length match
    }
    out += escapeHtml(raw.slice(last));
    return out;
  }

  // Consistent SVG icons for the tree — avoid emoji (baseline/size mismatch).
  const TREE_ICON_DIR = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>`;
  const TREE_ICON_FILE = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>`;
  const TREE_ICON_CODE = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`;
  const TREE_ICON_MARKUP = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="9" y1="20" x2="15" y2="20"></line><line x1="12" y1="4" x2="12" y2="20"></line></svg>`;
  const TREE_ICON_DATA = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path></svg>`;

  function getFileIcon(path) {
    if (path.endsWith("/")) return TREE_ICON_DIR;
    const ext = path.split(".").pop().toLowerCase();
    switch (ext) {
      case "js":
      case "mjs":
      case "jsx":
      case "ts":
      case "tsx":
      case "py":
      case "go":
      case "rs":
      case "java":
      case "rb":
      case "php":
      case "sh":
      case "bash":
        return TREE_ICON_CODE;
      case "json":
      case "yaml":
      case "yml":
      case "toml":
        return TREE_ICON_DATA;
      case "html":
      case "css":
      case "scss":
      case "vue":
      case "svelte":
      case "md":
      case "txt":
        return TREE_ICON_MARKUP;
      default:
        return TREE_ICON_FILE;
    }
  }

  function isMarkdownFile(path) {
    const ext = (path || "").split(".").pop().toLowerCase();
    return ext === "md" || ext === "markdown" || ext === "mdx";
  }

  // Extensions the backend 'read_image' tool can serve, mapped to a MIME type.
  // Mirrors runctx/tools/fs_read.py::_IMAGE_EXT_MIME (keep in sync).
  const IMAGE_EXT_MIME = {
    png: "image/png",
    apng: "image/apng",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    jpe: "image/jpeg",
    jfif: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    ico: "image/x-icon",
    svg: "image/svg+xml",
    avif: "image/avif",
  };

  function isImageFile(path) {
    const ext = (path || "").split(".").pop().toLowerCase();
    return Object.prototype.hasOwnProperty.call(IMAGE_EXT_MIME, ext);
  }

  function formatBytes(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  // Inline HTML for an image diff row (base64 already in cache).
  function renderInlineImage(img) {
    const meta =
      typeof img.size === "number"
        ? `${escapeHtml(img.mime || "")} · ${formatBytes(img.size)}`
        : "";
    return `
      <div class="proj-img-inline">
        <div class="proj-img-inline-meta">${meta}</div>
        <img src="data:${escapeHtml(img.mime || "application/octet-stream")};base64,${img.base64}" alt="image preview" />
      </div>
    `;
  }

  // ------------------------------------------------------------
  // MINI MARKDOWN RENDERER
  // ------------------------------------------------------------
  // Renders a safe subset: headings, bold, italic, inline code, code fences,
  // lists (ul/ol), blockquote, hr, links, paragraphs, tables (basic).
  // ALL text is HTML-escaped BEFORE any markup is inserted, so no XSS from
  // untrusted .md content. Links only allow http/https/mailto and are forced
  // to target=_blank rel=noopener.
  function renderMarkdown(src) {
    const lines = String(src || "")
      .replace(/\r\n?/g, "\n")
      .split("\n");
    const out = [];
    let i = 0;

    const esc = escapeHtml;

    // Inline formatting applied on already-escaped text.
    function inline(text) {
      let s = text;
      // inline code `code`
      s = s.replace(/`([^`]+)`/g, (_, c) => `<code class="md-code-inline">${c}</code>`);
      // bold **text** or __text__
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
      // italic *text* or _text_
      s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
      s = s.replace(/(^|[^_])_([^_]+)_(?!_)/g, "$1<em>$2</em>");
      // links [label](url)
      s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
        const u = url.trim();
        if (!/^(https?:|mailto:)/i.test(u)) return `[${label}](${u})`;
        return `<a href="${u}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      });
      // images ![alt](url) -> link only (no external fetch inside popup)
      s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
        const u = url.trim();
        if (!/^(https?:)/i.test(u)) return `![${alt}](${u})`;
        return `<img class="md-img" src="${u}" alt="${alt}" loading="lazy">`;
      });
      return s;
    }

    while (i < lines.length) {
      const raw = lines[i];
      const line = raw;

      // fenced code block
      const fence = line.match(/^\s*```(.*)$/);
      if (fence) {
        const lang = (fence[1] || "").trim();
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        const code = esc(buf.join("\n"));
        out.push(
          `<pre class="md-pre"><code class="md-code"${lang ? ` data-lang="${esc(lang)}"` : ""}>${code}</code></pre>`
        );
        continue;
      }

      // blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // hr
      if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) {
        out.push('<hr class="md-hr">');
        i++;
        continue;
      }

      // heading
      const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
      if (h) {
        const lvl = h[1].length;
        out.push(`<h${lvl} class="md-h md-h${lvl}">${inline(esc(h[2]))}</h${lvl}>`);
        i++;
        continue;
      }

      // blockquote
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        out.push(`<blockquote class="md-quote">${inline(esc(buf.join(" ")))}</blockquote>`);
        continue;
      }

      // table (header row + separator)
      if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const splitRow = (r) =>
          r
            .replace(/^\s*\|/, "")
            .replace(/\|\s*$/, "")
            .split("|")
            .map((c) => c.trim());
        const header = splitRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        let t = `<table class="md-table"><thead><tr>`;
        t += header.map((c) => `<th>${inline(esc(c))}</th>`).join("");
        t += `</tr></thead><tbody>`;
        for (const r of rows) {
          t += `<tr>` + r.map((c) => `<td>${inline(esc(c))}</td>`).join("") + `</tr>`;
        }
        t += `</tbody></table>`;
        out.push(t);
        continue;
      }

      // unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
          i++;
        }
        out.push(
          `<ul class="md-ul">` + buf.map((b) => `<li>${inline(esc(b))}</li>`).join("") + `</ul>`
        );
        continue;
      }

      // ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
          i++;
        }
        out.push(
          `<ol class="md-ol">` + buf.map((b) => `<li>${inline(esc(b))}</li>`).join("") + `</ol>`
        );
        continue;
      }

      // paragraph (collect until blank/special)
      const buf = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?|```)/.test(lines[i])
      ) {
        buf.push(lines[i]);
        i++;
      }
      out.push(`<p class="md-p">${inline(esc(buf.join(" ")))}</p>`);
    }

    return out.join("\n");
  }

  // Cache the original title HTML (without scope) so refreshViewerScope()
  // can re-render without reading from the DOM (avoids double-escaped entities).
  let viewerTitleHtml = "";

  function setViewerTitle(html) {
    viewerTitleHtml = html || "";
    renderViewerTitle();
  }

  // Truncate a path-style string from the FRONT so the tail stays visible:
  // "runctx-extension/popup/project.js" -> "…popup/project.js".
  // Called on any <strong> inside the viewer title that overflows, once the
  // DOM is laid out (width is dynamic and not known before render).
  function truncateTitleStrongs(el) {
    el.querySelectorAll(":scope > strong").forEach((strong) => {
      if (!strong.dataset.fullText) strong.dataset.fullText = strong.textContent;
      const full = strong.dataset.fullText;
      // Reset to full text before measuring, so repeated calls are idempotent.
      strong.textContent = full;
      if (strong.scrollWidth <= strong.clientWidth + 1) return;
      // Binary-search the shortest prefix to drop while still fitting.
      let lo = 0;
      let hi = full.length;
      const fit = (n) => {
        strong.textContent = n >= full.length ? full : `…${full.slice(n)}`;
        return strong.scrollWidth <= strong.clientWidth + 1;
      };
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (fit(mid)) hi = mid;
        else lo = mid + 1;
      }
      strong.textContent = lo >= full.length ? full : `…${full.slice(lo)}`;
    });
  }

  function renderViewerTitle() {
    const el = document.getElementById("projViewerTitle");
    if (!el) return;
    el.innerHTML = viewerTitleHtml;
    // Wire inline copy-path button (present only for file views).
    el.querySelectorAll(".proj-title-copy-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = btn.getAttribute("data-copy-path") || "";
        if (!p) return;
        navigator.clipboard.writeText(p).then(() => {
          const orig = btn.innerHTML;
          btn.classList.add("copied");
          btn.innerHTML =
            '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
          setTimeout(() => {
            btn.innerHTML = orig;
            btn.classList.remove("copied");
          }, 1200);
        });
      });
    });
    // Scope (current root) — appended after the title, hidden when root = base root.
    const root = state.activeRoot || ".";
    if (root !== ".") {
      const scope = document.createElement("span");
      scope.className = "proj-scope";
      scope.textContent = ` · ${root}`;
      el.appendChild(scope);
    }
    // Tail-keep path truncation for any overflowing <strong> in the title.
    truncateTitleStrongs(el);
    // Re-run truncation when the popup is resized (width changes => different
    // cut point). Observer is attached once; harmless to re-add on re-render.
    if (window.ResizeObserver && !el._titleRO) {
      el._titleRO = new ResizeObserver(() => truncateTitleStrongs(el));
      el._titleRO.observe(el);
    }
  }

  // Show/hide the Markdown preview button depending on the current file type.
  // Also keeps the button's active state in sync with state.mdPreview.
  function syncMdToggleButton(filePath) {
    const btn = document.getElementById("projMdToggleBtn");
    if (!btn) return;
    const isMd = isMarkdownFile(filePath || state.activeFilePath || "");
    btn.style.display = isMd ? "inline-flex" : "none";
    btn.classList.toggle("active", isMd && state.mdPreview);
    btn.title = state.mdPreview ? "Show source" : "Preview Markdown";
  }

  // Edit button: only for code view (not MD preview, not raw mode).
  // Save button: only while editing.
  function syncEditButtons() {
    const editBtn = document.getElementById("projEditToggleBtn");
    const saveBtn = document.getElementById("projSaveBtn");
    const isCode = currentState && currentState.viewType === "code";
    if (editBtn) {
      const showEdit = isCode && !state.isEditing;
      editBtn.style.display = showEdit ? "inline-flex" : "none";
      editBtn.classList.toggle("active", state.isEditing);
    }
    if (saveBtn) {
      saveBtn.style.display = state.isEditing ? "inline-flex" : "none";
      saveBtn.classList.toggle("active", state.editDirty);
      saveBtn.disabled = state.editSaving;
      saveBtn.title = state.editSaving
        ? "Saving..."
        : state.editDirty
          ? "Save changes (Ctrl+S)"
          : "No changes";
    }
  }

  function showLoading(msg = "Loading...") {
    const vis = document.getElementById("projVisualView");
    if (vis) {
      vis.innerHTML = `
        <div class="proj-state-loading">
          <div class="proj-spinner"></div>
          <span>${escapeHtml(msg)}</span>
        </div>
      `;
    }
  }

  function showError(msg) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    // Network/fetch errors (bridge down, connection refused...) → friendly
    // empty-state instead of a scary "⚠️ Failed to fetch" banner.
    const s = String(msg || "").toLowerCase();
    if (
      s.includes("failed to fetch") ||
      s.includes("fetch failed") ||
      s.includes("networkerror") ||
      s.includes("no response from bridge")
    ) {
      vis.innerHTML = `
        <div class="proj-state-empty proj-state-empty--danger">
          <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg></span>
          <div>Can't reach the backend.</div>
          <div class="proj-state-hint">Make sure the bridge is running, then refresh.</div>
        </div>
      `;
      return;
    }
    // Classify low-level backend errors (e.g. "stat failed", "not found",
    // "no such file") into a friendly empty-state instead of dumping raw
    // strings into the hint. Falls back to a generic message otherwise.
    const raw = String(msg || "").trim();
    const low = raw.toLowerCase();
    if (
      low.includes("stat failed") ||
      low.includes("not found") ||
      low.includes("no such file") ||
      low.includes("does not exist") ||
      low.includes("enoent")
    ) {
      vis.innerHTML = `
        <div class="proj-state-empty">
          <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg></span>
          <div>Path not found.</div>
          <div class="proj-state-hint">This path does not exist or is not accessible. Pick another path above and try again.</div>
        </div>
      `;
      return;
    }
    // Generic error: reuse the polished empty-state layout (icon + title +
    // hint) so every failure looks consistent — no raw "⚠️" text banner.
    const detail = raw || "Unexpected backend error.";
    vis.innerHTML = `
      <div class="proj-state-empty proj-state-empty--danger">
        <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg></span>
        <div>Something went wrong.</div>
        <div class="proj-state-hint">${escapeHtml(detail.split("\n")[0].slice(0, 200))}</div>
      </div>
    `;
  }

  function unwrapRpc(res) {
    if (!res) return { ok: false, error: "No response from Bridge" };
    if (!res.ok) return { ok: false, error: res.error || `HTTP ${res.status}` };
    const body = res.data;
    if (!body) return { ok: false, error: "Empty response body" };
    if (!body.success) return { ok: false, error: body.error || "Backend error" };
    const list = Array.isArray(body.data) ? body.data : [];
    const item = list[0] || {};
    if (item.success === false) return { ok: false, error: item.error || "Operation failed" };
    return { ok: true, item, list, body };
  }

  function setRawOutput(data) {
    state.lastRawText = typeof data === "string" ? data : JSON.stringify(data, null, 2);
    const out = document.getElementById("projOutput");
    if (out) out.textContent = state.lastRawText;
  }

  function copyToClipboard(text, btn) {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      const origHtml = btn.innerHTML;
      const origTitle = btn.getAttribute("title");
      btn.classList.add("copied");
      btn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      btn.setAttribute("title", "Copied!");
      setTimeout(() => {
        btn.innerHTML = origHtml;
        btn.classList.remove("copied");
        if (origTitle) btn.setAttribute("title", origTitle);
        else btn.removeAttribute("title");
      }, 1200);
    });
  }

  // History & Nav Buttons
  function updateNavButtons() {
    const backBtn = document.getElementById("projHistoryBackBtn");
    const fwdBtn = document.getElementById("projHistoryForwardBtn");
    if (backBtn) backBtn.disabled = historyStack.length === 0;
    if (fwdBtn) fwdBtn.disabled = forwardStack.length === 0;
  }

  function pushState(newState) {
    if (currentState) {
      historyStack.push(currentState);
      forwardStack.length = 0;
    }
    currentState = newState;
    applyState(currentState);
    // Hide the MD preview button for non-code views (tree, git, search...).
    if (newState.viewType !== "code") {
      syncMdToggleButton("");
      state.isEditing = false;
      state.editDirty = false;
      state.editSaving = false;
      state.editError = null;
    }
    // Leaving an image view (or switching to any non-image view) drops the
    // cached base64 so a later render never paints a stale picture.
    if (newState.viewType !== "image") {
      state.viewerImage = null;
    }
    syncEditButtons();
  }

  // Push an error state so the correct sub-tab is activated and the viewer
  // shows the error consistently (used when an RPC fails before we have any
  // structured result). Keeps the panel active instead of leaving the UI on a
  // stale view.
  function pushErrorState(panel, title, message) {
    pushState({
      panel,
      navLabel: title,
      title: `<strong>${escapeHtml(title)}</strong>`,
      viewType: "error",
      render: () => showError(message),
      copiedText: String(message || ""),
    });
  }

  // History navigation now REFETCHES the underlying data instead of only
  // replaying a frozen snapshot. This fixes the "Back returns stale data" bug:
  // users expect the view to be current after every navigation, exactly like
  // the Refresh button does.
  //
  // Design: applyState(s) is kept purely presentational (paints the cached
  // snapshot immediately for zero perceived latency), then refreshFromHistory(s)
  // kicks off an in-place refetch. Loaders accept { fromHistory: true } so they
  // update the existing currentState in place (and re-render) WITHOUT pushing a
  // new history entry — otherwise Back/Forward would pollute the stack.
  function goBack() {
    if (historyStack.length === 0) return;
    if (!confirmLeaveEdit()) return;
    forwardStack.push(currentState);
    currentState = historyStack.pop();
    applyState(currentState);
    refreshFromHistory(currentState);
  }

  function goForward() {
    if (forwardStack.length === 0) return;
    if (!confirmLeaveEdit()) return;
    historyStack.push(currentState);
    currentState = forwardStack.pop();
    applyState(currentState);
    refreshFromHistory(currentState);
  }

  // Replace the current state's render closure with fresh data pulled from the
  // backend, then repaint in place. Keeps the history stack untouched.
  // `patch` supplies the new render/rawText/copiedText payload.
  function patchCurrentState(patch) {
    if (!currentState) return;
    Object.assign(currentState, patch);
    if (typeof patch.render === "function") patch.render();
    if (patch.rawText !== undefined) setRawOutput(patch.rawText);
    if (patch.copiedText !== undefined) state.lastCopiedText = patch.copiedText;
    syncEditButtons();
  }

  // Dispatch a refetch based on the view type of the state we just navigated to.
  // Best-effort and silent: on RPC failure we keep the snapshot we already
  // painted (applyState) so the user never loses context because of a flaky
  // backend. `git-commit` / `git-stash-show` / `error` / `search`-prompt have
  // no stable refetch source and are left untouched.
  async function refreshFromHistory(s) {
    if (!s) return;
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const vt = s.viewType;
    // Staleness guard: if the user navigated again while an RPC was in flight,
    // `currentState` no longer points at `s` — do not patch the newer view.
    const stillCurrent = () => currentState === s;
    try {
      if (vt === "git-status") {
        const res = await Rpc.gitStatus();
        if (!stillCurrent()) return;
        const u = unwrapRpc(res);
        if (!u.ok) return;
        const parsed = parseGitStatus(u.item?.output || "");
        cache.gitStatus = parsed;
        // Mirror the fresh-path invalidation so expanded inline diff rows do
        // not render from stale cache (or get stuck on "Loading diff…").
        state.statusDiffCache.clear();
        state.statusDiffOpen.clear();
        patchCurrentState({
          render: () => renderGitStatus(parsed),
          rawText: JSON.stringify(res, null, 2),
          copiedText: u.item?.output || "",
        });
      } else if (vt === "git-diff") {
        // Replay THIS view's own mode (stored on the state), not the global
        // `state.gitDiffMode` which tracks the most recent diff the user opened.
        const m = s.diffMode || state.gitDiffMode;
        if (!m) return;
        const opts = m.all && !m.path ? { head: true } : { staged: !!m.staged };
        const res = await Rpc.gitDiff(m.path || "", opts);
        if (!stillCurrent()) return;
        const u = unwrapRpc(res);
        if (!u.ok) return;
        const diffText = u.item?.output || "";
        patchCurrentState({
          render: () => renderDiffViewer(diffText, m.path || ""),
          rawText: JSON.stringify(res, null, 2),
          copiedText: diffText,
        });
      } else if (vt === "git-log") {
        const res = await Rpc.gitLog(25);
        if (!stillCurrent()) return;
        const u = unwrapRpc(res);
        if (!u.ok) return;
        const output = u.item?.output || "";
        cache.gitLog = output;
        patchCurrentState({
          render: () => renderGitLog(output),
          rawText: JSON.stringify(res, null, 2),
          copiedText: output,
        });
      } else if (vt === "git-branch") {
        await loadGitBranch({ fromHistory: true });
      } else if (vt === "git-stash") {
        await loadGitStash(true, { fromHistory: true });
      } else if (vt === "tree") {
        // Restore the exact root this snapshot showed (the input may have been
        // edited since), then refetch that root in place.
        const root = s.treeRoot || state.activeTreePath || ".";
        const pathInput = document.getElementById("projPathInput");
        if (pathInput) pathInput.value = root;
        state.activeTreePath = root;
        await loadFileTree(true, { fromHistory: true });
      } else if (vt === "image" && s.filePath) {
        const imgRes = await Rpc.readImage(s.filePath);
        if (!stillCurrent()) return;
        const iu = unwrapRpc(imgRes);
        if (!iu.ok) {
          // Keep whatever snapshot was painted, but never leave a stale
          // image from a different file on screen.
          state.viewerImage = null;
          return;
        }
        const item = iu.item || {};
        const mime =
          item.mime ||
          IMAGE_EXT_MIME[s.filePath.split(".").pop().toLowerCase()] ||
          "application/octet-stream";
        state.viewerImage = { mime, base64: item.content || "", size: item.size };
        state.viewerFilePath = s.filePath;
        state.viewerContent = "";
        patchCurrentState({
          render: () => renderCodeViewer(s.filePath, "", null),
          rawText: JSON.stringify(imgRes, null, 2),
          copiedText: s.filePath,
        });
      } else if (vt === "code" && s.filePath) {
        const res = await Rpc.readFile(s.filePath);
        if (!stillCurrent()) return;
        // Edit race: the user may have clicked Edit on the painted snapshot
        // before this readFile landed. Do not overwrite their buffer (or a
        // dirty edit) with the server copy — the snapshot stays as-is.
        if (state.isEditing || state.editDirty) return;
        const u = unwrapRpc(res);
        if (!u.ok) return;
        const content = u.item?.content || "";
        const hq = s.highlightQuery || null;
        state.viewerFilePath = s.filePath;
        state.viewerContent = content;
        state.viewerHighlightQuery = hq;
        patchCurrentState({
          render: () => renderCodeViewer(s.filePath, content, hq),
          rawText: JSON.stringify(res, null, 2),
          copiedText: content,
        });
      } else if (vt === "search") {
        // Replay THIS view's own query. A prompt state has no searchQuery and
        // must NOT fall back to the global cache — doing so would refetch the
        // last query and patch its results over the prompt view (input empty
        // but results shown). Only refetch real result views.
        const q = s.searchQuery;
        if (!q) return;
        const res = await Rpc.search(q, { path: ".", mode: "content" });
        if (!stillCurrent()) return;
        const u = unwrapRpc(res);
        if (!u.ok) return;
        const data = u.item || {};
        cache.searchResult = { query: q, data, title: s.title };
        patchCurrentState({
          render: () => renderSearchResults(q, data),
          rawText: JSON.stringify(res, null, 2),
          copiedText: (data.matches || []).join("\n"),
        });
      }
      // else: error / search-prompt / git-commit / git-stash-show — no refetch.
    } catch {
      // Silent: keep the snapshot already painted by applyState.
    }
  }

  // Restore the control-panel inputs that belong to a given view. Called from
  // applyState so Back/Forward keep the inputs in sync with the rendered view.
  // Add a case here whenever a view has its own input whose value must match
  // the view (e.g. the search box). Tree's path/depth inputs are synced by the
  // tree render closure itself.
  function syncPanelInputsForState(s) {
    if (!s) return;
    if (s.panel === "search") {
      const el = document.getElementById("projSearchInput");
      if (el) el.value = s.searchQuery || "";
    }
  }

  function applyState(s) {
    if (!s) return;
    // Any navigation (sub-tab switch, Back/Forward, refresh) invalidates the
    // transient in-viewer find bar, since the underlying content may change.
    if (state.findOpen) {
      closeFindBar({ keepValue: true, silent: true });
    }
    const prevPanel = state.activePanel;
    state.activePanel = s.panel;
    switchPanel(s.panel, false, prevPanel);
    setViewerTitle(s.title || "");

    if (s.rawText) setRawOutput(s.rawText);
    state.lastCopiedText = s.copiedText || "";

    setGitActiveBtn(s.gitAction || null);

    if (s.viewType === "code" && s.filePath) {
      state.activeFilePath = s.filePath;
    }

    if (typeof s.render === "function") {
      s.render();
    }

    // Sync control-panel inputs with the restored view so Back/Forward do not
    // leave the search box (or any other input) showing a different view's
    // value than what is actually rendered.
    syncPanelInputsForState(s);

    // Keep the MD preview button visibility/active state aligned with the
    // view being restored (Back/Forward navigation).
    if (s.viewType === "code") {
      syncMdToggleButton(s.filePath || state.activeFilePath);
    } else {
      syncMdToggleButton("");
    }
    syncEditButtons();

    updateNavButtons();
  }

  // Panel Navigation UI
  // 'viewer' is not a real panel — content displays in the shared viewer card.
  // When showing viewer content, keep the current subtab + control panel visible.
  function switchPanel(panelName, _clearForward = true, prevPanel = null) {
    const displayPanel = panelName === "viewer" ? prevPanel || "git" : panelName;
    state.activePanel = displayPanel;

    document.querySelectorAll(".proj-subtab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-panel") === displayPanel);
    });

    document.querySelectorAll(".proj-panel").forEach((p) => {
      p.classList.remove("active");
    });
    const activeP = document.getElementById(
      `projPanel${displayPanel.charAt(0).toUpperCase() + displayPanel.slice(1)}`
    );
    if (activeP) activeP.classList.add("active");
  }

  // ------------------------------------------------------------
  // 1. GIT VISUAL RENDERERS
  // ------------------------------------------------------------

  function parseGitStatus(output) {
    const lines = (output || "").split("\n");
    let branch = "detached";
    let aheadBehind = "";
    const staged = [];
    const unstaged = [];
    const untracked = [];

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (!line) continue;
      if (line.startsWith("## ")) {
        const rest = line.replace("## ", "").trim();
        // e.g. "main...origin/main [ahead 1, behind 2]"
        const m = rest.match(/^(.*?)(?:\s+\[(.*)\])?$/);
        branch = (m && m[1]) || rest;
        aheadBehind = (m && m[2]) || "";
        continue;
      }

      const code = line.substring(0, 2);
      const file = line.substring(3).trim();

      if (code === "??") {
        untracked.push({ code: "?", file, group: "untracked" });
        continue;
      }

      const x = code[0];
      const y = code[1];
      // X = staged (index vs HEAD), Y = unstaged (worktree vs index)
      if (x && x !== " " && x !== "?") {
        staged.push({ code: x, file, group: "staged", xy: code });
      }
      if (y && y !== " " && y !== "?") {
        unstaged.push({ code: y, file, group: "unstaged", xy: code });
      }
      // Renamed in index (R) may show as "R  old -> new" — keep new path only.
    }

    return { branch, aheadBehind, staged, unstaged, untracked, raw: output };
  }

  function badgeClassFor(code) {
    if (code === "A") return "badge-a";
    if (code === "D") return "badge-d";
    if (code === "?") return "badge-q";
    if (code === "R") return "badge-r";
    return "badge-m";
  }

  function renderGitStatus(statusObj) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    const totalChanges =
      statusObj.staged.length + statusObj.unstaged.length + statusObj.untracked.length;

    let html = `
      <div class="proj-git-status-wrap">
        <div class="proj-row proj-status-toolbar">
          <div class="proj-branch-badge">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"></line><circle cx="18" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M18 9a9 9 0 0 1-9 9"></path></svg>
            ${escapeHtml(statusObj.branch)}
          </div>
          ${statusObj.aheadBehind ? `<span class="proj-ahead-behind">${escapeHtml(statusObj.aheadBehind)}</span>` : ""}
          <div class="proj-status-toolbar-actions">
            ${
              statusObj.unstaged.length + statusObj.untracked.length > 0
                ? `<button class="proj-row-action-btn" data-status-cmd="stage-all" title="Stage all changes">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>`
                : ""
            }
            ${
              statusObj.staged.length > 0
                ? `<button class="proj-row-action-btn" data-status-cmd="unstage-all" title="Unstage all">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>`
                : ""
            }
            ${
              totalChanges > 0
                ? `<button class="proj-row-action-btn danger" data-status-cmd="discard-all" title="Discard all changes">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
            </button>`
                : ""
            }
            <button class="proj-row-action-btn" data-status-action="toggle-groups" title="Expand all">
              <svg class="proj-ico-expand-all" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
              <svg class="proj-ico-collapse-all" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
            </button>
          </div>
        </div>
    `;

    if (totalChanges === 0) {
      vis.innerHTML = `
        <div class="proj-state-empty">
          <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.7 2.7L16.5 9"></path></svg></span>
          <span>Working tree clean — no uncommitted changes.</span>
        </div>
      `;
      return;
    }

    function renderFileRow(f) {
      const badgeClass = badgeClassFor(f.code);
      const isCurrent = state.activeFilePath === f.file;
      const rowKey = `${f.group}:${f.file}`;

      // Tick semantics:
      // - staged group: checked by default (already staged) -> untick = unstage
      // - unstaged/untracked: unchecked by default -> tick = stage
      const checkDefault = f.group === "staged";
      const checked = state.statusSelected.has(rowKey)
        ? state.statusSelected.get(rowKey)
        : checkDefault;

      const isOpen = state.statusDiffOpen.has(rowKey);
      const cached = state.statusDiffCache.get(rowKey);

      let diffBody = "";
      if (isOpen) {
        if (cached === undefined) {
          diffBody = `<div class="proj-row-diff-loading">Loading diff…</div>`;
        } else if (cached && typeof cached === "object" && cached.__image) {
          diffBody = renderInlineImage(cached);
        } else if (!cached || !cached.trim()) {
          diffBody = `<div class="proj-row-diff-empty">No diff.</div>`;
        } else {
          const parsed = parseUnifiedDiff(cached);
          const bodyLines = parsed.length ? parsed[0].body : cached.split("\n");
          const r = renderDiffRows(bodyLines, 1);
          diffBody = `<div class="proj-code-viewer"><div class="proj-code-lines">${r.html}</div></div>`;
        }
      }

      return `
        <div class="proj-file-row ${isCurrent ? "active-file-row" : ""} ${isOpen ? "is-diff-open" : ""}"
             data-file="${escapeHtml(f.file)}" data-group="${f.group}">
          <div class="proj-file-row-head">
            <button class="proj-tree-toggle proj-row-caret ${isOpen ? "is-expanded" : "is-collapsed"}" data-action="toggle-diff" title="Show/hide diff">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
            <label class="proj-file-check" title="${f.group === "staged" ? "Uncheck to unstage" : "Check to stage"}">
              <input type="checkbox" data-action="toggle-stage" ${checked ? "checked" : ""} />
            </label>
            <div class="proj-file-left" data-action="view">
              <span class="proj-file-badge ${badgeClass}">${escapeHtml(f.code)}</span>
              <span class="proj-file-path" title="${escapeHtml(f.file)}">${escapeHtml(f.file)}</span>
            </div>
            <div class="proj-file-actions">
              <button class="proj-row-action-btn danger" data-action="discard" title="Discard changes">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
              </button>
            </div>
          </div>
          ${isOpen ? `<div class="proj-file-row-diff">${diffBody}</div>` : ""}
        </div>
      `;
    }

    function renderGroup(groupKey, title, files) {
      if (!files.length) return "";
      const collapsed = state.statusCollapsed.has(groupKey);
      let groupHtml = `
        <div class="proj-git-group ${collapsed ? "is-collapsed" : ""}" data-group="${groupKey}">
          <div class="proj-git-group-title" data-action="toggle-group">
            <span class="proj-tree-toggle ${collapsed ? "is-collapsed" : "is-expanded"}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </span>
            <span>${title}</span>
            <span class="proj-count-pill">${files.length}</span>
          </div>
          <div class="proj-git-group-body">
      `;
      for (const f of files) groupHtml += renderFileRow(f);
      groupHtml += `</div></div>`;
      return groupHtml;
    }

    html += renderGroup("staged", "Staged Changes", statusObj.staged);
    html += renderGroup("unstaged", "Changes", statusObj.unstaged);
    html += renderGroup("untracked", "Untracked Files", statusObj.untracked);
    html += `</div>`;

    vis.innerHTML = html;

    // Collapse/expand group headers
    vis.querySelectorAll("[data-action='toggle-group']").forEach((el) => {
      el.addEventListener("click", () => {
        const groupEl = el.closest(".proj-git-group");
        const key = groupEl.getAttribute("data-group");
        if (state.statusCollapsed.has(key)) state.statusCollapsed.delete(key);
        else state.statusCollapsed.add(key);
        const isCollapsed = state.statusCollapsed.has(key);
        groupEl.classList.toggle("is-collapsed", isCollapsed);
        const t = el.querySelector(".proj-tree-toggle");
        if (t) {
          t.classList.toggle("is-collapsed", isCollapsed);
          t.classList.toggle("is-expanded", !isCollapsed);
        }
        syncStatusToggleAll();
      });
    });

    // Expand/collapse all: single toggle button covers both group headers and
    // each file's inline diff.
    syncStatusToggleAll();
    vis.querySelectorAll("[data-status-action='toggle-groups']").forEach((btn) => {
      btn.addEventListener("click", () => {
        // Only collapse when every group is open AND every inline diff is open;
        // otherwise expand all groups and open all inline diffs.
        const collapseAll = isStatusAllExpanded();

        // Step 1: Expand/collapse all groups first
        vis.querySelectorAll(".proj-git-group").forEach((groupEl) => {
          const key = groupEl.getAttribute("data-group");
          if (collapseAll) state.statusCollapsed.add(key);
          else state.statusCollapsed.delete(key);
          groupEl.classList.toggle("is-collapsed", collapseAll);
          const t = groupEl.querySelector(".proj-git-group-title .proj-tree-toggle");
          if (t) {
            t.classList.toggle("is-expanded", !collapseAll);
            t.classList.toggle("is-collapsed", collapseAll);
          }
        });

        syncStatusToggleAll();

        // Step 2: Then handle inline diffs for all files
        if (collapseAll) {
          // Collapse all: close all inline diffs
          state.statusDiffOpen.clear();
          vis.querySelectorAll(".proj-file-row").forEach((row) => {
            const key = `${row.getAttribute("data-group")}:${row.getAttribute("data-file")}`;
            updateRowDiffDom(key);
          });
        } else {
          // Expand all: first ensure all groups are expanded (already done above)
          // Then open all inline diffs
          vis.querySelectorAll(".proj-file-row").forEach((row) => {
            const filePath = row.getAttribute("data-file");
            const group = row.getAttribute("data-group");
            const key = `${group}:${filePath}`;
            state.statusDiffOpen.add(key);
          });
          // Update DOM to show loading/diff for all rows
          vis.querySelectorAll(".proj-file-row").forEach((row) => {
            const filePath = row.getAttribute("data-file");
            const group = row.getAttribute("data-group");
            const key = `${group}:${filePath}`;
            updateRowDiffDom(key);
          });
          // Trigger async load for uncached diffs (directly fetch, don't use toggleRowDiff)
          vis.querySelectorAll(".proj-file-row").forEach(async (row) => {
            const filePath = row.getAttribute("data-file");
            const group = row.getAttribute("data-group");
            const key = `${group}:${filePath}`;
            if (!state.statusDiffCache.has(key)) {
              try {
                const diff = await fetchRowDiff(filePath, group);
                state.statusDiffCache.set(key, diff);
                updateRowDiffDom(key);
              } catch (e) {
                state.statusDiffCache.set(key, `error: ${e.message}`);
                updateRowDiffDom(key);
              }
            }
          });
        }
      });
    });

    // Bulk git actions: stage-all / unstage-all / discard-all
    vis.querySelectorAll("[data-status-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmd = btn.getAttribute("data-status-cmd");
        runStatusBulk(cmd);
      });
    });

    vis.querySelectorAll(".proj-file-row").forEach((row) => {
      const filePath = row.getAttribute("data-file");
      const group = row.getAttribute("data-group");
      const stagedGroup = group === "staged";
      const rowKey = `${group}:${filePath}`;

      // Caret → expand/collapse inline diff
      row.querySelectorAll("[data-action='toggle-diff']").forEach((el) => {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          toggleRowDiff(rowKey, filePath, group);
        });
      });

      // Click file (badge/path) → open full file content
      row.querySelectorAll("[data-action='view']").forEach((el) => {
        el.addEventListener("click", () => loadFileContent(filePath));
      });

      row.querySelectorAll("[data-action='discard']").forEach((el) => {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          discardFile(filePath, group);
        });
      });

      row.querySelectorAll("[data-action='toggle-stage']").forEach((box) => {
        box.addEventListener("click", (ev) => ev.stopPropagation());
        box.addEventListener("change", () => {
          state.statusSelected.set(rowKey, box.checked);
          if (stagedGroup) {
            if (!box.checked) {
              unstageFile(filePath);
            } else {
              // staged + checked = no-op (already staged)
              state.statusSelected.delete(rowKey);
            }
          } else {
            if (box.checked) {
              stageFile(filePath);
            } else {
              state.statusSelected.delete(rowKey);
            }
          }
        });
      });
    });
  }

  // Build a synthetic unified diff for an UNTRACKED file.
  // git diff does not see untracked files (not in the index) so it returns
  // empty. Like VSCode/Zed: show the whole file as an all-add diff.
  async function buildUntrackedDiff(filePath) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc || typeof Rpc.readFile !== "function") return "";
    const res = await Rpc.readFile(filePath);
    const u = unwrapRpc(res);
    if (!u.ok) return `error: ${u.error || "failed to read file"}`;
    const item = Array.isArray(u.item) ? u.item[0] : u.item;
    if (!item || item.success === false) {
      return `error: ${item?.error || "failed to read file"}`;
    }
    const content = item.content ?? "";
    const rawLines = content.length ? content.replace(/\n$/, "").split("\n") : [];
    const header = [
      `diff --git a/${filePath} b/${filePath}`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${filePath}`,
      `@@ -0,0 +1,${rawLines.length} @@`,
    ];
    const body = rawLines.map((l) => `+${l}`);
    return header.concat(body).join("\n");
  }

  // Fetch diff text for a status row.
  // - image files: read the working-tree copy as base64 and return a special
  //   {__image:true, mime, base64, size} object so the row renders an <img>
  //   preview instead of git's useless "Binary files differ" text.
  // - untracked: read the file and build a synthetic all-add diff.
  // - otherwise: call git diff (staged/unstaged).
  async function fetchRowDiff(filePath, group) {
    if (isImageFile(filePath)) {
      const Rpc = window.__RUNCTX__?.RpcClient;
      if (Rpc && typeof Rpc.readImage === "function") {
        const imgRes = await Rpc.readImage(filePath);
        const iu = unwrapRpc(imgRes);
        if (iu.ok) {
          const item = iu.item || {};
          const mime =
            item.mime ||
            IMAGE_EXT_MIME[filePath.split(".").pop().toLowerCase()] ||
            "application/octet-stream";
          return {
            __image: true,
            mime,
            base64: item.content || "",
            size: item.size,
          };
        }
        return `error: ${iu.error || "failed to read image"}`;
      }
      return "error: read_image not available";
    }
    if (group === "untracked") {
      return await buildUntrackedDiff(filePath);
    }
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return "";
    const stagedGroup = group === "staged";
    const res = await Rpc.gitDiff(filePath, { staged: stagedGroup });
    const u = unwrapRpc(res);
    return u.ok ? u.item?.output || "" : `error: ${u.error}`;
  }

  // "Fully expanded" for git status means BOTH: no group is collapsed AND
  // every file row has its inline diff open. Derive from the DOM so stale
  // keys in state.statusCollapsed can't wedge the button.
  function isStatusAllExpanded() {
    const vis = document.getElementById("projVisualView");
    if (!vis) return false;
    const groups = Array.from(vis.querySelectorAll(".proj-git-group"));
    if (groups.some((g) => g.classList.contains("is-collapsed"))) return false;
    const rows = Array.from(vis.querySelectorAll(".proj-file-row"));
    return rows.every((r) => r.classList.contains("is-diff-open"));
  }

  // Keep the git-status toggle-all button icon/tooltip in sync with what is
  // actually rendered. Fully expanded => next action is collapse (show collapse
  // icon, .is-collapsed + 'Collapse all'); otherwise => next action is expand.
  function syncStatusToggleAll() {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    const allExpanded = isStatusAllExpanded();
    vis.querySelectorAll("[data-status-action='toggle-groups']").forEach((btn) => {
      btn.classList.toggle("is-collapsed", allExpanded);
      btn.title = allExpanded ? "Collapse all" : "Expand all";
    });
  }

  // Toggle inline diff for a status row (lazy-load + cache).
  async function toggleRowDiff(rowKey, filePath, group) {
    if (state.statusDiffOpen.has(rowKey)) {
      state.statusDiffOpen.delete(rowKey);
      updateRowDiffDom(rowKey);
      return;
    }

    state.statusDiffOpen.add(rowKey);
    updateRowDiffDom(rowKey); // show "Loading…"

    if (!state.statusDiffCache.has(rowKey)) {
      try {
        // fetchRowDiff handles the image case itself (returns an {__image:true}
        // object instead of text), so both single-row toggle and expand-all
        // share the same image-aware path.
        const diff = await fetchRowDiff(filePath, group);
        state.statusDiffCache.set(rowKey, diff);
      } catch (e) {
        state.statusDiffCache.set(rowKey, `error: ${e.message}`);
      }
    }
    updateRowDiffDom(rowKey);
  }

  // Re-render only the diff body of one row (does not touch the list).
  function updateRowDiffDom(rowKey) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    // Find matching row by key
    let target = null;
    vis.querySelectorAll(".proj-file-row").forEach((r) => {
      if (`${r.getAttribute("data-group")}:${r.getAttribute("data-file")}` === rowKey) target = r;
    });
    if (!target) return;

    const isOpen = state.statusDiffOpen.has(rowKey);
    target.classList.toggle("is-diff-open", isOpen);
    const caret = target.querySelector("[data-action='toggle-diff']");
    if (caret) {
      caret.classList.toggle("is-expanded", isOpen);
      caret.classList.toggle("is-collapsed", !isOpen);
    }

    let diffEl = target.querySelector(".proj-file-row-diff");
    if (!isOpen) {
      if (diffEl) diffEl.remove();
      syncStatusToggleAll();
      return;
    }

    if (!diffEl) {
      diffEl = document.createElement("div");
      diffEl.className = "proj-file-row-diff";
      target.appendChild(diffEl);
    }

    const cached = state.statusDiffCache.get(rowKey);
    if (cached === undefined) {
      diffEl.innerHTML = `<div class="proj-row-diff-loading">Loading diff…</div>`;
    } else if (cached && typeof cached === "object" && cached.__image) {
      diffEl.innerHTML = renderInlineImage(cached);
    } else if (!cached || !cached.trim()) {
      diffEl.innerHTML = `<div class="proj-row-diff-empty">No diff.</div>`;
    } else {
      const parsed = parseUnifiedDiff(cached);
      const bodyLines = parsed.length ? parsed[0].body : cached.split("\n");
      const r = renderDiffRows(bodyLines, 1);
      diffEl.innerHTML = `<div class="proj-code-viewer"><div class="proj-code-lines">${r.html}</div></div>`;
    }
    syncStatusToggleAll();
  }

  async function loadGitStatus(forceRefresh = false) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;

    if (!forceRefresh && cache.gitStatus) {
      pushState({
        panel: "git",
        gitAction: "projGitStatusBtn",
        navLabel: "Git Status",
        title: "Git Status",
        viewType: "git-status",
        render: () => renderGitStatus(cache.gitStatus),
        rawText: cache.gitStatus.raw || "",
        copiedText: cache.gitStatus.raw || "",
      });
      return;
    }

    showLoading("Fetching git status...");
    // Race guard: if the user switched to another subtab while the RPC was in
    // flight, the stale result must not drag the user back to the git tab.
    const statusEpoch = ++state._gitStatusEpoch;
    try {
      const res = await Rpc.gitStatus();
      if (statusEpoch !== state._gitStatusEpoch) return;
      // The diff may have changed after stage/unstage/discard → invalidate the
      // inline cache and close open rows (avoid a stuck "Loading…" state).
      state.statusDiffCache.clear();
      state.statusDiffOpen.clear();
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const parsed = parseGitStatus(u.item?.output || "");
        cache.gitStatus = parsed;
        pushState({
          panel: "git",
          gitAction: "projGitStatusBtn",
          navLabel: "Git Status",
          title: "Git Status",
          viewType: "git-status",
          render: () => renderGitStatus(parsed),
          rawText: JSON.stringify(res, null, 2),
          copiedText: u.item?.output || "",
        });
      } else {
        // Git failed: prefer to detect "not a git repo" from both the error
        // and stderr (item.output) → friendly empty state, no raw ⚠️.
        // IMPORTANT: must pushState so the "git" subtab is activated and panel
        // state stays in sync; otherwise the UI gets stuck on "Git is
        // unavailable here" while the git tab has no active class (a bug when
        // watchctx runs in a parent directory without git).
        pushGitErrorState(u.error, u.item?.output);
      }
    } catch (e) {
      if (statusEpoch !== state._gitStatusEpoch) return;
      pushGitErrorState(e.message, null);
    }
  }

  // Push an error state for Git that still activates the "git" subtab and
  // renders the friendly empty-state. Without this, calling showGitError
  // directly leaves state.activePanel on the previous panel while
  // projVisualView shows git content → tab css not active.
  function pushGitErrorState(error, raw) {
    pushState({
      panel: "git",
      gitAction: "projGitStatusBtn",
      navLabel: "Git Status",
      title: "Git Status",
      viewType: "git-status",
      render: () => showGitError(error, raw),
      rawText: String(raw || error || ""),
      copiedText: String(error || ""),
    });
  }

  // Detect the "not a git repo" error. The backend may return:
  //  - error: "git command failed" (generic, from _dispatch_git)
  //  - error/output: containing "not a git repository" / "not a git repo"
  //  - or "fatal: not a git repository (or any of the parent directories)"
  // So combine both sources (error + stderr/output) for correct classification.
  function isNotARepoError(...parts) {
    const s = parts
      .filter((p) => p != null && p !== "")
      .map((p) => String(p).toLowerCase())
      .join("\n");
    if (!s) return false;
    return (
      s.includes("not a git repository") ||
      s.includes("not a git repo") ||
      s.includes("not a git work tree") ||
      s.includes("not a git worktree")
    );
  }

  // Friendly empty state when the current root is not a git repo.
  // Avoid the words "error" / "failed" to prevent an alarming feeling.
  function showNotARepoState() {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    vis.innerHTML = `
      <div class="proj-state-empty">
        <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M6 9v6"></path><path d="M18 9a9 9 0 0 1-9 9"></path><circle cx="18" cy="6" r="3"></circle></svg></span>
        <div>No Git repository here.</div>
        <div class="proj-state-hint">Pick a child repo from the Root Bar above, then refresh.</div>
      </div>
    `;
  }

  /**
   * Friendly empty state when git fails but the cause is unclear (e.g. the
   * backend returns a generic "git command failed"). Avoids showing a scary
   * "⚠️ ... failed" to the user.
   */
  function showGitUnavailableState(detail) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    const hint = detail
      ? `<div class="proj-state-hint">${escapeHtml(String(detail).split("\n")[0].slice(0, 160))}</div>`
      : `<div class="proj-state-hint">Make sure Git is installed and this folder is a repository.</div>`;
    vis.innerHTML = `
      <div class="proj-state-empty">
        <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M6 9v6"></path><path d="M18 9a9 9 0 0 1-9 9"></path><circle cx="18" cy="6" r="3"></circle></svg></span>
        <div>Git is unavailable here.</div>
        ${hint}
      </div>
    `;
  }

  /**
   * Git error helper. Prefers to detect "not a git repo" from both the
   * error message and stderr/output (the backend may return a generic
   * "git command failed" while the real stderr lives in item.output).
   *
   * Cases:
   *  1) not-a-repo (from error or stderr) → empty state "No Git repository here".
   *  2) generic "git command failed" (no specific stderr) → empty state
   *     "Git is unavailable here".
   *  3) everything else (specific message) → show the error as usual.
   *
   * @param {string} msg   error message from unwrapRpc
   * @param {string} [raw] raw output/stderr (optional)
   */
  function showGitError(msg, raw) {
    if (isNotARepoError(msg, raw)) {
      showNotARepoState();
      return;
    }
    const generic = !msg || /^git (command|write) failed$/i.test(String(msg).trim());
    if (generic) {
      showGitUnavailableState(raw);
      return;
    }
    showError(msg);
  }

  // ------------------------------------------------------------
  // 2. GIT DIFF & CODE VIEWER
  // ------------------------------------------------------------

  // ------------------------------------------------------------
  // DIFF PARSER — group by file, count adds/dels
  // ------------------------------------------------------------
  function parseUnifiedDiff(diffText) {
    const lines = (diffText || "").split("\n");
    const files = [];
    let cur = null;

    function pushCur() {
      if (cur && (cur.body.length || cur.path)) files.push(cur);
      cur = null;
    }

    for (const line of lines) {
      if (line.startsWith("diff --git ")) {
        pushCur();
        // diff --git a/foo/bar b/foo/bar
        const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
        const path = m ? m[2] : line.replace("diff --git ", "").trim();
        cur = {
          path,
          oldPath: m ? m[1] : path,
          headerLines: [line],
          body: [],
          adds: 0,
          dels: 0,
          isNew: false,
          isDel: false,
        };
        continue;
      }
      if (!cur) {
        // Diff without a diff --git header (e.g. single-file fallback).
        cur = { path: "", oldPath: "", headerLines: [], body: [], adds: 0, dels: 0 };
      }
      if (
        line.startsWith("+++ ") ||
        line.startsWith("--- ") ||
        line.startsWith("index ") ||
        line.startsWith("new file") ||
        line.startsWith("deleted file") ||
        line.startsWith("old mode") ||
        line.startsWith("new mode") ||
        line.startsWith("similarity ") ||
        line.startsWith("rename ")
      ) {
        cur.headerLines.push(line);
        if (line.startsWith("new file")) cur.isNew = true;
        if (line.startsWith("deleted file")) cur.isDel = true;
        continue;
      }
      cur.body.push(line);
      if (line.startsWith("+") && !line.startsWith("+++")) cur.adds++;
      else if (line.startsWith("-") && !line.startsWith("---")) cur.dels++;
    }
    pushCur();
    return files;
  }

  function renderDiffRows(lines, startLineNo = 1) {
    let rowsHtml = "";
    let lineNo = startLineNo;
    for (const line of lines) {
      let rowClass = "";
      if (line.startsWith("+") && !line.startsWith("+++")) {
        rowClass = "diff-add";
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        rowClass = "diff-del";
      } else if (line.startsWith("@@ ")) {
        rowClass = "diff-hunk";
      }
      rowsHtml += `
        <div class="proj-code-row ${rowClass}">
          <div class="proj-code-num">${lineNo++}</div>
          <div class="proj-code-text">${escapeHtml(line) || " "}</div>
        </div>
      `;
    }
    return { html: rowsHtml, next: lineNo };
  }

  function shortPath(p) {
    if (!p) return "(unknown)";
    const parts = p.split("/");
    if (parts.length <= 3) return p;
    return "…/" + parts.slice(-2).join("/");
  }

  function renderDiffViewer(diffText, targetPath = "") {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    if (!diffText || !diffText.trim()) {
      vis.innerHTML = `
        <div class="proj-state-empty">
          <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10"></path><path d="m14 4 3 3-3 3"></path><path d="M17 17H7"></path><path d="m10 14-3 3 3 3"></path></svg></span>
          <span>Working tree clean — no uncommitted changes.</span>
        </div>
      `;
      return;
    }

    // Single-file mode (targetPath provided): keep flat viewer for the specific file.
    if (targetPath) {
      const r = renderDiffRows(diffText.split("\n"), 1);
      vis.innerHTML = `
        <div class="proj-code-viewer">
          <div class="proj-code-lines">${r.html}</div>
        </div>
      `;
      return;
    }

    // Multi-file mode: group by file, collapsible + seen checkbox.
    const files = parseUnifiedDiff(diffText);
    if (!files.length) {
      vis.innerHTML = `
        <div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16H6z"></path><path d="M9 8h6M9 12h6M9 16h3"></path></svg></span><span>No changes.</span></div>
      `;
      return;
    }

    const totalAdd = files.reduce((s, f) => s + f.adds, 0);
    const totalDel = files.reduce((s, f) => s + f.dels, 0);

    let html = `
      <div class="proj-diff-summary">
        <span class="proj-diff-summary-count">${files.length} file${files.length > 1 ? "s" : ""}</span>
        <span class="proj-diff-stat-add">+${totalAdd}</span>
        <span class="proj-diff-stat-del">−${totalDel}</span>
        <div class="proj-diff-summary-actions">
          <button class="proj-row-action-btn is-collapsed" data-diff-action="toggle-files" title="Collapse all">
            <svg class="proj-ico-expand-all" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
            <svg class="proj-ico-collapse-all" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
          </button>
        </div>
      </div>
    `;

    let lineNo = 1;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const collapsed = state.diffCollapsed.has(f.path);
      const r = renderDiffRows(f.body, lineNo);
      lineNo = r.next;

      const fileTitle = f.path || "(unknown file)";
      const kindTag = f.isNew
        ? '<span class="proj-diff-kind new">new</span>'
        : f.isDel
          ? '<span class="proj-diff-kind del">deleted</span>'
          : "";
      // Image files have no textual body ("Binary files differ"); offer a button
      // to open the image preview in the viewer instead of an empty diff.
      const isImg = isImageFile(f.path);
      const bodyHtml = isImg
        ? `<div class="proj-row-diff-empty">Image file — <button class="proj-diff-open-image" data-diff-action="open-image" data-file="${escapeHtml(f.path)}">Show image</button></div>`
        : `<div class="proj-code-viewer"><div class="proj-code-lines">${r.html}</div></div>`;

      html += `
        <div class="proj-diff-file ${collapsed ? "is-collapsed" : ""}" data-file="${escapeHtml(f.path)}">
          <div class="proj-diff-file-header">
            <button class="proj-tree-toggle proj-diff-caret ${collapsed ? "is-collapsed" : "is-expanded"}" data-diff-action="toggle-collapse" title="Collapse/Expand">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
            <span class="proj-diff-file-path" title="${escapeHtml(fileTitle)}">${escapeHtml(shortPath(fileTitle))}</span>
            ${kindTag}
            <span class="proj-diff-stat-add">+${f.adds}</span>
            <span class="proj-diff-stat-del">−${f.dels}</span>
          </div>
          <div class="proj-diff-file-body">
            ${bodyHtml}
          </div>
        </div>
      `;
    }

    vis.innerHTML = html;

    // Keep the toggle-all button icon/tooltip in sync with what is actually rendered.
    function syncDiffToggleAll() {
      const fileEls = Array.from(vis.querySelectorAll(".proj-diff-file"));
      const anyCollapsed = fileEls.some((f) => f.classList.contains("is-collapsed"));
      vis.querySelectorAll("[data-diff-action='toggle-files']").forEach((b) => {
        b.classList.toggle("is-collapsed", !anyCollapsed);
        b.title = anyCollapsed ? "Expand all" : "Collapse all";
      });
    }

    // Wire interactions — collapse/expand only
    vis.querySelectorAll(".proj-diff-file").forEach((fileEl) => {
      const path = fileEl.getAttribute("data-file") || "";
      const collapseBtn = fileEl.querySelector("[data-diff-action='toggle-collapse']");

      collapseBtn?.addEventListener("click", () => {
        if (state.diffCollapsed.has(path)) state.diffCollapsed.delete(path);
        else state.diffCollapsed.add(path);
        fileEl.classList.toggle("is-collapsed");
        const isCollapsed = fileEl.classList.contains("is-collapsed");
        collapseBtn.classList.toggle("is-collapsed", isCollapsed);
        collapseBtn.classList.toggle("is-expanded", !isCollapsed);
        syncDiffToggleAll();
      });
    });

    // "Show image" buttons inside multi-file diffs → open the image viewer.
    vis.querySelectorAll("[data-diff-action='open-image']").forEach((btn) =>
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const fp = btn.getAttribute("data-file") || "";
        if (fp) loadFileContent(fp);
      })
    );

    syncDiffToggleAll();
    vis.querySelectorAll("[data-diff-action='toggle-files']").forEach((b) =>
      b.addEventListener("click", () => {
        // If anything is collapsed -> expand all; if everything is expanded -> collapse all.
        const anyCollapsed = Array.from(vis.querySelectorAll(".proj-diff-file")).some((f) =>
          f.classList.contains("is-collapsed")
        );
        const collapseAll = !anyCollapsed;
        files.forEach((f) => {
          if (collapseAll) state.diffCollapsed.add(f.path);
          else state.diffCollapsed.delete(f.path);
        });
        vis.querySelectorAll(".proj-diff-file").forEach((el) => {
          el.classList.toggle("is-collapsed", collapseAll);
          const c = el.querySelector("[data-diff-action='toggle-collapse']");
          if (c) {
            c.classList.toggle("is-collapsed", collapseAll);
            c.classList.toggle("is-expanded", !collapseAll);
          }
        });
        syncDiffToggleAll();
      })
    );
  }

  async function loadGitDiff(path = "", { staged = false, all = false } = {}) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    state.activeFilePath = path;

    let label;
    let diffOptions = { staged };
    if (all && !path) {
      // All changes: use HEAD to get both staged and unstaged
      label = "All Changes (HEAD)";
      diffOptions = { head: true };
    } else {
      label = path ? (staged ? `Staged: ${path}` : `Changes: ${path}`) : "Working Tree";
    }
    // Remember mode so Refresh button can replay the exact same request.
    state.gitDiffMode = { path, staged, all, label };
    // Also store it on the pushed state so Back/Forward can replay THIS diff's
    // own mode instead of the most recent one opened.
    const diffMode = { path, staged, all };

    showLoading(`Fetching diff ${label}...`);
    try {
      // Single image file: skip the text diff (git says "Binary files differ")
      // and open the image viewer with a base64 preview instead.
      if (path && isImageFile(path) && typeof Rpc.readImage === "function") {
        const imgRes = await Rpc.readImage(path);
        const iu = unwrapRpc(imgRes);
        if (iu.ok) {
          const item = iu.item || {};
          const mime =
            item.mime ||
            IMAGE_EXT_MIME[path.split(".").pop().toLowerCase()] ||
            "application/octet-stream";
          state.viewerImage = { mime, base64: item.content || "", size: item.size };
          state.viewerFilePath = path;
          state.viewerContent = "";
          pushState({
            panel: "viewer",
            gitAction: "projGitDiffBtn",
            navLabel: `Diff: ${label}`,
            title: `Diff: <strong>${escapeHtml(label)}</strong>`,
            fileLabel: `Diff: ${label}`,
            viewType: "image",
            diffMode,
            filePath: path,
            render: () => renderCodeViewer(path, "", null),
            rawText: JSON.stringify(imgRes, null, 2),
            copiedText: path,
          });
        } else {
          showGitError(iu.error, iu.item?.output);
        }
        return;
      }

      const res = await Rpc.gitDiff(path, diffOptions);
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const diffText = u.item?.output || "";
        pushState({
          panel: "viewer",
          gitAction: "projGitDiffBtn",
          navLabel: `Diff: ${label}`,
          title: `Diff: <strong>${escapeHtml(label)}</strong>`,
          fileLabel: `Diff: ${label}`,
          viewType: "git-diff",
          diffMode,
          render: () => renderDiffViewer(diffText, path),
          rawText: JSON.stringify(res, null, 2),
          copiedText: diffText,
        });
      } else {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  async function stageFile(path) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    try {
      const res = await Rpc.gitStage(path);
      const u = unwrapRpc(res);
      if (!u.ok) showError(u.error || "stage failed");
    } catch (e) {
      showError(e.message);
    }
    cache.gitStatus = null;
    state.statusSelected.delete(`unstaged:${path}`);
    state.statusSelected.delete(`untracked:${path}`);
    await loadGitStatus(true);
  }

  async function unstageFile(path) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    try {
      const res = await Rpc.gitUnstage(path);
      const u = unwrapRpc(res);
      if (!u.ok) showError(u.error || "unstage failed");
    } catch (e) {
      showError(e.message);
    }
    cache.gitStatus = null;
    state.statusSelected.delete(`staged:${path}`);
    await loadGitStatus(true);
  }

  async function runStatusBulk(cmd) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const confirmMsg = {
      "stage-all": "Stage all changes?",
      "unstage-all": "Unstage all changes?",
      "discard-all": "Discard ALL changes (tracked + delete untracked)?\nThis cannot be undone.",
    }[cmd];
    if (cmd === "discard-all" && !window.confirm(confirmMsg)) return;

    try {
      let res;
      if (cmd === "stage-all") res = await Rpc.gitStageAll();
      else if (cmd === "unstage-all") res = await Rpc.gitUnstageAll();
      else if (cmd === "discard-all") res = await Rpc.gitDiscardAll();
      if (res) {
        const u = unwrapRpc(res);
        if (!u.ok) showError(u.error || `${cmd} failed`);
      }
    } catch (e) {
      showError(e.message);
    }
    cache.gitStatus = null;
    state.statusSelected.clear();
    await loadGitStatus(true);
  }

  async function discardFile(path, group) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const msg =
      group === "untracked"
        ? `Delete untracked file?\n\n${path}`
        : `Discard changes in ${path}?\nThis cannot be undone.`;
    if (!window.confirm(msg)) return;
    try {
      const res = await Rpc.gitDiscard(path);
      const u = unwrapRpc(res);
      if (!u.ok) showError(u.error || "discard failed");
    } catch (e) {
      showError(e.message);
    }
    cache.gitStatus = null;
    state.statusSelected.delete(`staged:${path}`);
    state.statusSelected.delete(`unstaged:${path}`);
    state.statusSelected.delete(`untracked:${path}`);
    await loadGitStatus(true);
  }

  function renderGitLog(output) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    const lines = (output || "").split("\n").filter((l) => l.trim());
    if (!lines.length) {
      vis.innerHTML = `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8"></circle><path d="M12 8v4l3 2"></path></svg></span><span>No commits found.</span></div>`;
      return;
    }

    let html = `<div class="proj-log-list">`;
    for (const line of lines) {
      const parts = line.split(" ");
      const hash = parts[0];
      const msg = parts.slice(1).join(" ");
      html += `
        <div class="proj-log-item is-clickable" data-hash="${escapeHtml(hash)}" title="View commit details">
          <div class="proj-log-meta">
            <span class="proj-hash-pill" title="Commit hash">${escapeHtml(hash)}</span>
          </div>
          <div class="proj-log-msg">${escapeHtml(msg)}</div>
        </div>
      `;
    }
    html += `</div>`;
    vis.innerHTML = html;

    vis.querySelectorAll(".proj-log-item.is-clickable").forEach((el) => {
      const hash = el.getAttribute("data-hash");
      el.addEventListener("click", () => loadGitCommit(hash));
    });
  }

  // ---- Commit detail (git show) ----

  function renderGitCommit(ref, output) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    const text = output || "";
    if (!text.trim()) {
      vis.innerHTML = `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8"></circle><path d="M12 8v4M12 16h.01"></path></svg></span><span>No commit data for ${escapeHtml(ref)}.</span></div>`;
      return;
    }

    // git show --format=fuller: header lines roi den 'diff --git ...'
    const lines = text.split("\n");
    let headerEnd = lines.findIndex((l) => l.startsWith("diff --git "));
    if (headerEnd === -1) headerEnd = lines.length;
    const headerLines = lines.slice(0, headerEnd);
    const diffLines = lines.slice(headerEnd);

    const metaHtml = headerLines
      .filter((l) => l.trim())
      .map((l) => `<div class="proj-commit-meta-line">${escapeHtml(l)}</div>`)
      .join("");

    const diffHtml = diffLines.length
      ? `<div class="proj-code-viewer"><div class="proj-code-lines">${renderDiffRows(diffLines, 1).html}</div></div>`
      : `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 5h10M7 12h10M7 19h10"></path></svg></span><span>No diff (empty commit or merge).</span></div>`;

    vis.innerHTML = `
      <div class="proj-commit-view">
        <div class="proj-commit-meta">${metaHtml}</div>
        ${diffHtml}
      </div>
    `;
  }

  async function loadGitCommit(ref) {
    if (!confirmLeaveEdit()) return;
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    if (!ref) return;
    showLoading(`Fetching commit ${ref}...`);
    try {
      const res = await Rpc.gitShow(ref);
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const output = u.item?.output || "";
        pushState({
          panel: "git",
          gitAction: "projGitLogBtn",
          navLabel: `Commit: ${ref}`,
          title: `<strong>Commit</strong> <span class="proj-hash-pill">${escapeHtml(ref)}</span>`,
          viewType: "git-commit",
          render: () => renderGitCommit(ref, output),
          rawText: JSON.stringify(res, null, 2),
          copiedText: output,
          commitRef: ref,
        });
      } else {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  async function loadGitLog(forceRefresh = false) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;

    if (!forceRefresh && cache.gitLog) {
      pushState({
        panel: "git",
        gitAction: "projGitLogBtn",
        navLabel: "Git Log",
        title: "Git Log (Recent Commits)",
        viewType: "git-log",
        render: () => renderGitLog(cache.gitLog),
        copiedText: cache.gitLog,
      });
      return;
    }

    showLoading("Fetching git log...");
    try {
      const res = await Rpc.gitLog(25);
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const output = u.item?.output || "";
        cache.gitLog = output;
        pushState({
          panel: "git",
          gitAction: "projGitLogBtn",
          navLabel: "Git Log",
          title: "Git Log (Recent Commits)",
          viewType: "git-log",
          render: () => renderGitLog(output),
          rawText: JSON.stringify(res, null, 2),
          copiedText: output,
        });
      } else {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  async function loadGitBranch({ fromHistory = false } = {}) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const target = fromHistory ? currentState : null;
    if (!fromHistory) showLoading("Fetching git branches...");
    try {
      const res = await Rpc.gitBranch();
      if (fromHistory && currentState !== target) return;
      if (!fromHistory) setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const output = u.item?.output || "";
        const lines = output.split("\n").filter((l) => l.trim());
        const renderBranches = () => {
          let html = `<div class="proj-git-status-wrap"><div class="proj-git-group proj-branch-list">`;
          for (const l of lines) {
            const isCurrent = l.startsWith("*");
            const bName = l.replace("*", "").trim();
            html += `
              <div class="proj-branch-item ${isCurrent ? "is-current" : ""}">
                <div class="proj-file-left">
                  <span class="proj-branch-badge">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"></line><circle cx="18" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M18 9a9 9 0 0 1-9 9"></path></svg>
                    ${escapeHtml(bName)}
                  </span>
                  ${isCurrent ? `<span class="proj-branch-active">★ Active</span>` : ""}
                </div>
              </div>
            `;
          }
          html += `</div></div>`;
          const vis = document.getElementById("projVisualView");
          if (vis) vis.innerHTML = html;
        };
        const patch = {
          panel: "git",
          gitAction: "projGitBranchBtn",
          navLabel: "Git Branches",
          title: `Git Branches (${lines.length})`,
          viewType: "git-branch",
          render: renderBranches,
          rawText: JSON.stringify(res, null, 2),
          copiedText: output,
        };
        if (fromHistory) patchCurrentState(patch);
        else pushState(patch);
      } else if (!fromHistory) {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      if (!fromHistory) showError(e.message);
    }
  }

  // ---- Stash (list + detail) ----

  function renderGitStash(output) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    const lines = (output || "").split("\n").filter((l) => l.trim());
    if (!lines.length) {
      vis.innerHTML = `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h16"></path><path d="M6 8v11h12V8"></path><path d="M8 5h8"></path><path d="M9 12h6"></path></svg></span><span>No stashes found.</span></div>`;
      return;
    }

    let html = `<div class="proj-git-status-wrap"><div class="proj-git-group proj-stash-list">`;
    for (const line of lines) {
      // Format tu backend: <ref>|<date>|<subject>
      const parts = line.split("|");
      const ref = (parts[0] || "").trim();
      const date = (parts[1] || "").trim();
      const subject = parts.slice(2).join("|").trim();
      html += `
        <div class="proj-stash-item is-clickable" data-ref="${escapeHtml(ref)}" title="View stash details">
          <div class="proj-file-left">
            <span class="proj-branch-badge">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8v13H3V8"></path><path d="M1 3h22v5H1z"></path><path d="M10 12h4"></path></svg>
              ${escapeHtml(ref)}
            </span>
            <span class="proj-stash-subject" title="${escapeHtml(subject)}">${escapeHtml(subject) || "(no message)"}</span>
          </div>
          <span class="proj-stash-date">${escapeHtml(date)}</span>
        </div>
      `;
    }
    html += `</div></div>`;
    vis.innerHTML = html;

    vis.querySelectorAll(".proj-stash-item.is-clickable").forEach((el) => {
      const ref = el.getAttribute("data-ref");
      el.addEventListener("click", () => loadGitStashDetail(ref));
    });
  }

  async function loadGitStash(forceRefresh = false, { fromHistory = false } = {}) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const target = fromHistory ? currentState : null;

    if (!forceRefresh && cache.gitStash) {
      const patch = {
        panel: "git",
        gitAction: "projGitStashBtn",
        navLabel: "Git Stash",
        title: "Git Stash",
        viewType: "git-stash",
        render: () => renderGitStash(cache.gitStash),
        copiedText: cache.gitStash,
      };
      if (fromHistory) patchCurrentState(patch);
      else pushState(patch);
      return;
    }

    if (!fromHistory) showLoading("Fetching git stash...");
    try {
      const res = await Rpc.gitStashList();
      if (fromHistory && currentState !== target) return;
      if (!fromHistory) setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const output = u.item?.output || "";
        cache.gitStash = output;
        const patch = {
          panel: "git",
          gitAction: "projGitStashBtn",
          navLabel: "Git Stash",
          title: "Git Stash",
          viewType: "git-stash",
          render: () => renderGitStash(output),
          rawText: JSON.stringify(res, null, 2),
          copiedText: output,
        };
        if (fromHistory) patchCurrentState(patch);
        else pushState(patch);
      } else if (!fromHistory) {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      if (!fromHistory) showError(e.message);
    }
  }

  async function loadGitStashDetail(ref) {
    if (!confirmLeaveEdit()) return;
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    if (!ref) return;
    showLoading(`Fetching stash ${ref}...`);
    try {
      const res = await Rpc.gitStashShow(ref);
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const diffText = u.item?.output || "";
        pushState({
          panel: "git",
          gitAction: "projGitStashBtn",
          navLabel: `Stash: ${ref}`,
          title: `<strong>Stash</strong> <span class="proj-hash-pill">${escapeHtml(ref)}</span>`,
          viewType: "git-stash-show",
          render: () => renderDiffViewer(diffText, ""),
          rawText: JSON.stringify(res, null, 2),
          copiedText: diffText,
          stashRef: ref,
        });
      } else {
        showGitError(u.error, u.item?.output);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  // ------------------------------------------------------------
  // 3. FILE TREE VIEWER
  // ------------------------------------------------------------

  function getPathDepth(p) {
    const clean = p.replace(/\/$/, "");
    if (!clean || clean === ".") return 0;
    return clean.split("/").length;
  }

  function getParentPath(p) {
    if (!p) return ".";
    const clean = p.replace(/\/$/, "");
    if (!clean || clean === ".") return null;
    const idx = clean.lastIndexOf("/");
    if (idx <= 0) return ".";
    return clean.slice(0, idx);
  }

  // Navigate into a directory: set the current root path and load that tree.
  async function navigateIntoDir(dirPath) {
    if (!confirmLeaveEdit()) return;
    const clean = dirPath.replace(/\/$/, "");
    if (!clean) return;
    const pathInput = document.getElementById("projPathInput");
    if (pathInput) pathInput.value = clean;
    cache.tree = null;
    state.treeCollapsedDirs.clear();
    await loadFileTree(true);
  }

  function renderFileTree(snapshotEntries, snapshotRoot) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    // Allow rendering a historical snapshot (used by Back/Forward navigation).
    // Falls back to live state when called without arguments.
    const treeEntries = snapshotEntries || state.treeEntries;
    const rootPath = snapshotRoot !== undefined ? snapshotRoot : state.activeTreePath;
    const collapsedDirs = state.treeCollapsedDirs;

    if (!treeEntries || !treeEntries.length) {
      vis.innerHTML = `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h7l2 2h9v11H3z"></path></svg></span><span>No directory entries found.</span></div>`;
      return;
    }

    // Normalise: ensure dirs have trailing slash, then sort DFS-style so
    // that every parent appears immediately before its children.
    const entries = treeEntries
      .map((e) => e)
      .slice()
      .sort((a, b) => {
        const pa = a.replace(/\/$/, "").split("/");
        const pb = b.replace(/\/$/, "").split("/");
        const n = Math.min(pa.length, pb.length);
        for (let i = 0; i < n; i++) {
          if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
        }
        return pa.length - pb.length;
      });

    // Build set of known dirs from entries that end with '/'
    // Also detect implicit dirs: any prefix segment of a file path is a dir
    const knownDirs = new Set();
    for (const e of entries) {
      if (e.endsWith("/")) {
        knownDirs.add(e);
      } else {
        // add all ancestor dir paths
        const parts = e.split("/");
        for (let i = 1; i < parts.length; i++) {
          knownDirs.add(parts.slice(0, i).join("/") + "/");
        }
      }
    }

    const maxDepth = state.activeDepth; // 0 = all
    let html = `<div class="proj-tree-list">`;

    // Up-one-level row (like a file explorer "..")
    const parentPath = getParentPath(rootPath);
    if (parentPath !== null) {
      html += `
        <div class="proj-tree-row is-dir proj-tree-up"
             data-action="up"
             data-path="${escapeHtml(parentPath)}"
             style="padding-left: 4px">
          <span class="proj-tree-toggle"></span>
          <span class="proj-tree-icon">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>
          </span>
          <span class="proj-file-path" title="Go to parent: ${escapeHtml(parentPath)}">..</span>
        </div>
      `;
    }

    for (const entry of entries) {
      const isDir = entry.endsWith("/") || knownDirs.has(entry + "/");
      const normalEntry = isDir && !entry.endsWith("/") ? entry + "/" : entry;
      const depth = getPathDepth(normalEntry);

      if (maxDepth > 0 && depth > maxDepth) continue;

      // Hide if inside a collapsed dir
      let isHidden = false;
      for (const collapsed of collapsedDirs) {
        if (normalEntry.startsWith(collapsed) && normalEntry !== collapsed) {
          isHidden = true;
          break;
        }
      }
      if (isHidden) continue;

      const name = normalEntry.replace(/\/$/, "").split("/").pop();
      const indent = Math.max(4, (depth - 1) * 18);
      const icon = getFileIcon(entry);
      const isCollapsed = collapsedDirs.has(normalEntry);
      // Only show a toggle if this dir actually has children that would be
      // visible under the current depth filter. Otherwise showing "▶" is
      // misleading (clicking would expand nothing).
      let hasVisibleChild = false;
      if (isDir) {
        if (maxDepth === 0 || depth < maxDepth) {
          for (const other of entries) {
            if (other !== entry && other.startsWith(normalEntry)) {
              hasVisibleChild = true;
              break;
            }
          }
        }
      }
      const chevronSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`;
      const toggleChar = isDir && hasVisibleChild ? chevronSvg : "";
      const toggleClass =
        isDir && hasVisibleChild ? (isCollapsed ? "is-collapsed" : "is-expanded") : "";
      const isCurrent = state.activeFilePath === entry.replace(/\/$/, "");

      html += `
        <div class="proj-tree-row ${isDir ? "is-dir" : "is-file"} ${isCurrent ? "active-file-row" : ""}"
             data-path="${escapeHtml(normalEntry)}"
             data-isdir="${isDir}"
             style="padding-left: ${indent}px">
          <span class="proj-tree-toggle ${toggleClass}">${toggleChar}</span>
          <span class="proj-tree-icon">${icon}</span>
          <span class="proj-file-path" title="${escapeHtml(entry)}">${escapeHtml(name)}</span>
        </div>
      `;
    }
    html += `</div>`;
    vis.innerHTML = html;

    // Sync toggle-all button icon + tooltip with current collapse state.
    // all expanded => next action is collapse => show collapse icon (.is-collapsed).
    const toggleAllBtn = document.getElementById("projTreeToggleAllBtn");
    if (toggleAllBtn) {
      const anyCollapsed = collapsedDirs.size > 0;
      toggleAllBtn.classList.toggle("is-collapsed", !anyCollapsed);
      toggleAllBtn.title = anyCollapsed ? "Expand all" : "Collapse all";
    }

    vis.querySelectorAll(".proj-tree-row").forEach((row) => {
      const path = row.getAttribute("data-path");
      const isDir = row.getAttribute("data-isdir") === "true";
      const isUp = row.getAttribute("data-action") === "up";

      // ".." row: navigate to parent directory
      if (isUp) {
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          navigateIntoDir(path);
        });
        return;
      }

      const toggleEl = row.querySelector(".proj-tree-toggle");

      if (isDir) {
        // Click toggle icon: collapse/expand in place (no navigation).
        // stopPropagation prevents the row's navigate handler from firing.
        if (toggleEl && toggleEl.querySelector("svg")) {
          toggleEl.addEventListener("click", (e) => {
            e.stopPropagation();
            if (state.treeCollapsedDirs.has(path)) {
              state.treeCollapsedDirs.delete(path);
            } else {
              state.treeCollapsedDirs.add(path);
            }
            renderFileTree();
            syncCurrentTreeSnapshot();
          });
        }

        // Single handler on the row: any click that isn't on the toggle
        // icon (which stops propagation) navigates into the folder.
        // Entries are relative to the current root, so join with activeTreePath.
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          const root = state.activeTreePath || ".";
          const rel = path.replace(/\/$/, "");
          const fullPath = root === "." || root === "" ? rel : `${root}/${rel}`;
          navigateIntoDir(fullPath);
        });
      } else {
        // File: open its content (entries are relative to current root)
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          const root = state.activeTreePath || ".";
          const rel = path.replace(/\/$/, "");
          const fullPath = root === "." || root === "" ? rel : `${root}/${rel}`;
          loadFileContent(fullPath);
        });
      }
    });
  }

  // Re-freeze the current history entry's snapshot to match live state.
  // Called after in-place mutations (toggle collapse, depth change) that
  // don't push a new history entry but should still be reflected on
  // Back/Forward.
  function syncCurrentTreeSnapshot() {
    if (!currentState || currentState.viewType !== "tree") return;
    const snapEntries = state.treeEntries ? state.treeEntries.slice() : [];
    const snapRoot = state.activeTreePath || ".";
    const snapCollapsed = new Set(state.treeCollapsedDirs);
    const snapDepth = state.activeDepth;
    const dLabel = snapDepth === 0 ? "All" : `Level ${snapDepth}`;
    currentState.title = `<strong>${escapeHtml(snapRoot)}</strong> (${dLabel})`;
    currentState.render = () => {
      state.activeTreePath = snapRoot;
      state.treeEntries = snapEntries;
      state.treeCollapsedDirs = new Set(snapCollapsed);
      state.activeDepth = snapDepth;
      const pathInput = document.getElementById("projPathInput");
      if (pathInput) pathInput.value = snapRoot;
      renderFileTree(snapEntries, snapRoot);
    };
    currentState.copiedText = snapEntries.join("\n");
  }

  async function loadFileTree(forceRefresh = false, { fromHistory = false } = {}) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const target = fromHistory ? currentState : null;
    const pathInput = document.getElementById("projPathInput");
    const rootPath = (pathInput?.value || "").trim() || ".";

    // Helper: push a tree view state with full snapshot (entries + root + collapsed dirs)
    // so Back/Forward restores the EXACT view the user saw.
    const pushTreeState = (snapEntries, snapRoot, rawText) => {
      const snapCollapsed = new Set(state.treeCollapsedDirs);
      const snapDepth = state.activeDepth;
      const depthLabel = snapDepth === 0 ? "All" : `Level ${snapDepth}`;
      const patch = {
        panel: "files",
        navLabel: "File Tree",
        title: `<strong>${escapeHtml(snapRoot)}</strong> (${depthLabel})`,
        viewType: "tree",
        treeRoot: snapRoot,
        render: () => {
          state.activeTreePath = snapRoot;
          state.treeEntries = snapEntries;
          state.treeCollapsedDirs = new Set(snapCollapsed);
          state.activeDepth = snapDepth;
          // Sync depth UIs (segmented + <select>) with restored depth.
          document.querySelectorAll("#projDepthControls .proj-seg-btn").forEach((b) => {
            b.classList.toggle(
              "active",
              parseInt(b.getAttribute("data-depth") || "1", 10) === snapDepth
            );
          });
          const depthSel = document.getElementById("projDepthSelect");
          if (depthSel) depthSel.value = String(snapDepth);
          const pathInput = document.getElementById("projPathInput");
          if (pathInput) pathInput.value = snapRoot;
          renderFileTree(snapEntries, snapRoot);
        },
        rawText,
        copiedText: snapEntries.join("\n"),
      };
      if (fromHistory) patchCurrentState(patch);
      else pushState(patch);
    };

    // Cache hit only when cached root matches the requested root.
    if (!forceRefresh && cache.tree && cache.tree.root === rootPath) {
      state.treeEntries = cache.tree.entries;
      pushTreeState(cache.tree.entries.slice(), rootPath, undefined);
      return;
    }

    if (!fromHistory) showLoading(`Loading tree for '${rootPath}'...`);
    try {
      // Smart dispatch: the input may be a directory (load tree) or a file
      // (open its content directly). Stat first to decide, then fall back to
      // tree if stat is unavailable so behaviour never regresses.
      const statRes = await Rpc.stat(rootPath);
      if (fromHistory && currentState !== target) return;
      const su = unwrapRpc(statRes);
      if (su.ok && su.item?.type === "file") {
        // Directory replaced by a file between visits — do not hijack the
        // restored view or push a new history entry on a history refetch.
        if (fromHistory) return;
        setRawOutput(statRes);
        await loadFileContent(rootPath);
        return;
      }
      // If the path does not exist (usually because state.activeTreePath /
      // pathInput still holds a path from the old root after a Root Bar
      // change), fall back to "." once instead of showing an error. Only
      // fall back when the root is "." (not a user-typed bad subdir), to
      // avoid an infinite loop.
      if (!su.ok && su.error && /not found/i.test(String(su.error)) && rootPath !== ".") {
        const pathInputEl = document.getElementById("projPathInput");
        if (pathInputEl) pathInputEl.value = ".";
        state.activeTreePath = ".";
        cache.tree = null;
        // Forward the flag so the fallback patches in place instead of
        // pushState-ing a fresh '.' tree (which would clear forward history).
        return await loadFileTree(true, { fromHistory });
      }
      // If stat failed because the path does not exist / is not accessible,
      // surface a clear error and keep the Files panel active so the UI does
      // not silently fall back to a stale view.
      if (!su.ok && su.error) {
        // Silent on history refetch: keep the snapshot painted by applyState.
        if (fromHistory) return;
        setRawOutput(statRes);
        pushErrorState("files", "File Tree", su.error);
        return;
      }

      // Only update activeTreePath once we know we are showing a directory.
      state.activeTreePath = rootPath;
      const res = await Rpc.tree(rootPath);
      if (fromHistory && currentState !== target) return;
      if (!fromHistory) setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        state.treeEntries = u.item?.entries || [];
        cache.tree = { root: rootPath, entries: state.treeEntries };
        // On history refetch, preserve the user's expand/collapse choices so
        // returning to the tree does not suddenly expand everything.
        if (!fromHistory) state.treeCollapsedDirs.clear();
        pushTreeState(state.treeEntries.slice(), rootPath, JSON.stringify(res, null, 2));
      } else if (!fromHistory) {
        pushErrorState("files", "File Tree", u.error);
      }
    } catch (e) {
      if (!fromHistory) pushErrorState("files", "File Tree", e.message);
    }
  }

  // ------------------------------------------------------------
  // 4. SEARCH (GREP / CONTENT ONLY)
  // ------------------------------------------------------------

  // Friendly empty state shown when the Search panel is opened without a
  // query yet, instead of leaving the previous view's content on screen.
  function renderSearchPrompt() {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    vis.innerHTML = `
      <div class="proj-state-empty">
        <span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg></span>
        <div>Type a keyword to search across the project.</div>
        <div class="proj-state-hint">Use the search box above, then press Enter or Search.</div>
      </div>
    `;
  }

  function renderSearchResults(query, data) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    const lines = data.matches || [];
    if (!lines.length) {
      vis.innerHTML = `<div class="proj-state-empty"><span class="proj-state-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16M4 12h10M4 17h13"></path></svg></span><span>No lines matching '${escapeHtml(query)}' found.</span></div>`;
      return;
    }

    const fileGroups = new Map();
    for (const raw of lines) {
      const parts = raw.split(":");
      if (parts.length >= 3) {
        const file = parts[0];
        const lineNo = parts[1];
        const snippet = parts.slice(2).join(":");
        if (!fileGroups.has(file)) fileGroups.set(file, []);
        fileGroups.get(file).push({ lineNo, snippet });
      }
    }

    // SVG caret icons (shared with git/tree)
    const caretDown = `<svg class="proj-search-caret-icon" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
    const caretRight = `<svg class="proj-search-caret-icon" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

    let html = `<div class="proj-search-results">`;
    for (const [file, items] of fileGroups) {
      let matchesHtml = "";
      for (const it of items) {
        // Highlight on RAW text first, then escape each segment to avoid
        // breaking matches when the keyword contains HTML special chars.
        const highlighted = highlightRaw(it.snippet, query);
        matchesHtml += `
          <div class="proj-search-match-item" data-file="${escapeHtml(file)}" data-line="${it.lineNo}">
            <span class="proj-line-no">L${it.lineNo}</span>
            <span class="proj-match-snippet">${highlighted}</span>
          </div>
        `;
      }
      html += `
        <div class="proj-search-file-group is-expanded" data-search-file="${escapeHtml(file)}">
          <div class="proj-search-file-header" data-file="${escapeHtml(file)}">
            <span class="proj-search-file-header-left">
              <button class="proj-search-toggle is-expanded" data-search-action="toggle" title="Collapse/Expand" aria-label="Collapse/Expand" aria-expanded="true">
                ${caretDown}
              </button>
              <span class="proj-tree-icon">${getFileIcon(file)}</span>
              <span class="proj-search-file-name">${escapeHtml(file)}</span>
            </span>
            <span class="proj-count-pill">${items.length}</span>
          </div>
          <div class="proj-search-matches-body">${matchesHtml}</div>
        </div>
      `;
    }
    html += `</div>`;
    vis.innerHTML = html;

    // Wire collapse/expand per file group
    vis.querySelectorAll(".proj-search-file-group").forEach((group) => {
      const toggleBtn = group.querySelector("[data-search-action='toggle']");
      const header = group.querySelector(".proj-search-file-header");

      const doToggle = () => {
        const isExpanded = group.classList.contains("is-expanded");
        group.classList.toggle("is-expanded", !isExpanded);
        group.classList.toggle("is-collapsed", isExpanded);
        if (toggleBtn) {
          toggleBtn.classList.toggle("is-expanded", !isExpanded);
          toggleBtn.classList.toggle("is-collapsed", isExpanded);
          toggleBtn.innerHTML = isExpanded ? caretRight : caretDown;
          toggleBtn.setAttribute("aria-expanded", String(!isExpanded));
        }
      };

      toggleBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        doToggle();
      });
      header?.addEventListener("click", (e) => {
        // Only toggle if click was not on a match item
        if (!e.target.closest(".proj-search-match-item")) doToggle();
      });
    });

    // Wire match item click → open file with highlight
    vis.querySelectorAll(".proj-search-match-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const f = el.getAttribute("data-file");
        loadFileContent(f, query);
      });
    });
  }

  async function runSearch() {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const qInput = document.getElementById("projSearchInput");
    const query = (qInput?.value || "").trim();
    if (!query) {
      // Empty query: clear any cached result so returning to the Search
      // sub-tab later shows the prompt again, not a stale result.
      cache.searchResult = null;
      pushState({
        panel: "search",
        navLabel: "Search",
        title: "<strong>Search</strong>",
        viewType: "search",
        render: () => renderSearchPrompt(),
      });
      return;
    }

    showLoading(`Searching for '${query}'...`);
    try {
      const res = await Rpc.search(query, { path: ".", mode: "content" });
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const data = u.item || {};
        const count = data.matches?.length || 0;
        const title = `Grep: '<strong>${escapeHtml(query)}</strong>' (${count} hits)`;
        cache.searchResult = { query, data, title };
        pushState({
          panel: "search",
          navLabel: `Search: ${query}`,
          title,
          viewType: "search",
          searchQuery: query,
          render: () => renderSearchResults(query, data),
          rawText: JSON.stringify(res, null, 2),
          copiedText: (data.matches || []).join("\n"),
        });
      } else {
        showError(u.error);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  // ------------------------------------------------------------
  // 5. CODE FILE CONTENT VIEWER
  // ------------------------------------------------------------

  // Highlight every occurrence of `query` in a raw line, wrapping matches in
  // <mark class=cls>. `activeIndexInLine` (0-based) marks which occurrence gets
  // the extra "active" class; -1 = none active. Returns escaped HTML.
  function highlightLineWithMarks(rawLine, query, cls, activeIndexInLine) {
    const raw = String(rawLine == null ? "" : rawLine);
    if (!query) return escapeHtml(raw) || " ";
    let re;
    try {
      re = new RegExp(escapeRegExp(query), "gi");
    } catch {
      return escapeHtml(raw) || " ";
    }
    let out = "";
    let last = 0;
    let m;
    let inLine = 0;
    while ((m = re.exec(raw)) !== null) {
      const segment = raw.slice(last, m.index);
      const matched = m[0];
      const isActive = inLine === activeIndexInLine;
      out += escapeHtml(segment);
      out += `<mark class="${cls}${isActive ? " active" : ""}">${escapeHtml(matched)}</mark>`;
      last = m.index + matched.length;
      inLine += 1;
      if (matched.length === 0) re.lastIndex++;
    }
    out += escapeHtml(raw.slice(last));
    return out || " ";
  }

  function renderCodeViewer(filePath, content, highlightQuery, findQuery, activeMatchIndex) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;

    // Edit mode: render an editable textarea instead of the read-only viewer.
    if (state.isEditing) {
      renderEditor(filePath, content);
      return;
    }

    // Image preview — when the viewer is showing an image file we have the
    // base64 payload in state.viewerImage. Render <img> instead of text lines.
    if (state.viewerImage) {
      const img = state.viewerImage;
      const meta =
        typeof img.size === "number"
          ? `<span class="proj-img-meta">${escapeHtml(img.mime || "")} · ${formatBytes(img.size)}</span>`
          : "";
      vis.innerHTML = `
        <div class="proj-img-preview">
          <div class="proj-img-preview-head">
            <span class="proj-img-name">${escapeHtml(filePath)}</span>
            ${meta}
          </div>
          <div class="proj-img-preview-body">
            <img src="data:${escapeHtml(img.mime || "application/octet-stream")};base64,${img.base64}" alt="${escapeHtml(filePath)}" />
          </div>
        </div>
      `;
      return;
    }

    // Markdown preview mode — only meaningful for markdown files.
    if (state.mdPreview && isMarkdownFile(filePath)) {
      vis.innerHTML = `<div class="proj-md-preview">${renderMarkdown(content)}</div>`;
      return;
    }

    const lines = (content || "").split("\n");

    // Decide which highlight layer is active. An open find bar with a query
    // takes priority over the search-result highlight so the user can focus on
    // their in-file search.
    const useFind = !!findQuery;
    const layerQuery = useFind ? findQuery : highlightQuery;
    const layerClass = useFind ? "proj-find-match" : "proj-code-mark";

    // Resolve the active find match to (line, index-within-line).
    let activeLine = -1;
    let activeInLine = -1;
    if (useFind && activeMatchIndex >= 0) {
      const info = locateMatch(lines, findQuery, activeMatchIndex);
      if (info) {
        activeLine = info.line;
        activeInLine = info.inLine;
      }
    }

    let rowsHtml = "";
    let lineNo = 1;
    let testRe = null;
    if (layerQuery) {
      try {
        testRe = new RegExp(escapeRegExp(layerQuery), "i");
      } catch {
        testRe = null;
      }
    }

    lines.forEach((line, li) => {
      let cellContent;
      if (layerQuery) {
        const activeKey = li === activeLine ? activeInLine : -1;
        cellContent = highlightLineWithMarks(line, layerQuery, layerClass, activeKey);
      } else {
        cellContent = escapeHtml(line) || " ";
      }
      const hasMatch = testRe ? testRe.test(line) : false;
      const rowActive = useFind && li === activeLine ? " find-active-row" : "";
      rowsHtml += `
        <div class="proj-code-row${hasMatch ? " has-match" : ""}${rowActive}">
          <div class="proj-code-num">${lineNo++}</div>
          <div class="proj-code-text">${cellContent}</div>
        </div>
      `;
    });

    vis.innerHTML = `
      <div class="proj-code-viewer">
        <div class="proj-code-lines">${rowsHtml}</div>
      </div>
    `;

    // Scroll to the target line: active find match if finding, else first
    // search highlight. We scroll the viewer body directly (instead of
    // scrollIntoView) so only that container moves — the viewer header and the
    // floating find bar stay anchored.
    if (useFind && activeLine >= 0) {
      const row = vis.querySelector(".proj-code-row.find-active-row");
      scrollRowIntoBody(row);
    } else if (highlightQuery) {
      const firstMatch = vis.querySelector(".proj-code-row.has-match");
      scrollRowIntoBody(firstMatch);
    }
  }

  // Scroll a code row into view by moving ONLY the nearest scrollable viewer
  // body, keeping the header and find bar fixed.
  function scrollRowIntoBody(row) {
    if (!row) return;
    const body = row.closest(".proj-viewer-body");
    if (!body) {
      row.scrollIntoView({ block: "center" });
      return;
    }
    const rowRect = row.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const offset = rowRect.top - bodyRect.top - body.clientHeight / 2 + rowRect.height / 2;
    body.scrollTo({ top: body.scrollTop + offset, behavior: "smooth" });
  }

  // Locate the Nth (0-based) case-insensitive occurrence of `query` across all
  // lines. Returns { line, inLine } or null.
  function locateMatch(lines, query, targetIndex) {
    if (!query || targetIndex < 0) return null;
    let re;
    try {
      re = new RegExp(escapeRegExp(query), "gi");
    } catch {
      return null;
    }
    let count = 0;
    for (let li = 0; li < lines.length; li++) {
      re.lastIndex = 0;
      let m;
      let inLine = 0;
      while ((m = re.exec(lines[li])) !== null) {
        if (count === targetIndex) return { line: li, inLine };
        count += 1;
        inLine += 1;
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    return null;
  }

  // Count all case-insensitive occurrences of `query` across lines.
  function countMatches(lines, query) {
    if (!query) return 0;
    let re;
    try {
      re = new RegExp(escapeRegExp(query), "gi");
    } catch {
      return 0;
    }
    let count = 0;
    for (const line of lines) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        count += 1;
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    return count;
  }

  // ------------------------------------------------------------
  // 5a2. EDIT MODE
  // ------------------------------------------------------------

  function renderEditBanner(filePath) {
    const banner = document.querySelector(".proj-edit-banner");
    if (!banner) return;
    const dirtyBadge = state.editDirty ? ' <span class="proj-edit-dirty">● unsaved</span>' : "";
    const errBadge = state.editError
      ? ` <span class="proj-edit-error">⚠ ${escapeHtml(state.editError)}</span>`
      : "";
    banner.innerHTML = `Editing ${escapeHtml(filePath)}${dirtyBadge}${errBadge} — Ctrl+S to save, Esc to cancel`;
  }

  function renderEditor(filePath, content) {
    const vis = document.getElementById("projVisualView");
    if (!vis) return;
    const dirtyBadge = state.editDirty ? ' <span class="proj-edit-dirty">● unsaved</span>' : "";
    const errBadge = state.editError
      ? ` <span class="proj-edit-error">⚠ ${escapeHtml(state.editError)}</span>`
      : "";
    vis.innerHTML = `
      <div class="proj-edit-wrap">
        <div class="proj-edit-banner">Editing ${escapeHtml(filePath)}${dirtyBadge}${errBadge} — Ctrl+S to save, Esc to cancel</div>
        <textarea class="proj-edit-area" id="projEditArea" spellcheck="false">${escapeHtml(content)}</textarea>
      </div>
    `;
    const ta = document.getElementById("projEditArea");
    if (ta) {
      ta.value = content || "";
      ta.addEventListener("input", () => {
        const dirty = ta.value !== (state.viewerContent || "");
        // Clear stale save error once user edits again.
        if (state.editError) state.editError = null;
        if (dirty !== state.editDirty) {
          state.editDirty = dirty;
          syncEditButtons();
        }
        renderEditBanner(filePath);
      });
      ta.focus();
    }
  }

  function enterEditMode() {
    if (!currentState || currentState.viewType !== "code") return;
    // No editing inside raw mode / MD preview — switch back to source first.
    if (state.isRawMode) return;
    if (state.mdPreview) {
      state.mdPreview = false;
      syncMdToggleButton(state.viewerFilePath);
    }
    state.isEditing = true;
    state.editDirty = false;
    state.editSaving = false;
    state.editError = null;
    closeFindBar({ silent: true });
    syncEditButtons();
    renderCodeViewer(state.viewerFilePath, state.viewerContent, state.viewerHighlightQuery);
  }

  function cancelEditMode(opts = {}) {
    if (!state.isEditing) return true;
    if (state.editDirty && !opts.force) {
      const ok = window.confirm("Discard unsaved changes?");
      if (!ok) return false;
    }
    state.isEditing = false;
    state.editDirty = false;
    state.editError = null;
    syncEditButtons();
    if (currentState && typeof currentState.render === "function") {
      currentState.render();
    }
    return true;
  }

  async function saveEdit() {
    if (!state.isEditing) return;
    // Guard against double-save (e.g. holding Ctrl+S) while RPC is in flight.
    if (state.editSaving) return;
    const ta = document.getElementById("projEditArea");
    if (!ta) return;
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc || typeof Rpc.writeFile !== "function") return;
    const filePath = state.viewerFilePath;
    const newContent = ta.value;
    state.editSaving = true;
    state.editError = null;
    renderEditBanner(filePath);
    syncEditButtons();
    try {
      const res = await Rpc.writeFile(filePath, newContent);
      const u = unwrapRpc(res);
      if (u.ok) {
        // Keep viewer state in sync with saved content.
        state.viewerContent = newContent;
        state.editDirty = false;
        state.isEditing = false;
        state.editError = null;
      } else {
        // Keep the editor DOM intact so the user can retry; show inline error.
        state.editError = u.error || "Save failed";
      }
    } catch (e) {
      state.editError = e.message || "Save failed";
    } finally {
      state.editSaving = false;
      syncEditButtons();
      if (!state.isEditing && currentState && typeof currentState.render === "function") {
        // Saved: re-render read-only view with the new content.
        currentState.render();
      } else {
        // Still editing (save failed): just refresh the inline banner.
        renderEditBanner(filePath);
      }
    }
  }

  // Guard navigation while there are unsaved edits. Returns true if navigation is allowed.
  function confirmLeaveEdit() {
    if (!state.isEditing) return true;
    // Block navigation while a save is in flight.
    if (state.editSaving) return false;
    if (!state.editDirty) {
      state.isEditing = false;
      state.editDirty = false;
      state.editError = null;
      syncEditButtons();
      return true;
    }
    const ok = window.confirm("You have unsaved changes. Discard and leave?");
    if (!ok) return false;
    state.isEditing = false;
    state.editDirty = false;
    state.editError = null;
    syncEditButtons();
    return true;
  }

  async function loadFileContent(filePath, highlightQuery) {
    if (!confirmLeaveEdit()) return;
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    state.isEditing = false;
    state.editDirty = false;
    state.editError = null;
    state.activeFilePath = filePath;

    showLoading(`Opening ${filePath}...`);
    try {
      // Image file: fetch base64 from the dedicated read_image tool and render
      // an <img> preview instead of trying to decode binary as UTF-8 text.
      if (isImageFile(filePath) && typeof Rpc.readImage === "function") {
        state.viewerImage = null;
        const imgRes = await Rpc.readImage(filePath);
        setRawOutput(imgRes);
        const iu = unwrapRpc(imgRes);
        if (iu.ok) {
          const item = iu.item || {};
          const mime =
            item.mime ||
            IMAGE_EXT_MIME[filePath.split(".").pop().toLowerCase()] ||
            "application/octet-stream";
          state.viewerImage = {
            mime,
            base64: item.content || "",
            size: item.size,
          };
          // Drop any stale text/markdown state from a previous file.
          state.mdPreview = false;
          syncMdToggleButton(filePath);
          state.viewerFilePath = filePath;
          state.viewerContent = "";
          state.viewerHighlightQuery = null;
          closeFindBar({ silent: true });
          pushState({
            panel: "viewer",
            navLabel: `Image: ${filePath}`,
            title: `🖼️ <strong>${escapeHtml(filePath)}</strong>`,
            fileLabel: `Viewing image: ${filePath}`,
            viewType: "image",
            filePath: filePath,
            render: () => renderCodeViewer(filePath, "", null),
            rawText: JSON.stringify(imgRes, null, 2),
            copiedText: filePath,
          });
        } else {
          showError(iu.error || "Failed to read image");
        }
        return;
      }

      state.viewerImage = null;
      const res = await Rpc.readFile(filePath);
      setRawOutput(res);
      const u = unwrapRpc(res);
      if (u.ok) {
        const content = u.item?.content || "";
        // Reset markdown preview state whenever we open a (possibly) new file.
        state.mdPreview = false;
        syncMdToggleButton(filePath);
        const hq = highlightQuery || null;
        // Remember raw content + highlight so the find bar can re-render the
        // viewer without re-fetching, and restore search highlight on close.
        state.viewerFilePath = filePath;
        state.viewerContent = content;
        state.viewerHighlightQuery = hq;
        closeFindBar({ silent: true });
        pushState({
          panel: "viewer",
          navLabel: `File: ${filePath}`,
          title: `${getFileIcon(filePath)} <strong>${escapeHtml(filePath)}</strong>${hq ? ` <span class="proj-viewer-hl-badge"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg> ${escapeHtml(hq)}</span>` : ""}<button class="proj-title-copy-btn" data-copy-path="${escapeHtml(filePath)}" title="Copy path"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>`,
          fileLabel: `Viewing: ${filePath}`,
          viewType: "code",
          filePath: filePath,
          highlightQuery: hq,
          render: () => renderCodeViewer(filePath, state.viewerContent, hq),
          rawText: JSON.stringify(res, null, 2),
          copiedText: content,
        });
      } else {
        showError(u.error);
      }
    } catch (e) {
      showError(e.message);
    }
  }

  // ------------------------------------------------------------
  // 5b. IN-VIEWER FIND (Ctrl+F / Cmd+F)
  // ------------------------------------------------------------

  function isFindAvailable() {
    return (
      currentState &&
      currentState.viewType === "code" &&
      !state.isRawMode &&
      !(state.mdPreview && isMarkdownFile(state.viewerFilePath))
    );
  }

  function openFindBar() {
    if (!isFindAvailable()) return false;
    const bar = document.getElementById("projFindBar");
    const input = document.getElementById("projFindInput");
    if (!bar || !input) return false;
    state.findOpen = true;
    bar.style.display = "flex";
    // Prefill with the search highlight query if the file was opened from a
    // search result and the find input is still empty.
    if (!input.value && state.viewerHighlightQuery) {
      input.value = state.viewerHighlightQuery;
    }
    input.focus();
    input.select();
    runFind(input.value);
    return true;
  }

  function closeFindBar(opts = {}) {
    const bar = document.getElementById("projFindBar");
    const input = document.getElementById("projFindInput");
    const wasOpen = state.findOpen;
    state.findOpen = false;
    state.findQuery = "";
    state.findIndex = 0;
    state.findTotal = 0;
    if (bar) bar.style.display = "none";
    if (input && !opts.keepValue) input.value = "";
    updateFindCount();
    // Restore the viewer to the search-highlight layer (if any).
    if (wasOpen && !opts.silent && currentState && currentState.viewType === "code") {
      renderCodeViewer(
        state.viewerFilePath,
        state.viewerContent,
        state.viewerHighlightQuery,
        null,
        -1
      );
    }
  }

  function updateFindCount() {
    const countEl = document.getElementById("projFindCount");
    if (!countEl) return;
    if (!state.findQuery) {
      countEl.textContent = "0/0";
      countEl.classList.remove("is-empty");
    } else if (state.findTotal === 0) {
      countEl.textContent = "0/0";
      countEl.classList.add("is-empty");
    } else {
      countEl.textContent = `${state.findIndex + 1}/${state.findTotal}`;
      countEl.classList.remove("is-empty");
    }
    const prev = document.getElementById("projFindPrevBtn");
    const next = document.getElementById("projFindNextBtn");
    const disabled = state.findTotal === 0;
    if (prev) prev.disabled = disabled;
    if (next) next.disabled = disabled;
  }

  function runFind(query, resetIndex = true) {
    if (!isFindAvailable()) return;
    const q = String(query || "");
    state.findQuery = q;
    const lines = (state.viewerContent || "").split("\n");
    state.findTotal = q ? countMatches(lines, q) : 0;
    if (resetIndex) state.findIndex = 0;
    if (state.findTotal > 0 && state.findIndex >= state.findTotal) {
      state.findIndex = 0;
    }
    updateFindCount();
    renderCodeViewer(
      state.viewerFilePath,
      state.viewerContent,
      state.viewerHighlightQuery,
      q || null,
      state.findTotal > 0 ? state.findIndex : -1
    );
  }

  function findNext(delta) {
    if (!state.findOpen || !state.findQuery || state.findTotal === 0) return;
    state.findIndex = (state.findIndex + delta + state.findTotal) % state.findTotal;
    updateFindCount();
    renderCodeViewer(
      state.viewerFilePath,
      state.viewerContent,
      state.viewerHighlightQuery,
      state.findQuery,
      state.findIndex
    );
  }

  function setupFindBar() {
    const input = document.getElementById("projFindInput");
    input?.addEventListener("input", () => runFind(input.value, true));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (state.findTotal === 0) return;
        findNext(e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar();
      }
    });
    document.getElementById("projFindPrevBtn")?.addEventListener("click", () => findNext(-1));
    document.getElementById("projFindNextBtn")?.addEventListener("click", () => findNext(1));
    document.getElementById("projFindCloseBtn")?.addEventListener("click", () => closeFindBar());

    // Global shortcut: Ctrl+F / Cmd+F opens the in-viewer find bar when a code
    // file is being viewed. Prevents the browser's page-find from hijacking it.
    document.addEventListener("keydown", (e) => {
      const isFindKey =
        (e.key === "f" || e.key === "F") && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      if (!isFindKey) return;
      if (!isFindAvailable()) return;
      e.preventDefault();
      e.stopPropagation();
      openFindBar();
    });
  }

  // ------------------------------------------------------------
  // 6. SETUP & BINDINGS
  // ------------------------------------------------------------

  const gitBtns = [
    "projGitStatusBtn",
    "projGitDiffBtn",
    "projGitLogBtn",
    "projGitBranchBtn",
    "projGitStashBtn",
  ];
  function setGitActiveBtn(id) {
    gitBtns.forEach((bid) => {
      const b = document.getElementById(bid);
      if (b) b.classList.toggle("active", !!id && bid === id);
    });
  }

  // ============================================================
  // ROOT BAR — select the repo/workspace being worked on
  // ============================================================

  function renderRootOptions(roots) {
    const sel = document.getElementById("projRootSelect");
    if (!sel) return;
    sel.innerHTML = roots
      .map((r) => {
        let prefix = "";
        let suffix = "";
        if (r.kind === "workspace") {
          prefix = "●";
          suffix = " (workspace)";
        } else if (r.is_git) {
          prefix = "";
        } else {
          suffix = " (not a repo)";
        }
        const label = `${prefix} ${r.name}${suffix}`;
        return `<option value="${escapeHtml(r.path)}">${escapeHtml(label)}</option>`;
      })
      .join("");
    sel.value = state.activeRoot || ".";
  }

  /**
   * Load the root list from the server and render the dropdown.
   *
   * expectedSeq: optional. If provided, only apply state when seq still
   * matches state.rootChangeSeq (race guard when the user changes roots
   * quickly). Callers from setupRootBar/refresh do not pass it.
   */
  async function loadRoots(expectedSeq) {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) return;
    const sel = document.getElementById("projRootSelect");
    if (sel) sel.disabled = true;
    try {
      const res = await Rpc.roots();
      if (expectedSeq !== undefined && expectedSeq !== state.rootChangeSeq) return;
      const u = unwrapRpc(res);
      if (!u.ok) {
        console.warn("[popup] roots failed:", u.error);
        return;
      }
      // u.item = {success, base, current, roots: [...]}
      const payload = u.item;
      const roots = payload?.roots;
      if (!Array.isArray(roots)) return;
      state.rootList = roots;
      // The server is the source of truth: current = the active root.
      state.activeRoot = payload?.current || ".";
      renderRootOptions(roots);
      refreshViewerScope();
    } finally {
      if (sel && (expectedSeq === undefined || expectedSeq === state.rootChangeSeq)) {
        sel.disabled = false;
      }
    }
  }

  function refreshViewerScope() {
    // Re-render the title (from the cached HTML) so the scope updates with the new root.
    renderViewerTitle();
  }

  function invalidateCache() {
    cache.gitStatus = null;
    cache.gitLog = null;
    cache.gitBranch = null;
    cache.gitStash = null;
    cache.tree = null;
    cache.searchResult = null;
  }

  async function setupRootBar() {
    state.activeRoot = state.activeRoot || ".";
    await loadRoots();

    document.getElementById("projRootSelect")?.addEventListener("change", async (e) => {
      const val = e.target.value;
      const Rpc = window.__RUNCTX__?.RpcClient;
      if (!Rpc) return;
      const sel = e.target;

      // Sequence token as a race guard: the user changes roots quickly →
      // multiple parallel requests. Only the latest request may apply its
      // result (set state, reload view). Stale requests are ignored.
      const seq = ++state.rootChangeSeq;

      sel.disabled = true;
      try {
        const res = await Rpc.setGitRoot(val);
        if (seq !== state.rootChangeSeq) return; // stale

        const u = unwrapRpc(res);
        if (!u.ok) {
          console.warn("[popup] setGitRoot failed:", u.error);
          // Roll the selection back to the value held in state.
          sel.value = state.activeRoot || ".";
          return;
        }
        // Sync back from the server (current) so state.activeRoot stays correct.
        // Pass seq so loadRoots does not apply its result if a newer request exists.
        await loadRoots(seq);
        if (seq !== state.rootChangeSeq) return; // stale sau loadRoots

        invalidateCache();
        // Root changed -> any old path/tree state is meaningless (the path may
        // be a subdir of the old root, absent from the new root). Reset to "."
        // so the next load does not stick to the old path (a bug: at the
        // parent workspace root the tree would not show because pathInput
        // kept a path from the old repo).
        state.activeTreePath = ".";
        state.activeFilePath = "";
        state.treeEntries = [];
        state.treeCollapsedDirs = new Set();
        state.statusDiffCache.clear();
        state.statusDiffOpen.clear();
        const pathInputEl = document.getElementById("projPathInput");
        if (pathInputEl) pathInputEl.value = ".";
        // Reload the current view against the new root (if a view is active).
        const vt = currentState?.viewType;
        if (vt === "git-status") loadGitStatus(true);
        else if (vt === "git-log") loadGitLog(true);
        else if (vt === "git-branch") loadGitBranch();
        else if (vt === "tree") loadFileTree(true);
        else if (vt === "search") runSearch();
      } finally {
        // Only re-enable the select if this is the latest request — avoids
        // an old request arriving late and re-enabling the select while a
        // newer request is still running.
        if (seq === state.rootChangeSeq) sel.disabled = false;
      }
    });

    document.getElementById("projRootRefreshBtn")?.addEventListener("click", () => {
      // Pass the current seq so if the user is changing roots (change handler
      // running), this refresh is skipped — avoids enabling the select early
      // or applying stale state.
      loadRoots(state.rootChangeSeq);
    });
  }

  function setupProjectTab() {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc) {
      console.warn("[popup] RpcClient not available");
      return;
    }

    setupRootBar();

    // Subtabs click
    document.querySelectorAll(".proj-subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const panel = btn.getAttribute("data-panel");
        // If editing with unsaved changes, ask before leaving the viewer.
        if (panel !== "viewer" && !confirmLeaveEdit()) return;
        // Any subtab change invalidates an in-flight loadGitStatus, preventing
        // a stale result from pushState(panel:"git") dragging the user back.
        state._gitStatusEpoch++;
        if (panel === "git") {
          loadGitStatus(false);
        } else if (panel === "files") {
          // Clicking the Files sub-tab always returns to the last tree root,
          // even if the path input currently holds a file path from a
          // previous "open file" action.
          const pathInput = document.getElementById("projPathInput");
          const lastRoot = state.activeTreePath || ".";
          if (pathInput && pathInput.value.trim() !== lastRoot) {
            pathInput.value = lastRoot;
          }
          loadFileTree(false);
        } else if (panel === "search") {
          if (cache.searchResult) {
            // Snapshot the cached result into the state so Back/Forward replay
            // this exact query's data, not whatever the live cache holds later.
            const snapQuery = cache.searchResult.query;
            const snapData = cache.searchResult.data;
            const snapTitle = cache.searchResult.title;
            pushState({
              panel: "search",
              navLabel: `Search: ${snapQuery}`,
              title: snapTitle,
              viewType: "search",
              searchQuery: snapQuery,
              render: () => renderSearchResults(snapQuery, snapData),
              rawText: JSON.stringify(snapData, null, 2),
              copiedText: (snapData.matches || []).join("\n"),
            });
          } else {
            // No previous search yet: show the prompt instead of leaving the
            // previous view's content on screen.
            pushState({
              panel: "search",
              navLabel: "Search",
              title: "<strong>Search</strong>",
              viewType: "search",
              render: () => renderSearchPrompt(),
            });
          }
        }
      });
    });

    // Git action buttons — track active. Guard unsaved edits before leaving viewer.
    document.getElementById("projGitStatusBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      setGitActiveBtn("projGitStatusBtn");
      loadGitStatus(true);
    });
    document.getElementById("projGitDiffBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      setGitActiveBtn("projGitDiffBtn");
      loadGitDiff("", { all: true });
    });
    document.getElementById("projGitLogBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      setGitActiveBtn("projGitLogBtn");
      loadGitLog(true);
    });
    document.getElementById("projGitBranchBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      setGitActiveBtn("projGitBranchBtn");
      loadGitBranch();
    });
    document.getElementById("projGitStashBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      setGitActiveBtn("projGitStashBtn");
      loadGitStash(true);
    });

    // Tree action & depth buttons
    document.getElementById("projTreeBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      loadFileTree(true);
    });
    document.getElementById("projPathInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (!confirmLeaveEdit()) return;
        loadFileTree(true);
      }
    });
    // Depth filter: single source of truth = state.activeDepth.
    // Two UIs (segmented buttons on wide, <select> on narrow) both drive it.
    function applyDepth(depth) {
      state.activeDepth = depth;
      document.querySelectorAll("#projDepthControls .proj-seg-btn").forEach((b) => {
        const d = parseInt(b.getAttribute("data-depth") || "1", 10);
        b.classList.toggle("active", d === depth);
      });
      const sel = document.getElementById("projDepthSelect");
      if (sel) sel.value = String(depth);
      const depthLabel = depth === 0 ? "All" : `Level ${depth}`;
      const curRoot = state.activeTreePath || ".";
      setViewerTitle(`<strong>${escapeHtml(curRoot)}</strong> (${depthLabel})`);
      if (state.treeEntries && state.treeEntries.length) {
        renderFileTree();
        // Keep current history entry's snapshot in sync with new depth.
        syncCurrentTreeSnapshot();
      } else {
        loadFileTree(true);
      }
    }

    document.querySelectorAll("#projDepthControls .proj-seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyDepth(parseInt(btn.getAttribute("data-depth") || "1", 10));
      });
    });

    document.getElementById("projDepthSelect")?.addEventListener("change", (e) => {
      applyDepth(parseInt(e.target.value || "1", 10));
    });

    // Tree: single toggle — expands all when anything is collapsed,
    // collapses all when everything is expanded.
    document.getElementById("projTreeToggleAllBtn")?.addEventListener("click", () => {
      if (!state.treeEntries || !state.treeEntries.length) {
        loadFileTree(true);
        return;
      }
      if (state.treeCollapsedDirs.size > 0) {
        // Currently collapsed -> expand all
        state.treeCollapsedDirs.clear();
      } else {
        // Currently expanded -> collapse all dirs that have descendants
        const dirs = new Set();
        for (const e of state.treeEntries) {
          const parts = e.replace(/\/$/, "").split("/");
          for (let i = 1; i < parts.length; i++) {
            dirs.add(parts.slice(0, i).join("/") + "/");
          }
        }
        state.treeCollapsedDirs = dirs;
      }
      renderFileTree();
      syncCurrentTreeSnapshot();
    });

    // Search controls
    document.getElementById("projSearchBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      runSearch();
    });
    document.getElementById("projSearchInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        if (!confirmLeaveEdit()) return;
        runSearch();
      }
    });
    // Clearing the query resets the Search view back to its prompt so a stale
    // result is never shown again after leaving and returning to the tab.
    document.getElementById("projSearchInput")?.addEventListener("input", (e) => {
      if (e.target.value.trim()) return;
      cache.searchResult = null;
      if (state.activePanel === "search") {
        renderSearchPrompt();
      }
    });
    // Search is grep-only (content mode). Mode toggle removed by design.

    // History Navigation: Back & Forward
    document.getElementById("projHistoryBackBtn")?.addEventListener("click", goBack);
    document.getElementById("projHistoryForwardBtn")?.addEventListener("click", goForward);

    // Physical mouse side buttons (Back = 3, Forward = 4) trigger the same
    // history navigation as the on-screen prev/next buttons. Only active while
    // the Project tab is shown. Best-effort: some browsers swallow these
    // events inside an extension popup.
    document.addEventListener("auxclick", (e) => {
      if (e.button !== 3 && e.button !== 4) return;
      if (!document.getElementById("tab-project")?.classList.contains("active")) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.button === 3) goBack();
      else goForward();
    });

    // Refresh button — context-aware. Guard unsaved edits first (reload would drop them).
    document.getElementById("projRefreshBtn")?.addEventListener("click", () => {
      if (!confirmLeaveEdit()) return;
      const vt = currentState?.viewType;
      if (vt === "git-status") {
        loadGitStatus(true);
      } else if (vt === "git-diff") {
        const m = state.gitDiffMode;
        if (m && m.all && !m.path) {
          loadGitDiff("", { all: true });
        } else if (m) {
          loadGitDiff(m.path || "", { staged: !!m.staged });
        } else {
          loadGitDiff(state.activeFilePath || "");
        }
      } else if (vt === "git-log") {
        loadGitLog(true);
      } else if (vt === "git-commit") {
        if (currentState?.commitRef) loadGitCommit(currentState.commitRef);
      } else if (vt === "git-branch") {
        loadGitBranch();
      } else if (vt === "git-stash") {
        loadGitStash(true);
      } else if (vt === "git-stash-show") {
        if (currentState?.stashRef) loadGitStashDetail(currentState.stashRef);
      } else if (vt === "tree") {
        loadFileTree(true);
      } else if (vt === "search") {
        runSearch();
      } else if (vt === "code") {
        // Preserve search highlight if this file was opened from a search result.
        loadFileContent(state.activeFilePath, currentState?.highlightQuery || null);
      } else {
        // fallback: refresh git status
        loadGitStatus(true);
      }
    });

    // Copy button
    const copyBtn = document.getElementById("projCopyBtn");
    copyBtn?.addEventListener("click", () => {
      const textToCopy = state.isRawMode
        ? state.lastRawText
        : state.lastCopiedText || state.lastRawText;
      copyToClipboard(textToCopy, copyBtn);
    });

    // Raw toggle button — raw mode would hide the editor, so guard unsaved edits.
    const rawBtn = document.getElementById("projRawToggleBtn");
    rawBtn?.addEventListener("click", () => {
      if (state.isEditing && !confirmLeaveEdit()) return;
      state.isRawMode = !state.isRawMode;
      rawBtn.classList.toggle("active", state.isRawMode);
      const vis = document.getElementById("projVisualView");
      const out = document.getElementById("projOutput");
      if (vis) vis.style.display = state.isRawMode ? "none" : "block";
      if (out) out.style.display = state.isRawMode ? "block" : "none";
      // Find operates on the rendered code view only; hide it in raw mode.
      if (state.isRawMode) closeFindBar({ keepValue: true, silent: true });
    });

    // Markdown preview toggle — only shown for markdown files.
    const mdBtn = document.getElementById("projMdToggleBtn");
    mdBtn?.addEventListener("click", () => {
      if (currentState?.viewType !== "code") return;
      const filePath = currentState.filePath || state.activeFilePath;
      if (!isMarkdownFile(filePath)) return;
      // Preview replaces the editor — guard unsaved edits before switching.
      if (state.isEditing && !confirmLeaveEdit()) return;
      state.mdPreview = !state.mdPreview;
      // Raw JSON mode and MD preview are mutually exclusive.
      if (state.mdPreview && state.isRawMode) {
        state.isRawMode = false;
        rawBtn?.classList.remove("active");
        const vis = document.getElementById("projVisualView");
        const out = document.getElementById("projOutput");
        if (vis) vis.style.display = "block";
        if (out) out.style.display = "none";
      }
      syncMdToggleButton(filePath);
      // Find bar is not applicable to the rendered Markdown preview.
      if (state.mdPreview) closeFindBar({ keepValue: true, silent: true });
      if (typeof currentState?.render === "function") currentState.render();
    });

    // Edit / Save buttons — edit raw text, save via Ctrl+S.
    document.getElementById("projEditToggleBtn")?.addEventListener("click", () => {
      if (state.editSaving) return;
      if (state.isEditing) cancelEditMode();
      else enterEditMode();
    });
    document.getElementById("projSaveBtn")?.addEventListener("click", () => {
      saveEdit();
    });

    // Ctrl+S saves while editing; Esc cancels edit (before maximize handling).
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        if (state.isEditing) {
          e.preventDefault();
          saveEdit();
        }
        return;
      }
      if (e.key === "Escape" && state.isEditing) {
        // Don't cancel mid-save; let the in-flight RPC finish.
        if (state.editSaving) return;
        e.preventDefault();
        e.stopPropagation();
        cancelEditMode();
      }
    });

    // Maximize toggle — the viewer takes over the whole frame, hiding subtabs + panel.
    const maxBtn = document.getElementById("projMaximizeBtn");
    const tabProject = document.getElementById("tab-project");
    const applyMaximize = (on) => {
      tabProject?.classList.toggle("is-maximized", on);
      maxBtn?.classList.toggle("active", on);
      if (maxBtn) {
        maxBtn.title = on ? "Restore (Esc)" : "Maximize (Esc to exit)";
      }
    };
    maxBtn?.addEventListener("click", () => {
      applyMaximize(!tabProject?.classList.contains("is-maximized"));
    });
    document.addEventListener("keydown", (e) => {
      // While editing (or saving), Esc belongs to the editor — don't exit maximize.
      if (state.isEditing) return;
      if (e.key === "Escape" && tabProject?.classList.contains("is-maximized")) {
        applyMaximize(false);
      }
    });

    // In-viewer find bar (Ctrl+F / Cmd+F).
    setupFindBar();
  }

  function onProjectTabActivated() {
    if (!currentState) {
      setGitActiveBtn("projGitStatusBtn");
      loadGitStatus(false);
    }
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.setupProjectTab = setupProjectTab;
  window.__RUNCTX_POPUP__.onProjectTabActivated = onProjectTabActivated;
})();
