# Multi-Agent (Dev ↔ Reviewer) — switch tab

> Describes the 2-agent model (Dev / Reviewer) running on two tabs, the
> tab-switch via the `switch` payload, and the manual retry / role controls.
>
> **Build:** Pro only.
>
> This doc reflects the current code. The subsystem lives in
> `services/role-manager.js`.

---

## 1. Overview

Two AI chat tabs are assigned roles:

- **Dev** — implement code, verify, send a `switch` payload to the Reviewer
  when done.
- **Reviewer** — read only, review, send a `switch` payload back to Dev with
  feedback.

The `switch` payload is **not** a terminal tool, so it never goes to
`watchctx`. The content script detects it (`payload-watcher.js`) and calls
`onSwitch`, which asks the background to move to the other role's tab and inject
a message.

---

## 2. Storage

Role state lives in `chrome.storage.local`:

| Key | Shape |
|---|---|
| `tabRoles` | `{ [tabId]: { role: "dev"\|"reviewer", sessionUrl: "<url at set time>" } }` |
| `tabUrls` | `{ [role]: "<session url>" }` |

Legacy entries (a plain string `"dev"` / `"reviewer"`) are tolerated —
`normalizeRoleEntry` upgrades them to `{ role, sessionUrl: null }` and they are
ignored by the URL-change auto-unset (no `sessionUrl` to compare against).

---

## 3. `switch` payload

Payload shape (recognised by `payload-watcher.js`):

```json
{ "type": "switch", "target": "dev" | "reviewer", "message": "..." }
```

(or `{ "tool": "switch", ... }` — both are accepted.)

Handling:

1. The content script calls `onSwitch(payload)` which posts
   `RUNCTX_SWITCH_TAB` to the background.
2. `background.js` delegates to `self.__RUNCTX_ROLE__.handleSwitchTab(target, message)`.
3. `handleSwitchTab`:
   - finds the tab whose URL contains `tabUrls[target]`,
   - activates it and sets `pinnedTabId`,
   - re-validates the tab URL **twice** (after activate + right before persist)
     to avoid resurrecting a role on a tab that navigated away,
   - re-assigns `tabRoles[targetTabId] = { role: target, sessionUrl: finalUrl }`
     and `tabUrls[target] = finalUrl`,
   - injects `message` into the composer (DomTransport first, generic selector
     fallback) after a speed-scaled delay,
   - auto-clicks send after another speed-scaled delay.

**Important:** a `switch` payload is **never** copied to the clipboard,
whether `onSwitch` succeeds or fails. If a switch failed and the payload landed
in the clipboard, `watchctx` would publish `invalid_result`, the extension would
inject "Invalid payload", the AI would think it errored, regenerate the switch
payload → endless loop. So the watcher marks it processed + resets stability
immediately after calling `onSwitch`, whatever the result. Manual retry is
available via **Retry** (`#refreshSwitchBtn`), which posts
`RUNCTX_REFRESH_SWITCH` to the content script.

---

## 4. Auto-unset on URL change

`services/role-manager.js` subscribes to `chrome.tabs.onUpdated`. When a tab's
URL changes and no longer equals the `sessionUrl` recorded when the role was
set (e.g. the user clicked "New chat"), the role is removed and the matching
`tabUrls[role]` pointer is cleared (only if it still points at that session).
The popup is notified via `RUNCTX_ROLE_CHANGED` and re-renders the role status.

---

## 5. Tab-close cleanup

`background.js`'s `chrome.tabs.onRemoved` handler calls
`self.__RUNCTX_ROLE__.handleTabRemoved(tabId)` so a closed tab does not leak its
`tabRoles[tabId]` entry. It only clears `tabUrls[role]` when that pointer still
matches the closed tab's `sessionUrl`.

---

## 6. UI

The role controls live in the **Flow tab** (`popup.html` "Tab Role" section,
`popup/roles.js`, `popup/actions.js`):

- **Dev** / **Reviewer** — set (or unset) the current tab's role.
- **Switch** — jump to the other role's tab (`RUNCTX_SWITCH_TAB`, empty
  message).
- **Retry** — re-send the last `switch` payload from the chat
  (`RUNCTX_REFRESH_SWITCH`).
- `#roleStatus` — shows the current role or "Not set".

---

## 7. Split behaviour

This is a Pro-only feature. `scripts/split/09-strip-tab-role.sh` removes:

- the whole `services/role-manager.js`,
- the `importScripts("services/role-manager.js")` line + `RUNCTX_SWITCH_TAB`
  branch in `background.js`,
- the role / switch UI in `popup.html`,
- the setup calls in `popup.js`,
- the `renderRoleStatus()` / `tabRoles` references in `popup/tabs.js`,
- the `switch` registration + handling in `payload-watcher.js` /
  `payload-detector.js`.
