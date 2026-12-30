window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// PAYLOAD DETECTOR
// ============================================================
// Pure detection logic: scan code blocks in latest assistant message
// and pick the latest runctx payload.

// Key that carries the action name in a payload: {"id": 1, "op": "shell", ...}.
// "tool" is avoided on purpose (collides with models' native function-calling vocabulary).
// The real names are configurable: see runctx/payload_schema.json.
// External key / action names come from runctx/payload_schema.json (generated into
// services/payload-schema.js by sync-prompts.py, loaded before this file). Internal code
// always uses the canonical names: op, shell|read|replace|write|switch, commands, files, mode.
const PAYLOAD_SCHEMA = window.__RUNCTX__.PayloadSchema || {
  keys: { op: "op", mode: "mode", commands: "commands", files: "files", maxLines: "maxLines" },
  item_keys: {
    path: "path",
    start: "start",
    end: "end",
    search: "search",
    replace: "replace",
    content: "content",
  },
  ops: { shell: "shell", read: "read", replace: "replace", write: "write", switch: "switch" },
  modes: { sequential: "sequential", parallel: "parallel" },
};

// Name of the key that carries the action in the payload the AI writes (e.g. "action").
const PAYLOAD_KEY = PAYLOAD_SCHEMA.keys.op;
// canonical action -> name the AI writes
const OP_TO_EXTERNAL = PAYLOAD_SCHEMA.ops;

function invertMap(map) {
  const out = Object.create(null);
  for (const [canonical, external] of Object.entries(map || {})) out[external] = canonical;
  return out;
}
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const TOP_REV = invertMap({ ...PAYLOAD_SCHEMA.keys, path: PAYLOAD_SCHEMA.item_keys.path });
const ITEM_REV = invertMap(PAYLOAD_SCHEMA.item_keys);
const MODE_REV = invertMap(PAYLOAD_SCHEMA.modes);
const EXTERNAL_TO_OP = invertMap(PAYLOAD_SCHEMA.ops);

// Rename keys to canonical names; drop a canonical name that is no longer an external one
// (e.g. a legacy "op"/"commands" after the schema renamed them).
function renameKeys(obj, rev) {
  const canonicalNames = new Set(Object.values(rev));
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (hasOwn(rev, key)) out[rev[key]] = value;
    else if (!canonicalNames.has(key)) out[key] = value;
  }
  return out;
}

// External payload -> canonical payload (same contract as runctx/schema.py::normalize_payload).
// Unknown action => op undefined. Non-objects are returned untouched.
function normalizePayload(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return parsed;
  const out = renameKeys(parsed, TOP_REV);
  const rawOp = parsed[PAYLOAD_KEY];
  if (typeof rawOp === "string") {
    out.op = hasOwn(EXTERNAL_TO_OP, rawOp) ? EXTERNAL_TO_OP[rawOp] : undefined;
  }
  if (typeof out.mode === "string" && hasOwn(MODE_REV, out.mode)) out.mode = MODE_REV[out.mode];
  if (Array.isArray(out.files)) {
    out.files = out.files.map((item) =>
      item && typeof item === "object" && !Array.isArray(item) ? renameKeys(item, ITEM_REV) : item
    );
  }
  return out;
}

function getPayloadOp(parsed) {
  // Returns the CANONICAL action (shell|read|replace|write|switch), whatever the AI wrote.
  return parsed && typeof parsed === "object" ? normalizePayload(parsed).op : undefined;
}

const RUNCTX_TOOLS = ["shell", "read", "replace", "write"];

// Special payload types registered by feature modules (e.g. "switch" from
// the multi-agent workflow). Modules push their type here at load time, so
// detection is pluggable and the core detector does not need to know about
// specific features.
const RUNCTX_SPECIAL_TYPES = [];

function hasRunctxToolDeclaration(payload) {
  // Check for tool-based payload (plus any registered special types)
  const allTools = [...RUNCTX_TOOLS, ...RUNCTX_SPECIAL_TYPES];
  const hasTool = allTools.some((canonicalTool) => {
    const tool = OP_TO_EXTERNAL[canonicalTool] || canonicalTool;
    const jsonToolWithSpace = `"${PAYLOAD_KEY}": "${tool}"`;
    const jsonToolNoSpace = `"${PAYLOAD_KEY}":"${tool}"`;
    const singleQuoteToolWithSpace = `'${PAYLOAD_KEY}': '${tool}'`;
    const singleQuoteToolNoSpace = `'${PAYLOAD_KEY}':'${tool}'`;
    const yamlTool = new RegExp(`^${PAYLOAD_KEY}:\\s*${tool}\\s*$`, "m");

    return (
      payload.includes(jsonToolWithSpace) ||
      payload.includes(jsonToolNoSpace) ||
      payload.includes(singleQuoteToolWithSpace) ||
      payload.includes(singleQuoteToolNoSpace) ||
      yamlTool.test(payload)
    );
  });

  // Check for "type": "<special>" payloads (e.g. switch). Empty when no
  // module registered a special type — the some() below then returns false.
  const hasSpecial = RUNCTX_SPECIAL_TYPES.some((type) => {
    const jsonTypeWithSpace = `"type": "${type}"`;
    const jsonTypeNoSpace = `"type":"${type}"`;
    const singleQuoteTypeWithSpace = `'type': '${type}'`;
    const singleQuoteTypeNoSpace = `'type':'${type}'`;
    const yamlType = new RegExp(`^type:\\s*${type}\\s*$`, "m");

    return (
      payload.includes(jsonTypeWithSpace) ||
      payload.includes(jsonTypeNoSpace) ||
      payload.includes(singleQuoteTypeWithSpace) ||
      payload.includes(singleQuoteTypeNoSpace) ||
      yamlType.test(payload)
    );
  });

  return hasTool || hasSpecial;
}

