# Accounts - usage tracker and rotation

> Track how much of each web AI account's limit is used and pick the next one.
> Code: `popup/account-store.js` (logic), `popup/usage-history.js` (stats),
> `popup/accounts.js` (UI).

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
- For a ban or a long lock, press **⊘** and pick the date and time the account
  opens again (`blockedUntil`). A banned account sorts last and is
  read-only: it shows only the email, the time left and **Unban**. The ban ends
  at that time or with **Unban**.

## Order

Usable accounts come first: least used, then soonest reset. Full or locked
accounts come last: soonest available first. The first usable account of each
AI is marked **Use next**.

## Refresh

There are no timers. The list is rebuilt when the tab is opened, on **Reload**,
and after add, edit or delete. Opening the tab preselects the AI of the active
browser tab.

## Stats

The **Stats** view shows, per AI and per account, the number of usage cycles,
limit hits, average percent per cycle and the last limit hit, for 7 days, 30
days or all kept history. AIs and accounts with the most cycles come first. The
AI filter narrows the account list only.

- History is stored in `chrome.storage.local.aiUsageHistory`, one row per cycle,
  and only counts slider changes made since this feature was added.
- Lowering the slider within a cycle is treated as a correction: going below
  100% cancels the limit hit, and 0% drops the cycle.
- Rows are kept for 90 days, at most 500. They include the email, also after the
  account is deleted, until **Clear stats** or expiry.
- History is not part of settings export.

## Backup

Settings export / import includes `aiAccounts`, so the exported file contains
the account emails. Import merges by email + AI.
