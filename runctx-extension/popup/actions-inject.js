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
  const registryRole = window.__RUNCTX_ROLES__?.roleForPrompt?.(key);
  const role = registryRole?.label || "Agent";
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}`;
  const hint =
    "(Đặt tên chat theo mẫu trong <> ở dòng trên: giữ vai trò và ngày, tự thay {tên task} bằng tóm tắt ngắn 3-8 từ của todo task hoặc chủ đề trong ngữ cảnh. Tự đặt luôn, không hỏi lại, không chờ xác nhận.)";
  return `<tên_chat ${role} ${date}: {tên task}>\n${hint}\n\n${text}`;
}

const INJECT_DEFAULT = "agentctx";
const INJECT_SKILL_PREFIX = "skill:";
// Only agent prompts get ENV, INIT_ID and the chat title (same whitelist as @@).
// Role prompts come from the registry; 'agentctx' is the standalone default.
const INJECT_AGENT_PROMPTS = [
  "agentctx",
  ...(window.__RUNCTX_ROLES__?.roles || []).flatMap((r) => r.prompts || []),
];

const INJECT_AGENT_LABELS = {
  agentctx: "Agent",
  ...Object.fromEntries(
    (window.__RUNCTX_ROLES__?.roles || []).flatMap((r) =>
      (r.prompts || []).map((p) => [p, p.startsWith("chat-") ? `Chat ${r.label}` : r.label])
    )
  ),
};

// Agent prompts have short names, the others reuse the Skills tab labels.
function getPromptLabel(name) {
  const skill = window.__RUNCTX_POPUP__?.getBuiltinSkills?.().find((s) => s.id === name);
  return INJECT_AGENT_LABELS[name] || skill?.label || name;
}

// Built-in prompts come from popup/prompts.js (generated from prompts/*.txt).
function getBuiltinPrompts() {
  const prompts = { ...(window.__RUNCTX_PROMPTS__ || {}) };
  // An older generated prompts.js has no map: keep the default available.
  if (!prompts[INJECT_DEFAULT] && typeof AGENTCTX_CONTENT !== "undefined") {
    prompts[INJECT_DEFAULT] = AGENTCTX_CONTENT;
  }
  return prompts;
}

async function getUserSkills() {
  const store = window.__RUNCTX_POPUP__?.SkillStore;
  return store ? await store.getAll() : [];
}

// Same list and order as the @@ dropdown: user skills first, then prompts/*.txt.
async function renderInjectOptions(select) {
  const skills = (await getUserSkills())
    .map((s) => ({ value: INJECT_SKILL_PREFIX + s.id, text: s.label || s.handle }))
    .sort((a, b) => a.text.localeCompare(b.text));
  const builtins = Object.keys(getBuiltinPrompts())
    .map((name) => ({ value: name, text: getPromptLabel(name) }))
    .sort((a, b) => a.text.localeCompare(b.text));
  const previous = select.value || INJECT_DEFAULT;
  const options = [...skills, ...builtins].map(({ value, text }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    return option;
  });
  select.replaceChildren(...options);
  select.value = previous;
  if (select.selectedIndex < 0) select.value = INJECT_DEFAULT;
}

// Insert at the caret like @@ does; existing chat text is never replaced.
async function insertIntoComposer(tabId, text) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (value) => {
        const copy = () => {
          navigator.clipboard.writeText(value).catch(() => {});
          return false;
        };
        const runctx = window.__RUNCTX__;
        const adapter = runctx?.AdapterRegistry?.getCurrentAdapter?.();
        const composer =
          runctx?.AdapterRegistry?.getChatInput?.() ||
          document.querySelector('textarea, [contenteditable="true"]');
        if (!composer) return copy();

        composer.focus({ preventScroll: true });
        const isTextarea = composer.tagName === "TEXTAREA";
        const existing = isTextarea ? composer.value : composer.textContent || "";

        // Collapse any selection so that selected text is not overwritten.
        if (isTextarea) {
          composer.setSelectionRange(composer.selectionEnd, composer.selectionEnd);
        } else {
          const sel = window.getSelection();
          const current = sel.rangeCount ? sel.getRangeAt(0) : null;
          const range = document.createRange();
          if (current && composer.contains(current.endContainer)) {
            range.setStart(current.endContainer, current.endOffset);
            range.collapse(true);
          } else {
            range.selectNodeContents(composer);
            range.collapse(false);
          }
          sel.removeAllRanges();
          sel.addRange(range);
        }

        const payload = existing.trim() ? `\n\n${value}` : value;
        const insert = adapter?.insertText || runctx?.Mention?.defaultInsertText;
        if (insert) return insert(composer, payload) || copy();

        // Builds without @@ (no Mention module).
        if (isTextarea) {
          composer.setRangeText(payload, composer.selectionStart, composer.selectionEnd, "end");
          composer.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        }
        return document.execCommand("insertText", false, payload) || copy();
      },
      args: [text],
    });
    return results?.[0]?.result || false;
  } catch (e) {
    console.error("Context injection error:", e);
    return false;
  }
}

function setupInjectButton() {
  const injectBtn = document.getElementById("injectBtn");
  const injectSelect = document.getElementById("injectSelect");

  if (!injectBtn) return;

  if (injectSelect) {
    renderInjectOptions(injectSelect);
    chrome.storage.onChanged?.addListener((changes, area) => {
      const key = window.__RUNCTX_POPUP__?.SkillStore?.STORAGE_KEY;
      if (area === "local" && changes[key]) renderInjectOptions(injectSelect);
    });
  }

  injectBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      toastInTab("No active tab", "error");
      return;
    }

    const selected = injectSelect?.value || INJECT_DEFAULT;
    let contextText = "";
    let label = "";

    if (selected.startsWith(INJECT_SKILL_PREFIX)) {
      // User skill / context: raw content, exactly like @@.
      const id = selected.slice(INJECT_SKILL_PREFIX.length);
      const skill = (await getUserSkills()).find((s) => s.id === id);
      contextText = String(skill?.content || "").trimEnd();
      label = `${skill?.label || skill?.handle || "Skill"} added`;
    } else {
      contextText = String(getBuiltinPrompts()[selected] || "").trimEnd();
      label = `${getPromptLabel(selected)} added`;
    }

    if (!contextText) {
      toastInTab("Prompt is empty or missing", "error");
      return;
    }

    if (INJECT_AGENT_PROMPTS.includes(selected)) {
      const settings = await getEnvSettings();
      // Append environment context if there are non-auto settings
      // Chat-only prompts run no commands, so they get no [ENV: ...].
      const envContext = selected.startsWith("chat-") ? "" : buildEnvironmentContext(settings);
      if (envContext) {
        contextText = contextText + envContext;
        label += " + env";
      }

      // Inject ID protocol: replace the <unix_ms_now> placeholder with a fixed
      // INIT_ID (Date.now() at inject time) + the +N directive. Runs in the
      // popup context, so use the inline copies above.
      contextText = addChatTitle(selected, applyIdProtocol(contextText));
    }

    const tokens = estimateTokens(contextText);
    chrome.runtime.sendMessage({
      type: "RUNCTX_TRACK_PAYLOAD",
      payload: contextText,
      label: label,
    });

    const injected = await insertIntoComposer(tab.id, contextText);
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
