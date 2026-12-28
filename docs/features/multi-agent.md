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

### Chat only (no `watchctx`)

To let two tabs just talk, inject `chat-dev` into the Dev tab and
`chat-reviewer` into the Reviewer tab. Their only action is `switch`, so they
read no files and run no commands. Set both tab roles and keep automation on.

---

## 2. Storage and pairing

`chrome.storage.local.tabRoles` is `{ [tabId]: { role, pairId, sessionUrl } }`. Only `services/role-manager.js` writes it.

Setting a role pairs the tab automatically when exactly one unpaired tab has the other role. With several, the popup lists them and the user picks. Several pairs can exist, but automation runs on one tab at a time (`pinnedTabId`).

---

## 3. `switch` payload

Payload shape (recognised by `payload-watcher.js`):

```json
{ "type": "switch", "target": "dev" | "reviewer", "message": "..." }
```

(or `{ "op": "switch", ... }` — both are accepted.)

Handling:

1. The content script posts `RUNCTX_SWITCH_TAB` to the background.
2. `handleSwitchTab` goes to the tab with the same `pairId` as the sender. It never falls back to another pair.
3. It injects the message, pins the tab and clicks send. A failure is reported to the sender.

**Important:** a `switch` payload is **never** copied to the clipboard,
whether `onSwitch` succeeds or fails. If a switch failed and the payload landed
in the clipboard, `watchctx` would publish `invalid_result`, the extension would
inject "Invalid payload", the AI would think it errored, regenerate the switch
payload → endless loop. So the watcher marks it processed + resets stability
immediately after calling `onSwitch`, whatever the result. Manual retry is
available via **Retry** (`#refreshSwitchBtn`), which posts
`RUNCTX_REFRESH_SWITCH` to the content script.

---

## 4. Tab lifecycle

- A new chat removes the role. A fresh chat receiving its conversation URL after the first message keeps it.
- Closing a tab removes its role. The partner keeps its role and becomes unpaired.
- A replaced tab id keeps its role. Roles are cleared when the browser restarts.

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
