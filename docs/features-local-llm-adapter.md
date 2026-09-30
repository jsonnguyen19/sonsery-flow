# Local LLM Adapter — Ollama / LM Studio

> Allow using local AI (Ollama, LM Studio, llama.cpp) as a fallback when web AI is out of quota. Created: 2026-09-24 · Status: DESIGN (direction not locked yet)

---

## 1. Context

The extension currently only works by injecting/pasting into the **web AI DOM** (ChatGPT, Claude, DeepSeek, ...). Each adapter handles:

- `getChatInput()` → find the composer.
- `getSendButton()` → click send.
- `pasteTextToChat()` → inject text.
- Detect response, detect payload in a code block.

Local AI (Ollama, LM Studio) runs as a **local HTTP server** (`http://localhost:11434` / `http://localhost:1234`), with no web DOM for an adapter to attach to → needs a different approach.

---

## 2. Goals

1. Users can chat with local models in the same automation workflow (payload → clipboard → terminal → result → inject).
2. Use as a **fallback** when web AI limits / fails / goes offline.
3. Don't break the current adapter architecture.
4. **Not requiring Chrome** — but if Chrome is used, it must work like ChatGPT in the workflow.

---

## 3. Three approaches

### Approach A — Extension renders a local chat page

**Idea:** The extension has a page `chrome-extension://<id>/ollama.html` — a simple chat UI (input + history + send). An `ollama` adapter matches this URL, working exactly like a web AI adapter.

```
┌────────────────────────────────┐
│ Ollama Chat                     │
│ ┌────────────────────────────┐ │
│ │ You: refactor auth.js      │ │
│ │ AI: {tool: shell, ...}     │ │  ← code block containing payload
│ │                            │ │
│ └────────────────────────────┘ │
│ [ input box          ] [Send]  │
└────────────────────────────────┘
```

**Backend:** `ollama.html` calls `fetch('http://localhost:11434/api/chat')` → stream response → render.

**Pros:**
- Reuses 100% of the pipeline: the `ollama` adapter only needs `getChatInput`, `getSendButton`, `matches`.
- PayloadDetector + ResultWatcher work identically.
- Multi-agent, tab switch, diff preview — all free.
- No need to add RPC in `runctx/bridge.py`.

**Cons:**
- Must write the chat UI (~200 lines HTML/JS/CSS).
- Must add the host permission `chrome-extension://*/*` for the extension itself (actually already present).
- Streaming response → must write your own markdown renderer (no full markdown needed, just `<pre><code>` for the payload).

**Effort:** ~2-3 days for MVP, ~1 week to polish.

### Approach B — Call the API from the background, render in the side panel

**Idea:** No need for a chat tab. The side panel has a new `Local` tab — chat right in the side panel, calling `fetch` from the background.

**Pros:**
- No need for a separate tab.
- Leaner UI (only 1 panel).

**Cons:**
- Off-architecture — every other adapter relies on web DOM, so you'd need a special branch.
- PayloadDetector/ResultWatcher must be modified to receive payloads from a non-DOM source.
- Streaming UI must be written inside the side panel (harder than a separate tab because the side panel is tight at ~360px).
- Multi-agent switch can't be used (no tab to switch).

**Effort:** ~3-5 days, higher risk.

### Approach C — No integration, just document manual usage for users

**Idea:** The user opens LM Studio (which has a built-in chat UI), manually copies the payload → pastes into the terminal.

**Pros:** 0 effort.
**Cons:** Loses all the automation value. Not a feature, just a workaround.

---

## 4. Comparison & recommendation

| Criterion | Approach A | Approach B | Approach C |
|---|---|---|---|
| Reuse existing pipeline | ★★★★★ | ★★ | — |
| Effort | 2–3 days | 3–5 days | 0 |
| Technical risk | Low | Medium | — |
| Multi-agent support | Yes | No | — |
| Switch tab | Yes | No | — |
| Chat UI to write | Yes (simple) | Yes (complex) | No |
| Future extensibility (llama.cpp, vLLM) | Easy | Hard | — |

**Recommendation:** Approach A. Reason:
- Reuses almost all the existing infrastructure (adapter, detector, watcher, switch, diff-preview).
- Low risk, moderate effort.
- Easy to extend: to support llama.cpp/vLLM, just change the endpoint in `ollama.html`.
- The chat page can share CSS with the side panel (design tokens), consistent vibe.

---

## 5. Details of Approach A

### 5.1 The `ollama.html` page

