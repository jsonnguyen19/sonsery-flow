window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// DIFF UTILS
// ============================================================
// Line-based LCS diff để hiển thị preview changes trước khi apply
// (tool `replace` / `write`).
//
// Output: array of hunks { type: 'equal'|'add'|'del', lines: [...] }
// để render trong modal. Không cần unified diff header phức tạp — chỉ
// cần đủ để user thấy thay đổi.
//
// Đây là implementation đơn giản, đủ dùng cho file code thông thường
// (< vài nghìn dòng). Với file lớn hơn, thuật toán vẫn chạy nhưng O(N*M)
// memory có thể tăng — chấp nhận được cho preview UI (không block flow).

const MAX_DIFF_LINES = 3000;

function splitLines(text) {
  if (!text) return [];
  // Chuẩn hoá CRLF -> LF trước khi split để diff không bị nhiễu.
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

// LCS table: dp[i][j] = length of LCS of a[i..] and b[j..]
// Trả về mảng hunks đã gộp (equal / add / del).
function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  // Fast path: identical
  if (oldText === newText) {
    return [{ type: "equal", lines: a.map((l) => ({ text: l })) }];
  }

  // Guard: quá lớn -> fallback thô (toàn bộ cũ là del, toàn bộ mới là add)
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return [
      { type: "del", lines: a.map((l) => ({ text: l })) },
      { type: "add", lines: b.map((l) => ({ text: l })) },
    ];
  }

  const n = a.length;
  const m = b.length;

  // dp[(n+1) x (m+1)] — dùng Uint32Array để tiết kiệm memory.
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

// Thống kê số dòng add/del/equal để hiển thị badge.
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
};
