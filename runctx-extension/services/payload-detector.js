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
  const selectors = ['[data-message-author-role="assistant"]', ".font-claude-response"];

  const messages = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
  return messages.at(-1) || null;
}

function getCodeBlocks() {
  const latestAssistantMessage = getLatestAssistantMessage();
  const root = latestAssistantMessage || document;

  return Array.from(root.querySelectorAll("pre code, pre"))
    .filter((node) => isAssistantOwnedBlock(node))
    .map((node) =>
      window.RunctxBridge.HashUtils.cleanCodeBlock(node.innerText || node.textContent || "")
    )
    .filter(Boolean);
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
