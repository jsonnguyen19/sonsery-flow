# Multi-Agent — team, roles, switch tab

> Describes the multi-role team model (BA / Dev / Reviewer), the tab-switch
> via the `switch` payload, and the manual retry / role controls.
>
> **Build:** Pro only.
>
> This doc reflects the current code. The subsystem lives in
> `services/role-registry.js` (roles) + `services/role-manager.js` (teams and
> switching).

---

## 1. Overview

AI chat tabs are assigned roles:

- **BA** — turn a request into a spec, then switch it to Dev.
- **Dev** — implement code, verify, send a `switch` payload to the Reviewer
  when done.
- **Reviewer** — read only, review, send a `switch` payload back to Dev with
  feedback.

Roles live in one **team** so a switch only ever reaches the sender's own
team. The `switch` payload is **not** a terminal tool, so it never goes to
`watchctx`. The content script detects it (`payload-watcher.js`) and calls
`onSwitch`, which asks the background to move to the addressed tab and inject
a message.

---

### Chat only (no `watchctx`)

To let tabs just talk, inject `chat-dev` into the Dev tab and
`chat-reviewer` into the Reviewer tab. Their only action is `switch`, so they
read no files and run no commands. Set both tab roles and keep automation on.

---

## 2. Storage, teams and seats

`chrome.storage.local.tabRoles` is
`{ [tabId]: { role, teamId, seat, sessionUrl } }`. Only
`services/role-manager.js` writes it.

- Every tab that has a role belongs to a team (`teamId`).
- `seat` is the smallest free number for `(teamId, role)`. Seats are never
  renumbered when another tab leaves.
- Setting a role joins the single team that still needs that role; if there
  are none or several, a new team is created. With two Devs this means the
  second Dev starts a new team; use the team selector to move it.
- `moveToTeam(tabId, teamId | 'new')` moves a tab and re-seats it.

Several teams can exist, but automation runs on one tab at a time
(`pinnedTabId`).

---

## 3. `switch` payload

Payload shape (recognised by `payload-watcher.js`):

```json
{ "type": "switch", "target": "dev" | "reviewer" | "ba" | "dev#2", "message": "..." }
```

(or `{ "op": "switch", ... }` — both are accepted.)

`target` is a role or `role#seat`, case-insensitive. A bare role that matches
several tabs is rejected with the list of addresses — the sender must pick a
seat. The source tab is always excluded from the match.

Handling:

1. The content script posts `RUNCTX_SWITCH_TAB` to the background.
2. `handleSwitchTab` resolves the target inside the sender's team only. It
   never falls back to another team.
3. It injects a header naming the sender address, recipient address and the
   team roster, then pins the tab and clicks send. A failure is reported to
   the sender.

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
- Closing a tab removes its role. Other members of its team keep theirs.
- A replaced tab id keeps its role. Roles are cleared when the browser restarts.
- Legacy entries (a bare role string, or `{ role, pairId }`) are migrated to
  teams on startup by `migrateLegacyEntries`.

---

## 6. UI

The role controls live in the **Flow tab** (`popup.html` "Tab Role" section,
`popup/roles.js`, `popup/actions.js`):

- Role buttons are generated from the registry; each shows the current role.
- **Team select** — move this tab to an existing team or a new one.
- **Member buttons** — jump to any other member of the current team.
- **Switch** — jump to the first other team member (`RUNCTX_SWITCH_TAB`, empty
  message).
- **Retry** — re-send the last `switch` payload from the chat
  (`RUNCTX_REFRESH_SWITCH`), enabled when the team has more than one member.
- `#roleStatus` — shows e.g. `Dev #2 · Team 1` or "Not set".

---

## 7. Adding a new role

A new role touches only the registry + prompt files + the generated prompt
lists. No switch logic or UI code changes:

1. `runctx-extension/services/role-registry.js` — add an entry
   `{ id, label, color, prompts: [...] }`.
2. `prompts/<name>.txt` (and `<name>-skill.txt` if it is an agent role) —
   write the prompt. The shared sections are copied from `reviewer.txt`.
3. `sync-prompts.py` — add the prompt name(s) to `PROMPT_NAMES` and the const
   names to `CONST_NAMES`, then run `pnpm sync:prompts`.
4. `eslint.config.mjs` — add the new `*_CONTENT` const to `runctxGlobals`.
5. `runctx-extension/popup/skills.js` — add a builtin skill if the role has a
   `-skill` prompt.

If the Firefox build loads a new background file, add it to
`scripts/build-firefox.sh` as well. A normal new role needs no Firefox change.
