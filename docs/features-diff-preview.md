# Diff Preview — Preview changes before applying

> Feature that lets users see diff changes before a `replace` / `write` payload is written to the clipboard and run through watchctx. Created: 2026-09-20.

---

## 1. Overview

In the automation flow, when the AI produces a `replace` / `write` payload, the extension will:

1. Detect the payload (PayloadDetector).
2. Wait for the payload to stabilize (PayloadStability).
3. **NEW**: If the tool is `replace` / `write` AND the setting `diffPreviewMode = always`:
   - Show a diff preview modal.
   - The user picks **Approve** or **Reject** (with an optional reason).
4. If Approve → write clipboard → watchctx runs as before.
5. If Reject → do NOT write the clipboard. The payload is still marked in the `processedPayloadKeys` queue (per-tab, FIFO 100) so it doesn't repeat.

Other tools (`shell`, `read`, `switch`) are **not** affected.

---

## 2. Setting

**Storage key**: `diffPreviewMode` (top-level) + `envSettings.diffPreviewMode` (mirror).

Values:
- `always` (default): always show the modal for `replace` / `write`.
- `never`: bypass — write the clipboard directly as before.

UI: a **Diff Preview** switch in the Settings tab → General section.

---

## 3. UI Modal

**File**: `services/diff-preview-modal.js`.

The modal overlay is displayed on the AI chat page (same content script context):

```
┌──────────────────────────────────────────────────────┐
│ Preview changes                            [REPLACE] │
│ Check the diff before applying it to the project     │
├──────────────────────────────────────────────────────┤
│ ┌─ src/app.js ──────────────────────  +5  -2 ─────┐  │
│ │  10  const x = 1;                              │  │
│ │  11 -const y = 2;                              │  │
│ │  11 +const y = 3;                              │  │
│ │  12 +const z = 4;                              │  │
│ └────────────────────────────────────────────────┘  │
├──────────────────────────────────────────────────────┤
│ ESC = silent reject         [ Reject ]  [ Approve ] │
└──────────────────────────────────────────────────────┘
```

- Each diff line has old/new line numbers, a `+`/`-`/space marker, and content.
- Colors: add green (`--diff-add-bg`), del red (`--diff-del-bg`), equal neutral.
- New file → badge `NEW FILE`.
- Loading state while computing the diff (RPC read).

### 3.1 Reject button

When **Reject** is clicked → show an inline panel:

```
┌─────────────────────────────────────────────────┐
│ Rejection reason (optional) — can be left empty │
│ ┌─────────────────────────────────────────────┐ │
│ │ (textarea)                                  │ │
│ └─────────────────────────────────────────────┘ │
│                           [ Back ] [ Confirm ]  │
└─────────────────────────────────────────────────┘
```

- **No reason entered** → silent reject. Toast `🚫 Payload rejected`.
- **Reason entered** → toast `🚫 Payload rejected — <reason>`.
- Whether or not there's a reason → the payload is still **hash-tracked** (no repeat).
- `ESC` in the textarea = close the reject panel (back to the main modal).
- `Ctrl/Cmd + Enter` in the textarea = confirm rejection.

### 3.2 ESC outside the panel

- `ESC` when the reject panel is closed = silent reject (panel not shown).
- If the modal is removed externally (context invalidated) → treated as silent reject.

### 3.3 Reject → send feedback to the AI

When the user rejects (with or without a reason), the extension **injects a response message into the composer** and then **auto-sends to the AI**. This is how to "tell" the AI that the payload was rejected so it revises instead of resending it verbatim.

Message format:

```
❌ User REJECTED the diff preview for the payload.

Tool: replace
Files: src/app.js, src/utils.js

Reason from user:
<reason if any>

Please REVISE your approach based on the reason above, then resubmit.
Do NOT re-send the same payload unchanged.
```

- Inject via `DomTransport.inject` → fallback `AdapterRegistry.pasteTextToChat`.
- Auto-send via `AdapterRegistry.clickSendButtonWhenReady`.
- If inject/send fails → toast warn `🚫 Payload rejected (could not send feedback)`.
- If successful → toast `🚫 Rejected — feedback sent to AI`.

### 3.4 Context focusing (GitHub/VSCode-style)

For a large file (e.g. 1000 lines) with only a few edits, the modal **does not show the entire file** — it focuses on the changes + N lines of context around them.

- `CONTEXT_LINES = 3`: keep 3 equal lines before + 3 equal lines after each change.
- Equal ranges far from changes are collapsed into a **gap** — rendered as **2 separate ↑/↓ buttons** (like GitHub):
  - The **↑** button toggles expand/collapse of the lines CLOSEST ABOVE the change.
  - The **↓** button toggles expand/collapse of the lines CLOSEST BELOW the change.
  - Gap at the top of the file → only ↓. Gap at the bottom → only ↑. Gap in the middle → both.
