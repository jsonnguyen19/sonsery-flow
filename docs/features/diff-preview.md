# Diff Preview — preview changes before applying

> Feature that shows a diff preview (or a shell-command confirm card) before a
> `replace` / `write` payload, or a **dangerous** `shell` payload, is written to
> the clipboard and run by `watchctx`.
>
> **Build:** Pro only.
>
> This doc reflects the current code
> (`services/diff-preview-modal.js`, ~56 KB).

---

## 1. Overview

In the automation flow, when the detector finds a stable payload, the watcher
(`services/payload-watcher.js`) runs a **diff preview gate** before writing to
the clipboard:

1. `DiffPreviewModal.isDiffPreviewEnabled()` reads the `diffPreviewMode`
   setting (`"always"` | `"never"`; defaults to `always`). The setting can live
   at the top level of `chrome.storage.local` (new) or under
   `envSettings.diffPreviewMode` (legacy) — both are supported.
2. If enabled, the watcher decides whether the payload **needs preview**:

   | Tool | Needs preview? |
   |---|---|
   | `replace` | always |
   | `write` | always |
   | `shell` | only when `isDangerousShellPayload(parsed)` is true |
   | `read` | never |

3. If preview is needed, the watcher calls
   `DiffPreviewModal.showDiffPreview({ parsed, onApprove, onReject })` and waits
   for the user's decision:

   - **Approve** → the flow continues: payload copied to the clipboard.
   - **Reject** (optional reason) → the payload is marked as handled (dedup key
     set) but **never** written to the clipboard. The watcher then injects a
     **rejection feedback** message into the composer and auto-sends it (see §4).

---

## 2. What the modal renders

`computeDiffForPayload(parsed)` returns `{ files, shellCommands, shellMode }`:

### `replace` / `write` — file diff

- For each file in `files`: read the current file via RPC, compute a line diff
  (`DiffUtils.diffLines`), group into hunks (`groupHunks` with context lines),
  and compute stats (`diffStats`).
- For a brand-new file (`write` on a non-existent path) the whole content is
  shown as additions (`isNew: true`).
- Each file is rendered as a collapsible hunk view (`.diff-*` classes).

### `shell` — command cards

- Each command in `commands` is rendered as a terminal-style card, not a file
  diff.
- `detectShellReasons(cmd)` classifies a command as dangerous. Reasons include
  (non-exhaustive): `rm -rf`, `git push --force`, `git reset --hard`,
  `git clean -fdx`, `sudo` / `su`, `dd of=/dev/...`, `mkfs*`, `chmod 777 /`,
  a fork bomb, and similar.
- `analyzeShellPayload(parsed)` returns `{ dangerous, reasons }`; the payload
  needs preview iff `reasons.length > 0`.
- The `mode` (`sequential` / `parallel`) is shown in the card header so the user
  can see how the commands will run.

---

## 3. Setting

The toggle lives in the Flow tab (`popup/actions-inject.js::setupDiffPreviewToggle`)
and the value is `diffPreviewMode = "always" | "never"`.

`diff-preview-modal.js` keeps a cached boolean `_diffPreviewAlways` and updates
it in real time via `chrome.storage.onChanged`. The listener ref is stored on
`window.__RUNCTX__._diffPreviewListenerRef` (NOT a top-level `let`) because the
content script lives in an isolated world whose top-level `let` bindings are
**not** shared across re-evaluations (extension reload, some SPA soft-navs);
`window.__RUNCTX__` is the stable shared object.

---

## 4. Rejection feedback

When the user rejects a payload, `payload-watcher.js::sendRejectionFeedback`
builds a message and injects + auto-sends it to the AI:

```
User REJECTED the diff preview for the payload.

Tool: <tool>
Files: <path1>, <path2>, ...        (for replace/write)
Commands:                            (for shell)
  - <cmd1>
  - <cmd2>

Reason from user:
<reason>

Please REVISE your approach based on the reason above, then resubmit.
Do NOT re-send the same payload unchanged.
```

Injection uses `DomTransport.inject` first, then falls back to
`AdapterRegistry.pasteTextToChat`; auto-send uses
`AdapterRegistry.clickSendButtonWhenReady`. If the injection fails, the rejection
still stands (the payload is not run); only a toast is shown
(`Rejected ... (could not send feedback)`).

---

## 5. Failure modes

- If the preview step throws (parse error, RPC error, modal error), the watcher
  logs a warning and **falls back to a direct clipboard write** — the flow is
  never blocked by a broken preview.
- Rejected payloads are still counted in `payloadCount` / `lastPayloadAt` and
  reported to analytics with `label = "Rejected (…)"`.

---

## 6. Split behaviour

Diff preview is **Pro only**:

- `services/diff-preview-modal.js` and `utils/diff.js` are deleted from the
  Community build by `03-copy-extension.sh`.
- The gate call inside `payload-watcher.js` is stripped by
  `08-strip-content-and-plan.sh` (the `DiffPreviewModal` block + the
  `sendRejectionFeedback` helper).
- The Flow-tab toggle is stripped from `popup.html` / `actions-inject.js`.