function looksLikeRunctxPayload(text) {
  const payload = window.__RUNCTX__.HashUtils.cleanCodeBlock(text);
  if (!payload) return false;
  if (!(
    payload.includes(`"${PAYLOAD_KEY}"`) ||
    payload.includes(`'${PAYLOAD_KEY}'`) ||
    new RegExp(`^${PAYLOAD_KEY}:\\s*`, "m").test(payload) ||
    payload.includes('"type"') ||
    payload.includes("'type'") ||
    /^type:\\s*/m.test(payload)
  ))
    return false;
  return hasRunctxToolDeclaration(payload);
}

function isAssistantOwnedBlock(node) {
  const message = node.closest("[data-message-author-role]");
  if (message) return message.getAttribute("data-message-author-role") === "assistant";

  const claudeMessage = node.closest(".font-claude-response");
  if (claudeMessage) return true;

  return true;
}

function getLatestAssistantMessage() {
  const selectors = [
    // ChatGPT
    '[data-message-author-role="assistant"]',
    // Claude
    ".font-claude-response",
    // Kimi (kimi.ai / kimi.com)
    '[data-role="assistant"]',
    '[class*="segment-assistant"]',
    '[class*="chat-content-item-assistant"]',
    // HuggingFace Chat (huggingface.co/chat)
    '[data-message-author-role="assistant"]',
    ".message-assistant",
    '[class*="assistant-message"]',
    // Qwen (chat.qwen.ai) - try several common wrappers
    '[data-message-role="assistant"]',
    '[class*="assistant-message"]',
    '[class*="assistant"]',
    ".qwen-markdown",
    ".markdown-body",
  ];

  const messages = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
  return messages.at(-1) || null;
}

// Extract text from a Monaco-rendered code block (Qwen).
// Monaco renders each line as a <div class="view-line"> inside .view-lines.
function extractMonacoCodeText(container) {
  const lineNodes = container.querySelectorAll(".view-line");
  if (!lineNodes.length) return "";
  return Array.from(lineNodes)
    .map((line) => (line.innerText || line.textContent || "").replace(/\u00a0/g, " "))
    .join("\n");
}

// Extract text from a CodeMirror 6 code block (Z.ai / others).
// CodeMirror renders each line as a <div class="cm-line"> inside .cm-content.
function extractCodeMirrorText(container) {
  const lineNodes = container.querySelectorAll(".cm-line");
  if (!lineNodes.length) return "";
  return Array.from(lineNodes)
    .map((line) => (line.innerText || line.textContent || "").replace(/\u00a0/g, " "))
    .join("\n");
}

// Some models write prose right after the closing fence ("```Next I will..."), so the
// block never closes and swallows that text. Cut at the leaked fence, but only when
// what comes before it is valid JSON on its own.
function trimLeakedFence(text) {
  if (!text || !text.startsWith("{")) return text;
  for (let i = text.indexOf("```"); i !== -1; i = text.indexOf("```", i + 1)) {
    const head = text.slice(0, i).trim();
    if (isParseableJson(head)) return head;
  }
  return text;
}

