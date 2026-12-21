window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// DIFF PREVIEW MODAL
// ============================================================
// Shows a diff preview before applying the `replace` / `write` tool.
// The user can Approve (allow the clipboard write -> watchctx runs) or
// Reject (with an optional reason).
//
// Either way the payload is treated as "handled" — the hash is set in
// PayloadWatcher so it does not repeat. Reject does NOT write to the clipboard.
//
// API:
//   showDiffPreview({ parsed, onApprove, onReject })
//     -> Promise<void> (resolves when the user has decided)
//
//   isEnabled() -> Promise<boolean> (reads the diffPreviewMode setting)

const MODAL_ROOT_ID = "runctx-diff-preview-root";

// Cached setting (read from chrome.storage.local, defaults to true).
let _diffPreviewAlways = true;

async function refreshDiffPreviewSetting() {
  try {
    const data = await chrome.storage.local.get(["envSettings", "diffPreviewMode"]);
    // Supports 2 sources: the top-level key (new) and envSettings.diffPreviewMode (legacy).
    const mode = data.diffPreviewMode || data.envSettings?.diffPreviewMode || "always";
    _diffPreviewAlways = mode !== "never";
  } catch {
    _diffPreviewAlways = true;
  }
  return _diffPreviewAlways;
}

// Listen for real-time setting changes (when the user toggles in the popup).
//
// Idempotent guard: store the listener ref on
// `window.__RUNCTX__._diffPreviewListenerRef` instead of a top-level `let`.
//
// Reason: the content script runs in an ISOLATED world. Each time the
// extension re-evaluates the script (extension reload, SPA soft-nav in some
// cases), a top-level `let` does NOT share scope with the previous evaluation.
// But `window.__RUNCTX__` IS the same reference object throughout the isolated
// world's lifetime on a page. Storing the ref there guarantees the idempotent
// guard works correctly.

function _onDiffPreviewStorageChanged(changes, area) {
  if (area !== "local") return;
  if (changes.diffPreviewMode) {
    _diffPreviewAlways = changes.diffPreviewMode.newValue !== "never";
    return;
  }
  if (changes.envSettings) {
    const next = changes.envSettings.newValue;
    if (next && typeof next.diffPreviewMode === "string") {
      _diffPreviewAlways = next.diffPreviewMode !== "never";
    }
  }
}

function _ensureDiffPreviewListener() {
  if (window.__RUNCTX__._diffPreviewListenerRef) return;
  if (!chrome?.storage?.onChanged) return;
  window.__RUNCTX__._diffPreviewListenerRef = _onDiffPreviewStorageChanged;
  chrome.storage.onChanged.addListener(_onDiffPreviewStorageChanged);
}

function _teardownDiffPreviewListener() {
  const ref = window.__RUNCTX__._diffPreviewListenerRef;
  if (!ref) return;
  try {
    chrome?.storage?.onChanged?.removeListener(ref);
  } catch {}
  window.__RUNCTX__._diffPreviewListenerRef = null;
}

// Allows the caller (content.js) to teardown when the context is invalidated.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", _teardownDiffPreviewListener, { once: true });
}

_ensureDiffPreviewListener();

// Kick off the first read (not awaited — updates itself when done).
refreshDiffPreviewSetting();

function isDiffPreviewEnabled() {
  return _diffPreviewAlways;
}

// ============================================================
// RPC helper: read file content via the bridge (read-only)
// ============================================================

