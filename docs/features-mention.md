# @mention File in Chat Input — Design & Plan

> Goal: user types `@` in the AI web chat box → file dropdown appears → select → insert
> `path + file content` right at the cursor position, preserving the prompt already typed.
> Created: 2026-09-17 · Version: v0.7.0 · Status: IMPLEMENTED (MVP, DeepSeek adapter).

---

## 0. Context

### 0.1 Current problem

The current context injection method (`injectMessage` in `background.js`) **OVERWRITES the entire**
chat box. The user is typing a draft prompt → inject → everything lost. Can't insert a file mid-line.

### 0.2 Solution

`@mention` — type `@` right in the chat box → file dropdown → click/select → insert at the cursor
position. Like Cursor/Copilot. This is the **signature UX** of an AI coding agent.

### 0.3 Why the adapter architecture needs extension from the start

The project has 13 adapters (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Kimi, Z.ai, Duck,
Arena, HuggingFace, Ptero, ...). Each site uses a different editor:

| Site | Editor / Composer |
|---|---|
| ChatGPT | ProseMirror (`#prompt-textarea`) |
| Claude | ProseMirror |
| Gemini | Quill editor |
| DeepSeek | contenteditable (React) |
| Qwen | contenteditable |
| Kimi | Lexical editor |

If we hard-code @mention per site → multiplied bugs, huge maintenance.
**Must abstract: shared core + adapter provides a small interface.**

---

## 1. Architecture — 2 layers

```
┌─────────────────────────────────────────────────────────────┐
│  mention/core.js — knows NOTHING about the site              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionController                                    │    │
│  │  - detect @ trigger (input event + parse text)       │    │
│  │  - manage dropdown lifecycle                         │    │
│  │  - keyboard nav (arrow/enter/esc)                    │    │
│  │  - insert file into composer                         │    │
│  │  - format path + content (Option B, dynamic fence)   │    │
│  └─────────────────────────────────────────────────────┘    │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionDropdown (Shadow DOM closed)                  │    │
│  │  - render list                                       │    │
│  │  - position by caret rect + flip                     │    │
│  │  - mousedown preventDefault                          │    │
│  └─────────────────────────────────────────────────────┘    │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ MentionFileIndex (cache + filter + RPC fallback)     │    │
│  └─────────────────────────────────────────────────────┘    │
└────────────────────────┬────────────────────────────────────┘
                         │ calls interface
                         ▼
┌─────────────────────────────────────────────────────────────┐
│  adapters/<site>.js — only declares what's SITE-SPECIFIC │
│  {                                                       │
│    supportsMention: true,                                │
│    getChatInput(),           // required                 │
│    getCaretRect(composer),   // optional → core default  │
│    insertText(composer, txt),// optional → core default  │
│  }                                                       │
└─────────────────────────────────────────────────────────────┘
```

### 1.1 Principles

1. **Core doesn't import adapters.** The adapter injects config into the core at init.
2. **Adapter provides a minimal interface**, if not provided the core uses a default.
3. **Core has its own tests** (parse `@`, format file, filter).
4. **Adapter breaks** → only fix the adapter, core untouched.
5. **Feature flag** `supportsMention` — adapters that don't support it stay inactive.

---

## 2. Adapter interface (minimal)

Each adapter declares the following fields. `*` = required, the rest optional (the core has defaults).

| Field | Type | Required | Description | Core default |
|---|---|---|---|---|
| `supportsMention` | bool | * | Enable/disable feature for this site | `false` |
| `getChatInput()` | fn → Element | * | Return the composer element | (none — must declare) |
| `getCaretRect(composer)` | fn → DOMRect \| null | | Return the caret rect to anchor the dropdown | `getSelection().getRangeAt(0).getBoundingClientRect()` |
| `insertText(composer, text)` | fn → bool | | Insert text at the caret, return true if OK | `execCommand('insertText')` + Range fallback |
| `onDropdownOpen` | fn (optional) | | Callback when the dropdown OPENS (analytics/pause autosave) | no-op |
| `onDropdownClose` | fn (optional) | | Callback when the dropdown CLOSES | no-op |

### 2.1 Example: DeepSeek adapter

