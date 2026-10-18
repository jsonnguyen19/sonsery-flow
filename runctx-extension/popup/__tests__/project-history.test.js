// ============================================================
// project-history.test.js — vitest
// ============================================================
// Locks the Back/Forward navigation SEMANTICS of the Project tab so future
// edits cannot silently regress the behaviour users expect from an editor /
// browser:
//
//   - Back/Forward never create a new history entry (no stack pollution).
//   - Any NEW navigation clears the forward branch.
//   - Back at the bottom / Forward at the top are no-ops.
//   - Back/Forward are symmetric inverses.
//   - patchCurrentState updates the live view in place without touching the
//     stacks (the mechanism history refetch relies on).
//
// Two layers, both cheap and honest:
//   1. A pure navigation model that mirrors the stack semantics 1:1 with
//      pushState / goBack / goForward / patchCurrentState. No DOM, no RPC.
//      If the source semantics ever change on purpose, update this model with
//      it — that is the point: the test encodes the contract.
//   2. Source-level guards (grep the shipped file) so the fragile invariants
//      that make history refetch correct cannot be edited away by accident.
//
// Deliberately NOT included: a DOM/integration harness for project.js. That
// file is a 3000+ line DOM-bound IIFE; faking it faithfully would be flaky and
// brittle. The pure model + source guards give real regression value for a
// fraction of the cost.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, it, expect } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(__dirname, "..", "project.js");
const SRC = readFileSync(SRC_PATH, "utf8");

// ------------------------------------------------------------------
// 1. Pure navigation model — 1:1 with pushState / goBack / goForward /
//    patchCurrentState. No DOM, no RPC: just the stack semantics.
// ------------------------------------------------------------------
function makeNavModel() {
  const historyStack = [];
  const forwardStack = [];
  let currentState = null;
  const applied = [];

  const applyState = (s) => {
    if (s) applied.push(s);
  };

  function pushState(next) {
    if (currentState) {
      historyStack.push(currentState);
      forwardStack.length = 0; // new nav invalidates the forward branch
    }
    currentState = next;
    applyState(currentState);
  }

  function goBack() {
    if (historyStack.length === 0) return false;
    forwardStack.push(currentState);
    currentState = historyStack.pop();
    applyState(currentState);
    return true;
  }

  function goForward() {
    if (forwardStack.length === 0) return false;
    historyStack.push(currentState);
    currentState = forwardStack.pop();
    applyState(currentState);
    return true;
  }

  // Mirrors patchCurrentState: mutates the live state, never the stacks.
  function patchCurrentState(patch) {
    if (!currentState) return;
    Object.assign(currentState, patch);
  }

  return {
    pushState,
    goBack,
    goForward,
    patchCurrentState,
    get current() {
      return currentState;
    },
    get history() {
      return historyStack;
    },
    get forward() {
      return forwardStack;
    },
    applied,
  };
}

const st = (id) => ({ id });

