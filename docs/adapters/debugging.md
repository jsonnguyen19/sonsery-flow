# Adapter Debugging Guide

Guide to debug when integrating a new AI chat site (Qwen, DeepSeek, ChatGPT, Claude, Gemini...) into `runctx-extension`.

---

## 1. High-level architecture

```
content script (each AI tab)
  ├── AdapterRegistry           (adapters/index.js)
  │     ├── getCurrentAdapter() → select adapter by hostname
  │     ├── getChatInput()      → find input box
  │     ├── pasteTextToChat()   → paste terminal result into chat
  │     └── clickSendButton()   → click send button
  │
  ├── PayloadWatcher            (services/payload-watcher.js)
  │     ├── getLastPayloadBlock() → find the latest runctx JSON code block
  │     ├── hash dedup          → skip already-processed payloads
  │     └── ClipboardTransport.write()
  │
  ├── PayloadDetector           (services/payload-detector.js)
  │     └── getCodeBlocks()     → scan DOM for code blocks
  │
  ├── ResultWatcher             (services/result-watcher.js)
  │     └── read result from bridge, inject into chat, auto-send
  │
  └── Adapters (adapters/*.js)
        each adapter: matches(), getChatInput(), getSendButton(), getBusyReason(), collapseSidebar()
```

**Two-way data flow:**
- **Outbound (payload):** AI reply contains a runctx JSON block → PayloadDetector finds it → PayloadWatcher copies → clipboard → terminal reads.
- **Inbound (result):** terminal returns result → bridge HTTP → ResultWatcher reads → injects into chat input → auto-send → AI processes next.

---

## 2. How to enable console logs correctly

⚠️ **Important:** the DevTools Console runs in the **page context** by default, where `window.__RUNCTX__` is `undefined`.

You must switch context:
1. Open DevTools (F12)
2. In the **Console** tab, there is a context dropdown in the top-left
3. Select **"Sonsery Flow"** (extension name)
4. Now you can call `window.__RUNCTX__.*`

Filter logs with the `Sonsery Flow` keyword to cut noise.

---

## 3. Debug process when adding a new site

### Step 1: Check whether the adapter matches

```js
// In Console (Sonsery Flow context)
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().matches()
```

If `false` → the hostname in `matches()` is wrong, fix `adapters/<site>.js`.

### Step 2: Check whether the chat input is found

```js
window.__RUNCTX__.AdapterRegistry.getChatInput()
```

Must return an `HTMLElement` (textarea or contenteditable). If `null`:
- Open Inspect, click the chat box, look at the actual tag + class
- Add the selector to the adapter's `getChatInput()`

### Step 3: Check whether the send button is found

```js
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().getSendButton()
```

Must return a `<button>`. Note that the send button is often **disabled when input is empty** — paste text first, then check.

### Step 4: Check whether the detector sees the payload

```js
window.__RUNCTX__.PayloadDetector.getCodeBlocks()
```

Must return an array of text from code blocks in the DOM. If **empty** despite code blocks being visible → the selector in `getCodeBlocks()` is wrong. See section 5 (Monaco editor).

### Step 5: Check whether the detector catches the right runctx payload

```js
window.__RUNCTX__.PayloadDetector.getLastPayloadBlock()
```

Must return a JSON string with a runctx `"tool"` / `"type"`. If `null` despite `getCodeBlocks()` returning blocks → that block does not contain a tool declaration → check whether the AI actually returns runctx JSON (sometimes the AI returns markdown prose).

---

## 4. Case study: Qwen (chat.qwen.ai)

### DOM specifics

Qwen renders code blocks with **Monaco editor**, NOT `<pre>/<code>`:

```html
<div class="qwen-markdown-code-body json">
  <div class="qwen-markdown-code-editor-viewport">
    <div class="monaco-editor">
      <div class="view-lines">
        <div class="view-line"><span>{"id": 1, "tool": "read"}</span></div>
        <div class="view-line"><span>  ...</span></div>
      </div>
    </div>
  </div>
</div>
```

Each code line is a `div.view-line`. Text is in the `innerText` of the lines.

Input box:
```html
<textarea class="message-input-textarea" placeholder="Ask Qwen"></textarea>
```

Send button:
```html
<div class="chat-prompt-send-button">
  <button class="send-button disabled" disabled aria-label="Send">...</button>
</div>
```
The button has the `disabled` class + `disabled` attr when input is empty.

### Bugs encountered and fixes

**Bug 1: No payload could be copied.**
- Cause: `getCodeBlocks()` only searched `pre code, pre` → Qwen uses Monaco → not found.
- Fix: add a branch scanning `.qwen-markdown-code-body`, extract text from `.view-line` joined with `\n`.