- Expand → reveal another `GAP_EXPAND_STEP = 20` lines (or fewer if near the end). Click again → collapse that side.
- Each gap has its own state (`_gapState = { up, down }`) — independent expand/collapse per side, no cross-gap effect.
- Example: 1000-line file, 1 edit in the middle:
  ```
  gap[1-496](496) | equal:3 | del:1 | add:1 | equal:3 | gap[504-1000](497)
  ```
  → Only 8 real lines shown, the rest is 2 expand buttons.

The `groupHunks(hunks, contextLines)` function in `utils/diff.js` performs the grouping. New hunk type: `'gap'` (with `count`, `oldStart/oldEnd`, `newStart/newEnd`, `lines`).

### 3.5 Expand/Collapse all

The summary bar has a **toggle-all** button (2-direction icon, matching the Project tab pattern).
- Click → if ALL files are collapsed, expand all; otherwise collapse all.
- Icon swaps: expand-all when files are collapsed, collapse-all when files are expanded.
- Each file header has a caret SVG that rotates 90deg when expanded, 0deg when collapsed.

---

## 4. Computing the diff

**File**: `utils/diff.js`.

- `diffLines(oldText, newText)` — line-based LCS, returns an array of hunks `{type: equal|add|del, lines}`.
- `diffStats(hunks)` — counts add/del/equal lines.
- Guard: file > 3000 lines → fallback to all old = del, all new = add.

### 4.1 Read the original file via RPC

`readFileViaRpc(path)` → calls `RpcClient.call("read", { path })` → backend `readonly.handle_read_file` reads the file inside the project root.

- File exists → diff between old content and new content.
- New file (or RPC fails) → show the entire new content as `add`, badge `NEW FILE` + a note if RPC failed.

---

## 5. Data flow

```
PayloadDetector.getLastPayloadBlock()
  │
  ▼
PayloadStability.trackStablePayload()  (wait for stabilization)
  │
  ▼
PayloadWatcher.copyPayloadIfNeeded()
  │
  ├─ switch? → onSwitch() (as before)
  │
  ├─ replace/write + mode=always?
  │   │
  │   ├─ showDiffPreview({ payload, parsed, onApprove, onReject })
  │   │   │
  │   │   ├─ computeDiffForPayload() → RPC read → diff
  │   │   │
  │   │   └─ render modal → user picks
  │   │
  │   ├─ Approve → write clipboard → watchctx runs
  │   │
  │   └─ Reject → markProcessed(stableKey) + setState({ payloadCount })
  │              + toast + track log + resetPendingPayload
  │              DO NOT write clipboard
  │
  └─ other tools → write clipboard (as before)
```

---

## 6. Invariants

- `shell`, `read`, `switch` do **not** go through diff preview (keep old behavior).
- `replace` / `write` when mode = `never` → behavior 100% as before.
- Reject does **not** write the clipboard. No payload reaches watchctx.
- Reject **still** marks the key in the `processedPayloadKeys` queue → the payload doesn't repeat when the AI streams the same content again.
- Modal blocks the tick (`payloadTickRunning` in content.js) → no two modals running at once.
- Setting syncs in real time via `chrome.storage.onChanged` → toggling takes effect immediately without reload.

---

## 7. File map

| Layer | File |
|---|---|
| Diff algorithm | `runctx-extension/utils/diff.js` |
| Modal UI + compute | `runctx-extension/services/diff-preview-modal.js` |
| Hook into watcher | `runctx-extension/services/payload-watcher.js` |
| Setting toggle | `runctx-extension/popup.html` (`#diffPreviewToggle`), `popup/actions-inject.js` (`setupDiffPreviewToggle`, `loadDiffPreviewState`), `popup.js` (init) |
| Load order | `runctx-extension/manifest.json` (utils/diff.js after logger.js; services/diff-preview-modal.js after payload-stability.js, before payload-watcher.js) |

---

## 8. Edge cases

- **RPC fails (bridge not running)**: `readFileViaRpc` returns `{ok: false}` → the modal shows the entire new content as `add` + a yellow warning note. The user can still Approve/Reject.
- **Replace matches ≠ 1 time**: `computeDiffForPayload` detects it → shows the error in the file block. The user can still decide (but watchctx will refuse at run time).
- **Payload parse error**: gate with `try/catch` → fallback to writing the clipboard as before.
- **Modal removed externally** (context invalidated): a MutationObserver detects it → treated as silent reject, resolves the promise.
- **Completely new file**: show all as `add` + badge `NEW FILE`.
