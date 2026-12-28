// ============================================================
// SKILLS
// ============================================================
// The Skills tab renders 2 sections:
// - Built-in: 6 skills hard-coded in this file, not editable/deletable.
// - My Skills: user custom skills (SkillStore, chrome.storage.local).
//
// Toolbar: [+ skill], and [+ context] (Claude/DeepSeek + pinned tab only).

window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};

(function () {
  "use strict";

  // The Inject dropdown reuses these labels.
  window.__RUNCTX_POPUP__.getBuiltinSkills = getBuiltins;

  function getBuiltins() {
    return [
      {
        id: "todo-task",
        label: "Todo Task",
        description: "Prompt nhanh: 'Hãy cho tôi payload để làm task sau: ...'",
        content:
          typeof TODO_TASK_CONTENT !== "undefined"
            ? TODO_TASK_CONTENT
            : "Hãy cho tôi payload để làm task sau: <mô tả task ở đây>\n\nYêu cầu: investigate trước → thực thi → kiểm tra → báo cáo. Chỉ xuất 1 block JSON duy nhất, đúng cú pháp, có id (Unix timestamp ms) và tool.",
        source: "builtin",
      },
      {
        id: "ba-skill",
        label: "BA Agent",
        description: "Switch to BA mode - requirements specification",
        content:
          typeof BA_SKILL_CONTENT !== "undefined"
            ? BA_SKILL_CONTENT
            : "You are Business Analyst. Turn requirements into a spec for Dev and Reviewer.",
        source: "builtin",
      },
      {
        id: "dev-skill",
        label: "Dev Agent",
        description: "Switch to Dev mode - code implementation",
        content:
          typeof DEV_SKILL_CONTENT !== "undefined"
            ? DEV_SKILL_CONTENT
            : "You are Dev Agent. Implement code and verify.",
        source: "builtin",
      },
      {
        id: "reviewer-skill",
        label: "Reviewer Agent",
        description: "Switch to Reviewer mode - code review",
        content:
          typeof REVIEWER_SKILL_CONTENT !== "undefined"
            ? REVIEWER_SKILL_CONTENT
            : "You are Reviewer Agent. Review code and provide verdict.",
        source: "builtin",
      },
      {
        id: "payload-skill",
        label: "Payload Generator",
        description: "Remind how to generate correct payloads",
        content:
          typeof PAYLOAD_SKILL_CONTENT !== "undefined"
            ? PAYLOAD_SKILL_CONTENT
            : "# Payload Generator\n\n## PAYLOAD TYPES\n- shell: run shell commands\n- read: read files (with optional range)\n- replace: edit files (search and replace)\n- write: create/overwrite files\n\n## RULES\n- Each payload must have id (Unix timestamp ms)\n- Read exact source before replace\n- Search must match exactly once\n- FINAL OUTPUT = EXACTLY ONE JSON CODE BLOCK",
        source: "builtin",
      },
      {
        id: "e2e-crud-skill",
        label: "Test E2E CRUD Runner",
        description: "Run 10-round CRUD scenario on tests/e2e files",
        content:
          typeof E2E_CRUD_SKILL_CONTENT !== "undefined"
            ? E2E_CRUD_SKILL_CONTENT
            : "# E2E CRUD Skill\n\nRun scenario on tests/e2e/: investigate -> mkdir -> write batches -> verify -> read -> replace -> verify -> report.\nDefault: 10 rounds, files N.js (1..10).",
        source: "builtin",
      },
      {
        id: "e2e-switch-agents",
        label: "Test E2E Switch Agents",
        description: "DEV-REVIEWER switch ping scenario (10 rounds)",
        content:
          typeof E2E_SWITCH_AGENTS_CONTENT !== "undefined"
            ? E2E_SWITCH_AGENTS_CONTENT
            : "# E2E Switch Agents\n\nDEV-REVIEWER switch ping skill: 10 rounds, DEV opens, REVIEWER replies, alternate via switch payloads.",
        source: "builtin",
      },
    ];
  }

  // ===== Context capture support =====
  // Only on Claude / DeepSeek AND only when the current tab is pinned.
  // Requiring the pin avoids capturing the wrong chat by accident and keeps
  // the button's visibility trivial to reason about.

  async function isContextCaptureSupported() {
    try {
      const tab = await window.__RUNCTX_POPUP__.getActiveTab?.();
      if (!tab?.id) return false;
      const st = await chrome.storage.local.get(["pinnedTabId"]);
      if (st?.pinnedTabId !== tab.id) return false;
      const url = tab.url || "";
      if (!url) return false;
      const host = new URL(url).hostname.replace(/^www\./, "");
      return host === "claude.ai" || host === "chat.deepseek.com";
    } catch {
      return false;
    }
  }

  // ===== Section header (title + optional button) =====

  function makeSectionHeader(title, rightNodes = []) {
    const header = document.createElement("div");
    header.className = "skill-section-header";

    const t = document.createElement("span");
    t.className = "skill-section-title";
    t.textContent = title;
    header.appendChild(t);

    const right = document.createElement("div");
    right.className = "skill-section-actions";
    for (const n of rightNodes) right.appendChild(n);
    header.appendChild(right);
    return header;
  }

  // ===== Item renderer =====

  function makeSkillItem(skill, { editable }) {
    const item = document.createElement("div");
    item.className = "skill-item";
    item.dataset.skillId = skill.id;
    if (editable) item.classList.add("skill-item--user");

    const label = document.createElement("div");
    label.className = "skill-label";

    const labelText = document.createElement("span");
    labelText.textContent = skill.label;
    if (skill.source === "user") {
      const isContext = skill.kind === "context";
      const tag = document.createElement("span");
      tag.className = isContext ? "skill-tag-user skill-tag-context" : "skill-tag-user";
      tag.textContent = skill.handle ? `@@${skill.handle}` : isContext ? "(context)" : "(user)";
      labelText.appendChild(document.createTextNode(" "));
      labelText.appendChild(tag);
    }
    label.appendChild(labelText);

    // Right zone of row 1: badge + actions overlay. On hover the badge slides back and actions slide in.
    const trailing = document.createElement("div");
    trailing.className = "skill-label-trailing";

    const badge = document.createElement("span");
    badge.className = "skill-badge";
    badge.textContent = "INJECT →";
    trailing.appendChild(badge);

    if (editable) {
      const actions = document.createElement("div");
      actions.className = "skill-item-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "skill-icon-btn";
      editBtn.title = "Edit";
      editBtn.setAttribute("aria-label", "Edit skill");
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.__RUNCTX_POPUP__.SkillEditor.open({
          mode: "edit",
          skill,
          kind: skill.kind === "context" ? "context" : "skill",
          onSaved: () => renderSkills(),
        });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "skill-icon-btn danger";
      delBtn.title = "Delete";
      delBtn.setAttribute("aria-label", "Delete skill");
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const ok = window.confirm(`Delete "${skill.label}"?`);
        if (!ok) return;
        const res = await window.__RUNCTX_POPUP__.SkillStore.remove(skill.id);
        if (!res.ok) {
          window.__RUNCTX_POPUP__.toastInTab(`Delete failed: ${res.error}`, "error");
          return;
        }
        renderSkills();
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      trailing.appendChild(actions);
    }

    label.appendChild(trailing);

    item.appendChild(label);

    const desc = document.createElement("div");
    desc.className = "skill-desc";
    desc.textContent = skill.description || "";
    item.appendChild(desc);

    // Inject handler (click on the item body)
    item.addEventListener("click", (e) => {
      // Skip when clicking an icon button (edit/delete) — already stopPropagation'd.
      if (e.target.closest(".skill-icon-btn")) return;
      injectSkill(skill);
    });

    return item;
  }

  // ===== Inject handler =====

  async function injectSkill(skill) {
    const helpers = window.__RUNCTX_POPUP__;
    const tab = await helpers.getActiveTab();
    if (!tab?.id) {
      helpers.toastInTab("No active tab", "error");
      return;
    }

    let contextText = skill.content || "";
    if (!contextText.trim()) {
      contextText = `# ${skill.label}\n\nYou are a ${skill.id} agent. Please help with the task.`;
    }
    if (!contextText.endsWith("\n")) contextText += "\n";

    const currentContent = await helpers.getCurrentInputContent(tab.id);
    let finalText = contextText;
    if (currentContent && currentContent.trim() !== "") {
      finalText = currentContent + "\n\n" + contextText;
    }

    const tokens = window.__RUNCTX_POPUP__.estimateTokens
      ? window.__RUNCTX_POPUP__.estimateTokens(finalText)
      : Math.round(finalText.length / 4);

    chrome.runtime.sendMessage({
      type: "RUNCTX_TRACK_PAYLOAD",
      payload: finalText,
      label: `Skill: ${skill.label}`,
    });

    const injected = await helpers.injectContext(tab.id, finalText);
    if (injected) {
      helpers.toastInTab(`${skill.label} added (${tokens} tokens)`, "success");
    } else {
      helpers.toastInTab(`${skill.label} copied (${tokens} tokens)`, "info");
    }
  }

  // ===== Render =====

  async function renderSkills() {
    const container = document.getElementById("skillsList");
    if (!container) return;
    container.innerHTML = "";

    const store = window.__RUNCTX_POPUP__.SkillStore;
    const builtins = getBuiltins().sort((a, b) => a.label.localeCompare(b.label));
    let userSkills = [];
    try {
      userSkills = await store.getAll();
    } catch {
      userSkills = [];
    }
    // Contexts first (they are the most recent working state), then skills.
    userSkills.sort((a, b) => {
      const ak = a.kind === "context" ? 0 : 1;
      const bk = b.kind === "context" ? 0 : 1;
      if (ak !== bk) return ak - bk;
      return String(a.label).localeCompare(String(b.label));
    });

    // ---- Built-in section ----
    const builtinSection = document.createElement("section");
    builtinSection.className = "skill-section";
    builtinSection.appendChild(makeSectionHeader("Built-in"));

    const builtinList = document.createElement("div");
    builtinList.className = "skill-section-list";
    for (const s of builtins) builtinList.appendChild(makeSkillItem(s, { editable: false }));
    builtinSection.appendChild(builtinList);
    container.appendChild(builtinSection);

    // ---- My Skills section ----
    const newBtn = document.createElement("button");
    newBtn.type = "button";
    newBtn.className = "action-btn skill-header-btn";
    newBtn.textContent = "+ skill";
    newBtn.addEventListener("click", () => {
      window.__RUNCTX_POPUP__.SkillEditor.open({
        mode: "create",
        kind: "skill",
        onSaved: () => renderSkills(),
      });
    });

    // "+ context": capture the current chat's transcript (text-only) and
    // prefill the editor so the user only needs to confirm a label/handle.
    // Only supported where transcript scraping works (Claude, DeepSeek).
    const contextSupported = await isContextCaptureSupported();
    const headerActions = [];
    if (contextSupported) {
      const newCtxBtn = document.createElement("button");
      newCtxBtn.type = "button";
      newCtxBtn.className = "action-btn skill-header-btn skill-header-btn--context";
      newCtxBtn.textContent = "+ context";
      newCtxBtn.title = "Capture this chat as a @@context-... snippet";
      newCtxBtn.addEventListener("click", async () => {
        newCtxBtn.disabled = true;
        const prevLabel = newCtxBtn.textContent;
        newCtxBtn.textContent = "…";
        let transcript = null;
        try {
          transcript = await window.__RUNCTX_POPUP__.getChatTranscript?.();
        } catch (e) {
          transcript = { ok: false, error: String(e?.message || e) };
        } finally {
          newCtxBtn.disabled = false;
          newCtxBtn.textContent = prevLabel;
        }

        if (!transcript?.ok) {
          window.__RUNCTX_POPUP__.toastInTab?.(
            `Capture failed: ${transcript?.error || "no chat found"}`,
            "error"
          );
          return;
        }

        window.__RUNCTX_POPUP__.SkillEditor.open({
          mode: "create",
          kind: "context",
          prefillContent: transcript.text,
          onSaved: () => renderSkills(),
        });
      });
      headerActions.push(newCtxBtn);
    }
    headerActions.push(newBtn);

    const mySection = document.createElement("section");
    mySection.className = "skill-section";
    mySection.appendChild(makeSectionHeader("My Skills", headerActions));

    const userList = document.createElement("div");
    userList.className = "skill-section-list";
    if (userSkills.length === 0) {
      const empty = document.createElement("div");
      empty.className = "skill-empty";
      empty.textContent = "No custom skills yet. Click + skill to add one.";
      userList.appendChild(empty);
    } else {
      for (const s of userSkills) userList.appendChild(makeSkillItem(s, { editable: true }));
    }
    mySection.appendChild(userList);
    container.appendChild(mySection);
  }

  window.__RUNCTX_POPUP__.renderSkills = renderSkills;

  // Re-render the Skills tab when the pinned tab changes, so the
  // "+ context" button appears/disappears without reopening the popup.
  if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (!changes || !changes.pinnedTabId) return;
      const skillsTab = document.getElementById("tab-skills");
      if (!skillsTab?.classList.contains("active")) return;
      renderSkills();
    });
  }
})();
