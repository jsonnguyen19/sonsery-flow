# Firefox — Installation Guide

## Overview

The extension runs on both Chrome/Edge and Firefox. The two browsers use separate files:

| Browser | Load folder | Manifest | Background | Sidebar/Panel |
|---|---|---|---|---|
| Chrome/Edge | `runctx-extension/` | `manifest.json` | `service_worker` | `side_panel` |
| Firefox | `runctx-extension-firefox/` (build output) | `manifest.json` (from `manifest.firefox.json`) | `background.scripts[]` | `sidebar_action` |

**Chrome is never touched.** The text-injection logic (`transports/dom.js`, adapters) is shared by both browsers.

## Chrome / Edge

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. **Load unpacked** → pick the `runctx-extension/` folder.

No further build step required.

## Firefox

Firefox **requires** the manifest file to be named exactly `manifest.json`. If you
point it at `manifest.firefox.json`, some Firefox versions still read the sibling
`manifest.json` (the Chrome one) and fail with:

```
background.service_worker is currently disabled. Add background.scripts.
```

To avoid that ambiguity, build a dedicated folder:

```bash
pnpm ext:firefox
```

This produces `runctx-extension-firefox/` — a copy of `runctx-extension/` with
`manifest.json` replaced by the Firefox manifest. The Chrome folder is never
touched.

Then:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Pick the file `runctx-extension-firefox/manifest.json`.

> ⚠️ Temporary add-ons are lost when Firefox closes. To make it persistent, sign it via [addons.mozilla.org](https://addons.mozilla.org/developers/).

> 💡 Re-run `pnpm ext:firefox` after every code change to refresh the copy.

### Opening the panel

- Click the extension icon in the toolbar → the sidebar opens.
- Or use the hotkey `Ctrl+Shift+Space` (`Command+Shift+Space` on Mac).

### Moving the sidebar to the RIGHT (like Chrome)

Firefox does not let an extension force the sidebar position via the manifest.
There are two ways to change it:

**Option 1 — Drag and drop:**
1. Open the sidebar.
2. Right-click the sidebar header → **Move Sidebar to Right**.

Firefox remembers this position per profile.

**Option 2 — about:config:**
1. Open `about:config`.
2. Find `sidebar.position_start` → set it to `false`.

## Background-throttling fix (make Firefox behave like Chrome)

Firefox aggressively throttles `setInterval` in content scripts when the AI tab
loses focus (for example when you click into the Firefox sidebar). Chrome does
not, because the Side Panel keeps the tab active. To match Chrome's behaviour,
tweak these `about:config` keys:

| Key | Type | Default | Set to | Effect |
|---|---|---|---|---|
| `dom.min_background_timeout_value` | Integer | `1000` | `4` | Minimum timer interval for background tabs drops from 1000ms to 4ms |
| `dom.timeout.enable_budget_timer_throttling` | Boolean | `true` | `false` | Disables budget-based timer throttling entirely |
| `privacy.reduce_timer_precision` | Boolean | `true` | `false` | Removes timer precision reduction |
| `privacy.resistFingerprinting` | Boolean | (varies) | `false` | When enabled it clamps timers to 100ms |

**Restart Firefox** after changing these keys.

> Note: these tweaks slightly reduce privacy/security (the browser runs timers
> more often), which is acceptable for personal automation use.

## Firefox-only files

The following three files are **loaded only on Firefox**. Chrome never sees them:

### `utils/browser-polyfill.js`
Aliases `chrome` → `browser` so `await chrome.x.y()` is Promise-native. Also wraps
callback-style APIs (`runtime.sendMessage`, `tabs.sendMessage`, `tabs.query`,
`storage.local.*`) so Chrome-style callbacks keep working on Firefox.

### `utils/firefox-shim.js`
Loaded before `background.js`. Provides:
- A no-op `importScripts()` (not available in a Firefox MV3 background script).
- A `chrome.sidePanel` shim (mapped to `browser.sidebarAction`).
- `action.onClicked` → open the sidebar.

This lets the unmodified Chrome `background.js` run on Firefox.

### `manifest.firefox.json`
Firefox-specific manifest:
- `browser_specific_settings.gecko`.
- `background.scripts[]` (instead of `service_worker`).
- `sidebar_action` (instead of `side_panel`).
- Drops the `sidePanel` permission.
- Content scripts include `browser-polyfill.js` first.

## Troubleshooting

**Firefox reports `service_worker is currently disabled`**
- You picked the wrong `manifest.json` (the Chrome one). Run `pnpm ext:firefox`
and load `runctx-extension-firefox/manifest.json` instead.

**Sidebar does not open when clicking the icon**
- The Firefox `action` has no `default_popup`, so `onClicked` should fire.
- Check the log in `about:debugging` → Inspect the background script.

**Blank panel / script error**
- Open `about:debugging` → Inspect `popup.html`.
- Check `window.__RUNCTX_BROWSER__` in the console.

**Cannot reach the bridge (127.0.0.1:876x)**
- Make sure the bridge is running.
- Check `about:config` → `network.proxy.allow_hijacking_localhost` = `false`.
