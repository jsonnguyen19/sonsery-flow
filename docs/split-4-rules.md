# 4. Rules — why the split works cleanly

> **Doc series:** `split-*`. This file lists the architecture rules the
> Pro repo must follow so `split-community.sh` / `sync-community.sh`
> work correctly.
>
> Read `split-0-overview.md` first for context.

---

## Architecture notes

For the 2 scripts in `split-3-workflow.md` to work, the Pro repo follows these rules:

### 1. All Pro logic lives in separate files

`background.js` (Community) doesn't import any Pro subsystem. Every Pro module
(role/switch, future license, mobile, analytics, chat-fetch) lives in
separate files and is deleted entirely from the Community build — the script doesn't have to strip
`importScripts` from `background.js` anymore (because `background.js` in Pro
no longer has that line).

### 2. `popup.html` (Community) only references Pro files via `<link>`/`<script>` tags

No inline Pro code in the HTML. `split-community.sh` deletes those tags
(both the Pro tab button and the Pro tab content).

### 3. `manifest.json` (Pro) declares both Pro hosts + Pro adapters

The script filters them out when building Community — `pro_hosts`, `pro_js` set in
`split-community.sh`.

### 4. No `#ifdef` / build-time macro

The Community/Pro separation is handled **entirely at build time** by
`scripts/split-community.sh`. The Pro repo is the Pro build, running all features —
**no runtime plan gate**, no `window.__RUNCTX_PLAN__`, no
`currentPlan` in storage.

`popup/features.js` only contains `window.__RUNCTX_FLAGS__` — dev feature flags
(e.g. `chatTab`) to temporarily unplug a feature, independent of Community/Pro.

### 5. Feature flag ≠ plan gate

A feature flag (`window.__RUNCTX_FLAGS__`) is a dev-only switch, hard-coded
in `popup/features.js`, not persisted. A plan gate (Community/Pro) is the
paid-version boundary — but that boundary is handled at build time
(split script), **not at runtime**. Don't use feature flags to gate
plans, don't use plans to gate feature flags.

### 6. Content script is NOT gated by anything

The content script runs on AI tabs (chatgpt.com, claude.ai, gemini.google.com,
chat.deepseek.com, …) as the automation core — it doesn't load any UI flag.
`adapters/index.js` must expose all adapters to the content script,
unfiltered.

- The marker `window.__RUNCTX_IS_CONTENT_SCRIPT__ = true` is set by
  **`content-marker.js`**, the FIRST entry of `content_scripts[0].js`
  in `manifest.json` — it must run before any other module to avoid a race
  when an adapter/watcher calls `AdapterRegistry.getCurrentAdapter()` early.
- This marker is still useful for distinguishing contexts (popup vs content script)
  in shared code, even though there's no longer a plan gate to bypass.

### 7. The split/sync script uses whitespace-tolerant regex for stripping

Prettier reformatting `popup.html` can change indentation → exact-string markers will
miss. Regex must use `[ \t]*` + `\s*` between tags. Also, when stripping
a section with a depth-counter, `start` must be the `m.start()` of the match beginning
with the opening section-divider tag — do NOT use `src.rfind('<div', 0, idx + N)` because
it can point to the wrong `<div` in the previous section.

---

## Read next

→ `split-5-checklist.md` — implementation checklist in order.