```js
// adapters/deepseek.js
{
  supportsMention: true,
  getChatInput() {
    return document.querySelector('div[contenteditable="true"]');
  },
  // getCaretRect, insertText: use the core defaults
}
```

### 2.2 Table: Editor type → method to OVERRIDE

Devs read this table BEFORE adding a new adapter. The "Override" column states which methods are required
or recommended to override vs the core default.

| Editor type | Site | getCaretRect | insertText | Notes |
|---|---|---|---|---|
| textarea | DeepSeek (2026) | **MUST override** | **MUST override** | Actually DeepSeek uses `<textarea>`, NOT contenteditable. execCommand doesn't support textarea → set value + selectionStart/End + dispatch input. getCaretRect measured with a mirror div. |
| plain contenteditable | Qwen | default OK | default OK | React contenteditable — execCommand goes through the input pipeline, syncs correctly |
| ProseMirror | ChatGPT (`#prompt-textarea`), Claude | RECOMMENDED override | RECOMMENDED override | ProseMirror sometimes doesn't sync DOM selection; execCommand may drift from internal state. Prefer the ProseMirror API if accessible. |
| Quill | Gemini | **MUST override** | **MUST override** | Quill uses its own Delta model, does NOT accept clean execCommand. Use `quill.insertText(index, text, 'user')`. |
| Lexical | Kimi | RECOMMENDED override | **MUST override** | Lexical has its own API, doesn't accept clean execCommand. |

**Principle:** if the default fails a test → override. The table above is a prediction from editor knowledge, NOT
actual site test results — when adding a new adapter, test the default FIRST, only override if it fails.

### 2.3 Example: a special adapter (Gemini/Quill)

```js
// adapters/gemini.js
{
  supportsMention: true,
  getChatInput() {
    return document.querySelector('rich-textarea .ql-editor');
  },
  getCaretRect(composer) {
    // Quill has its own API for the caret rect
    const sel = composer.__quill?.getSelection();
    return sel ? sel.getBounds() : null;
  },
  insertText(composer, text) {
    // Quill doesn't accept execCommand → use its API
    composer.__quill?.insertText(composer.__quill.getSelection().index, text, 'user');
    return true;
  },
}
```

---

## 3. Core — detailed behavior

### 3.1 Trigger `@`

- Listen to the `input` event on the composer (do NOT use `keydown` — misses paste + IME).
- Parse the text BEFORE the caret:
  1. Get `range.startContainer` + `startOffset`.
  2. Scan backwards for the nearest `@`, stop at whitespace/newline/start of node.
  3. **Skip emails**: if the char immediately BEFORE `@` is a word char `[A-Za-z0-9._%+-]` → don't trigger.
  4. Query = text between `@` and the caret.
  5. Close the dropdown when the query contains whitespace.

### 3.2 Dropdown UI

- Floating div + **Shadow DOM closed**, attached to `document.body` (not to the composer — React reconciliation will remove it).
- Position: `absolute`, anchored to the caret rect.
- **Flip**: if `caret.rect.bottom + dropdownHeight > window.innerHeight` → show above the caret.
- Reposition on: `input`, `scroll` (capture phase), `resize` — throttled with `requestAnimationFrame`.

### 3.3 Lifecycle & cleanup

**Binding mention when DOM is ready is NOT enough for an SPA.** ChatGPT/Claude/Gemini/DeepSeek are all
SPAs — the composer is REPLACED when the user changes chat. Binding once on DOM ready → mention dies
after switching chat because the old composer was removed.

**Solution:** `MutationObserver`:

- Observe `document.body` (or the composer container), `childList + subtree`.
- Debounce 200ms.
- New composer ≠ old composer → call `controller.destroy()` then re-init.
- Do NOT poll the URL (fragile with SPAs using the history API).

**`MentionController.destroy()`:**

- Close the dropdown + remove the shadow host.
- Clear the pending rAF reposition.
- No need to abort RPC (stateless — discard the response when it arrives).

**Lifecycle callbacks (optional, adapter overrides if needed):**

- `onDropdownOpen` — used when the site needs to pause autosave or hide a side panel.
- `onDropdownClose` — symmetric.

### 3.4 Insert the file at the caret

