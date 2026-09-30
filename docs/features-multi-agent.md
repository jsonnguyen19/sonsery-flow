# Multi-Agent (Dev ↔ Reviewer) — Switch tab & manual mechanism

> Describes the 2-agent model (Dev / Reviewer) running on 2 tabs, the auto tab-switch mechanism via the `switch` payload, and manual operations (retry switch, change role). Created: 2026-09-20.

---

## 1. Overview

Multi-agent turns 2 AI Chat tabs into 2 roles:

- **Dev** — implement code, verify, send `switch` to the Reviewer when done.
- **Reviewer** — read only, review, send `switch` back to Dev with feedback.

The switch flow uses the same pipeline as automation payloads (clipboard → watcher), **not** going through `watchctx` because `switch` is not a terminal tool. Instead, the content script parses the `switch` payload itself and asks the background to switch tabs + inject the message.

---

## 2. Two prompts for the 2 roles

**File:** `prompts/dev.txt`, `prompts/reviewer.txt` (synced into `runctx-extension/popup/prompts.js` by `sync-prompts.py`).

### Dev
- Has all 4 basic tools + a 5th tool `switch`.
- Only sends `switch` after implementing + verifying.
- The message must be self-contained: `TASK / REQUIREMENTS / IMPLEMENTED / FILES / VERIFICATION / REVIEW FOCUS`.
- The person **responsible for reporting task completion** at the end.

### Reviewer
- **Only allowed to use `shell` + `read`**, NO `replace` / `write`.
- Must investigate before concluding.
- Always ends a task with a `switch` payload back to Dev:
  - Has issues → checklist `[file:line] problem → fix` + switch.
  - No issues → confirmation text + switch.
- Switch format:

```json
{"id":<unix_ms_now>,"tool":"switch","target":"dev","message":"REVIEW FEEDBACK:\n\nISSUES FOUND:\n- [src/app.js:42] ...\n\nPASSED CHECKS:\n- ...\n\nREVIEW CONCLUSION:\n- ..."}
```

---

## 3. Payload `switch`

Shape:

```json
{ "id": <unix_ms_now>, "tool": "switch", "target": "dev|reviewer", "message": "<self-contained>" }
```

- `id` required (used as hash for dedup).
- `tool` (or legacy `type`) = `switch`.
- `target` = destination role.
- `message` = content injected into the destination tab.

`PayloadDetector.hasRunctxToolDeclaration()` accepts both `tool: switch` and `type: switch` (JSON + YAML).

---

## 4. Auto switch flow

**Trigger:** `content.js::startPayloadInterval()` → `PayloadWatcher.copyPayloadIfNeeded({ onSwitch: handleSwitchPayload })`.

1. `getLastPayloadBlock()` returns the latest payload. If it's a `switch` (per `parsed.type === "switch" || parsed.tool === "switch"`):
   - Call `handleSwitchPayload(payload)` instead of copying the clipboard.
2. `handleSwitchPayload()` (content.js):
   - Toast `🔄 Switching to <target>...`.
   - `chrome.runtime.sendMessage({ type: "RUNCTX_SWITCH_TAB", target, message })` → background.
   - Mark the key `id:<id>` (or `h:<hash content>` if id is missing) in the `processedPayloadKeys` queue (per-tab, FIFO 100) → dedup, don't recapture this payload.
3. `background.js::handleSwitchTab(target, message)`:
   - Read `tabUrls[target]` from storage (URL pattern saved when the role was set).
   - Find a tab matching the URL → `chrome.tabs.update({ active: true })`.
   - Write `pinnedTabId = targetTabId` (extension pin, not Chrome native pin).
   - Re-check the URL one last time before persisting (race-hardening) → update `tabRoles[targetTabId] = { role: target, sessionUrl: finalUrl }` + `tabUrls[target] = finalUrl`.
   - If `message` is not empty:
     - `chrome.scripting.executeScript` injects the message into the destination tab's composer (DomTransport → fallback to a generic selector).
     - After `switchSendDelayMs` (base 500ms, scaled by speed): `AdapterRegistry.clickSendButtonWhenReady()` auto-send.
   - Return `{ok: true, tabId}`.
4. Background also calls `chrome.tabs.update({ active: true })` → the destination tab appears. The content script there keeps ticking the payload to catch a new payload.

