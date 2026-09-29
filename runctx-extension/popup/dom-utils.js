/* eslint-disable no-unused-vars -- exported as globals for project.js/terminal.js */
// ============================================================
// DOM UTILS — shared popup helpers
// ============================================================
// Small pure helpers used by multiple popup modules. Kept in one place so
// the escaping rules stay identical everywhere (a divergent copy is a latent
// XSS bug). Loaded before its consumers in popup.html.

// Escape a string for safe insertion into HTML text or a quoted attribute.
// Escapes all 5 HTML-significant chars, including the single quote, so the
// result is safe in both "double" and 'single' quoted attributes.
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Escape regex special chars so user input can be embedded into a RegExp
// literal safely (used to build case-insensitive highlight matchers).
function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