Try in order:
1. `adapter.insertText(composer, text)` if the adapter provides it.
2. `document.execCommand('insertText', false, text)` — Chrome supports it widely, dispatches `beforeinput`/`input` through the pipeline → React state syncs correctly.
3. Plain Range fallback: `Range + Selection` → `deleteContents()` → `insertNode(textNode)` → manually dispatch `beforeinput` + `input`.

**Constraints:** the composer MUST be focused + the selection inside the composer. `mousedown + preventDefault` on the dropdown item is REQUIRED to keep focus.

### 3.5 Insert format (Option B)

For the file `src/auth/login.js` with 2KB content:

```
@src/auth/login.js
\n\n```js
<file content>
```
```

Rules:
- There's a `\n\n` BEFORE the fence if the caret is not at the start of a line; NO `\n` AFTER the fence.
- Language from the extension: map ~20 common extensions (`.js`→`js`, `.py`→`python`, `.md`→`markdown`,
  `.json`→`json`), fallback empty.
- Non-code files (README, .gitignore) → still fence, empty lang if not mappable.
- Content containing ``` → count the longest backtick run in the content, use a fence at least 1 longer
  (CommonMark). Do NOT use `~~~`.
- Cap 8KB: file > 8KB → only insert the path + `(file too large, N KB)`.

### 3.6 File index (cache + filter)

- When the composer is active: call RPC `tree('.', depth=3)` once, cache `Map<path, meta>`.
- Cap 2000 entries (matches `MAX_TREE_ENTRIES`).
- When the user types: client-side filter (prefix + substring), debounce 150ms. Do NOT call RPC per keystroke.
- Server search fallback (`search(query, mode=name)`) ONLY when: cache miss OR query > 3 chars and the client filter returns < 5 results.
- Cache not loaded yet: show a spinner + call RPC in parallel, do NOT block typing. When the cache is ready → merge, dedupe by path.

### 3.7 Close the dropdown

Close when:
- A file is selected (click/Enter).
- `Esc`.
- A space is typed (the query contains whitespace).
- The `@` is deleted.
- Click outside the dropdown.

### 3.8 Warn (don't block)

- Tokens: estimated as `chars/4`. If the total content inserted by the extension > 30,000 chars → warn once per session. Doesn't count user-typed text.
- File count: > 5 files OR > 50KB → warn. Counted by the extension variable, reset on send.

---

## 4. Keyboard nav (REQUIRED in MVP)

- `ArrowUp` / `ArrowDown`: move the selection in the dropdown.
- `Enter`: select the highlighted item.
- `Esc`: close the dropdown.
- `Tab`: don't use (may lose composer focus).
- Mouse click: parallel fallback, use `mousedown + preventDefault`.

---

## 5. MVP scope

### 5.1 Do

- Core + adapter interface.
- DeepSeek adapter with its own `getChatInput()`.
- Dropdown Shadow DOM + caret anchor + flip.
- Detect `@`, parse, skip email.
- Insert via execCommand + Range fallback.
- Option B format + 8KB cap + dynamic fence.
- Cache tree + client filter + RPC fallback.
- Keyboard nav + `mousedown preventDefault`.
- Light warn (tokens/file count).

### 5.2 NOT do (deferred)

- Preview file content in the dropdown.
- Fuzzy search.
- Multi-select (choose multiple files at once).
- Chip/tag styling (only insert plain text).
- Other adapters besides DeepSeek (ChatGPT, Claude, Gemini... later).
- Syntax highlight in the dropdown.

---

## 6. Risks & mitigation

| Risk | Level | Mitigation |
|---|---|---|
| DeepSeek changes DOM → dropdown misplaced | High | Health check each time it opens; if the composer isn't found → hide the dropdown + log a warning, do NOT throw. ACCEPT: the dropdown may be misplaced until the adapter is updated. |
| Losing composer focus when clicking the dropdown | High | `mousedown + preventDefault` REQUIRED. |
| IME (Chinese/Japanese) typing `@` timing off | Medium | Test separately. May ACCEPT as an MVP limitation. |
| `execCommand` deprecated | Low | A Range fallback already exists. |
| Slow RPC | Medium | Cache + optimistic render + spinner. |
| `@` in the middle of the chat box | Low | Parse the text before the caret, not just the start. |
| Dropdown covers text | Low | Flip above when near the bottom. |
| Multiple `@` in one passage | Low | Only handle the `@` nearest the caret (scan backwards, stop at the first `@`). |
| Content contains ``` breaking markdown | Low | Count the longest backtick run, use a fence 1 longer. |

