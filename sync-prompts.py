#!/usr/bin/env python3
"""Sync prompts from prompts/*.txt to runctx-extension/popup.js

Cấu trúc:
- agentctx.txt: Generic context (base)
- dev.txt: Kế thừa từ agentctx + Dev role
- reviewer.txt: Kế thừa từ agentctx + Reviewer role
"""

import re
import sys
from pathlib import Path


def read_prompt_file(filepath):
    """Read prompt file and escape for JavaScript template literal"""
    with open(filepath, encoding="utf-8") as f:
        content = f.read()
    # Remove file header comments (lines starting with #)
    lines = content.split("\n")
    cleaned_lines = []
    for line in lines:
        if line.strip().startswith("#") and not line.strip().startswith("##"):
            continue
        cleaned_lines.append(line)
    content = "\n".join(cleaned_lines).strip()
    # Escape for template literal
    content = content.replace("\\", "\\\\")
    content = content.replace("`", "\\`")
    content = content.replace("${", "\\${")
    return content


def main():
    script_dir = Path(__file__).parent.absolute()
    prompts_dir = script_dir / "prompts"
    popup_js = script_dir / "runctx-extension" / "popup.js"

    print(f"📁 Syncing prompts from {prompts_dir} to {popup_js}...")

    if not prompts_dir.exists():
        print(f"❌ Error: prompts directory not found at {prompts_dir}")
        sys.exit(1)

    if not popup_js.exists():
        print(f"❌ Error: popup.js not found at {popup_js}")
        sys.exit(1)

    # Create backup
    backup_path = popup_js.with_suffix(".js.bak")
    import shutil

    shutil.copy2(popup_js, backup_path)
    print(f"✅ Backup created: {backup_path}")

    # Read prompts
    prompts = {}
    for name in [
        "agentctx",
        "dev",
        "reviewer",
        "payload-skill",
        "dev-skill",
        "reviewer-skill",
        "project-check-skill",
        "test-writing-skill",
        "refactor-skill",
        "debugging-skill",
    ]:
        filepath = prompts_dir / f"{name}.txt"
        if filepath.exists():
            prompts[name] = read_prompt_file(filepath)
            print(f"  📄 Read {name}.txt ({len(prompts[name])} chars)")
        else:
            print(f"  ⚠️ Warning: {name}.txt not found, using empty string")
            prompts[name] = ""

    # Read current popup.js
    with open(popup_js, encoding="utf-8") as f:
        content = f.read()

    # Build new content
    new_section = f"""// Context templates - will be synced from prompts/*.txt via sync-prompts.py
const AGENTCTX_CONTENT = `{prompts["agentctx"]}`;
const DEV_CONTENT = `{prompts["dev"]}`;
const REVIEWER_CONTENT = `{prompts["reviewer"]}`;
const PAYLOAD_SKILL_CONTENT = `{prompts["payload-skill"]}`;
const DEV_SKILL_CONTENT = `{prompts["dev-skill"]}`;
const REVIEWER_SKILL_CONTENT = `{prompts["reviewer-skill"]}`;
const PROJECT_CHECK_SKILL_CONTENT = `{prompts["project-check-skill"]}`;
const TEST_WRITING_SKILL_CONTENT = `{prompts["test-writing-skill"]}`;
const REFACTOR_SKILL_CONTENT = `{prompts["refactor-skill"]}`;
const DEBUGGING_SKILL_CONTENT = `{prompts["debugging-skill"]}`;
"""

    # Find the section to replace
    pattern = r"(// Context templates.*?)(?=\n\s*\n\s*async function injectContext)"

    new_content = re.sub(pattern, new_section, content, flags=re.DOTALL)

    if new_content == content:
        print("⚠️ Warning: No replacement made. Trying fallback method...")
        # Fallback: find by line numbers
        lines = content.split("\n")
        start_idx = -1
        end_idx = -1

        for i, line in enumerate(lines):
            if line.strip().startswith("// Context templates"):
                start_idx = i
            if (
                start_idx != -1
                and i > start_idx
                and line.strip() == ""
                and i > start_idx + 5
                and i + 1 < len(lines)
                and "async function injectContext" in lines[i + 1]
            ):
                end_idx = i
                break

        if start_idx != -1 and end_idx != -1:
            lines[start_idx:end_idx] = new_section.split("\n")
            new_content = "\n".join(lines)
        else:
            print("❌ Error: Could not find the context templates section")
            sys.exit(1)

    # Write back
    with open(popup_js, "w", encoding="utf-8") as f:
        f.write(new_content)

    print("✅ Sync complete!")
    print("")
    print("📝 Changes:")
    print("  - agentctx.txt → AGENTCTX_CONTENT (generic)")
    print("  - dev.txt → DEV_CONTENT (agentctx + Dev role)")
    print("  - reviewer.txt → REVIEWER_CONTENT (agentctx + Reviewer role)")
    print("  - payload-skill.txt → PAYLOAD_SKILL_CONTENT (payload generator)")
    print("  - dev-skill.txt → DEV_SKILL_CONTENT (dev role skill)")
    print("  - reviewer-skill.txt → REVIEWER_SKILL_CONTENT (reviewer role skill)")
    print("  - project-check-skill.txt → PROJECT_CHECK_SKILL_CONTENT (project check skill)")
    print("  - test-writing-skill.txt → TEST_WRITING_SKILL_CONTENT (test writing skill)")
    print("  - refactor-skill.txt → REFACTOR_SKILL_CONTENT (refactor skill)")
    print("  - debugging-skill.txt → DEBUGGING_SKILL_CONTENT (debugging skill)")
    print("")
    print("🔄 Remember to reload extension after sync!")


if __name__ == "__main__":
    main()