- Layout: header (model selector + settings) + message list + input box.
- Model selector: fetch `GET /api/tags` from Ollama → dropdown.
- Settings: `baseUrl` (default `http://localhost:11434`), `model`, `systemPrompt`.
- Messages: render basic markdown (heading, list, code, bold/italic). Payload JSON wrapped in `<pre><code>` exactly like ChatGPT.
- Input: `<textarea>` + Send button.
- Stream: `POST /api/chat` with `stream: true` → read chunks → append.

### 5.2 `ollama.js` adapter

```js
{
  matches() {
    return location.protocol === "chrome-extension:" && location.pathname.endsWith("ollama.html");
  },
  getChatInput() { return document.querySelector("#ollamaInput"); },
  getSendButton() { return document.querySelector("#ollamaSend"); },
  getBusyReason() { return document.querySelector("#ollamaSend")?.disabled ? "busy" : null; },
  collapseSidebar() { return false; },
}
```

### 5.3 Manifest

- `content_scripts.matches`: add `chrome-extension://<id>/ollama.html` (via `web_accessible_resources` pattern or `content_scripts.matches` with the `chrome-extension` scheme).
  - **Note:** Chrome MV3 **does not allow** `content_scripts.matches` with the `chrome-extension` scheme directly. You must use `chrome.scripting.executeScript` on page load, OR load the script directly in `ollama.html` via `<script src="content-scripts-bundle.js">`.
  - **Practical solution:** `ollama.html` loads a bundle `local-chat.js` — this bundle imports the required modules from `services/` via ES modules or a script tag per file.
  - This is the **hardest part** of Approach A — be careful wiring the scripts.
- `host_permissions`: add `http://localhost:11434/*` + `http://localhost:1234/*` for fetch.

### 5.4 Model compatibility

Ollama models are weaker than web AI — the JSON payload format may be wrong:

- Use a stricter `agentctx.txt` prompt (few-shot examples in the prompt).
- May need a dedicated prompt tuning for local models.
- Recommendation: use a ≥7B model for JSON payloads (Qwen2.5-coder-7b, DeepSeek-coder-v2-lite, CodeLlama-13b).

---

## 6. Invariants

- `ollama.html` is an extension page, not a third-party page — no external CSP.
- Fetch only to `http://localhost:*` or `http://127.0.0.1:*`.
- Doesn't send user code to an external server (unlike Ollama local).
- The `ollama` adapter is optional — if Ollama isn't installed, the extension still works normally.

---

## 7. Files to touch (Approach A)

| File | Change |
|---|---|
| `runctx-extension/ollama.html` | **New** — chat UI page |
| `runctx-extension/ollama.js` | **New** — chat logic + stream |
| `runctx-extension/ollama.css` | **New** — style using design tokens |
| `runctx-extension/adapters/ollama.js` | **New** — adapter for the extension page |
| `runctx-extension/adapters/index.js` | Register the new adapter |
| `runctx-extension/manifest.json` | Add `host_permissions`, `web_accessible_resources`, wire the script for `ollama.html` |
| `runctx-extension/popup.html` | (optional) add an "Open local chat" link |

---

## 8. Test plan

**Setup:**
- Install Ollama + pull the model `qwen2.5-coder:7b`.
- Load the extension → open `chrome-extension://<id>/ollama.html`.
- Chat one simple line → stream returns.

**Automation:**
- Prompt "give me a shell ls payload" → AI returns a JSON code block → PayloadWatcher copies → the clipboard has the payload.
- Terminal runs → result → ResultWatcher injects back → AI receives the result.
- 3 loop iterations with no errors.

**Multi-agent:**
- Set the ollama tab role to Dev, ChatGPT to Reviewer → switch payload from ollama → ChatGPT switch OK.

**Edge case:**
- Ollama not running → clear error toast.
- Model not pulled → 404 error → show `ollama pull` instructions.
- Network timeout → retry or report error.

---

## 9. To do (if Approach A is locked)

- [ ] Lock the approach with the boss.
- [ ] Prototype `ollama.html` + basic chat.
- [ ] `ollama` adapter + wire into `content_scripts` correctly.
- [ ] Test the automation loop end-to-end.
- [ ] Prompt tuning for local models.
- [ ] User guide docs.

---

## 10. Out of scope

- Support for llama.cpp / vLLM / Text Generation WebUI (Phase 2, same mechanism).
- Streaming tools (Ollama function calling API).
- Embedding / RAG.
- Model downloader in the extension.
- Auto-detect whether Ollama is running.

---

## 11. Cross links

- `ai-web-adapters.md` — current adapter list.
- `adapter-debugging.md` — adapter debugging process.
- `features-mention.md` — if you want `@file` in ollama chat.
- `features-multi-agent.md` — switch tab.
