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
      id: "dev-skill",
      label: "👨‍💻 Dev Agent",
      description: "Switch to Dev mode - code implementation",
      content:
        typeof DEV_SKILL_CONTENT !== "undefined"
          ? DEV_SKILL_CONTENT
          : "You are Dev Agent. Implement code and verify.",
    },
    {
      id: "reviewer-skill",
      label: "🔍 Reviewer Agent",
      description: "Switch to Reviewer mode - code review",
      content:
        typeof REVIEWER_SKILL_CONTENT !== "undefined"
          ? REVIEWER_SKILL_CONTENT
          : "You are Reviewer Agent. Review code and provide verdict.",
    },
    {
      id: "payload-skill",
      label: "📦 Payload Generator",
      description: "Remind how to generate correct payloads",
      content:
        typeof PAYLOAD_SKILL_CONTENT !== "undefined"
          ? PAYLOAD_SKILL_CONTENT
          : "# Payload Generator\n\n## PAYLOAD TYPES\n- shell: run shell commands\n- read: read files (with optional range)\n- replace: edit files (search and replace)\n- write: create/overwrite files\n\n## RULES\n- Each payload must have id (Unix timestamp ms)\n- Read exact source before replace\n- Search must match exactly once\n- FINAL OUTPUT = EXACTLY ONE JSON CODE BLOCK",
    },
    {
      id: "project-check-skill",
      label: "🔧 Project Check",
      description: "How to check projects by tech stack (JS, Python, .NET, Go, Rust, Java)",
      content:
        typeof PROJECT_CHECK_SKILL_CONTENT !== "undefined"
          ? PROJECT_CHECK_SKILL_CONTENT
          : "Check project by tech stack.",
    },
    {
      id: "test-writing-skill",
      label: "🧪 Test Writing",
      description: "Write tests, run single file, coverage > 90%",
      content:
        typeof TEST_WRITING_SKILL_CONTENT !== "undefined"
          ? TEST_WRITING_SKILL_CONTENT
          : "Write tests for project.",
    },
    {
      id: "refactor-skill",
      label: "🔄 Refactor",
      description: "Safe refactoring with scope analysis and verification",
      content:
        typeof REFACTOR_SKILL_CONTENT !== "undefined"
          ? REFACTOR_SKILL_CONTENT
          : "Refactor code safely.",
    },
    {
      id: "debugging-skill",
      label: "🐛 Debugging",
      description: "Debug with logs, read stack trace, fix errors",
      content:
        typeof DEBUGGING_SKILL_CONTENT !== "undefined"
          ? DEBUGGING_SKILL_CONTENT
          : "Debug code with logs.",
    },
  ];

  // Sort skills by label (alphabetical order, ignoring emoji)
  skills.sort((a, b) => {
    const labelA = a.label.replace(/[^\w\s]/g, "").trim();
    const labelB = b.label.replace(/[^\w\s]/g, "").trim();
    return labelA.localeCompare(labelB);
  });

  // Create skill items
  for (const skill of skills) {
    const item = document.createElement("div");
    item.className = "skill-item";
    item.style.cssText = `
      padding: 10px 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.6);
      cursor: pointer;
      transition: all 160ms ease;
    `;

    // Hover effect
    item.addEventListener("mouseenter", () => {
      item.style.borderColor = "rgba(56, 189, 248, 0.6)";
      item.style.background = "rgba(56, 189, 248, 0.08)";
    });
    item.addEventListener("mouseleave", () => {
      item.style.borderColor = "var(--border)";
      item.style.background = "rgba(15, 23, 42, 0.6)";
    });

    // Content
    const label = document.createElement("div");
    label.className = "skill-label";
    label.style.cssText = `
      font-weight: 600;
      font-size: 13px;
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    `;

    const labelText = document.createElement("span");
    labelText.textContent = skill.label;
    label.appendChild(labelText);

    const badge = document.createElement("span");
    badge.className = "skill-badge";
    badge.style.cssText = `
      font-size: 10px;
      color: var(--muted);
      opacity: 0.5;
    `;
    badge.textContent = "click to inject";
    label.appendChild(badge);

    const desc = document.createElement("div");
    desc.className = "skill-desc";
    desc.style.cssText = `
      font-size: 11px;
      color: var(--muted);
    `;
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
