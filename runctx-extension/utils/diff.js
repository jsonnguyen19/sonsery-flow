window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// DIFF UTILS
// ============================================================
// Line-based LCS diff to preview changes before applying
// (the `replace` / `write` tools).
//
// Output: array of hunks { type: 'equal'|'add'|'del', lines: [...] }
// to render in a modal. No need for a complex unified diff header — just
// enough for the user to see the changes.
//
// This is a simple implementation, sufficient for ordinary code files
// (< a few thousand lines). For larger files the algorithm still runs, but
// O(N*M) memory can grow — acceptable for a preview UI (does not block the flow).

const MAX_DIFF_LINES = 3000;

function splitLines(text) {
  if (!text) return [];
  // Normalize CRLF -> LF before splitting so the diff is not noisy.
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

// LCS table: dp[i][j] = length of LCS of a[i..] and b[j..]
// Returns the merged hunks array (equal / add / del).
function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  // Fast path: identical
  if (oldText === newText) {
    return [{ type: "equal", lines: a.map((l) => ({ text: l })) }];
  }

  // Guard: too large -> crude fallback (all old as del, all new as add)
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return [
      { type: "del", lines: a.map((l) => ({ text: l })) },
      { type: "add", lines: b.map((l) => ({ text: l })) },
    ];
  }

  const n = a.length;
  const m = b.length;

  // dp[(n+1) x (m+1)] — use Uint32Array to save memory.
  const dp = new Uint32Array((n + 1) * (m + 1));
  const idx = (i, j) => i * (m + 1) + j;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[idx(i, j)] = dp[idx(i + 1, j + 1)] + 1;
      } else {
        dp[idx(i, j)] = Math.max(dp[idx(i + 1, j)], dp[idx(i, j + 1)]);
      }
    }
  }

  const hunks = [];
  const push = (type, lineObj) => {
    const last = hunks[hunks.length - 1];
    if (last && last.type === type) {
      last.lines.push(lineObj);
    } else {
      hunks.push({ type, lines: [lineObj] });
    }
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("equal", { text: a[i], oldNo: i + 1, newNo: j + 1 });
      i++;
      j++;
    } else if (dp[idx(i + 1, j)] >= dp[idx(i, j + 1)]) {
      push("del", { text: a[i], oldNo: i + 1 });
      i++;
    } else {
      push("add", { text: b[j], newNo: j + 1 });
      j++;
    }
  }
  while (i < n) {
    push("del", { text: a[i], oldNo: i + 1 });
    i++;
  }
  while (j < m) {
    push("add", { text: b[j], newNo: j + 1 });
    j++;
  }

  return hunks;
}

// ============================================================
// GROUP HUNKS (GitHub-style context grouping)
// ============================================================
// From the raw hunks (continuous equal/add/del), merge into hunks with N lines
// of context around each change. Overly long equal runs are cut and marked with
// a hunk { type: 'gap', count, oldStart, newStart } — the UI renders an expand
// button so the user can load more context.
//
// Example: a 1000-line file, 2 lines edited in the middle, contextLines=3:
//   [gap 497] [equal 3] [add 1] [del 1] [add 1] [equal 3] [gap 498]
//
// Output: hunks array with type 'equal'|'add'|'del'|'gap'.
// Line numbers (oldNo/newNo) are preserved for the UI to display.
function groupHunks(hunks, contextLines = 3) {
  if (!Array.isArray(hunks) || hunks.length === 0) return [];

  // Step 1: flatten into a lines array with a type, for easy slicing.
  // Each entry: { type, text, oldNo, newNo }
  const flat = [];
  for (const h of hunks) {
    for (const line of h.lines) {
      flat.push({
        type: h.type,
        text: line.text,
        oldNo: line.oldNo,
        newNo: line.newNo,
      });
    }
  }

  // Step 2: find the indices that are changes (add/del) and the neighboring indices to keep.
  // keep: a set of indices of lines that WILL BE SHOWN.
  const total = flat.length;
  const keep = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (flat[i].type !== "equal") {
      keep[i] = 1;
      // context before/after
      for (let k = 1; k <= contextLines; k++) {
        if (i - k >= 0) keep[i - k] = 1;
        if (i + k < total) keep[i + k] = 1;
      }
    }
  }

  // If there are no changes (all equal) -> return a minimal leading/trailing gap,
  // but in practice diffLines does not return all-equal unless the files are identical
  // (handled by the fast path). This is just defensive.

  // Step 3: merge consecutive kept indices into hunks, and the dropped regions
  // into gaps.
  const out = [];
  const pushHunk = (type, line) => {
    const last = out[out.length - 1];
    if (last && last.type === type) {
      last.lines.push(line);
    } else {
      out.push({ type, lines: [line] });
    }
  };

  let i = 0;
  while (i < total) {
    if (keep[i]) {
      const line = flat[i];
      pushHunk(line.type, {
        text: line.text,
        oldNo: line.oldNo,
        newNo: line.newNo,
      });
      i++;
    } else {
      // Start of a gap region: count consecutive non-kept lines.
      const start = i;
      while (i < total && !keep[i]) i++;
      const gapLines = flat.slice(start, i);
      const first = gapLines[0];
      const lastGap = gapLines[gapLines.length - 1];
      out.push({
        type: "gap",
        count: gapLines.length,
        oldStart: first?.oldNo ?? null,
        oldEnd: lastGap?.oldNo ?? null,
        newStart: first?.newNo ?? null,
        newEnd: lastGap?.newNo ?? null,
        lines: gapLines,
      });
    }
  }

  return out;
}

// Count add/del/equal lines for the badge.
function diffStats(hunks) {
  let add = 0;
  let del = 0;
  let equal = 0;
  for (const h of hunks) {
    if (h.type === "add") add += h.lines.length;
    else if (h.type === "del") del += h.lines.length;
    else equal += h.lines.length;
  }
  return { add, del, equal };
}

window.__RUNCTX__.DiffUtils = {
  MAX_DIFF_LINES,
  splitLines,
  diffLines,
  diffStats,
  groupHunks,
};