function getCodeBlocks() {
  // Always scan the WHOLE document. Relying on an "assistant message" root is
  // fragile: Qwen/DeepSeek wrappers change, and a wrong root hides new payloads
  // (exactly the "only first payload copied" bug). Document-wide scan + hash
  // dedup downstream is safe because we only pick blocks that declare a
  // runctx tool.
  const blocks = [];

  const seen = new Set();
  const pushBlock = (raw) => {
    const text = trimLeakedFence(raw);
    if (!text) return;
    if (seen.has(text)) return;
    seen.add(text);
    blocks.push(text);
  };

  // Standard markdown code blocks (ChatGPT / Claude / Gemini)
  // Skip a <pre> that already contains a <code> — the inner <code> node is
  // pushed separately below, so we avoid double-pushing the same block.
  // AI Studio: long chats make a document-wide innerText scan very slow (it forces
  // layout), so read only the last 2 model turns and use textContent.
  const isAiStudio = globalThis.location?.hostname === "aistudio.google.com";
  const preNodes = isAiStudio
    ? Array.from(document.querySelectorAll("ms-chat-turn.agent-turn"))
        .slice(-2)
        .flatMap((turn) => Array.from(turn.querySelectorAll("pre code, pre")))
    : Array.from(document.querySelectorAll("pre code, pre"));

  preNodes
    .filter((node) => isAssistantOwnedBlock(node))
    .filter((node) => !(node.tagName === "PRE" && node.querySelector("code")))
    .forEach((node) => {
      pushBlock(
        window.__RUNCTX__.HashUtils.cleanCodeBlock(
          (!isAiStudio && node.innerText) || node.textContent || ""
        )
      );
    });

  // Qwen Monaco-rendered code blocks
  Array.from(document.querySelectorAll(".qwen-markdown-code-body")).forEach((node) => {
    pushBlock(window.__RUNCTX__.HashUtils.cleanCodeBlock(extractMonacoCodeText(node)));
  });

  // Z.ai CodeMirror-rendered code blocks
  Array.from(document.querySelectorAll(".cm-editor")).forEach((node) => {
    pushBlock(window.__RUNCTX__.HashUtils.cleanCodeBlock(extractCodeMirrorText(node)));
  });

  // Duck.ai (streamdown) code blocks: <div data-streamdown="code-block-body">
  // wraps a <pre><code> where each line is a <span class="block">.
  // innerText of the <code> preserves the newlines, so we can read it directly.
  Array.from(document.querySelectorAll('[data-streamdown="code-block-body"]')).forEach((node) => {
    const code = node.querySelector("pre code") || node.querySelector("code") || node;
    pushBlock(window.__RUNCTX__.HashUtils.cleanCodeBlock(code.innerText || ""));
  });

  // Arena.ai (shiki) code blocks: <pre class="shiki shiki-code-block"><code>.
  // Each line is a <span class="line">. Reconstruct text from the line spans
  // to be robust against innerText quirks with pre-wrap + shiki markup.
  Array.from(document.querySelectorAll("pre.shiki-code-block, pre.shiki")).forEach((node) => {
    const code = node.querySelector("code") || node;
    const lineNodes = code.querySelectorAll("span.line");
    let text;
    if (lineNodes.length) {
      text = Array.from(lineNodes)
        .map((line) => (line.innerText || line.textContent || "").replace(/\u00a0/g, " "))
        .join("\n");
    } else {
      text = code.innerText || code.textContent || "";
    }
    pushBlock(window.__RUNCTX__.HashUtils.cleanCodeBlock(text));
  });

  // Adapters whose site can hide code from the DOM supply those blocks themselves.
  Object.values(window.__RUNCTX__.AppAdapters || {})
    .filter((adapter) => adapter.getCodeBlocks && adapter.matches())
    .forEach((adapter) => adapter.getCodeBlocks().forEach(pushBlock));

  return blocks;
}

function getPayloadId(payload) {
  try {
    const parsed = JSON.parse(payload);
    if (parsed.id) {
      return String(parsed.id);
    }
  } catch {}
  return null;
}

function isParseableJson(text) {
  if (!text) return false;
  const trimmed = text.trim();
  // Only require JSON validity for JSON-shaped payloads (start with "{").
  // YAML payloads start with a key, so they are left to looksLikeRunctxPayload.
  if (!trimmed.startsWith("{")) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

function getLastPayloadBlock() {
  const blocks = getCodeBlocks();

  // Collect every block that is a valid runctx payload, together with its id.
  // Arena-style sites render TWO side-by-side model answers, and the DOM order
  // of those columns is not stable (lazy render / portals). Picking "the last
  // block in DOM" then returns the wrong (older) payload and the watcher goes
  // silent because its hash already matched. Instead pick the payload with the
  // HIGHEST id — ids are timestamps, so the largest one is always the newest.
  let best = null;
  let bestId = -Infinity;
  let fallback = null;

  for (const block of blocks) {
    if (!looksLikeRunctxPayload(block)) continue;

    const trimmed = block.trim();
    // If it looks like JSON (starts with "{"), it MUST parse — this rejects
    // echo fragments like `{...}\n\n[ENV: shell=Zsh]` that are conversation
    // text, not a fresh runctx payload.
    if (trimmed.startsWith("{") && !isParseableJson(trimmed)) continue;

    if (!fallback) fallback = block;

    const id = getPayloadId(block);
    const numericId = id !== null && /^\d+$/.test(id) ? Number(id) : null;

    if (numericId !== null) {
      if (numericId > bestId) {
        bestId = numericId;
        best = block;
      }
    }
  }

  return best || fallback;
}

window.__RUNCTX__.PayloadDetector = {
  hasRunctxToolDeclaration,
  looksLikeRunctxPayload,
  isAssistantOwnedBlock,
  getLatestAssistantMessage,
  getCodeBlocks,
  getPayloadId,
  getLastPayloadBlock,
  PAYLOAD_KEY,
  getPayloadOp,
  normalizePayload,

  // Feature modules (e.g. the multi-agent switch workflow) call this at load
  // time to register their payload type so detection picks it up. The
  // Community split removes the caller, leaving the list empty.
  registerSpecialType(type) {
    if (typeof type === "string" && type && !RUNCTX_SPECIAL_TYPES.includes(type)) {
      RUNCTX_SPECIAL_TYPES.push(type);
    }
  },
};