---

## 7. Success metrics (MVP)

- Typing `@` → dropdown appears in < 300ms (cold start may be 500ms, accept).
- Insert file does NOT break the already-typed prompt:
  - Test: type `hello world` → caret between `hello` and `world` → type `@auth` → select → verify
    `hello @src/auth.js world` (old text intact).
- No crash when DeepSeek updates the DOM (degrade gracefully).

---

## 8. Implementation order

1. `mention/core.js` — interface + skeleton.
2. `adapters/deepseek.js` — add its own `getChatInput()` + `supportsMention: true`.
3. `insertAtCaret()` — execCommand + Range fallback.
4. Detect `@` + parse query (test the email case).
5. `MentionDropdown` — Shadow DOM + caret anchor + flip.
6. `MentionFileIndex` — cache tree + client filter + RPC fallback.
7. Keyboard nav + `mousedown preventDefault`.
8. Option B format + 8KB cap + dynamic fence + `\n\n` before the fence.
9. Close the dropdown: select/Esc/space/delete `@`/click outside.
10. Warn tokens/file count.

---

## 9. Checklist when adding a new adapter

When adding @mention for a new site (ChatGPT, Claude, Gemini, Qwen, Kimi...), follow 6 steps:

1. **Determine the editor type** — contenteditable / ProseMirror / Quill / Lexical (see §2.2).
2. **Declare `getChatInput()`** — a SPECIFIC selector for the site, no shared fallback.
3. **Test the default caret rect** — open the dropdown, verify it's anchored to the caret. If wrong → override `getCaretRect()`.
4. **Test the default insert** — type `hello world`, place the caret in the middle, type `@x`, select a file → verify old text intact. If wrong/offset → override `insertText()`.
5. **Set `supportsMention: true`** in the adapter.
6. **Manual test** — type `@`, filter, arrow/enter, Esc, click outside, no email trigger.

Template: `runctx-extension/mention/adapters/_mention-template.js` (copy when adding a new site).

---

## 10. Expected files

### Extension (new)

| File | Role |
|---|---|
| `runctx-extension/mention/core.js` | `MentionController`, `MentionDropdown`, `MentionFileIndex`, `insertAtCaret()`, `formatFileForInsert()` — knows NOTHING about the site, does NOT import chrome API (receives `rpcFn` at init for Node testability) |
| `runctx-extension/mention/rpc-bridge.js` | Promise wrapper around `chrome.runtime.sendMessage({type: 'RUNCTX_BRIDGE_RPC'})` — split out so the core doesn't know `chrome.runtime` |
| `runctx-extension/mention/mention.css` | CSS for the Shadow DOM. Fetched via `chrome.runtime.getURL()` at init, cached after the first time (no delay each dropdown open) |
| `runctx-extension/mention/adapters/_mention-template.js` | Adapter template for a new site — TODO comments, NOT loaded into the manifest |

### Extension (modified)

| File | Change |
|---|---|
| `runctx-extension/adapters/deepseek.js` | + own `getChatInput()`, + `supportsMention: true` |
| `runctx-extension/adapters/index.js` | init `MentionController` when the adapter has `supportsMention` |
| `runctx-extension/content.js` | init `MentionController` + `MutationObserver` watching composer replacement |
| `runctx-extension/manifest.json` | + `web_accessible_resources` for `mention/mention.css` |
| `runctx-extension/popup.html` | (unchanged — mention runs in the content script) |

### RPC path — LOCKED

The content script sends `chrome.runtime.sendMessage({type: 'RUNCTX_BRIDGE_RPC', tool, params})`
→ background fetch `http://127.0.0.1:8765/rpc` → returns. The `RUNCTX_BRIDGE_RPC` handler
**ALREADY EXISTS** in `background.js` → reuse, don't rewrite.

