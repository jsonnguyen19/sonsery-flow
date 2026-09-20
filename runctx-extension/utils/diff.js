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

// ============================================================
// GROUP HUNKS (GitHub-style context grouping)
// ============================================================
// Từ danh sách hunks gốc (equal/add/del liên tục), gộp thành các hunk có
// context N dòng quanh mỗi thay đổi. Các khoảng equal quá dài bị cắt và
// đánh dấu bằng hunk { type: 'gap', count, oldStart, newStart } — UI sẽ
// render thành nút expand để user load thêm context.
//
// Ví dụ file 1000 dòng, edit 2 dòng ở giữa, contextLines=3:
//   [gap 497] [equal 3] [add 1] [del 1] [add 1] [equal 3] [gap 498]
//
// Output: array hunks với type 'equal'|'add'|'del'|'gap'.
// Giữ nguyên line number (oldNo/newNo) để UI hiển thị.
function groupHunks(hunks, contextLines = 3) {
  if (!Array.isArray(hunks) || hunks.length === 0) return [];

  // Bước 1: flatten thành mảng lines với type, để dễ slice.
  // Mỗi entry: { type, text, oldNo, newNo }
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

  // Bước 2: tìm các index là thay đổi (add/del) và index lân cận cần giữ.
  // keepSet: set các index của dòng SẼ ĐƯỢC HIỂN THỊ.
  const total = flat.length;
  const keep = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (flat[i].type !== "equal") {
      keep[i] = 1;
      // context trước/sau
      for (let k = 1; k <= contextLines; k++) {
        if (i - k >= 0) keep[i - k] = 1;
        if (i + k < total) keep[i + k] = 1;
      }
    }
  }

  // Nếu không có thay đổi nào (toàn equal) -> trả về gap đầu/cuối tối giản,
  // nhưng thực tế diffLines không trả về all-equal trừ khi file identical
  // (fast path đã xử lý). Ở đây chỉ phòng thủ.

  // Bước 3: gộp các index liên tiếp được keep thành hunks, các vùng bỏ
  // thành gap.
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
      // Bắt đầu vùng gap: đếm các dòng liên tiếp không keep.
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
  groupHunks,
};
