# Runctx Bridge

A lightweight automation bridge that connects AI chat applications (ChatGPT, Claude, Gemini, DeepSeek, etc.) with a local terminal workflow.

The goal is simple:

1. AI generates a runctx payload.
2. Browser extension detects and copies the payload.
3. `watchctx.py` validates and executes it locally.
4. Results are published back to the browser.
5. Extension injects the result into the chat.
6. Message is automatically sent.

This creates a continuous AI ↔ Local Project feedback loop.

---

# Architecture

## Browser Side

### Content Script

Loaded into supported AI chat applications:

- ChatGPT
- Claude
- Gemini
- DeepSeek

Responsibilities:

- Detect runctx payloads
- Copy payloads to clipboard
- Poll local bridge server
- Inject results back into chat
- Auto-send messages

### Adapters

Each platform has its own adapter.

Examples:

- chatgpt.js
- claude.js
- gemini.js
- deepseek.js

Responsibilities:

- Detect chat input
- Detect send button
- Detect busy state
- Handle platform-specific quirks

### Transports

#### DOM Transport

Primary injection mechanism for result.

Responsibilities:

- Inject text into chat composer
- Dispatch required events
- Simulate user interaction

#### HTTP Bridge Transport

Communicates with local bridge server.

Endpoints:

- GET /result - Get result without consuming
- POST /result/consume - Consume (delete) result after successful injection

#### Clipboard Transport (Payload only)

Used exclusively for payload delivery from browser to watchctx.py.

Responsibilities:

- Write payload to clipboard (browser → watchctx)
- Read payload from clipboard (watchctx only)

---

# Local Side

## watchctx.py

Main automation process.

Responsibilities:

- Watch clipboard
- Validate payloads
- Execute runctx
- Publish results
- Provide debugging APIs

Bridge server:

http://127.0.0.1:8765

Available endpoints:

### GET /result

Returns latest result without consuming.

Used by extension to fetch result.

### POST /result/consume

Consumes (deletes) the current result.

Called by extension only after successful injection into chat.

This ensures retry capability if injection fails.

---

# Automation Flow

## Payload Flow

AI Response

↓

Runctx payload detected

↓

PayloadWatcher copies to clipboard

↓

watchctx.py validates & executes

↓

runctx processes payload

↓

RUNCTX_RESULT published to bridge

↓

Extension polls GET /result (every 1s)

↓

ResultWatcher receives result (not consumed yet)

↓

Inject into chat (DOM or fallback)

├─ ✅ Success → POST /result/consume
└─ ❌ Failure → Retry (result still available)

↓

Auto-send message

✅ Complete!

---

# Supported Payload Types

- batch
- edit
- write
- delete
- move

Validation happens before execution.

Invalid payloads generate:

RUNCTX_RESULT
status: ignored

with detailed reasons.

---

# Claude Integration Issues (June 2026)

## Problem #1

### Symptom

Automation worked on ChatGPT.

Automation failed on Claude.

Results were detected but not injected.

### Root Cause

Claude uses a different DOM structure.

Generic adapter logic could not reliably locate:

- Composer
- Editable input
- Send button

### Fix

Created:

adapters/claude.js

Added:

- Claude-specific input detection
- Claude-specific send button detection
- Claude-specific busy state detection

---

## Problem #2

### Symptom

Automation stopped when browser focus moved elsewhere.

Example:

- Claude tab open
- User working in VSCode
- Result never injected

### Root Cause

Browser cannot access clipboard without user interaction (click).

### Fix

Bridge-first workflow now handles results without requiring clipboard access.

Result is delivered via HTTP bridge, eliminating clipboard dependency for result injection.

---

## Problem #3

### Symptom

Claude occasionally received focus but still failed to paste.

### Root Cause

Simple textContent replacement was insufficient.

Claude expects editor-like interaction.

### Fix

DOM transport improvements:

- focus()
- scrollIntoView()
- selection range creation
- execCommand('insertText')
- synthetic input events
- keyboard events

This more closely simulates real user input.

---

## Problem #4

### Symptom

Toast showed:

"Result pasted with fallback"

even though injection actually succeeded.

### Root Cause

Legacy fallback messaging remained after successful injection.

### Fix

Unified success messaging:

- Result injected
- Result injected from bridge

No misleading warning toast.

---

## Problem #5

### Symptom

Extension updated but Claude still behaved like old code.

### Root Cause

Chrome content scripts do not hot-reload inside already-open tabs.

Claude also keeps a long-lived SPA session.

Old content scripts remained active.

### Fix

After extension updates:

1. Reload extension
2. Close Claude tab completely
3. Open Claude again

Required whenever content script files change.

---

# Important Notes

## When Updating Adapters

Always:

1. Reload extension
2. Reload target AI page

Otherwise old content scripts may still run.

---

## When Debugging

Useful URLs:

### Get Current Result

http://127.0.0.1:8765/result

### Consume Result

POST http://127.0.0.1:8765/result/consume

---

# Future Improvements

## High Priority

- MutationObserver instead of polling intervals
- Background service worker state sync
- Automatic adapter diagnostics
- Extension version display in popup
- Live bridge status indicator
- Auto adapter health checks

## Medium Priority

- Multi-tab coordination
- Queue visualization
- Retry strategy for failed injections
- Structured event viewer

## Low Priority

- Metrics dashboard
- Performance timings
- Historical execution logs

---

# Current Status

Stable.

Successfully tested with:

- ChatGPT
- Claude

Core automation loop is functioning:

Payload Detection
→ Execution
→ Result Publishing
→ Injection
→ Auto Send

without manual copy/paste.
