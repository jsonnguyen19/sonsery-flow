// ============================================================
// PROJECT TAB
// ============================================================
// Goi read-only tools qua RpcClient (Bridge RPC).
// Khong goi chrome.runtime.sendMessage hay /rpc truc tiep.

function projRender(text) {
  const el = document.getElementById("projOutput");
  if (el) el.textContent = text;
}

function projRenderJson(obj) {
  projRender(JSON.stringify(obj, null, 2));
}

async function projCall(label, fn) {
  projRender(`${label}...`);
  try {
    const res = await fn();
    projRenderJson(res);
  } catch (e) {
    projRender(`${label} error: ${e.message}`);
  }
}

function projPath() {
  const el = document.getElementById("projPathInput");
  const v = (el?.value || "").trim();
  return v || ".";
}

function projQuery() {
  const el = document.getElementById("projSearchInput");
  return (el?.value || "").trim();
}

function setupProjectTab() {
  const Rpc = window.__RUNCTX__?.RpcClient;
  if (!Rpc) {
    console.warn("[popup] RpcClient not available");
    return;
  }

  document.getElementById("projGitStatusBtn")?.addEventListener("click", () => {
    projCall("git status", () => Rpc.gitStatus());
  });

  document.getElementById("projGitLogBtn")?.addEventListener("click", () => {
    projCall("git log", () => Rpc.gitLog(20));
  });

  document.getElementById("projTreeBtn")?.addEventListener("click", () => {
    projCall("tree", () => Rpc.tree(projPath()));
  });

  document.getElementById("projStatBtn")?.addEventListener("click", () => {
    projCall("stat", () => Rpc.stat(projPath()));
  });

  document.getElementById("projSearchBtn")?.addEventListener("click", () => {
    const q = projQuery();
    if (!q) {
      projRender("Search: enter a query first.");
      return;
    }
    projCall("search", () => Rpc.search(q, { path: projPath(), mode: "content" }));
  });
}

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.setupProjectTab = setupProjectTab;