async function readFileViaRpc(path) {
  try {
    const Rpc = window.__RUNCTX__?.RpcClient;
    if (!Rpc?.call) return { ok: false, error: "RPC client unavailable" };
    // RpcClient.call returns { ok, status, data, error } (from the background proxy).
    // For the "read" tool, the backend body is: { id, success, data: [{path, success, content|error}], error }.
    // The background wraps one more layer { ok, status, data }, so res.data IS the backend body.
    const res = await Rpc.call("read", { path });
    if (!res || res.ok === false) {
      return { ok: false, error: res?.error || "read failed" };
    }

    const body = res.data;
    if (!body || typeof body !== "object") {
      return { ok: false, error: "invalid RPC response" };
    }

    const items = Array.isArray(body.data) ? body.data : [];
    const item = items[0];
    if (!item || item.success === false) {
      // Prefer the detailed error from the item (e.g. "File not found: x").
      const detail = item?.error || body.error || "file not found";
      return { ok: false, error: detail };
    }
    if (body.success === false) {
      return { ok: false, error: body.error || "read failed" };
    }
    return { ok: true, content: item.content || "" };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

// ============================================================
// DANGEROUS SHELL DETECTION
// ============================================================
// For the `shell` tool, the preview modal is shown ONLY if the command is
// judged "tense" (destructive / hard to revert / affects the system).
// Read-only commands (ls, cat, grep, pwd...) bypass without review.
//
// The patterns below favor false-positives (false alarm over missing a
// destructive command). If it becomes annoying, the user can disable
// Diff Preview.

// Each entry: { re, label }. `label` is a SHORT description for the UI (shown on the badge).
const DANGEROUS_SHELL_RULES = [
  { re: /(^|[\s;&|])rm\s+-[a-zA-Z]*r/i, label: "recursive delete" },
  { re: /(^|[\s;&|])rm\s+-[a-zA-Z]*f/i, label: "force delete" },
  { re: /(^|[\s;&|])rm\s+\S/i, label: "delete file" },
  { re: /(^|[\s;&|])rmdir\s+/i, label: "remove directory" },
  { re: /(^|[\s;&|])shred\s+/i, label: "shred file" },
  {
    re: /(^|[\s;&|])mv\s+[^|;&]*\s+\/(dev|null|etc|usr|bin|var|boot)/i,
    label: "move into system dir",
  },
  { re: /(^|[\s;&|])dd\s+[^|;&]*of=\/dev\//i, label: "raw write to device" },
  { re: /(^|[\s;&|])mkfs(\.|\s)/i, label: "format filesystem" },
  { re: /(^|[\s;&|])fdisk\s+/i, label: "partition disk" },
  { re: /(^|[\s;&|])parted\s+/i, label: "partition disk" },
  { re: /(^|[\s;&|])sudo\s+/i, label: "sudo (root)" },
  { re: /(^|[\s;&|])doas\s+/i, label: "root privilege" },
  { re: /(^|[\s;&|])chmod\s+-R\s+/i, label: "recursive chmod" },
  { re: /(^|[\s;&|])chown\s+-R\s+/i, label: "recursive chown" },
  { re: /(^|[\s;&|])kill\s+-9\s+/i, label: "force kill" },
  { re: /(^|[\s;&|])killall\s+/i, label: "kill processes" },
  { re: /(^|[\s;&|])pkill\s+-9/i, label: "force kill" },
  { re: /(^|[\s;&|])shutdown\b/i, label: "shutdown machine" },
  { re: /(^|[\s;&|])reboot\b/i, label: "reboot machine" },
  { re: /git\s+push\s+[^|;&]*(-f\b|--force)/i, label: "force push" },
  { re: /git\s+reset\s+--hard/i, label: "hard reset" },
  { re: /git\s+clean\s+-[a-zA-Z]*[fd]/i, label: "clean untracked" },
  { re: /git\s+checkout\s+--\s+\./i, label: "discard local changes" },
  { re: /git\s+branch\s+-D\s+/i, label: "force delete branch" },
  { re: /curl\s+[^|;&]*\|\s*(ba)?sh/i, label: "pipe script to shell" },
  { re: /wget\s+[^|;&]*\|\s*(ba)?sh/i, label: "pipe script to shell" },
  { re: /curl\s+[^|;&]*-o\s+\/etc\//i, label: "write to /etc" },
  { re: /drop\s+(database|table|schema)\b/i, label: "drop database object" },
  { re: /truncate\s+table\b/i, label: "truncate table" },
  { re: /delete\s+from\s+\w+\s*;?\s*$/i, label: "delete rows" },
  { re: />\s*\/etc\//i, label: "overwrite /etc" },
  { re: />\s*\/dev\/sd/i, label: "overwrite disk" },
  { re: /:>\s*\//i, label: "truncate file" },
  { re: /export\s+.*(API_KEY|SECRET|TOKEN|PASSWORD)/i, label: "expose secrets" },
];

// Returns the labels of rules that match a command (empty = safe).
function detectShellReasons(cmd) {
  const reasons = [];
  if (typeof cmd !== "string") return reasons;
  const s = cmd.trim();
  if (!s) return reasons;
  for (const { re, label } of DANGEROUS_SHELL_RULES) {
    if (re.test(s) && !reasons.includes(label)) reasons.push(label);
  }
  return reasons;
}

// Returns { dangerous: boolean, reasons: string[] } for the whole shell payload.
function analyzeShellPayload(parsed) {
  const empty = { dangerous: false, reasons: [] };
  if (!parsed) return empty;
  const tool = window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) || parsed.type;
  if (tool !== "shell") return empty;
  const rawCommands = parsed.commands;
  if (!Array.isArray(rawCommands) || !rawCommands.length) return empty;

  const reasonsSet = new Set();
  for (const cmd of rawCommands) {
    for (const r of detectShellReasons(cmd)) reasonsSet.add(r);
  }
  const reasons = Array.from(reasonsSet);
  return { dangerous: reasons.length > 0, reasons };
}

function isDangerousShellPayload(parsed) {
  return analyzeShellPayload(parsed).dangerous;
}

// ============================================================
// DIFF COMPUTATION
// ============================================================

// Returns { files: [...], shellCommands: [...] }.
// - replace/write: uses `files` (as before).
// - shell: uses `shellCommands` (separate layout, not a file diff).
async function computeDiffForPayload(parsed) {
  const Diff = window.__RUNCTX__.DiffUtils;
  const tool = window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) || parsed.type;

  // ---- SHELL: separate layout, each command is a terminal card ----
  if (tool === "shell") {
    const rawCommands = Array.isArray(parsed.commands) ? parsed.commands : [];
    const shellCommands = rawCommands.map((cmd, i) => {
      const text = typeof cmd === "string" ? cmd : String(cmd?.command || cmd?.cmd || "");
      const reasons = detectShellReasons(text);
      return {
        index: i,
        text,
        dangerous: reasons.length > 0,
        reasons,
      };
    });
    const mode = parsed.mode === "parallel" ? "parallel" : "sequential";
    return { files: [], shellCommands, shellMode: mode };
  }

  const files = Array.isArray(parsed.files) ? parsed.files : [];
  const out = [];

  for (const item of files) {
    const path = item.path || item.file || "(unknown)";

    if (tool === "write") {
      const newContent = String(item.content || "")
        .replace(/\r\n?/g, "\n")
        .replace(/\n?$/, "\n");
      const existing = await readFileViaRpc(path);
      if (existing.ok) {
        const rawHunks = Diff.diffLines(existing.content, newContent);
        const hunks = Diff.groupHunks(rawHunks, CONTEXT_LINES);
        out.push({
          path,
          hunks,
          stats: Diff.diffStats(rawHunks),
          isNew: false,
        });
      } else {
        // New file (or unreadable) -> show everything as an add.
        const hunks = [
          {
            type: "add",
            lines: Diff.splitLines(newContent).map((text, i) => ({ text, newNo: i + 1 })),
          },
        ];
        out.push({
          path,
          hunks,
          stats: Diff.diffStats(hunks),
          isNew: true,
        });
      }
      continue;
    }

    if (tool === "replace") {
      const search = String(item.search || "");
      const replace = String(item.replace || "");
      const existing = await readFileViaRpc(path);
      if (!existing.ok) {
        out.push({
          path,
          hunks: [],
          stats: { add: 0, del: 0, equal: 0 },
          error: existing.error || "Cannot read file",
        });
        continue;
      }
      const content = existing.content;
      const count = content.split(search).length - 1;
      if (count !== 1) {
        out.push({
          path,
          hunks: [],
          stats: { add: 0, del: 0, equal: 0 },
          error: `Search matched ${count} times (expected exactly 1)`,
        });
        continue;
      }
      const newContent = content.replace(search, replace);
      const rawHunks = Diff.diffLines(content, newContent);
      const hunks = Diff.groupHunks(rawHunks, CONTEXT_LINES);
      out.push({ path, hunks, stats: Diff.diffStats(rawHunks) });
      continue;
    }

    // Other tools: no preview (should not reach here).
    out.push({
      path,
      hunks: [],
      stats: { add: 0, del: 0, equal: 0 },
      error: "Tool does not support preview",
    });
  }

  return { files: out };
}

// ============================================================
// MODAL RENDER
// ============================================================

function ensureStyles() {
  if (document.getElementById("runctx-diff-preview-style")) return;
  const style = document.createElement("style");
  style.id = "runctx-diff-preview-style";
  style.textContent = `
    #${MODAL_ROOT_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483600;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(4px);
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    }
    #${MODAL_ROOT_ID} .rdfx-modal {
      width: min(900px, 92vw);
      height: min(680px, 88vh);
      max-height: 88vh;
      min-height: 0;
      display: flex;
      flex-direction: column;
      background: #111113;
      color: #f4f4f5;
      border: 1px solid #3f3f46;
      border-radius: 12px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.6);
      overflow: hidden;
      font-size: 13px;
    }
    #${MODAL_ROOT_ID} .rdfx-head,
    #${MODAL_ROOT_ID} .rdfx-foot,
    #${MODAL_ROOT_ID} .rdfx-reject-panel {
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      border-bottom: 1px solid #27272a;
      gap: 12px;
    }
    #${MODAL_ROOT_ID} .rdfx-title {
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    #${MODAL_ROOT_ID} .rdfx-sub {
      font-size: 11px;
      color: #a1a1aa;
      margin-top: 2px;
    }
    #${MODAL_ROOT_ID} .rdfx-tool-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(99,102,241,0.14);
      color: #818cf8;
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    #${MODAL_ROOT_ID} .rdfx-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: 12px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      background: #0f0f11;
    }
    #${MODAL_ROOT_ID} .rdfx-summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 16px;
      background: #18181b;
      border-bottom: 1px solid #27272a;
      font-size: 12px;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-summary[hidden] {
      display: none;
    }
    #${MODAL_ROOT_ID} .rdfx-summary-files {
      color: #f4f4f5;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      flex: 1;
    }
    #${MODAL_ROOT_ID} .rdfx-summary-right {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    #${MODAL_ROOT_ID} .rdfx-summary-stats {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      display: flex;
      gap: 10px;
      font-size: 11px;
      align-items: center;
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle-all {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      height: 22px;
      padding: 0 6px;
      border-radius: 4px;
      border: 1px solid #3f3f46;
      background: #111113;
      color: #a1a1aa;
      cursor: pointer;
      line-height: 1;
      transition: all 120ms ease;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle-all:hover {
      color: #f4f4f5;
      border-color: #52525b;
      background: #1f1f23;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle-all svg {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
      pointer-events: none;
      display: block;
    }
    /* Toggle-all: expand icon by default, collapse icon when .is-collapsed */
    #${MODAL_ROOT_ID} .rdfx-toggle-all .rdfx-ico-collapse-all {
      display: none;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle-all.is-collapsed .rdfx-ico-expand-all {
      display: none;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle-all.is-collapsed .rdfx-ico-collapse-all {
      display: block;
    }
    #${MODAL_ROOT_ID} .rdfx-file {
      border: 1px solid #27272a;
      border-radius: 8px;
      overflow: hidden;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-file-head {
      cursor: pointer;
      user-select: none;
    }
    #${MODAL_ROOT_ID} .rdfx-file-head:hover {
      background: #1f1f23;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      color: #71717a;
      transition: transform 120ms ease, color 120ms ease;
    }
    #${MODAL_ROOT_ID} .rdfx-file-head:hover .rdfx-toggle {
      color: #6366f1;
    }
    #${MODAL_ROOT_ID} .rdfx-toggle svg {
      width: 11px;
      height: 11px;
      display: block;
      pointer-events: none;
    }
    #${MODAL_ROOT_ID} .rdfx-file.collapsed .rdfx-toggle {
      transform: rotate(0deg);
    }
    #${MODAL_ROOT_ID} .rdfx-file:not(.collapsed) .rdfx-toggle {
      transform: rotate(90deg);
    }
    #${MODAL_ROOT_ID} .rdfx-file.collapsed .rdfx-diff,
    #${MODAL_ROOT_ID} .rdfx-file.collapsed .rdfx-note,
    #${MODAL_ROOT_ID} .rdfx-file.collapsed .rdfx-more {
      display: none;
    }
    #${MODAL_ROOT_ID} .rdfx-file-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      background: #18181b;
      border-bottom: 1px solid #27272a;
      gap: 10px;
    }
    #${MODAL_ROOT_ID} .rdfx-path-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1;
    }
    #${MODAL_ROOT_ID} .rdfx-path {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      font-size: 12px;
      color: #f4f4f5;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-error-inline {
      color: #fb7185;
    }
    #${MODAL_ROOT_ID} .rdfx-stat {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      font-size: 11px;
      display: flex;
      gap: 8px;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-stat-add { color: #34d399; }
    #${MODAL_ROOT_ID} .rdfx-stat-del { color: #fb7185; }
    #${MODAL_ROOT_ID} .rdfx-new-badge {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 4px;
      background: rgba(16,185,129,0.15);
      color: #34d399;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-weight: 600;
      border: 1px solid rgba(16,185,129,0.3);
    }
    #${MODAL_ROOT_ID} .rdfx-file.is-new {
      border-color: rgba(16,185,129,0.25);
      border-left: 3px solid #10b981;
    }
    #${MODAL_ROOT_ID} .rdfx-file.is-new .rdfx-file-head {
      background: rgba(16,185,129,0.06);
    }
    #${MODAL_ROOT_ID} .rdfx-file.is-error {
      border-color: rgba(244,63,94,0.3);
      border-left: 3px solid #f43f5e;
    }
    #${MODAL_ROOT_ID} .rdfx-file.is-error .rdfx-file-head {
      background: rgba(244,63,94,0.06);
    }
    #${MODAL_ROOT_ID} .rdfx-error {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 14px 14px;
      color: #fb7185;
      font-size: 12px;
      background: rgba(244,63,94,0.07);
      line-height: 1.5;
    }
    #${MODAL_ROOT_ID} .rdfx-error-icon {
      flex-shrink: 0;
      width: 14px;
      height: 14px;
      margin-top: 1px;
      opacity: 0.8;
    }
    #${MODAL_ROOT_ID} .rdfx-empty-diff {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 24px 14px;
      color: #52525b;
      font-size: 12px;
    }
    #${MODAL_ROOT_ID} .rdfx-diff {
      font-family: ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      max-height: 260px;
      overflow: auto;
      background: #0a0a0b;
    }
    #${MODAL_ROOT_ID} .rdfx-gap {
      display: flex;
      flex-direction: column;
      background: #0f0f11;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 4px 12px;
      width: 100%;
      border: none;
      background: rgba(99,102,241,0.08);
      color: #818cf8;
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      font-size: 11px;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-btn:hover {
      background: rgba(99,102,241,0.16);
      color: #a5b4fc;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-btn:disabled {
      cursor: default;
      opacity: 0.6;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-btn:disabled:hover {
      background: rgba(99,102,241,0.08);
      color: #818cf8;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-btn svg {
      width: 12px;
      height: 12px;
      display: block;
      pointer-events: none;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-label {
      pointer-events: none;
    }
    #${MODAL_ROOT_ID} .rdfx-gap-revealed {
      display: flex;
      flex-direction: column;
    }
    #${MODAL_ROOT_ID} .rdfx-more {
      padding: 6px 12px;
      color: #818cf8;
      font-size: 11px;
      font-family: ui-monospace, "JetBrains Mono", Menlo, Monaco, monospace;
      background: rgba(99,102,241,0.08);
      border-top: 1px solid #27272a;
      cursor: pointer;
      text-align: center;
    }
    #${MODAL_ROOT_ID} .rdfx-more:hover {
      background: rgba(99,102,241,0.14);
    }
    #${MODAL_ROOT_ID} .rdfx-line {
      display: flex;
      white-space: pre;
      min-height: 18px;
    }
    #${MODAL_ROOT_ID} .rdfx-ln {
      flex-shrink: 0;
      width: 44px;
      text-align: right;
      padding-right: 10px;
      color: #52525b;
      user-select: none;
    }
    #${MODAL_ROOT_ID} .rdfx-sign {
      flex-shrink: 0;
      width: 16px;
      text-align: center;
      color: #71717a;
      user-select: none;
    }
    #${MODAL_ROOT_ID} .rdfx-text {
      flex: 1;
      padding-right: 12px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    #${MODAL_ROOT_ID} .rdfx-line.add {
      background: rgba(16,185,129,0.12);
      color: #34d399;
    }
    #${MODAL_ROOT_ID} .rdfx-line.del {
      background: rgba(244,63,94,0.12);
      color: #fb7185;
    }
    #${MODAL_ROOT_ID} .rdfx-line.equal {
      color: #a1a1aa;
    }
    #${MODAL_ROOT_ID} .rdfx-hunk-gap {
      text-align: center;
      color: #52525b;
      font-size: 11px;
      padding: 2px 0;
      background: rgba(99,102,241,0.08);
    }
    #${MODAL_ROOT_ID} .rdfx-error {
      padding: 10px 12px;
      color: #fb7185;
      font-size: 12px;
      background: rgba(244,63,94,0.08);
    }
    #${MODAL_ROOT_ID} .rdfx-note {
      padding: 8px 12px;
      color: #f59e0b;
      font-size: 12px;
      background: rgba(245,158,11,0.08);
      border-top: 1px solid #27272a;
    }
    #${MODAL_ROOT_ID} .rdfx-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-top: 1px solid #27272a;
      background: #111113;
    }
    #${MODAL_ROOT_ID} .rdfx-actions {
      display: flex;
      gap: 8px;
    }
    #${MODAL_ROOT_ID} .rdfx-btn {
      padding: 7px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    #${MODAL_ROOT_ID} .rdfx-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-approve {
      background: #6366f1;
      color: #ffffff;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-approve:hover:not(:disabled) {
      background: #4f46e5;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-reject {
      background: transparent;
      color: #f4f4f5;
      border-color: #3f3f46;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-reject:hover:not(:disabled) {
      background: #1f1f23;
      border-color: #52525b;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-ghost {
      background: transparent;
      color: #a1a1aa;
      border-color: transparent;
    }
    #${MODAL_ROOT_ID} .rdfx-btn-ghost:hover:not(:disabled) {
      color: #f4f4f5;
    }
    #${MODAL_ROOT_ID} .rdfx-reject-panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid #27272a;
      background: #18181b;
    }
    #${MODAL_ROOT_ID} .rdfx-reject-panel label {
      font-size: 11px;
      color: #a1a1aa;
    }
    #${MODAL_ROOT_ID} .rdfx-reject-input {
      width: 100%;
      min-height: 60px;
      resize: vertical;
      background: #111113;
      color: #f4f4f5;
      border: 1px solid #3f3f46;
      border-radius: 8px;
      padding: 8px 10px;
      font-family: inherit;
      font-size: 12px;
      box-sizing: border-box;
    }
    #${MODAL_ROOT_ID} .rdfx-reject-input:focus {
      outline: none;
      border-color: #6366f1;
      box-shadow: 0 0 0 2px rgba(99,102,241,0.35);
    }
    #${MODAL_ROOT_ID} .rdfx-reject-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    #${MODAL_ROOT_ID} .rdfx-loading {
      padding: 40px 20px;
      text-align: center;
      color: #a1a1aa;
      font-size: 13px;
    }

    /* ===== Shell command cards ===== */
    #${MODAL_ROOT_ID} .rdfx-shell-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px 0;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      margin: 12px 0 4px;
      border-radius: 8px;
      font-size: 13px;
      line-height: 1.4;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-banner.danger {
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.45);
      color: #fecaca;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-banner.info {
      background: rgba(99, 102, 241, 0.12);
      border: 1px solid rgba(99, 102, 241, 0.4);
      color: #c7d2fe;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-banner svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-card {
      border: 1px solid #3f3f46;
      border-left: 3px solid #22c55e;
      border-radius: 8px;
      overflow: hidden;
      background: #0a0a0a;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-card.danger {
      border-color: rgba(239, 68, 68, 0.55);
      border-left-color: #ef4444;
      border-left-width: 3px;
      box-shadow: 0 0 0 1px rgba(239, 68, 68, 0.1);
    }
    #${MODAL_ROOT_ID} .rdfx-shell-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 12px;
      background: #18181b;
      border-bottom: 1px solid #27272a;
      font-size: 12px;
      color: #a1a1aa;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-index {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #52525b;
      font-size: 11px;
      letter-spacing: 0.3px;
      flex-shrink: 0;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      justify-content: flex-end;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-tag {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.2px;
      line-height: 1.6;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-tag.danger {
      background: rgba(239, 68, 68, 0.18);
      color: #fca5a5;
      border: 1px solid rgba(239, 68, 68, 0.4);
    }
    #${MODAL_ROOT_ID} .rdfx-shell-tag.safe {
      background: rgba(34, 197, 94, 0.1);
      color: #86efac;
      border: 1px solid rgba(34, 197, 94, 0.3);
    }
    #${MODAL_ROOT_ID} .rdfx-shell-tag.mode {
      background: rgba(99, 102, 241, 0.15);
      color: #a5b4fc;
      border: 1px solid rgba(99, 102, 241, 0.35);
    }
    #${MODAL_ROOT_ID} .rdfx-shell-code {
      margin: 0;
      padding: 11px 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12.5px;
      line-height: 1.55;
      color: #e4e4e7;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-prompt {
      color: #22c55e;
      font-weight: 700;
      margin-right: 6px;
      user-select: none;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-card.danger .rdfx-shell-prompt {
      color: #ef4444;
    }
    #${MODAL_ROOT_ID} .rdfx-shell-card.danger .rdfx-shell-code {
      background: rgba(239, 68, 68, 0.04);
    }
    #${MODAL_ROOT_ID} .rdfx-spinner {
      display: inline-block;
      width: 18px;
      height: 18px;
      margin-right: 10px;
      vertical-align: -3px;
      border: 2px solid #3f3f46;
      border-top-color: #6366f1;
      border-radius: 50%;
      animation: rdfx-spin 0.8s linear infinite;
    }
    @keyframes rdfx-spin {
      to { transform: rotate(360deg); }
    }
  `;
  document.head.appendChild(style);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c == null) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

// SVG icon for the expand/collapse caret (matches the Project tab style).
const RDFX_CARET_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';

// SVG for toggle-all: 2-way arrows (matches the Project tab pattern).
const RDFX_ICO_EXPAND_ALL =
  '<svg class="rdfx-ico-expand-all" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';
const RDFX_ICO_COLLAPSE_ALL =
  '<svg class="rdfx-ico-collapse-all" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';

// Max lines rendered initially per file. Beyond this -> show a "See more" button.
// Avoids DOM bloat and layout breakage for very long diffs.
const MAX_VISIBLE_DIFF_LINES = 200;

// Number of context lines kept around each change (like GitHub/VSCode).
// Equal runs far from changes are collapsed into a gap + expand button.
const CONTEXT_LINES = 3;

// Lines added per gap expand click.
const GAP_EXPAND_STEP = 20;

// SVG up/down arrows for the gap expand buttons.
const RDFX_ICO_CHEVRON_UP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>';
const RDFX_ICO_CHEVRON_DOWN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';

// Build a DOM row for one diff line (shared for equal/add/del).
function renderLineRow(line, type) {
  const oldNo = line.oldNo != null ? String(line.oldNo) : "";
  const newNo = line.newNo != null ? String(line.newNo) : "";
  const sign = type === "add" ? "+" : type === "del" ? "-" : " ";
  const lnLabel = type === "add" ? newNo : type === "del" ? oldNo : newNo || oldNo;
  return el("div", { class: `rdfx-line ${type}` }, [
    el("span", { class: "rdfx-ln", text: lnLabel }),
    el("span", { class: "rdfx-sign", text: sign }),
    el("span", { class: "rdfx-text", text: line.text || "" }),
  ]);
}

// Render a 'gap' hunk as two separate expand buttons ↑ (up) and ↓ (down) —
// like GitHub. Each button toggles expansion/collapse on its own side:
//   - ↑ : reveal/collapse lines NEAR the change ABOVE (start of gap).
//   - ↓ : reveal/collapse lines NEAR the change BELOW (end of gap).
//
// `gapState` = { up: number, down: number } — revealed lines per side.
// `gapPosition` = 'top' | 'middle' | 'bottom':
//   - 'top'    (gap at start of file, no change above) -> only ↓ button.
//   - 'bottom' (gap at end of file, no change below) -> only ↑ button.
//   - 'middle' (gap between two changes) -> both ↑ and ↓.
// `quota` = { remaining: number } — shared line budget for the whole file.
// `registry` = { refreshers: Function[] } — refresh callbacks from EVERY gap
//   in the file. When one gap changes the quota, call registry.refreshAll()
//   so other gaps update their label + disabled state (avoid stale state).
function renderGapHunk(gap, gapState, gapPosition, quota, registry) {
  const wrap = el("div", { class: "rdfx-gap" });
  const total = gap.lines.length;

  const canUp = gapPosition !== "top"; // there is a change above
  const canDown = gapPosition !== "bottom"; // there is a change below

  // Container for lines revealed on the TOP side (near the change above).
  const revealedUp = el("div", { class: "rdfx-gap-revealed" });
  // Container for lines revealed on the BOTTOM side (near the change below).
  const revealedDown = el("div", { class: "rdfx-gap-revealed" });

  const labelUp = el("span", { class: "rdfx-gap-label" });
  const labelDown = el("span", { class: "rdfx-gap-label" });

  const btnUp = el("button", { class: "rdfx-gap-btn", type: "button", title: "Expand up" });
  btnUp.innerHTML = RDFX_ICO_CHEVRON_UP;
  btnUp.appendChild(labelUp);

  const btnDown = el("button", { class: "rdfx-gap-btn", type: "button", title: "Expand down" });
  btnDown.innerHTML = RDFX_ICO_CHEVRON_DOWN;
  btnDown.appendChild(labelDown);

  // Compute the actually-hidden line count (excluding revealed up/down).
  const hiddenMiddle = () => total - gapState.up - gapState.down;

  const updateLabels = () => {
    const mid = hiddenMiddle();
    // ↑ button: toggle. If up>0 -> show "Collapse" + currently open count.
    if (canUp) {
      if (gapState.up > 0) {
        labelUp.textContent = `Collapse ${gapState.up} lines`;
        btnUp.title = "Collapse up";
        btnUp.disabled = false;
      } else if (mid <= 0 || quota.remaining <= 0) {
        labelUp.textContent = mid <= 0 ? "No more lines" : "Limit reached";
        btnUp.disabled = true;
      } else {
        const step = Math.min(GAP_EXPAND_STEP, mid, quota.remaining);
        labelUp.textContent = `Expand ${step} up`;
        btnUp.title = "Expand up";
        btnUp.disabled = false;
      }
    }
    // ↓ button: same logic.
    if (canDown) {
      if (gapState.down > 0) {
        labelDown.textContent = `Collapse ${gapState.down} lines`;
        btnDown.title = "Collapse down";
        btnDown.disabled = false;
      } else if (mid <= 0 || quota.remaining <= 0) {
        labelDown.textContent = mid <= 0 ? "No more lines" : "Limit reached";
        btnDown.disabled = true;
      } else {
        const step = Math.min(GAP_EXPAND_STEP, mid, quota.remaining);
        labelDown.textContent = `Expand ${step} down`;
        btnDown.title = "Expand down";
        btnDown.disabled = false;
      }
    }
  };

  // Render the top-revealed lines: first `up` lines of the gap (near the change above).
  const renderUp = () => {
    revealedUp.innerHTML = "";
    if (!canUp || gapState.up <= 0) return;
    const count = Math.min(gapState.up, total);
    for (const line of gap.lines.slice(0, count)) {
      revealedUp.appendChild(renderLineRow(line, "equal"));
    }
  };
  // Render the bottom-revealed lines: last `down` lines of the gap (near the change below).
  const renderDown = () => {
    revealedDown.innerHTML = "";
    if (!canDown || gapState.down <= 0) return;
    const count = Math.min(gapState.down, total);
    for (const line of gap.lines.slice(total - count)) {
      revealedDown.appendChild(renderLineRow(line, "equal"));
    }
  };

  const refresh = () => {
    renderUp();
    renderDown();
    updateLabels();
  };

  // Register this gap's refresh callback with the file-level registry.
  if (registry && Array.isArray(registry.refreshers)) {
    registry.refreshers.push(refresh);
  }

  // Refresh this gap + every other gap in the same file (shared quota).
  const refreshAll = () => {
    if (registry && typeof registry.refreshAll === "function") {
      registry.refreshAll();
    } else {
      refresh();
    }
  };

  btnUp.addEventListener("click", () => {
    if (gapState.up > 0) {
      // Collapse the top side.
      quota.remaining += gapState.up;
      gapState.up = 0;
    } else {
      const mid = hiddenMiddle();
      if (quota.remaining <= 0 || mid <= 0) return;
      const step = Math.min(GAP_EXPAND_STEP, mid, quota.remaining);
      if (step <= 0) return;
      gapState.up += step;
      quota.remaining -= step;
    }
    refreshAll();
  });

  btnDown.addEventListener("click", () => {
    if (gapState.down > 0) {
      quota.remaining += gapState.down;
      gapState.down = 0;
    } else {
      const mid = hiddenMiddle();
      if (quota.remaining <= 0 || mid <= 0) return;
      const step = Math.min(GAP_EXPAND_STEP, mid, quota.remaining);
      if (step <= 0) return;
      gapState.down += step;
      quota.remaining -= step;
    }
    refreshAll();
  });

  // Layout: [↑ button] [up lines] [down lines] [↓ button].
  // - Gap at start of file: only ↓.
  // - Gap at end of file: only ↑.
  if (canUp) wrap.appendChild(btnUp);
  wrap.appendChild(revealedUp);
  wrap.appendChild(revealedDown);
  if (canDown) wrap.appendChild(btnDown);

  refresh();
  return wrap;
}

function renderFileBlock(fileInfo) {
  const headRight = [];
  if (fileInfo.isNew) headRight.push(el("span", { class: "rdfx-new-badge", text: "new file" }));
  if (fileInfo.stats) {
    if (fileInfo.stats.add) {
      headRight.push(el("span", { class: "rdfx-stat-add", text: `+${fileInfo.stats.add}` }));
    }
    if (fileInfo.stats.del) {
      headRight.push(el("span", { class: "rdfx-stat-del", text: `-${fileInfo.stats.del}` }));
    }
  }

  const toggle = el("span", { class: "rdfx-toggle" });
  toggle.innerHTML = RDFX_CARET_SVG;
  const head = el("div", { class: "rdfx-file-head" }, [
    el("div", { class: "rdfx-path-wrap" }, [
      toggle,
      el("span", { class: "rdfx-path", text: fileInfo.path, title: fileInfo.path }),
    ]),
    el("div", { class: "rdfx-stat" }, headRight),
  ]);

  const body = el("div", { class: "rdfx-diff" });

  if (fileInfo.error) {
    const errWrap = el("div", { class: "rdfx-error" });
    const ico = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ico.setAttribute("viewBox", "0 0 24 24");
    ico.setAttribute("fill", "none");
    ico.setAttribute("stroke", "currentColor");
    ico.setAttribute("stroke-width", "2");
    ico.setAttribute("stroke-linecap", "round");
    ico.setAttribute("stroke-linejoin", "round");
    ico.setAttribute("class", "rdfx-error-icon");
    ico.innerHTML =
      '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>';
    errWrap.appendChild(ico);
    errWrap.appendChild(el("span", { text: fileInfo.error }));
    body.appendChild(errWrap);
  } else if (fileInfo.hunks && fileInfo.hunks.length) {
    // Render each hunk: equal/add/del -> lines, gap -> expand button.
    //
    // `quota.remaining` is a per-file shared line budget (including lines
    // revealed through gaps) — prevents exceeding MAX_VISIBLE_DIFF_LINES.
    //
    // gapPosition is derived from the gap's index in the hunks array:
    //   - hunk index 0       -> 'top'
    //   - last hunk          -> 'bottom'
    //   - everything else    -> 'middle'
    const cap = MAX_VISIBLE_DIFF_LINES;
    const quota = { remaining: cap };
    // Registry holds refresh callbacks from every gap in the file. The quota
    // is shared, so when one gap changes, other gaps must update their label
    // + disabled state (avoid a stale 'Limit reached' after another gap
    // collapses).
    const registry = {
      refreshers: [],
      refreshAll: () => {
        for (const fn of registry.refreshers) fn();
      },
    };
    let truncated = false;
    const hunks = fileInfo.hunks;
    for (let idx = 0; idx < hunks.length; idx++) {
      if (truncated) break;
      const hunk = hunks[idx];
      if (hunk.type === "gap") {
        // Per-gap expand state is stored on the hunk object itself (mutable
        // within a single modal render). Resetting on each reopen is fine.
        if (!hunk._gapState) hunk._gapState = { up: 0, down: 0 };
        const gapPosition = idx === 0 ? "top" : idx === hunks.length - 1 ? "bottom" : "middle";
        body.appendChild(renderGapHunk(hunk, hunk._gapState, gapPosition, quota, registry));
        continue;
      }
      for (const line of hunk.lines) {
        if (quota.remaining <= 0) {
          truncated = true;
          break;
        }
        body.appendChild(renderLineRow(line, hunk.type));
        quota.remaining--;
      }
    }
    if (truncated) {
      body.appendChild(
        el("div", {
          class: "rdfx-more",
          text: `Diff too large — showing first ${cap} lines. Approve to apply fully.`,
        })
      );
    }
  } else {
    body.appendChild(el("div", { class: "rdfx-empty-diff", text: "No changes detected" }));
  }

  const wrapperClass = fileInfo.isNew
    ? "rdfx-file is-new"
    : fileInfo.error
      ? "rdfx-file is-error"
      : "rdfx-file";
  const wrapper = el("div", { class: wrapperClass }, [head, body]);
  if (fileInfo.note) {
    wrapper.appendChild(el("div", { class: "rdfx-note", text: fileInfo.note }));
  }

  // Click the header to collapse/expand (skips clicks on the more button).
  head.addEventListener("click", () => {
    wrapper.classList.toggle("collapsed");
    // Keep the toggle-all button icon/tooltip in sync with what is rendered.
    const root = wrapper.closest(`#${MODAL_ROOT_ID}`);
    const toggleAllBtn = root?.querySelector(".rdfx-toggle-all");
    if (toggleAllBtn) {
      const fileEls = Array.from(root.querySelectorAll(".rdfx-file"));
      const anyCollapsed = fileEls.some((f) => f.classList.contains("collapsed"));
      toggleAllBtn.classList.toggle("is-collapsed", !anyCollapsed);
      toggleAllBtn.title = anyCollapsed ? "Expand all" : "Collapse all";
    }
  });

  return wrapper;
}

// Render the summary CONTENT (without a wrapper) into an existing summaryBar.
// summaryBar is a fixed toolbar outside the scroll area -> update in place.
//
// `body` is passed in so the "Expand/Collapse all" button can control the
// .rdfx-file elements inside.
function renderSummaryInto(summaryBar, body, files) {
  let totalAdd = 0;
  let totalDel = 0;
  let errCount = 0;
  for (const f of files) {
    if (f.error) errCount++;
    if (f.stats) {
      totalAdd += f.stats.add || 0;
      totalDel += f.stats.del || 0;
    }
  }

  const stats = [];
  if (totalAdd) stats.push(el("span", { class: "rdfx-stat-add", text: `+${totalAdd}` }));
  if (totalDel) stats.push(el("span", { class: "rdfx-stat-del", text: `-${totalDel}` }));
  if (errCount)
    stats.push(
      el("span", {
        class: "rdfx-error-inline",
        text: `${errCount} error${errCount > 1 ? "s" : ""}`,
      })
    );

  // Toggle-all button: swap the expand/collapse icon by state.
  // By default files are expanded -> show the "collapse all" icon.
  const toggleAllBtn = el("button", {
    class: "rdfx-toggle-all is-collapsed",
    type: "button",
    title: "Collapse all",
  });
  toggleAllBtn.innerHTML = RDFX_ICO_EXPAND_ALL + RDFX_ICO_COLLAPSE_ALL;

  toggleAllBtn.addEventListener("click", () => {
    const fileEls = Array.from(body.querySelectorAll(".rdfx-file"));
    if (!fileEls.length) return;
    // If any file is collapsed -> expand all; if all are expanded -> collapse all.
    const anyCollapsed = fileEls.some((f) => f.classList.contains("collapsed"));
    const collapseAll = !anyCollapsed;
    for (const f of fileEls) {
      f.classList.toggle("collapsed", collapseAll);
    }
    // After toggling: all expanded => next action is collapse (show collapse icon),
    // otherwise => next action is expand (show expand icon).
    toggleAllBtn.classList.toggle("is-collapsed", !collapseAll);
    toggleAllBtn.title = collapseAll ? "Expand all" : "Collapse all";
  });

  summaryBar.innerHTML = "";
  summaryBar.appendChild(
    el("div", {
      class: "rdfx-summary-files",
      text: `${files.length} file${files.length > 1 ? "s" : ""} changed`,
    })
  );
  summaryBar.appendChild(
    el("div", { class: "rdfx-summary-right" }, [
      el("div", { class: "rdfx-summary-stats" }, stats),
      toggleAllBtn,
    ])
  );
  summaryBar.hidden = false;
}

// ============================================================
// SHELL COMMANDS RENDER
// ============================================================
// Separate layout for the shell tool: does NOT use the file-diff frame.
// Each command is a terminal card with a "$" prompt, a warning badge (red)
// if dangerous, and a mode badge (sequential/parallel).

const RDFX_ICO_WARN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

function renderShellBody(body, result) {
  const commands = Array.isArray(result.shellCommands) ? result.shellCommands : [];
  const mode = result.shellMode || "sequential";

  if (!commands.length) {
    body.appendChild(el("div", { class: "rdfx-loading", text: "(no commands)" }));
    return;
  }

  const anyDanger = commands.some((c) => c.dangerous);

  // Banner only shows when a dangerous command is present — safe payloads do not need one.
  if (anyDanger) {
    const dangerCount = commands.filter((c) => c.dangerous).length;
    const banner = el("div", { class: "rdfx-shell-banner danger" });
    banner.innerHTML = RDFX_ICO_WARN;
    banner.appendChild(
      el("span", {
        text: `${dangerCount} of ${commands.length} command${commands.length > 1 ? "s" : ""} flagged as potentially destructive.`,
      })
    );
    body.appendChild(banner);
  }

  const list = el("div", { class: "rdfx-shell-list" });

  for (const cmd of commands) {
    const card = el("div", {
      class: `rdfx-shell-card${cmd.dangerous ? " danger" : ""}`,
    });

    // Head: index on the left, tags on the right.
    const tags = [];
    for (const reason of cmd.reasons) {
      tags.push(el("span", { class: "rdfx-shell-tag danger", text: reason }));
    }
    if (!cmd.dangerous) {
      tags.push(el("span", { class: "rdfx-shell-tag safe", text: "safe" }));
    }
    if (mode === "parallel") {
      tags.push(el("span", { class: "rdfx-shell-tag mode", text: "parallel" }));
    }

    const head = el("div", { class: "rdfx-shell-card-head" }, [
      el("span", {
        class: "rdfx-shell-index",
        text: `#${cmd.index + 1}`,
      }),
      el("div", { class: "rdfx-shell-tags" }, tags),
    ]);
    card.appendChild(head);

    // Body: terminal code block.
    const code = el("pre", { class: "rdfx-shell-code" });
    const prompt = el("span", { class: "rdfx-shell-prompt", text: "$" });
    code.appendChild(prompt);
    code.appendChild(document.createTextNode(" " + (cmd.text || "")));
    card.appendChild(code);

    list.appendChild(card);
  }

  body.appendChild(list);
}

// Render the file list into body (WITHOUT summary).
function renderBodyContent(body, files) {
  body.innerHTML = "";
  if (!files.length) {
    body.appendChild(el("div", { class: "rdfx-loading", text: "(no files to display)" }));
    return;
  }
  for (const f of files) {
    body.appendChild(renderFileBlock(f));
  }
}

function removeModal() {
  const existing = document.getElementById(MODAL_ROOT_ID);
  if (existing) existing.remove();
}

// ============================================================
// PUBLIC: showDiffPreview
// ============================================================

function showDiffPreview({ parsed, onApprove, onReject }) {
  return new Promise((resolve) => {
    ensureStyles();
    removeModal();

    const tool = window.__RUNCTX__.PayloadDetector.getPayloadOp(parsed) || parsed.type || "replace";

    const root = el("div", { id: MODAL_ROOT_ID });
    const modal = el("div", { class: "rdfx-modal" });

    // Header — subtitle changes with the tool so it is clear what is being reviewed.
    const isShell = tool === "shell";
    const titleText = isShell ? "Review shell commands" : "Review changes";
    const subText = isShell
      ? "These commands will run in your shell after you approve"
      : "Review the diff before applying to your project";

    const head = el("div", { class: "rdfx-head" }, [
      el("div", {}, [
        el("div", { class: "rdfx-title", text: titleText }),
        el("div", { class: "rdfx-sub", text: subText }),
      ]),
      el("span", { class: "rdfx-tool-badge", text: tool }),
    ]);
    modal.appendChild(head);

    // Summary bar: fixed toolbar between header and body (NOT inside the
    // scroll area) -> the user can scroll freely and the summary is never
    // hidden by file content. Hidden while loading.
    const summaryBar = el("div", { class: "rdfx-summary", hidden: "true" });
    modal.appendChild(summaryBar);

    // Body: loading state first
    const body = el("div", { class: "rdfx-body" });
    body.appendChild(
      el("div", { class: "rdfx-loading" }, [
        el("span", { class: "rdfx-spinner" }),
        el("span", { text: isShell ? "Analyzing commands..." : "Computing diff..." }),
      ])
    );
    modal.appendChild(body);

    // Footer (enabled once the diff finishes)
    const approveBtn = el("button", {
      class: "rdfx-btn rdfx-btn-approve",
      type: "button",
      disabled: "true",
      text: "Approve",
    });
    const rejectBtn = el("button", {
      class: "rdfx-btn rdfx-btn-reject",
      type: "button",
      disabled: "true",
      text: "Reject",
    });

    const foot = el("div", { class: "rdfx-foot" }, [
      el("div", { class: "rdfx-sub", text: "ESC = silent reject" }),
      el("div", { class: "rdfx-actions" }, [rejectBtn, approveBtn]),
    ]);
    modal.appendChild(foot);

    root.appendChild(modal);
    document.body.appendChild(root);

    // -------- Reject panel (inline, hidden by default) --------
    let rejectPanel = null;
    let settled = false;
    let observer = null;

    // Clean up every listener/observer attached to this modal. Idempotent.
    function cleanupModalResources() {
      try {
        document.removeEventListener("keydown", onKey, true);
      } catch {}
      if (observer) {
        try {
          observer.disconnect();
        } catch {}
        observer = null;
      }
    }

    function settle(kind, reason = "") {
      if (settled) return;
      settled = true;
      cleanupModalResources();
      removeModal();
      if (kind === "approve") {
        try {
          onApprove && onApprove();
        } catch (e) {
          window.__RUNCTX__?.Logger?.error?.("diff-preview onApprove error", e);
        }
      } else {
        try {
          onReject && onReject(reason);
        } catch (e) {
          window.__RUNCTX__?.Logger?.error?.("diff-preview onReject error", e);
        }
      }
      resolve();
    }

    function openRejectPanel() {
      if (rejectPanel) return;
      rejectPanel = el("div", { class: "rdfx-reject-panel" });
      const label = el("label", {
        text: "Rejection reason (optional) — you can leave it empty; the payload is still marked as handled.",
      });
      const textarea = el("textarea", {
        class: "rdfx-reject-input",
        placeholder: "e.g. diff is too broad, needs review, wrong file...",
      });
      const confirmBtn = el("button", {
        class: "rdfx-btn rdfx-btn-reject",
        type: "button",
        text: "Confirm rejection",
      });
      const cancelBtn = el("button", {
        class: "rdfx-btn rdfx-btn-ghost",
        type: "button",
        text: "Back",
      });

      const actions = el("div", { class: "rdfx-reject-actions" }, [cancelBtn, confirmBtn]);
      rejectPanel.appendChild(label);
      rejectPanel.appendChild(textarea);
      rejectPanel.appendChild(actions);
      modal.appendChild(rejectPanel);
      textarea.focus();

      cancelBtn.addEventListener("click", () => {
        rejectPanel.remove();
        rejectPanel = null;
      });
      confirmBtn.addEventListener("click", () => {
        settle("reject", textarea.value.trim());
      });
      textarea.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          rejectPanel.remove();
          rejectPanel = null;
        }
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          settle("reject", textarea.value.trim());
        }
      });
    }

    rejectBtn.addEventListener("click", openRejectPanel);
    approveBtn.addEventListener("click", () => settle("approve"));

    // ESC = silent reject (only when no reject panel is open)
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (rejectPanel) return; // the reject panel handles it
        e.preventDefault();
        settle("reject", "");
      }
    };
    document.addEventListener("keydown", onKey, true);

    // Cleanup listener when the modal is removed externally (e.g. context
    // invalidated, or another modal from the same system is triggered).
    observer = new MutationObserver(() => {
      if (!document.getElementById(MODAL_ROOT_ID)) {
        if (!settled) {
          settled = true;
          cleanupModalResources();
          // Modal removed externally -> treat as a silent reject so the payload does not hang
          try {
            onReject && onReject("");
          } catch {}
          resolve();
        } else {
          // settle() already ran and cleaned up; just ensure the observer disconnects.
          cleanupModalResources();
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // -------- Compute the diff asynchronously and render --------
    (async () => {
      let result;
      try {
        result = await computeDiffForPayload(parsed);
      } catch (e) {
        result = {
          files: [
            {
              path: "(error)",
              hunks: [],
              stats: { add: 0, del: 0, equal: 0 },
              error: String(e?.message || e),
            },
          ],
        };
      }

      // If the modal was removed during compute -> bail out.
      if (!document.getElementById(MODAL_ROOT_ID)) return;

      if (tool === "shell") {
        // Shell: separate layout (banner + command cards); no summary bar.
        renderShellBody(body, result);
        summaryBar.hidden = true;
      } else {
        // replace/write: file diff as before.
        renderBodyContent(body, result.files);
        if (result.files.length) {
          renderSummaryInto(summaryBar, body, result.files);
        } else {
          summaryBar.hidden = true;
        }
      }

      approveBtn.disabled = false;
      rejectBtn.disabled = false;
    })();
  });
}

window.__RUNCTX__.DiffPreviewModal = {
  MODAL_ROOT_ID,
  isDiffPreviewEnabled,
  refreshDiffPreviewSetting,
  showDiffPreview,
  computeDiffForPayload,
  isDangerousShellPayload,
  analyzeShellPayload,
};
