# @mention File in Chat Input

> Type `@` in the AI web chat → a file dropdown appears → select → the file path
> + its content is inserted at the caret, preserving the prompt you already typed.
>
> **Build:** Pro only.
>
> This doc reflects the current code (`runctx-extension/mention/`, ~50 KB).

---

## 1. Overview

The `mention/` folder is loaded by the content script on all supported AI hosts
(see `manifest.json` `content_scripts[0].js`):

| File | Purpose |
|---|---|
| `mention/core.js` | Site-agnostic core: dropdown, filtering, insertion, formatting, and the exported pure helpers (`window.__RUNCTX__.Mention.*`) |
| `mention/id-injector.js` | ID protocol — see §5 |
| `mention/rpc-bridge.js` | Promise wrapper around `RUNCTX_BRIDGE_RPC` |
| `mention/mention.css` | Dropdown styling (registered as a web-accessible resource) |
| `mention/adapters/` | Per-site adapters that supply `getChatInput` / `getCaretRect` / `insertText` |
| `mention/__tests__/` | Vitest tests for the pure helpers |

The core does **not** import `chrome.*` — the RPC function is injected via
`init()` so the pure logic stays testable in Node. The pure helpers are exposed
as `window.__RUNCTX__.Mention.*` for vitest.

---

## 2. Trigger and flow

1. The user types `@` in the composer. `core.js` detects it on the
   `input` event and opens the dropdown anchored at the caret
   (`getCaretRect` from the site adapter).
2. The dropdown lists entries from the file **index**. The index is fetched via
   the RPC bridge — a directory listing from the active root, capped at
   `MAX_INDEX_ENTRIES = 2000` entries.
3. Typing after `@` filters by fuzzy match. Selecting an entry (Enter / click)
   fetches the file content via RPC (`read`) and inserts it at the caret.
4. Warn markers appear once the prompt grows beyond the soft limits (see §4).

---

## 3. Inserted format

The inserted block is `path + content`, wrapped in a fenced code block with the
language derived from the extension (`mapLangFromExt`, ~30 extensions covered
via `LANG_MAP`).

- Files larger than `MAX_FILE_BYTES = 8 KB` are not inlined; a placeholder is
  inserted instead:

  ```
  @<path>

  (file too large, <N> KB)
  ```

- Normal insert:

  ```
  @<path>

  ```<lang>
  <content>
  ```
  ```

---

## 4. Soft-limit warnings

The dropdown shows a warning badge once the current prompt contains more than:

| Constant | Value |
|---|---|
| `WARN_FILE_COUNT` | 5 files |
| `WARN_TOTAL_BYTES` | 50 KB |
| `WARN_TOTAL_CHARS` | 30 000 chars (~7 500 tokens) |

These are warnings, not hard limits — the user can still insert.

---

## 5. ID protocol (`mention/id-injector.js`)

The ID protocol replaces `<unix_ms_now>` / `<unix_ms>` / `<unix_timestamp_ms>`
tokens in the injected context with a fresh Unix-ms timestamp and appends:

```

========================================
INIT_ID = <unix_ms>
```

`popup/actions-inject.js` (the popup's "Inject context" button) keeps a mirror
of this implementation because the popup does not load content-script modules;
the two copies must be kept in sync.

---

## 6. Split behaviour

@mention is **Pro only**: the whole `mention/` folder is deleted by
`03-copy-extension.sh`, the `mention.css` web-accessible resource entry is
removed from `manifest.json`, and the `initMention` block in `content.js` is
stripped by `08-strip-content-and-plan.sh`.
