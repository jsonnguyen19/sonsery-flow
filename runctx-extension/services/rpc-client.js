window.__RUNCTX__ = window.__RUNCTX__ || {};

// ============================================================
// RPC CLIENT
// ============================================================
// Thin wrapper quanh HttpBridgeTransport.callRpc de goi tool doc
// (git, stat, list, tree, search, grep) tu UI.
//
// Khong abstraction lon: chi 1 ham generic + wrapper mong moi tool.
// Wrapper tra ve response nguyen ban { ok, status, data, error }
// de caller tu quyet dinh.

window.__RUNCTX__.RpcClient = {
  /**
   * Goi RPC generic.
   * @param {string} tool
   * @param {object} params
   * @returns {Promise<{ok:boolean,status:number,data:object|null,error?:string}>}
   */
  call(tool, params = {}) {
    return window.__RUNCTX__.HttpBridgeTransport.callRpc(tool, params);
  },

  // ===== Wrappers mong =====

  gitStatus() {
    return this.call("git", { action: "status" });
  },

  gitDiff(path = "", { staged = false, head = false } = {}) {
    const params = { action: "diff", staged };
    if (head) params.head = true;
    if (path) params.path = path;
    return this.call("git", params);
  },

  gitStage(path) {
    return this.call("git_write", { action: "stage", path });
  },

  gitUnstage(path) {
    return this.call("git_write", { action: "unstage", path });
  },

  gitDiscard(path) {
    return this.call("git_write", { action: "discard", path });
  },

  gitStageAll() {
    return this.call("git_write", { action: "stage-all" });
  },

  gitUnstageAll() {
    return this.call("git_write", { action: "unstage-all" });
  },

  gitDiscardAll() {
    return this.call("git_write", { action: "discard-all" });
  },

  readFile(path, { start, end } = {}) {
    const params = { path };
    if (typeof start === "number") params.start = start;
    if (typeof end === "number") params.end = end;
    return this.call("read", params);
  },

  writeFile(path, content) {
    return this.call("write", { files: [{ path, content }] });
  },

  gitLog(limit = 20) {
    return this.call("git", { action: "log", limit });
  },

  gitBranch() {
    return this.call("git", { action: "branch" });
  },

  // ===== Payload history =====

  getHistory(limit = 50, offset = 0) {
    return this.call("get_history", { limit, offset });
  },

  getHistoryDetail(id, ts) {
    const params = { payload_id: id };
    if (typeof ts === "number") params.ts = ts;
    return this.call("get_history_detail", params);
  },

  clearHistory() {
    return this.call("clear_history", {});
  },

  setHistoryCap(cap) {
    return this.call("set_history_cap", { cap });
  },

  gitStashList() {
    return this.call("git", { action: "stash-list" });
  },

  gitStashShow(ref) {
    return this.call("git", { action: "stash-show", ref });
  },

  gitShow(ref) {
    return this.call("git", { action: "show", ref });
  },

  stat(path) {
    return this.call("stat", { path });
  },

  list(path = ".") {
    return this.call("list", { path });
  },

  tree(path = ".") {
    return this.call("tree", { path });
  },

  search(query, { path = ".", mode = "content" } = {}) {
    return this.call("search", { query, path, mode });
  },

  grep(query, { path = "." } = {}) {
    return this.call("grep", { query, path });
  },

  // ===== Root Bar (chọn repo/workspace) =====

  roots() {
    return this.call("roots", {});
  },

  setGitRoot(path) {
    return this.call("git_root", { path });
  },

  // ===== Global Access =====

  getGlobalAccess() {
    return this.call("get_global_access", {});
  },

  setGlobalAccess(enabled) {
    return this.call("set_global_access", { enabled: !!enabled });
  },
};
