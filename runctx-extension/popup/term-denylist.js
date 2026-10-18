// ============================================================
// TERM DENYLIST — block obvious destructive commands in the popup
// ============================================================
// This is a UI-side guard, NOT a security boundary. The backend still
// enforces workspace jail + token + rate limit; this layer only stops
// the user from firing a command they almost certainly did not mean to
// run from an AI-side prompt.
//
// Exposed as window.__RUNCTX_TERM_DENYLIST__ = { checkCommand(cmd) }.
// checkCommand returns:
//   { blocked: false }
//   { blocked: true, pattern: <source>, reason: <human label> }
//
// The test file (__tests__/term-denylist.test.js) imports this module by
// reading the file + vm, same pattern as license.test.js.

(function () {
  "use strict";

  // Each entry: { re: RegExp, reason: string }.
  // Keep the regexes ASCII-friendly so they behave the same across locales.
  // Anchors are deliberately loose: we WANT false positives (a modal is
  // cheap; running `rm -rf /` is not).
  const PATTERNS = [
    { re: /\brm\s+-rf\b/i, reason: "recursive force delete (rm -rf)" },
    { re: /\bsudo\b/i, reason: "privilege escalation (sudo)" },
    { re: /\bchmod\s+777\b/i, reason: "world-writable permissions (chmod 777)" },
    { re: /\bdd\b[^\n]*\bof\s*=\s*\/dev\//i, reason: "raw device write (dd of=/dev/…)" },
    { re: /\bmkfs\b/i, reason: "filesystem format (mkfs)" },
    // Fork bomb:  :(){ :|:& };:   (tolerate whitespace variants)
    { re: /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, reason: "fork bomb" },
    { re: /\bcurl\b[^|\n]*\|\s*(?:ba)?sh\b/i, reason: "pipe remote script to shell (curl | sh)" },
    { re: /\bwget\b[^|\n]*\|\s*(?:ba)?sh\b/i, reason: "pipe remote script to shell (wget | sh)" },
    { re: />\s*\/dev\/sd[a-z]/i, reason: "overwrite block device (>/dev/sdX)" },
    { re: /\b(?:shutdown|reboot|halt)\b/i, reason: "system power control" },
    { re: /\bkill\s+-9\s+1\b/, reason: "kill init (kill -9 1)" },
    // Overwrite of sensitive system / SSH files. Kept narrow (only /etc/ and
    // ~/.ssh/) so everyday redirects like `> out.log` stay unblocked.
    { re: />\s*(?:\/etc\/|~\/\.ssh\/)/i, reason: "overwrite system/SSH file" },
  ];

  // Optional user allowlist: an array of substrings. If a command contains
  // any allowlist entry, the denylist is skipped. Stored in
  // chrome.storage.local["termAllowlist"] as an array of strings.
  // (Not wired to the UI yet — safe default: empty.)
  let _allowlist = [];

  function setAllowlist(list) {
    if (!Array.isArray(list)) {
      _allowlist = [];
      return;
    }
    _allowlist = list.filter((x) => typeof x === "string" && x.length > 0);
  }

  function isAllowlisted(cmd) {
    if (!_allowlist.length) return false;
    return _allowlist.some((entry) => cmd.includes(entry));
  }

  function checkCommand(cmd) {
    if (typeof cmd !== "string" || !cmd.trim()) {
      return { blocked: false };
    }
    if (isAllowlisted(cmd)) {
      return { blocked: false };
    }
    for (const { re, reason } of PATTERNS) {
      if (re.test(cmd)) {
        return { blocked: true, pattern: String(re), reason };
      }
    }
    return { blocked: false };
  }

  // Expose for popup code + the unit test.
  const api = { checkCommand, setAllowlist };
  if (typeof window !== "undefined") {
    window.__RUNCTX_TERM_DENYLIST__ = api;
  }
  // Also expose for CommonJS-ish test runners that inject a global.
  if (typeof globalThis !== "undefined") {
    globalThis.__RUNCTX_TERM_DENYLIST__ = api;
  }
})();
