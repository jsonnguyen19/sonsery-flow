# Project Tab — History Navigation (Back / Forward)

> Feature: browser-style **Back / Forward** navigation across the Project tab's
> views (Git Status, Diff, Log, Branch, Stash, File Tree, File Viewer, Search),
> bound both to on-screen prev/next buttons and to **physical mouse side buttons
> (Back = button 3, Forward = button 4)**.
>
> This doc reflects the current code (`runctx-extension/popup/project.js`).

---

## 1. Overview

The Project tab is a small SPA: every meaningful navigation (opening a diff,
entering a directory, viewing a file, running a search) is a **view** pushed onto
an in-memory history stack. Users can move back and forward through those views
via:

| Trigger | Handler |
|---|---|
| On-screen prev/next buttons | `#projHistoryBackBtn` / `#projHistoryForwardBtn` |
| Physical mouse side buttons | `auxclick` with `e.button === 3` (Back) / `4` (Forward) — only while `#tab-project` is active |

Both triggers call the same functions: `goBack()` / `goForward()`.

---

## 2. Data model

Two arrays + one current pointer live in the module closure:

```js
const historyStack = [];   // past states
const forwardStack = [];   // states popped by Back, eligible for Forward
let currentState = null;   // the view currently painted
```

A **state object** is a plain JS object describing one view:

| Field | Purpose |
|---|---|
| `panel` | Which subtab is active (`git` / `files` / `search` / `viewer`) |
| `viewType` | Renderer discriminator: `git-status`, `git-diff`, `git-log`, `git-branch`, `git-commit`, `git-stash`, `git-stash-show`, `tree`, `code`, `search`, `error` |
| `render` | Closure that paints the view into `#projVisualView` |
| `title`, `navLabel` | Header text |
| `rawText`, `copiedText` | Raw-mode + copy-button payloads |
| `gitAction` | Which git action button stays highlighted |
| `filePath`, `commitRef`, `stashRef`, `highlightQuery` | Optional discriminators used by Refresh / history refetch |
| `diffMode` | `{ path, staged, all }` — this diff view's own request params (not the global `state.gitDiffMode`) |
| `searchQuery` | The grep query this search view was produced by (also drives `#projSearchInput` restoration in `applyState`) |
| `treeRoot` | The tree root this tree view showed (wins over the DOM path input on refetch) |

### `pushState(s)` — the only way to create history

```js
function pushState(newState) {
  if (currentState) {
    historyStack.push(currentState);
    forwardStack.length = 0;   // any new nav invalidates the forward branch
  }
  currentState = newState;
  applyState(currentState);
  // …sync md toggle, edit-mode reset, button states…
}
```

Everything that *changes what the user is looking at* must go through
`pushState`. Loaders that do NOT change the current view (history refetch) must
**not** call `pushState` — see §4.

---

## 3. Navigation flow

```
User clicks Back / mouse button 3
  │
  ├─ confirmLeaveEdit()  ──── false ──► abort (unsaved edits)
  │
  ├─ forwardStack.push(currentState)
  ├─ currentState = historyStack.pop()
  ├─ applyState(currentState)   ── paints the frozen snapshot (instant, no latency)
  └─ refreshFromHistory(currentState)  ── async: refetch + repaint in place
```

`goForward()` is symmetric (pops from `forwardStack`, pushes onto `historyStack`).

### `applyState(s)` — presentational only

`applyState` restores panel/title/raw text, runs `s.render()`, and syncs button
states. It **never** does I/O. This guarantees the UI switches instantly even
before the network responds, and keeps the history stack consistent if the
refetch fails.

It also calls `syncPanelInputsForState(s)` so control-panel inputs match the
restored view — currently the Search box is set to `s.searchQuery || ""` on any
Back/Forward. Without this, Back to an older search result would repaint the
result list while the input still showed the newer query. Any future view with
its own input should add a case there.

---

## 4. Freshness: refetch on every Back / Forward

> **Bug fixed:** historically, Back/Forward only replayed the closure created at
> `pushState` time. Data could be stale (e.g. `git status` changed on disk while
> the user was on the diff tab), yet returning to Git Status showed the old
> snapshot.

### The fix (minimal, no over-engineering)

1. `applyState(currentState)` paints the old snapshot immediately.
2. `refreshFromHistory(currentState)` then dispatches **one** RPC based on
   `viewType`, and on success calls `patchCurrentState(patch)` to replace the
   live state's `render`/`rawText`/`copiedText` in place and re-render.

```js
function patchCurrentState(patch) {
  Object.assign(currentState, patch);
  if (patch.render) patch.render();
  if (patch.rawText !== undefined) setRawOutput(patch.rawText);
  if (patch.copiedText !== undefined) state.lastCopiedText = patch.copiedText;
  syncEditButtons();
}
```

Crucially, `refreshFromHistory` **never** calls `pushState`, so Back/Forward do
not pollute the history stack with self-referential entries.

### Refetch dispatch table