describe("project history — navigation model", () => {
  it("pushState with no prior state does not touch history or forward", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    expect(nav.current).toEqual({ id: "a" });
    expect(nav.history).toHaveLength(0);
    expect(nav.forward).toHaveLength(0);
  });

  it("a second pushState records the previous state and clears forward", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    nav.pushState(st("b"));
    expect(nav.current).toEqual({ id: "b" });
    expect(nav.history).toEqual([{ id: "a" }]);
    expect(nav.forward).toHaveLength(0);
  });

  it("goBack returns false and does nothing at the bottom", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    expect(nav.goBack()).toBe(false);
    expect(nav.current).toEqual({ id: "a" });
    expect(nav.forward).toHaveLength(0);
  });

  it("goForward returns false and does nothing at the top", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    expect(nav.goForward()).toBe(false);
    expect(nav.current).toEqual({ id: "a" });
    expect(nav.history).toHaveLength(0);
  });

  it("goBack moves current onto forward and pops history (no new history)", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    nav.pushState(st("b"));
    expect(nav.goBack()).toBe(true);
    expect(nav.current).toEqual({ id: "a" });
    expect(nav.history).toHaveLength(0);
    expect(nav.forward).toEqual([{ id: "b" }]);
  });

  it("goForward is the symmetric inverse of goBack", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    nav.pushState(st("b"));
    nav.goBack();
    expect(nav.goForward()).toBe(true);
    expect(nav.current).toEqual({ id: "b" });
    expect(nav.history).toEqual([{ id: "a" }]);
    expect(nav.forward).toHaveLength(0);
  });

  it("a new navigation after Back clears the forward branch", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    nav.pushState(st("b"));
    nav.goBack();
    nav.pushState(st("c"));
    expect(nav.current).toEqual({ id: "c" });
    expect(nav.history).toEqual([{ id: "a" }]);
    expect(nav.forward).toHaveLength(0);
  });

  it("patchCurrentState mutates the live state but never the stacks", () => {
    const nav = makeNavModel();
    nav.pushState(st("a"));
    nav.pushState(st("b"));
    nav.goBack();
    const historyBefore = nav.history.slice();
    const forwardBefore = nav.forward.slice();

    nav.patchCurrentState({ fresh: true });

    expect(nav.current).toEqual({ id: "a", fresh: true });
    expect(nav.history).toEqual(historyBefore);
    expect(nav.forward).toEqual(forwardBefore);
  });

  it("a multi-step back/forward round-trip returns to the same views", () => {
    const nav = makeNavModel();
    nav.pushState(st("1"));
    nav.pushState(st("2"));
    nav.pushState(st("3"));
    nav.goBack();
    nav.goBack();
    expect(nav.current).toEqual({ id: "1" });
    nav.goForward();
    nav.goForward();
    expect(nav.current).toEqual({ id: "3" });
    expect(nav.history).toEqual([{ id: "1" }, { id: "2" }]);
    expect(nav.forward).toHaveLength(0);
  });
});

// ------------------------------------------------------------------
// 2. Source guards — fragile invariants that make history refetch correct.
//    Cheap greps against the shipped file so an accidental edit cannot quietly
//    break the contract.
// ------------------------------------------------------------------

// Slice helpers that assert their bounds instead of silently returning ''.
function sliceBetween(startMarker, endMarker) {
  const a = SRC.indexOf(startMarker);
  const b = SRC.indexOf(endMarker);
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return SRC.slice(a, b);
}

