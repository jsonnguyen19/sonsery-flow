# 4. Rules — why the split works cleanly

> **Doc series:** `split-*`. This file lists the architecture rules the
> Pro repo must follow so `split-community.sh` / `sync-community.sh`
> work correctly.
>
> Read `split/0-overview.md` first for context.

---

## Architecture notes

For the 2 scripts in `split/3-workflow.md` to work, the Pro repo follows these rules:

### 1. Pro subsystems live in separate files

Most Pro subsystems live in dedicated files that the split **deletes
wholesale**: the role/switch subsystem (`services/role-manager.js`), the license
UI + gate (`popup/license.js`, `popup/license.css`, `services/license-gate.js`),
the diff preview modal, mobile bridge + token UI, all Pro adapters, the entire
`mention/` folder, and the Firefox shims.

Because they are deleted, the strip script never has to rewrite their internals —
it only removes references to them from shared files. Adding a new Pro subsystem
means: put it in its own file, register the file in the split module that prunes
Pro files (`03-copy-extension.sh`), and strip its call sites from the shared
files.

### 2. `popup.html` (Community) only references Pro files via `<link>`/`<script>` tags

No inline Pro code in the HTML. `split-community.sh` deletes those tags
(both the Pro tab button and the Pro tab content), plus the Settings-tab
License section block.

### 3. `manifest.json` (Pro) declares both Pro hosts + Pro adapters

The script filters them out when building Community — `pro_hosts`, `pro_js` set in
`split-community.sh`.

### 4. No `#ifdef` / build-time macro

The Community/Pro separation is handled **entirely at build time** by
`scripts/split-community.sh`. The Pro repo is the Pro build, running all features —
**no runtime plan gate**, no `window.__RUNCTX_PLAN__`, no
`currentPlan` in storage.

There is also **no dev feature-flag file** today (`popup/features.js` was
removed). Any future dev-only switch should follow the same rule: hard-coded at
build time, stripped by the split script if it's Pro-only, never used to gate
the Community/Pro boundary at runtime.

### 5. Feature flag ≠ plan gate ≠ license gate

Three distinct concepts, do not conflate them:

- **Build-time split** (Community/Pro): handled by `scripts/split-community.sh`.
  The boundary is fixed at build time; there is no runtime plan switch.
- **Dev feature flag** (when present): a hard-coded, non-persisted switch used
  to temporarily unplug a feature during development. Independent of Community/Pro.
- **License gate** (Pro-only, runtime): a genuine runtime check that **blocks
  automation** when the stored license is `invalid` / `unlicensed` / `stale`.
  It never *downgrades* the Pro build to a Community build — it just pauses the
  automation loop and shows a toast. The predicate lives in
  `services/license-gate.js` (content script) and the UI lives in
  `popup/license.js` (Settings tab). The Community build deletes both.

### 6. Content script is NOT gated by anything except the license gate

The content script runs on AI tabs (chatgpt.com, claude.ai, gemini.google.com,
chat.deepseek.com, …) as the automation core. In the **Pro** build, the only
runtime gate it consults is `LicenseGate.isBlocked()`.

- The marker `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` is set by
  **`content-marker.js`**, the FIRST entry of `content_scripts[0].js`
  in `manifest.json` — it must run before any other module to avoid a race
  when an adapter/watcher calls `AdapterRegistry.getCurrentAdapter()` early.
- This marker is still useful for distinguishing contexts (popup vs content script)
  in shared code, even though the plan gate is gone.
- `adapters/index.js` must expose all registered adapters to the content script,
  unfiltered. The Community build is produced by **deleting** Pro adapter files
  and their manifest entries — there is no runtime filter.

### 7. The split/sync script uses whitespace-tolerant regex for stripping

Prettier reformatting `popup.html` can change indentation → exact-string markers will
miss. Regex must use `[ \t]*` + `\s*` between tags. Also, when stripping
a section with a depth-counter, `start` must be the `m.start()` of the match beginning
with the opening section-divider tag — do NOT use `src.rfind('<div', 0, idx + N)` because
it can point to the wrong `<div` in the previous section.

When you add a new strip rule, make it **fail loud** if its anchor is missing
(see `scripts/split/09-strip-tab-role.sh` and `08-strip-content-and-plan.sh`
for examples) — a silent no-op strip is how a Pro reference leaks into the
Community build.

### 8. Firefox support is a build-time layer, not a runtime branch

The Firefox compatibility layer (`utils/browser-polyfill.js`,
`utils/firefox-shim.js`, `manifest.firefox.json`, `scripts/build-firefox.sh`)
is **Pro-only** and is stripped from the Community build. There is no
"is this Firefox?" branch in the shared code — the shim aliases `chrome` to
`browser` at load time so the same source runs on both browsers.

---

## Read next

→ `split/5-checklist.md` — implementation checklist in order.