**Bug 2: Only the first block was copied, later blocks were silent.**
- Cause: `getCodeBlocks()` used `root = getLatestAssistantMessage()` → the message selector matched the wrong old container → the new message was outside root → not scanned.
- Fix: **always scan `document`**, drop the `root` dependency. Dedup with a `Set` to avoid nested `pre` inside `pre code` and Monaco duplicates.

**Bug 3: JSON parse failed due to `\u00a0` (non-breaking space).**
- Cause: Monaco uses `&nbsp;` for leading whitespace → `innerText` keeps `\u00a0` → `JSON.parse` fails.
- Fix: in `extractMonacoCodeText()`, replace `/\u00a0/g` → `" "`.

---

## 5. Handling Monaco editor (used by many sites)

Monaco has 2 things to keep in mind:

**a) Virtual scroll:** Monaco only renders visible lines. If a code block is long and scrolled, `querySelectorAll('.view-line')` returns only visible lines → text is missing → invalid JSON.

→ runctx payloads are short (a few dozen lines) so this rarely happens. If it does, you must scroll to let Monaco render everything, or read directly from the Monaco model via `monaco.editor.getModels()` (hard because the extension runs in the isolated world).

**b) `&nbsp;`:** Always normalize `\u00a0` → space before `JSON.parse`.

---

## 6. Available debug logs

Business logs (not debug) are already in the code, useful for tracking the flow:

| Log | File | Meaning |
|-----|------|---------|
| `Payload copied after stable wait` | payload-watcher.js | Payload copied successfully |
| `Bridge result received` | result-watcher.js | Result received from terminal |
| `New result detected` | result-watcher.js | New result, about to inject |
| `DOM inject finished` | result-watcher.js | Pasted into chat input |
| `Auto send finished` | result-watcher.js | Send button clicked |
| `Payload clipboard write failed` | payload-watcher.js | Copy failed |
| `Result injection failed` | result-watcher.js | Chat input not found |

### How to enable temporary debug

When deep debugging, insert `window.__RUNCTX__.Logger?.debug(...)` where you need to see. **Remember to remove before committing.**

Common insertion points:

```js
// payload-watcher.js - at the start of copyPayloadIfNeeded
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] enabled?", state.enabled);

// payload-watcher.js - after getLastPayloadBlock
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] candidate:", {
  length: payload?.length,
  preview: payload?.slice(0, 80),
});

// payload-watcher.js - hash duplicate branch
window.__RUNCTX__.Logger?.debug("[PayloadWatcher] hash skip", {
  hash: payloadHash,
  payloadId,
});

// payload-detector.js - at the end of getCodeBlocks
window.__RUNCTX__.Logger?.debug("[PayloadDetector] blocks:", {
  count: blocks.length,
  previews: blocks.map((b) => b.slice(0, 60)),
});
```

Run `npm run lint:js` before committing to make sure no logs are left.

---

## 7. Checklist when adding a new site

- [ ] Create `adapters/<site>.js` with `matches()`, `getChatInput()`, `getSendButton()`, `getBusyReason()`, `collapseSidebar()`
- [ ] Add the hostname to `manifest.json`: `host_permissions`, `content_scripts.matches`, and load `adapters/<site>.js`
- [ ] Add the hostname to the allowlist in `popup/helpers.js` (`autoCollapseSidebar`, `runInTab`)
- [ ] If the site renders code with Monaco/CodeMirror (not `pre`), add a branch to `getCodeBlocks()` in `payload-detector.js`
- [ ] Test: send 3 payloads in a row, confirm all 3 are copied
- [ ] Reload the extension + F5 the tab before testing

---

## 8. Useful Console commands (Sonsery Flow context)

```js
// View current state
chrome.storage.local.get(["enabled", "payloadCount", "resultCount"])

// Force-enable automation
chrome.storage.local.set({ enabled: true })

// Reset the payload dedup queue to retest an old payload.
// The queue is per-tab, persisted under `processedPayloadKeys_<tabId>` in
// chrome.storage.local (survives F5 / browser restart / extension reload).
// The popup exposes a View/Search/Reset UI (Settings tab → Payload queue).
// From the console:
const tabId = (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
await chrome.storage.local.remove(`processedPayloadKeys_${tabId}`);
// (Reload the tab afterwards so the content script re-hydrates an empty queue.)

// View all code blocks the detector sees
window.__RUNCTX__.PayloadDetector.getCodeBlocks()

// View the last runctx block
window.__RUNCTX__.PayloadDetector.getLastPayloadBlock()

// Check adapter match
window.__RUNCTX__.AdapterRegistry.getCurrentAdapter().matches()
```
