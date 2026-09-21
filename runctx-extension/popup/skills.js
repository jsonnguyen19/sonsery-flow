// ============================================================
// SKILLS
// ============================================================

async function renderSkills() {
  const container = document.getElementById("skillsList");
  if (!container) return;

  // Clear existing
  container.innerHTML = "";

  // Skills from prompts/*.txt files
  const skills = [
    {
      id: "todo-task",
      label: "Todo Task",
      description: "Prompt nhanh: 'Hãy cho tôi payload để làm task sau: ...'",
      content:
        typeof TODO_TASK_CONTENT !== "undefined"
          ? TODO_TASK_CONTENT
          : "Hãy cho tôi payload để làm task sau: <mô tả task ở đây>\n\nYêu cầu: investigate trước → thực thi → kiểm tra → báo cáo. Chỉ xuất 1 block JSON duy nhất, đúng cú pháp, có id (Unix timestamp ms) và tool.",
    },
    {
      id: "dev-skill",
      label: "Dev Agent",
      description: "Switch to Dev mode - code implementation",
      content:
        typeof DEV_SKILL_CONTENT !== "undefined"
          ? DEV_SKILL_CONTENT
          : "You are Dev Agent. Implement code and verify.",
    },
    {
      id: "reviewer-skill",
      label: "Reviewer Agent",
      description: "Switch to Reviewer mode - code review",
      content:
        typeof REVIEWER_SKILL_CONTENT !== "undefined"
          ? REVIEWER_SKILL_CONTENT
          : "You are Reviewer Agent. Review code and provide verdict.",
    },
    {
      id: "payload-skill",
      label: "Payload Generator",
      description: "Remind how to generate correct payloads",
      content:
        typeof PAYLOAD_SKILL_CONTENT !== "undefined"
          ? PAYLOAD_SKILL_CONTENT
          : "# Payload Generator\n\n## PAYLOAD TYPES\n- shell: run shell commands\n- read: read files (with optional range)\n- replace: edit files (search and replace)\n- write: create/overwrite files\n\n## RULES\n- Each payload must have id (Unix timestamp ms)\n- Read exact source before replace\n- Search must match exactly once\n- FINAL OUTPUT = EXACTLY ONE JSON CODE BLOCK",
    },
    {
      id: "e2e-crud-skill",
      label: "Test E2E CRUD Runner",
      description: "Run 10-round CRUD scenario on tests/e2e files",
      content:
        typeof E2E_CRUD_SKILL_CONTENT !== "undefined"
          ? E2E_CRUD_SKILL_CONTENT
          : "# E2E CRUD Skill\n\nRun scenario on tests/e2e/: investigate -> mkdir -> write batches -> verify -> read -> replace -> verify -> report.\nDefault: 10 rounds, files N.js (1..10).",
    },
    {
      id: "e2e-switch-agents",
      label: "Test E2E Switch Agents",
      description: "DEV-REVIEWER switch ping scenario (10 rounds)",
      content:
        typeof E2E_SWITCH_AGENTS_CONTENT !== "undefined"
          ? E2E_SWITCH_AGENTS_CONTENT
          : "# E2E Switch Agents\n\nDEV-REVIEWER switch ping skill: 10 rounds, DEV opens, REVIEWER replies, alternate via switch payloads.",
    },
  ];

  // Sort skills by label
  skills.sort((a, b) => a.label.localeCompare(b.label));

  // Create skill items (styled via skills.css)
  for (const skill of skills) {
    const item = document.createElement("div");
    item.className = "skill-item";

    const label = document.createElement("div");
    label.className = "skill-label";

    const labelText = document.createElement("span");
    labelText.textContent = skill.label;
    label.appendChild(labelText);

    const badge = document.createElement("span");
    badge.className = "skill-badge";
    badge.textContent = "INJECT →";
    label.appendChild(badge);

    const desc = document.createElement("div");
    desc.className = "skill-desc";
    desc.textContent = skill.description;

    item.appendChild(label);
    item.appendChild(desc);

    // Click handler - inject as additional context (not override)
    item.addEventListener("click", async () => {
      const tab = await getActiveTab();
      if (!tab?.id) {
        toastInTab("No active tab", "error");
        return;
      }

      let contextText = skill.content;
      if (!contextText || contextText.trim() === "") {
        contextText = `# ${skill.label}\n\nYou are a ${skill.id} agent. Please help with the task.`;
      }

      // Add newline if not already present
      if (!contextText.endsWith("\n")) {
        contextText += "\n";
      }

      // Get current content from the input field first
      const currentContent = await getCurrentInputContent(tab.id);

      // If there's existing content, add skill after it with a newline
      let finalText = contextText;
      if (currentContent && currentContent.trim() !== "") {
        finalText = currentContent + "\n\n" + contextText;
      }

      const tokens = estimateTokens(finalText);
      chrome.runtime.sendMessage({
        type: "RUNCTX_TRACK_PAYLOAD",
        payload: finalText,
        label: `Skill: ${skill.label}`,
      });

      const injected = await injectContext(tab.id, finalText);
      if (injected) {
        toastInTab(`✅ ${skill.label} added (${tokens} tokens)`, "success");
      } else {
        toastInTab(`📋 ${skill.label} copied (${tokens} tokens)`, "info");
      }
    });

    container.appendChild(item);
  }
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.renderSkills = renderSkills;
