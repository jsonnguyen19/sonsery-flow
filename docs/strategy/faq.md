# FAQ — Frequently Asked Questions (customer perspective)

> This doc compiles questions from the customer's perspective (pre-order questions)
> + official answers. Used for:
> - Landing page (public FAQ).
> - Support template after purchase.
> - Internal: direction for writing docs/onboarding.
>
> Created: 2026-09-20 · Version: v0.7.0
>
> **Terminology note:** the two builds are called **Community** (MIT, open
> source) and **Pro** ($39). Older docs sometimes say "Free" — treat it as
> Community. See [`split/0-overview.md`](../split/0-overview.md) for the
> authoritative feature table.

---

## A. About the product

### A1. What is Sonsery Flow?

It's a bridge between web AI Chat (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi, …) and the local terminal. You chat with the AI as usual, the AI produces a JSON payload, the tool automatically runs the command on your machine and returns the result to the AI — forming an automation loop.

### A2. How is this different from Cursor / Claude Code?

| Difference | Cursor / Claude Code | Sonsery Flow |
|---|---|---|
| Need an API key? | Yes | **No** |
| Cost | $20/month | Community free / $39 one-time Pro |
| Use free web AI? | No | **Yes** |
| Multi-AI (ChatGPT + Claude + DS simultaneously)? | No | **Yes** |
| Multi-agent Dev ↔ Reviewer? | No | **Yes** (Pro) |

**In short:** If you already pay $20/month for Cursor and it works fine → no need to switch. If you want to use free web AI and still have a coding agent → Sonsery Flow is a choice.

### A3. Why use this instead of manually copy-pasting?

You copy the payload → paste into terminal → copy output → paste back into chat. Each round is 4 manual steps. Sonsery Flow's automation does all 4 steps automatically, running the loop continuously. Saves 80% of operations.

### A4. I use ChatGPT Plus / Claude Pro already, do I need this tool?

Yes. Plus/Pro is just **a stronger AI edition**, it still can't run commands on your machine. Sonsery Flow adds that capability. You pay $20/month for the AI + $39 one-time for the tool = cheaper total cost than Cursor if you use many AIs.

---

## B. About pricing & plans

### B1. Is Community time-limited? Is it a trial?

**No.** Community is **open source, free forever** (MIT). No trial, no watermark, no day limit. You can run the core automation loop forever.

### B2. What does Community lack compared to Pro?

- **Community (MIT, free):** full automation flow (`shell` / `read` / `replace` / `write`) + **5 adapters** (ChatGPT, Claude, Gemini, DeepSeek, fallback) + `agentctx` prompt + **Flow, Stats (overview only), History, Settings** tabs.
- **Pro ($39):** adds the **Project, Terminal, Skills** tabs, **all 13 adapters**, multi-agent Dev↔Reviewer switch, all prompt skills, **diff preview** (which also covers the dangerous-`shell` preview), **@mention file**, **Custom Skills**, **Payload Analytics** UI (By Tool / By AI / Timeline + CSV/JSON export), **Mobile remote**, and the **Firefox build**.

> **Principle:** Community is an **edition**, not a trial. The core flow runs
> forever, no gate, no quota. See [`split/0-overview.md`](../split/0-overview.md)
> for the exact table — that doc is the single source of truth.

### B3. Why $39 one-time instead of a subscription?

Because the tool self-hosts on your machine — we have no server cost. A subscription for a local tool is nonsense. $39 one-time = you buy, use forever. If you want updates after the first year → buy Maintenance ($15/year, optional).

### B4. After 1 year, is the tool locked?

**No.** The old Pro version still runs normally. It just **doesn't receive new updates** (adapter fixes when web AI changes DOM, new features). Want updates → buy Maintenance $15/year.

### B5. Is there a Pro trial?

No automatic trial yet. But Community is strong enough to try the entire automation flow before deciding to buy Pro. If you still want a Pro trial, contact support email.

### B6. Refund policy?

Refund within 14 days if the tool doesn't run on your machine (due to a technical fault on the tool side). No refund if you change your mind after using it.

---

## C. Technical

### C1. Detailed system requirements?

| Component | Requirement |
|---|---|
| OS | Windows 10+, macOS 11+, Linux (Ubuntu 20.04+ / equivalent) |
| Python | 3.8 or above (3.11+ recommended) |
| Browser | Chrome 100+ or Edge 100+ (Firefox build available for Pro) |
| RAM | 4GB (8GB recommended) |
| Storage | ~200MB for Python env + extension |
| Network | Yes (to open AI web + check Pro license) |
| Permissions | Permission to install extension + run Python script in terminal |

No GPU, no Docker, no admin/root needed (except when installing Python).

### C1b. Do you support Firefox / Safari?