| `viewType` | RPC called | Notes |
|---|---|---|
| `git-status` | `Rpc.gitStatus()` | updates `cache.gitStatus` |
| `git-diff` | `Rpc.gitDiff(path, { head: true } \| { staged })` | replays the **state's own** `diffMode` field (stored by `loadGitDiff`), falling back to `state.gitDiffMode` |
| `git-log` | `Rpc.gitLog(25)` | updates `cache.gitLog` |
| `git-branch` | `loadGitBranch({ fromHistory: true })` | in-place patch |
| `git-stash` | `loadGitStash(true, { fromHistory: true })` | in-place patch |
| `tree` | `loadFileTree(true, { fromHistory: true })` | preserves path/depth/collapsed dirs |
| `code` | `Rpc.readFile(filePath)` | preserves `highlightQuery` |
| `search` | `Rpc.search(query, { mode: 'content' })` | replays the **state's own** `searchQuery` field only. A prompt state (no query) is skipped — it must NOT fall back to the global cache, otherwise Back to the prompt would refetch the last query and paint its results over the empty prompt view. |
| `git-commit` | — | **immutable by design**: a commit hash always maps to the same content, so replaying the snapshot is always correct. Refetching would be a wasted RPC. |
| `git-stash-show` | — | effectively immutable per ref. Only a `git stash drop` between visits could invalidate it; we accept showing the last-known snapshot in that rare case rather than surfacing a "not found" error on Back. |
| `error` | — | no data source to refetch. |

### `fromHistory` contract for loaders

Loaders that both *paint* and *push* (`loadGitBranch`, `loadGitStash`,
`loadFileTree`) accept an options bag:

```js
loadX(forceRefresh = false, { fromHistory = false } = {})
```

When `fromHistory === true`:
- **no** `showLoading(...)` (avoid flicker over the snapshot we just painted)
- **no** `setRawOutput(...)` (same reason)
- **`patchCurrentState(patch)`** instead of `pushState(patch)`
- tree: preserves `state.treeCollapsedDirs` (user's expand/collapse choices)

### Failure handling

`refreshFromHistory` is wrapped in `try/catch` and returns silently on failure.
The snapshot painted by `applyState` therefore remains visible — a flaky backend
never blanks the view or desyncs the history stack.

This silence extends into the loaders: when called with `{ fromHistory: true }`,
`loadGitBranch`, `loadGitStash` and `loadFileTree` **do not** call
`showGitError` / `pushErrorState` / `showError` on failure. A history refetch
that fails keeps the painted snapshot and never pushes an error view.

### Staleness guard

Every inline refetch branch checks `currentState === s` after its `await` and
bails out if the user has navigated again in the meantime. The three loaders
called with `{ fromHistory: true }` capture `const target = currentState` at
entry and re-check `currentState !== target` after their RPC. This prevents a
slow refetch from overwriting a newer view (and, in the `code` branch, prevents
mutating `state.viewerFilePath` / `viewerContent` for the wrong file).

The `code` branch also guards the **edit race**: after `stillCurrent()`, it
returns early if `state.isEditing || state.editDirty`. If the user clicked Edit
on the painted snapshot before `readFile` landed, the late refetch must not
overwrite their (possibly dirty) buffer with the server copy.

---

## 5. What Back/Forward deliberately do NOT do

- Do **not** switch subtabs beyond what the restored state says (the state's
  `panel` is authoritative).
- Do **not** clear the forward branch (that only happens on a real new
  navigation through `pushState`).
- Do **not** force the `git-status` epoch guard forward: if the user manually
  switches tabs while a history refetch is in flight, the epoch mechanism keeps
  the manual choice.

---

## 6. Edge cases handled

| Case | Behaviour |
|---|---|
| Unsaved edits when Back is pressed | `confirmLeaveEdit()` aborts the navigation |
| Back at the bottom of the stack | No-op (`updateNavButtons` disables the button) |
| RPC fails during history refetch | Snapshot stays, no error toast |
| File deleted since last visit | `readFile` error → snapshot retained (user still sees the path) |
| Back to a search prompt state (no query) | No refetch (no `searchQuery` on the state); the prompt stays, the input is cleared, and the last cached query is NOT replayed over it |
| Sub-tab Search clicked with a cached result | The pushed state snapshots `query`/`data`/`title` + `searchQuery`, so Back/Forward replay that exact result rather than reading the live cache |
| Root changed between visits | The tree state carries `treeRoot`; `refreshFromHistory` restores `#projPathInput` to that root before refetching, so Back returns to the tree the user saw — not the currently-typed root |
| Path input edited between visits | Same as above: `treeRoot` wins over the DOM input |
| User navigates again while a refetch is in flight | Staleness guard (`currentState === s`) drops the stale result; the newer view is untouched |
| Inline diff rows expanded before navigating away | `git-status` history refetch clears `statusDiffCache` / `statusDiffOpen` like the fresh path, so rows re-render cleanly |

---

## 7. Adding a new view type

When you add a loader that pushes a state:

1. Register the state's `viewType` in the render dispatch (if not already).
2. Add a branch to `refreshFromHistory` — either an inline RPC + `patchCurrentState`,
   or call your loader with `{ fromHistory: true }` (and implement that flag).
3. Make sure the loader stores any parameters needed to replay the RPC
   **on the state object** (`filePath`, `commitRef`, `diffMode`, `searchQuery`,
   `treeRoot`, …). Do not rely on module-global "last used" values — Back must
   replay the *view's own* parameters, not the most recent request's.

That's the whole checklist. Keep the refetch branch small — if it grows, prefer
routing through the loader with `{ fromHistory: true }`.

---

## 8. Files touched

- `runctx-extension/popup/project.js` — `goBack`, `goForward`, `applyState`,
  `patchCurrentState`, `refreshFromHistory`, `loadGitBranch`, `loadGitStash`,
  `loadFileTree`.
