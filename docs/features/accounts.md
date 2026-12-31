# Accounts - usage tracker and rotation

> Track how much of each web AI account's limit is used and pick the next one.
> Code: `popup/account-store.js` (logic), `popup/accounts.js` (UI).

## Data

`chrome.storage.local.aiAccounts` is a list of
`{ id, email, adapter, usedPercent, resetHours, resetAt, blockedUntil }`.
One email used on two AIs is two entries. No passwords, cookies or tokens are
stored.

## Usage and reset

- Drag the slider to record usage (0-100%). It is saved on release.
- The first non-zero value sets `resetAt` to now + `resetHours` (default 5).
  Later changes keep that time.
- `resetAt` is an estimate. Click the reset text and type the time left shown by
  the AI site (for example `3:20`) to correct it.
- Once `resetAt` has passed, the account reads as 0%.
- Weekly limits have no input yet. A lock (`blockedUntil`) that came from a
  settings import is kept on edit; dragging the slider to 0% lifts it.

## Order

Usable accounts come first: least used, then soonest reset. Full or locked
accounts come last: soonest available first. The first usable account of each
AI is marked **Use next**.

## Refresh

There are no timers. The list is rebuilt when the tab is opened, on **Reload**,
and after add, edit or delete. Opening the tab preselects the AI of the active
browser tab.

## Backup

Settings export / import includes `aiAccounts`, so the exported file contains
the account emails. Import merges by email + AI.