**Firefox: yes (Pro).** A dedicated Firefox build is produced by
`pnpm ext:firefox` into `runctx-extension-firefox/`; see
[`FIREFOX.md`](../dev/firefox.md). The Community build is Chrome/Edge only (the
Firefox layer is stripped).

**Safari: no.** Safari uses a different extension API and requires an Apple
Developer account → low priority.

**Workaround for any unsupported browser:** the terminal bridge (Python) is
browser-agnostic — you can always copy/paste payloads manually.

### C1c. Do I need Docker?

**No.** The tool runs directly on your machine (Python + browser extension). No Docker, no container, no WSL.

If you want to isolate the environment → wrapping the Python env in Docker/venv is up to you, but the tool doesn't require it.

### C1d. Does the tool support Vietnamese?

**Yes.** The tool is language-agnostic:

- **AI prompt:** you chat with the AI in Vietnamese as usual — the AI produces the correct payload format. The Pro repo's `agentctx.txt` is Vietnamese; the Community build ships an English template (see [`split/3-workflow.md`](../split/3-workflow.md) → `SYNC_PROMPTS_MODE`).
- **Extension UI:** currently **English** (labels, buttons, toasts). Future roadmap: i18n with Vietnamese + English.
- **Support:** email/Discord supports both Vietnamese and English.

### C2. Do I need an OpenAI / Anthropic API key?

**No.** The tool uses web AI via the browser, no API calls. You log into ChatGPT/Claude as usual.

### C3. Does the tool send my code to any server?

**No.** The tool runs entirely locally. The bridge only binds `127.0.0.1` (localhost). Your code never leaves your machine.

### C4. What if DeepSeek (or the AI I use) limits / blocks me?

You switch the adapter to another AI in the extension. Pro supports 13 adapters (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi, HuggingFace, Ptero, Duck, Arena, AI Studio, fallback). If 1 AI limits → switch to another tab, continue the workflow. No context lost because payload/result lives in the clipboard.

### C5. If web AI changes UI (DOM), will the tool break?

May break the adapter. This is why there's a Maintenance plan — we fix adapters when web AI changes DOM. During the first year after buying Pro, adapter fixes are free.

### C6. Does the tool auto-modify my files?

Yes, but controlled:
- `replace` matches **exactly once** — if it matches multiple times or none, the tool errors instead of blindly editing.
- `write` overwrites the file — be careful.
- **Diff preview** (Pro) lets you review `replace` / `write` before applying, and also previews **dangerous `shell`** commands (e.g. `rm -rf`, `git push --force`). See [`features/diff-preview.md`](../features/diff-preview.md).

### C7. Can I add new tools myself?

**The core is open source (MIT)** → you can fork and add handlers in `runctx/handlers.py` and register them in `runctx/dispatcher.py`. Custom tool UI (users define their own via the interface) is a future roadmap item.

See also E2 about license and fork rights.

### C8. How does multi-agent Dev/Reviewer work?

You open 2 AI tabs (e.g. ChatGPT + Claude), set 1 tab as Dev, 1 as Reviewer. Dev finishes coding → sends a `switch` payload → the tool auto-switches to the Reviewer tab + injects the message. Reviewer reviews → sends back to Dev. The loop is automatic. See [`features/multi-agent.md`](../features/multi-agent.md).

### C9. Can I use multiple AIs at once?

Yes. Open multiple tabs, each with a different AI, the tool detects payloads from the active (pinned) tab. You can switch between AIs without losing the workflow.

### C10. Does the tool work with local AI (Ollama, LM Studio)?

Currently only web AI is supported. Local AI needs its own adapter — future roadmap if there's enough demand.

---

## D. Operations & support

### D1. Is setup difficult?

There's a one-command setup script: `python3 scripts/setup.py` — auto-creates the Python env, installs deps, creates the `./run` / `./sync` / `./run-mobile` wrappers. See the README quick start.

### D2. Who do I ask when I hit an error?

- Community: GitHub Issues.
- Pro: email support (during the first year).
- Maintenance: priority support.

### D3. Is there a Discord/Telegram?

Yes. Links in the landing page + README. Community users join together, Pro users have a private channel.

### D4. How often are updates released?

Minor updates (bug fixes, adapter fixes): every 2–4 weeks as needed. Major updates (big features): 6–12 months.

### D5. I bought Pro, how many machines can I use it on?

Personal license key — usable on **up to 3 of your machines** (laptop + desktop + backup). Don't share with others.

### D6. What if I lose my license key?

Contact support email with proof of purchase → reissued.

---

## E. About open source

### E1. What's open source, what isn't?

- **Open source (MIT):** `watchctx.py`, `runctx/` (watcher, bridge, dispatcher, 4 handlers: shell/read/replace/write), Community extension (Flow / Stats-overview / History / Settings + automation flow), 5 adapters (ChatGPT / Claude / Gemini / DeepSeek / fallback).
- **Closed (Pro):** Project / Terminal / Skills tabs, the License UI + gate, multi-agent Dev↔Reviewer, the 8 Pro adapters, prompt skills, diff preview, @mention, Custom Skills, Payload Analytics, Mobile remote, Firefox build.
- For the authoritative boundary see [`split/1-file-classification.md`](../split/1-file-classification.md).