Do NOT fetch directly from the content script (blocked by CORS + PNA).

Put the Promise wrapper in `mention/rpc-bridge.js`, NOT inline in `core.js` — so the core
doesn't know `chrome.runtime` (Node-testable via dependency injection `rpcFn`).

---

## 11. Out of scope

- Don't modify the current context injection flow (only ADD mention).
- Don't support adapters other than DeepSeek in the MVP (do later using the same interface).
- No auth / no server-side — runs entirely in the content script.
- Don't persist the cache across sessions (call tree again each time a tab opens).

---

## 12. Test plan

**Core (vitest — pure functions, ~15-20 cases):**

- `parseMentionTrigger`: type `@` at start/middle, empty query, query with space, email doesn't trigger.
- `formatFileForInsert`: Option B, file `.md` containing ` ``` `, non-code file, cap 8KB.
- `mapLangFromExt`: `.js`→`js`, `.py`→`python`, unknown ext → empty.
- `filterIndex`: prefix, substring, empty query.

Place in `runctx-extension/mention/__tests__/core.test.js`. vitest setup = 1 config + 1 devDep.
Reason: the core is pure logic, bugs here multiply across EVERY site — testing the core is cheaper than manual per site.

**Manual (per adapter):**

- Type `@` → dropdown < 300ms.
- Caret mid-sentence + `@auth` → insert at the correct place, old text intact.
- File `.md` containing ` ``` ` → dynamic fence correct.
- Email `user@example.com` doesn't trigger.
- Cache not loaded → spinner + still typeable.
- SPA change chat → new composer rebound (MutationObserver).

---

## 13. Notes

- This is a **design doc**, not coded yet. When implemented, update the status at the top of the file.
- **The adapter interface is a hard contract** — when adding a new site, only declare the interface, do NOT modify the core.
- If later the interface is missing a method → extend the core with a default, do NOT force old adapters to update.

---

## 14. `@@prompt` — insert a prompt template (IMPLEMENTED)

### 14.1 Goal

Allow quickly inserting the content of a prompt template (files `.txt` in `prompts/`)
right at the caret, WITHOUT leaving the chat to copy from the popup. E.g. type `@@dev` → select
`dev.txt` → insert the raw content of that prompt into the composer.

### 14.2 Syntax

| Trigger | Source             | Item shown       | On select                                             |
|---------|--------------------|------------------|-------------------------------------------------------|
| `@`     | whole project tree | file path        | wrap in fence + header `@path` (old behavior)         |
| `@@`    | `prompts/*.txt`    | `@<name>.txt`    | insert RAW content, NO fence, NO header               |

`parseMentionTrigger` returns 2 more fields: `kind: "file" | "prompt"` and
`atLen` (1 for `@`, 2 for `@@`) so `_removeTrigger()` deletes the correct number of chars.

### 14.3 Data source

Reuse the RPC `tree` (path=`prompts`) to list `.txt` files, and RPC `read` to
get content when the user selects. **No need to add a new RPC endpoint.**

`MentionPromptIndex` (`core.js`) handles load + filter + `pathOf(name)`.

### 14.4 Example flow

1. User types `@@dev` in the composer.
2. `parseMentionTrigger` returns `{active: true, query: "dev", kind: "prompt", atLen: 2}`.
3. `_openDropdown(query, "prompt", 2)` renders the dropdown from `promptIndex.filter("dev")`
   → shows `@dev.txt`, `@dev-skill.txt`, ...
4. User presses Enter → `_onDropdownSelect("dev.txt")` → `_insertPrompt("dev.txt")`:
   - RPC `read` with path `prompts/dev.txt`.
   - `formatPromptForInsert` returns raw content (trimEnd).
   - `_removeTrigger()` deletes `@@dev` (2 + query.length chars) before inserting.

### 14.5 How to test quickly

- Type `@@` → dropdown shows the "Prompts" header, accent-colored items.
- Type `@@dev` → filters to matching files.
- Select → prompt content inserted raw, NO ```` ``` ```` or `@path`.
- Type `@dev` (one `@`) → still file mode, searches for files `dev...` in the project.
- Email `a@@b` or `@` before whitespace → no trigger.
