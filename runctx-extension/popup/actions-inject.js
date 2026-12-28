// ============================================================
// INJECT CONTEXT + TOASTS TOGGLE
// ============================================================

// Mirror of mention/id-injector.js (kept in sync). The popup does not load
// the content-script modules, so it cannot import directly.
function applyIdProtocol(text) {
  const body = String(text == null ? "" : text);
  const initId = Date.now();
  const patterns = [/<unix_ms_now>/g, /<unix_ms>/g, /<unix_timestamp_ms>/g];
  let out = body;
  for (const re of patterns) {
    out = out.replace(re, String(initId));
    re.lastIndex = 0;
  }
  const directive = [
    "",
    "========================================",
    "INIT_ID = " + initId,
    "",
  ].join("\n");
  return out + directive;
}

// Mirror of addChatTitle in mention/id-injector.js (kept in sync).
function addChatTitle(name, text, now = new Date()) {
  const key = String(name).replace(/\.txt$/, "");
  const role = { dev: "Dev", reviewer: "Reviewer" }[key] || "Agent";
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}`;
  const hint = "(Đặt tên chat đúng y nội dung trong <> ở dòng trên, giữ cả vai trò và ngày.)";
  return `<tên_chat ${role} ${date}>\n${hint}\n\n${text}`;
}

function setupInjectButton() {
  const injectBtn = document.getElementById("injectBtn");
  const injectSelect = document.getElementById("injectSelect");

  if (!injectBtn) return;

  injectBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    const selected = injectSelect?.value || "agentctx";
    const settings = await getEnvSettings();
    let hostname = "";
    try {
      hostname = tab?.url ? new URL(tab.url).hostname : "";
    } catch {
      hostname = "";
    }
    const envContext = buildEnvironmentContext(settings, hostname);

    let contextText = "";
    let label = "";

    if (selected === "dev") {
      contextText = DEV_CONTENT;
      label = "Dev context injected";
    } else if (selected === "reviewer") {
      contextText = REVIEWER_CONTENT;
      label = "Reviewer context injected";
    } else {
      // agentctx (default)
      contextText = AGENTCTX_CONTENT;
      label = "Agentctx injected";
    }

    // Append environment context if there are non-auto settings
    if (envContext) {
      contextText = contextText + envContext;
      label += " + env";
    }

    // Inject ID protocol: replace the <unix_ms_now> placeholder with a fixed
    // INIT_ID (Date.now() at inject time) + the +N directive. Runs in the
    // popup context — window.__RUNCTX__ is unavailable, so use an inline
    // function matching id-injector.js (kept in sync).
    contextText = addChatTitle(selected, applyIdProtocol(contextText));

    const tokens = estimateTokens(contextText);
    chrome.runtime.sendMessage({
      type: "RUNCTX_TRACK_PAYLOAD",
      payload: contextText,
      label: label,
    });

    const injected = await injectContext(tab.id, contextText);
    if (injected) {
      toastInTab(`${label} (${tokens} tokens)`, "success");
    } else {
      toastInTab(`${label} copied (${tokens} tokens)`, "info");
    }
  });
}

function setupShowToastsToggle() {
  const showToastsToggle = document.getElementById("showToasts");
  if (!showToastsToggle) return;
  showToastsToggle.addEventListener("change", async () => {
    const checked = showToastsToggle.checked;
    await chrome.storage.local.set({ showToasts: checked });
  });
}

async function loadShowToastsState() {
  const state = await chrome.storage.local.get(["showToasts"]);
  const showToasts = state.showToasts !== false;
  const showToastsToggle = document.getElementById("showToasts");
  if (showToastsToggle) {
    showToastsToggle.checked = showToasts;
  }
}

// ============================================================
// DIFF PREVIEW TOGGLE
// ============================================================
// Storage key: diffPreviewMode ("always" | "never").
// - always (default): show the preview modal before applying replace/write.
// - never: bypass; write to the clipboard directly (old behavior).

const DIFF_PREVIEW_MODE_ALWAYS = "always";
const DIFF_PREVIEW_MODE_NEVER = "never";

function setupDiffPreviewToggle() {
  const toggle = document.getElementById("diffPreviewToggle");
  if (!toggle) return;
  toggle.addEventListener("change", async () => {
    const mode = toggle.checked ? DIFF_PREVIEW_MODE_ALWAYS : DIFF_PREVIEW_MODE_NEVER;
    // Atomic: read the current envSettings -> merge -> write BOTH keys in a
    // single set. Avoids desync if one of the sets fails (top-level has a new
    // value while envSettings still has the old one).
    try {
      const data = await chrome.storage.local.get(["envSettings"]);
      const merged = { ...(data.envSettings || {}), diffPreviewMode: mode };
      await chrome.storage.local.set({
        diffPreviewMode: mode,
        envSettings: merged,
      });
    } catch {
      // Fallback: write the top-level key (the primary source for DiffPreviewModal).
      try {
        await chrome.storage.local.set({ diffPreviewMode: mode });
      } catch {}
    }
  });
}

async function loadDiffPreviewState() {
  const data = await chrome.storage.local.get(["diffPreviewMode", "envSettings"]);
  const mode =
    data.diffPreviewMode || data.envSettings?.diffPreviewMode || DIFF_PREVIEW_MODE_ALWAYS;
  const toggle = document.getElementById("diffPreviewToggle");
  if (toggle) {
    toggle.checked = mode !== DIFF_PREVIEW_MODE_NEVER;
  }
}

function setupPlayResultSoundToggle() {
  const toggle = document.getElementById("playResultSound");
  if (!toggle) return;
  toggle.addEventListener("change", async () => {
    await chrome.storage.local.set({ playResultSound: toggle.checked });
  });
}

async function loadPlayResultSoundState() {
  const state = await chrome.storage.local.get(["playResultSound"]);
  const enabled = state.playResultSound === true;
  const toggle = document.getElementById("playResultSound");
  if (toggle) {
    toggle.checked = enabled;
  }
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.setupInjectButton = setupInjectButton;
window.__RUNCTX_POPUP__.setupShowToastsToggle = setupShowToastsToggle;
window.__RUNCTX_POPUP__.loadShowToastsState = loadShowToastsState;
window.__RUNCTX_POPUP__.setupDiffPreviewToggle = setupDiffPreviewToggle;
window.__RUNCTX_POPUP__.loadDiffPreviewState = loadDiffPreviewState;
window.__RUNCTX_POPUP__.setupPlayResultSoundToggle = setupPlayResultSoundToggle;
window.__RUNCTX_POPUP__.loadPlayResultSoundState = loadPlayResultSoundState;