// Strip // line comments so guard greps are not fooled by examples in comments.
function stripLineComments(s) {
  return s.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("project.js — source guards", () => {
  it("search branch reads only the state's own query (no cache fallback)", () => {
    const branch = sliceBetween('} else if (vt === "search")', "// else: error");
    const code = stripLineComments(branch);
    // Positive: reads s.searchQuery.
    expect(code).toMatch(/const q = s\.searchQuery;/);
    // Negative: no READ of the cache query via any spelling. The branch may
    // WRITE cache.searchResult; it must not read cache.searchResult.query.
    expect(code).not.toMatch(/cache\.searchResult\.query/);
    expect(code).not.toMatch(/cache\.searchResult\?\.query/);
  });

  it("goBack / goForward call refreshFromHistory after applyState", () => {
    const back = sliceBetween("function goBack", "function goForward");
    const fwd = sliceBetween("function goForward", "function patchCurrentState");
    expect(back).toMatch(/applyState\(currentState\);\s*refreshFromHistory\(currentState\);/);
    expect(fwd).toMatch(/applyState\(currentState\);\s*refreshFromHistory\(currentState\);/);
  });

  it("goBack / goForward guard unsaved edits BEFORE mutating the stacks", () => {
    for (const [start, end, push] of [
      ["function goBack", "function goForward", /forwardStack\.push\(currentState\)/],
      ["function goForward", "function patchCurrentState", /historyStack\.push\(currentState\)/],
    ]) {
      const body = sliceBetween(start, end);
      const guardIdx = body.indexOf("if (!confirmLeaveEdit()) return;");
      const pushIdx = body.search(push);
      expect(guardIdx).toBeGreaterThan(-1);
      expect(pushIdx).toBeGreaterThan(-1);
      expect(guardIdx).toBeLessThan(pushIdx);
    }
  });

  it("patchCurrentState never pushes to the history stacks", () => {
    const body = stripLineComments(
      sliceBetween("function patchCurrentState", "async function refreshFromHistory")
    );
    expect(body).not.toMatch(/historyStack\.push/);
    expect(body).not.toMatch(/forwardStack\.push/);
    expect(body).not.toMatch(/pushState\(/);
  });

  it("forwardStack is cleared in exactly one place, inside pushState", () => {
    const matches = SRC.match(/forwardStack\.length\s*=\s*0/g) || [];
    expect(matches).toHaveLength(1);
    const idx = SRC.indexOf("forwardStack.length = 0");
    const pushStart = SRC.indexOf("function pushState");
    const pushEnd = SRC.indexOf("function pushErrorState");
    expect(pushStart).toBeGreaterThan(-1);
    expect(pushEnd).toBeGreaterThan(pushStart);
    expect(idx).toBeGreaterThan(pushStart);
    expect(idx).toBeLessThan(pushEnd);
  });

  it("refreshFromHistory locks the immutable-skip contract", () => {
    const body = stripLineComments(
      sliceBetween("async function refreshFromHistory", "function applyState")
    );
    // Refetched view types must be present as branches.
    for (const vt of [
      "git-status",
      "git-diff",
      "git-log",
      "git-branch",
      "git-stash",
      "tree",
      "code",
      "search",
    ]) {
      expect(body).toMatch(new RegExp('vt === "' + vt + '"'));
    }
    // Immutable views must NOT be refetched.
    expect(body).not.toMatch(/vt === "git-commit"/);
    expect(body).not.toMatch(/vt === "git-stash-show"/);
  });

  it("code branch bails on an in-progress edit before mutating the viewer", () => {
    const branch = stripLineComments(
      sliceBetween('vt === "code" && s.filePath', 'vt === "search"')
    );
    const stillIdx = branch.indexOf("stillCurrent()");
    const guardIdx = branch.indexOf("state.isEditing || state.editDirty");
    const unwrapIdx = branch.indexOf("unwrapRpc(");
    expect(stillIdx).toBeGreaterThan(-1);
    expect(guardIdx).toBeGreaterThan(-1);
    expect(unwrapIdx).toBeGreaterThan(-1);
    // The edit guard must sit strictly between the staleness check and the
    // viewer mutation (unwrapRpc → viewerContent), so a late readFile cannot
    // clobber an in-progress/dirty edit.
    expect(guardIdx).toBeGreaterThan(stillIdx);
    expect(guardIdx).toBeLessThan(unwrapIdx);
  });

  it("every inline await in refreshFromHistory is followed by a stillCurrent check", () => {
    // Strip comments so a stray 'stillCurrent()' mentioned in a comment cannot
    // mask a real branch that forgot the check.
    const body = stripLineComments(
      sliceBetween("async function refreshFromHistory", "function applyState")
    );
    // The tree/branch/stash branches delegate to loaders (which re-check their
    // own captured target), so they have no inline `await Rpc.` here — the
    // inline awaits and the stillCurrent() call sites line up 1:1. The
    // `const stillCurrent = () => ...` definition does not match
    // `stillCurrent()`, so it is not counted.
    const awaitCount = (body.match(/await Rpc\./g) || []).length;
    const stillCount = (body.match(/stillCurrent\(\)/g) || []).length;
    expect(awaitCount).toBeGreaterThan(0);
    expect(stillCount).toBe(awaitCount);
  });
});
