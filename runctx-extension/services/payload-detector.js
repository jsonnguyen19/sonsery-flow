window.RunctxBridge = window.RunctxBridge || {};

// ============================================================
// PAYLOAD DETECTOR
// ============================================================
// Pure detection logic: scan code blocks in latest assistant message
// and pick the latest runctx payload.

const RUNCTX_TOOLS = ["shell", "read", "replace", "write"];
const RUNCTX_SPECIAL_TYPES = ["switch"];

function hasRunctxToolDeclaration(payload) {
  // Check for tool-based payload (including switch)
  const allTools = [...RUNCTX_TOOLS, "switch"];
  const hasTool = allTools.some((tool) => {
    const jsonToolWithSpace = `"tool": "${tool}"`;
    const jsonToolNoSpace = `"tool":"${tool}"`;
    const singleQuoteToolWithSpace = `'tool': '${tool}'`;
    const singleQuoteToolNoSpace = `'tool':'${tool}'`;
    const yamlTool = new RegExp(`^tool:\\s*${tool}\\s*$`, "m");

    return (
      payload.includes(jsonToolWithSpace) ||
      payload.includes(jsonToolNoSpace) ||
      payload.includes(singleQuoteToolWithSpace) ||
      payload.includes(singleQuoteToolNoSpace) ||
      yamlTool.test(payload)
    );
  });

  // Check for special types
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
  const payload = window.RunctxBridge.HashUtils.cleanCodeBlock(text);
  if (!payload) return false;
  if (!(
    payload.includes('"tool"') ||
    payload.includes("'tool'") ||
    /^tool:\\s*/m.test(payload) ||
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

function getCodeBlocks() {
  // Always scan the WHOLE document. Relying on an "assistant message" root is
  // fragile: Qwen/DeepSeek wrappers change, and a wrong root hides new payloads
  // (exactly the "only first payload copied" bug). Document-wide scan + hash
  // dedup downstream is safe because we only pick blocks that declare a
  // runctx tool.
  const blocks = [];

  const seen = new Set();
  const pushBlock = (text) => {
    if (!text) return;
    if (seen.has(text)) return;
    seen.add(text);
    blocks.push(text);
  };

  // Standard markdown code blocks (ChatGPT / Claude / Gemini)
  Array.from(document.querySelectorAll("pre code, pre"))
    .filter((node) => isAssistantOwnedBlock(node))
    .forEach((node) => {
      pushBlock(
        window.RunctxBridge.HashUtils.cleanCodeBlock(node.innerText || node.textContent || "")
      );
    });

  // Qwen Monaco-rendered code blocks
  Array.from(document.querySelectorAll(".qwen-markdown-code-body")).forEach((node) => {
    pushBlock(window.RunctxBridge.HashUtils.cleanCodeBlock(extractMonacoCodeText(node)));
  });

  // Z.ai CodeMirror-rendered code blocks
  Array.from(document.querySelectorAll(".cm-editor")).forEach((node) => {
    pushBlock(window.RunctxBridge.HashUtils.cleanCodeBlock(extractCodeMirrorText(node)));
  });

  // Duck.ai (streamdown) code blocks: <div data-streamdown="code-block-body">
  // wraps a <pre><code> where each line is a <span class="block">.
  // innerText of the <code> preserves the newlines, so we can read it directly.
  Array.from(document.querySelectorAll('[data-streamdown="code-block-body"]')).forEach((node) => {
    const code = node.querySelector("pre code") || node.querySelector("code") || node;
    pushBlock(window.RunctxBridge.HashUtils.cleanCodeBlock(code.innerText || ""));
  });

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

function getLastPayloadBlock() {
  const blocks = getCodeBlocks();
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
  }
  return null;
}

window.RunctxBridge.PayloadDetector = {
  hasRunctxToolDeclaration,
  looksLikeRunctxPayload,
  isAssistantOwnedBlock,
  getLatestAssistantMessage,
  getCodeBlocks,
  getPayloadId,
  getLastPayloadBlock,
};