After switch:
- Dev/Reviewer tabs switch roles → the user doesn't need to click manually.
- `pinnedTabId` moves to the destination tab → the watcher on the old tab stops, the watcher on the new tab starts.

---

## 5. Role binding & auto-unset

**File:** `runctx-extension/background.js`, `popup/roles.js`.

### Storage structure
- `tabRoles[tabId] = { role: "dev"|"reviewer", sessionUrl: "<url at set time>" }`.
- `tabUrls[role] = "<url>"` (fast lookup for `handleSwitchTab`).
- Legacy entries may be the string `"dev"` — `normalizeRoleEntry()` / `normalizeRole()` handles both.

### Auto-unset when the URL changes
- `chrome.tabs.onUpdated` → `handleTabUrlChange(tabId, newUrl)`:
  - If `entry.sessionUrl` differs from `newUrl` (user clicks "New chat" on DeepSeek, SPA changes route) → treat as **no longer the same chat**.
  - Delete `tabRoles[tabId]` and `tabUrls[role]` (only if the old sessionUrl matches).
  - Broadcast `RUNCTX_ROLE_CHANGED` so the popup re-renders.
- Legacy entries without a `sessionUrl` → skip (can't compare).

### Auto-clean when a tab closes
- `chrome.tabs.onRemoved`:
  - Delete `tabRoles[tabId]` if it has a role.
  - Delete `tabUrls[role]` **only if** the `sessionUrl` matches (avoid deleting another tab's entry with the same role).
  - If the closed tab was `pinnedTabId` → clear `pinnedTabId` so mobile doesn't target a dead tab.

---

## 6. Manual mechanism

### 6.1 Set / unset role

**File:** `popup/actions.js::setupRoleButtons()`, `popup/roles.js::setTabRole()`.

- `#setDevBtn` / `#setReviewerBtn`: toggle the role for the active tab.
- If the tab already has that role → unset (delete `tabRoles` + clean `tabUrls[role]` if sessionUrl matches).
- If not → `setTabRole(role)`:
  - `roles[tab.id] = { role, sessionUrl: tab.url }`.
  - `urls[role] = tab.url` (full URL, not truncated).
  - Re-render `#roleStatus`.

### 6.2 Manual switch (jump tab)

**File:** `popup/actions.js::setupSwitchRoleButton()`.

- `#switchRoleBtn`: uses `data-target` (set by `renderRoleStatus` based on the current role):
  - current = `dev` → target = `reviewer`, label "To Reviewer".
  - current = `reviewer` → target = `dev`, label "To Dev".
  - current = none → disabled, label "Switch".
- Sends `RUNCTX_SWITCH_TAB` with `message: ""` → **only jumps tabs**, no message injected.
- Used when the user wants to view the other tab without the AI sending content.

### 6.3 Manual retry switch

**File:** `popup/actions.js::setupRefreshSwitchButton()`, `content.js` handler `RUNCTX_REFRESH_SWITCH`.

- `#refreshSwitchBtn`: enabled only when the current tab has a role (`renderRoleStatus` sets `disabled` + `title`).
- Sends `chrome.tabs.sendMessage(tab.id, { type: "RUNCTX_REFRESH_SWITCH" })`.
- Content script:
  1. Guard `pendingSwitchTick` — avoid running twice.
  2. `PayloadDetector.getLastPayloadBlock()` gets the **last** payload in the chat.
  3. Parse JSON; check `parsed.type === "switch" || parsed.tool === "switch"`. If not → return error `"Last payload is not a switch"`.
  4. `handleSwitchPayload(payload)` → re-run the switch pipeline (§4).
- **When to use**: the switch payload was lost due to a side panel reload / service worker restart; the content script didn't catch it because the key is already in the `processedPayloadKeys` queue but the tab hasn't switched.
- **Note**: `handleSwitchPayload` does NOT check the queue before running → manual retry acts as a force, always switching again regardless of whether the key is in the queue. After a successful switch it still calls `markPayloadProcessed(key)` (refreshes position in the queue).

### 6.4 Manually inject context

**File:** `popup/actions-inject.js::setupInjectButton()`.

- Select `#injectSelect` chooses `agentctx` / `dev` / `reviewer`.
- `injectBtn` builds the context text from `AGENTCTX_CONTENT` / `DEV_CONTENT` / `REVIEWER_CONTENT` (inline fallback if empty).
- Append `buildEnvironmentContext(settings)` if there's a non-auto setting.
- Track tokens → `injectContext(tab.id, contextText)` (DomTransport → fallback).
- Fail → copy the clipboard so the user can paste manually.

### 6.5 Skills (extra injection)

**File:** `popup/skills.js`.

- 3 skills: `Dev Agent`, `Reviewer Agent`, `Payload Generator`.
- Click → get `getCurrentInputContent(tab.id)` first → **append** the skill after the existing content (don't override).
- Inject via `injectContext()`.

---

## 7. Switch diagram

```
Tab Dev                          Background                      Tab Reviewer
  │                                  │                                │
  │ switch payload (target=reviewer) │                                │
  │──── handleSwitchPayload ────────▶│                                │
  │                                  │ lookup tabUrls[reviewer]       │
  │                                  │ tabs.update({active:true}) ───▶│
  │                                  │ storage.pinnedTabId = reviewer │
  │                                  │ executeScript inject(message) ─▶│
  │                                  │ setTimeout 500ms               │
  │                                  │ clickSendButtonWhenReady() ───▶│
  │                                  │                                │ AI receives message
  │                                  │                                │ → produces new payload
  │                                  │◀─── watcher tick on new tab ───│
```

---

## 8. Manual vs Auto — comparison table

| Operation | Auto | Manual |
|---|---|---|
| Detect switch payload | PayloadWatcher tick every `PAYLOAD_INTERVAL_MS` | Click `#refreshSwitchBtn` → `RUNCTX_REFRESH_SWITCH` |
| Jump tab | `handleSwitchTab` from payload | `#switchRoleBtn` → `RUNCTX_SWITCH_TAB` empty message |
| Inject message into destination tab | Yes, from `payload.message` | No (empty message) |
| Auto-send after inject | Yes, `switchSendDelayMs` | No |
| Set role | — | `#setDevBtn` / `#setReviewerBtn` |
| Inject context | — | `#injectBtn` + `#injectSelect`, or Skills |

---

## 9. Edge cases & guards

- **URL changes between switch and persist**: `handleSwitchTab` re-checks `chrome.tabs.get` twice (after `tabs.update` and right before `storage.set`) → abort if the URL no longer matches the pattern. Avoids resurrecting a role for a dead session.
- **Legacy string entry**: `normalizeRoleEntry` converts → `{role, sessionUrl: null}` → no auto-unset (can't compare URLs).
- **Concurrent retries**: `pendingSwitchTick` guard in the content script.
- **Target tab not found**: return `{ok: false, error: "No tab found matching URL..."}`, red toast.
- **No role / tab**: `#switchRoleBtn` disabled, `#refreshSwitchBtn` disabled.
- **Empty `target`**: `#switchRoleBtn` doesn't send a message.
- **Empty message**: skip inject + auto-send, just jump tab.

---

## 10. File map

| Role | File |
|---|---|
| Dev / Reviewer prompt | `prompts/dev.txt`, `prompts/reviewer.txt`, `prompts/dev-skill.txt`, `prompts/reviewer-skill.txt` |
| Sync prompt → JS | `sync-prompts.py` → `runctx-extension/popup/prompts.js` |
| Set / unset role | `runctx-extension/popup/roles.js`, `popup/actions.js` |
| Manual switch / retry | `runctx-extension/popup/actions.js` |
| Switch pipeline | `runctx-extension/background.js::handleSwitchTab` |
| Switch trigger | `runctx-extension/content.js::handleSwitchPayload` + handler `RUNCTX_REFRESH_SWITCH` |
| Role storage / auto-unset | `runctx-extension/background.js::handleTabUrlChange`, `tabs.onRemoved` |
| Payload detection | `runctx-extension/services/payload-detector.js`, `payload-watcher.js` |

---

## 11. Invariants

- The Reviewer is **never** granted `replace` / `write` (prompt + skill only allow `shell` + `read`).
- Each role binds 1 tab; a changed URL (New chat) → role auto-unset, no carry-over.
- A `switch` payload does not go through `watchctx` (not a terminal tool).
- `tabUrls[role]` keeps the **full URL**, not truncated — used as a pattern match for `handleSwitchTab`.
- The message in `switch` must be self-contained.
- The Reviewer always ends a task with `switch` back to Dev (no implicit `done`).