### E2. Can I fork and resell?

**Core license: MIT** (locked for v1.0).

- **Allowed:** fork, modify, commercial use, embed in other products, redistribute — as long as you keep the original copyright notice.
- **Not allowed:** use the name "Sonsery Flow" for your fork (trademark), resell the **Pro extension** (closed part) as your own product.
- **Pro part (full extension UI):** proprietary, not open source. You can write your own UI on top of the MIT core — completely legal.

**Why MIT instead of Apache 2.0?** MIT is simpler, suited to a small tool; Apache 2.0 adds a patent grant but isn't necessary at this scale. If the community requests it, we can switch to Apache 2.0 in v2.0 (backward compatible).

### E3. Can I contribute?

Yes. Pull requests for the core (`watchctx.py` + `runctx/`) are welcome. New adapters are also accepted if quality is good. See [`CONTRIBUTING.md`](../../CONTRIBUTING.md).

---

## F. Hard questions / objections (objection handling)

### F1. "Why not use the ChatGPT API directly and build it myself?"

You can. But: (1) API costs per token, (2) you have to write the bridge + UI + adapters for each AI yourself, (3) you have to maintain it when AI changes. Sonsery Flow does it all for you, $39 one-time is far cheaper than many hours of coding.

### F2. "Will web AI detect and ban this tool?"

The tool runs as a normal extension, doesn't inject anything weird into the AI page. Low risk, but not zero — use responsibly.

### F3. "Is $39 expensive?"

**Concrete ROI:**

- **vs Cursor:** $20/month × 12 = $240/year. $39 one-time = **save $201 the first year**, $240/year afterward.
- **vs your time:** if you value your time at $15/hour (junior VN rate), $39 ≈ **2.6 hours of work**. If the tool saves 10 minutes/day → **break-even after 16 days**.
- **vs building it yourself:** bridge + adapter for 2 AIs + basic UI ≈ 40–60 hours of coding. At $15/hour = $600–900. $39 = **1/15 the cost**.
- **vs API:** using the ChatGPT 4o API for 1000 requests/day ≈ $10–30/month. Free web AI = $0.

If you find Community sufficient → no need to buy, no problem. This is a voluntary upgrade, not mandatory.

### F4. "What if the tool is abandoned?"

The core is open source → the community can fork and continue. You're not locked in.

### F5. "Why not make it SaaS for easier use?"

Because self-host is cheaper for users (no monthly server cost) and safer for code (never leaves the machine). SaaS is a future roadmap item if there's enough demand.

---

## G. Post-purchase questions (support scenario)

### G1. I installed Pro but the Project tab doesn't show

Check: (1) the extension loaded from `runctx-extension/` (not the Community
build), (2) `chrome://extensions/` → Reload, (3) the bridge is running
(`./run`). If the automation toggle refuses to work, check **Settings →
License** — the Pro build has a **license gate** that pauses automation when the
key is `invalid` / `unlicensed` / `stale`. If it still fails → send the Terminal
log to support.

> Note: the license subsystem currently runs in **simulated mode**
> (`SIMULATE = true` in `popup/license.js`) — any `SF-PR-` / `SF-MT-` /
> `SF-POC-` key activates locally. Real-API activation is pending.

### G2. DeepSeek adapter doesn't detect payload

DeepSeek may have changed its DOM. Report via email with a screenshot. We'll fix in the next update (free during the first year).

### G3. I want to move my license to a new machine

Deactivate the old machine (Settings → License → Deactivate), activate the new one. If you can't deactivate → contact support.

### G4. I want to use Pro on many machines / for a team

**Personal (default):** 1 Pro license usable on **up to 3 of your machines** (laptop + desktop + backup). Deactivate the old machine before activating a new one if you exceed 3.

**Team (3+ people):** currently **no official team plan**. Contact support email with the count + needs → we'll issue a team license at a negotiated price (expected $99/machine one-time for teams ≥3, or a site license $299). An official team plan will be in the roadmap.

**Free machine transfers:** unlimited deactivate/activate, as long as you don't share the key with outsiders.

---

## H. Internal notes

- This FAQ will be trimmed to 10–15 questions for the landing page.
- Questions F1–F5 are **objection handling** — used in sales copy + demo videos.
- New questions arising after purchase → append to section G.
- Cross links: [`split/0-overview.md`](../split/0-overview.md) (authoritative feature table) + [`split/1-file-classification.md`](../split/1-file-classification.md) (file boundary) + [`features/multi-agent.md`](../features/multi-agent.md) (question C8).
