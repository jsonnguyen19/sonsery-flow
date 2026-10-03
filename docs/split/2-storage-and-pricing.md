# 2. Storage, key format & pricing

> **Doc series:** `split-*`. This file describes the storage shape (license),
> key format, and Pro pricing.
>
> Read `split/0-overview.md` first for context.

---

## 6. Storage shape

> **Current state:** The Pro repo has **no runtime plan gate** (no `currentPlan`).
> The license subsystem **is implemented** (see `popup/license.js` +
> `services/license-gate.js`) but currently runs in **simulated mode**
> (`SIMULATE = true`, no backend calls). Swap to real mode when the API is live.

### `chrome.storage.local` keys relevant to licensing

| Key | Written by | Shape |
|---|---|---|
| `license` | `popup/license.js` (write), `services/license-gate.js` (read) | see below |
| `license_instance_id` | `popup/license.js` (`getInstanceId()`) | UUID-v4 string, created once per machine |

### `license` object shape

```json
{
  "key": "SF-PR-xxxx-xxxx",
  "instanceId": "uuid-v4-per-machine",
  "status": "active",
  "lastCheck": 1234567890000,
  "expiresAt": null,
  "activatedAt": 1234567890000,
  "reason": null
}
```

| Field | Notes |
|---|---|
| `key` | The raw license key entered by the user |
| `instanceId` | Same UUID as `license_instance_id` (kept inside the object for convenience) |
| `status` | see table below |
| `lastCheck` | epoch ms of the last successful (or attempted) check |
| `expiresAt` | epoch ms or `null` (lifetime keys) |
| `activatedAt` | epoch ms of first activation |
| `reason` | optional string (e.g. `"invalid"` from the server) |

### `status` semantics

| `status` | Blocks automation? | Meaning |
|---|---|---|
| `active` | no | Valid key, in use |
| `expired` | no | Maintenance expired — key still valid, Pro runs, auto-update disabled |
| `stale` | **yes** | Could not verify with the server for >14 days (offline grace exhausted) |
| `invalid` | **yes** | Rejected / revoked / unknown prefix |
| `unlicensed` | **yes** | No key stored (default when `license` is absent) |

The set of blocking statuses is defined once in `services/license-gate.js`:

```js
const BLOCKED_STATUSES = new Set(["invalid", "unlicensed", "stale"]);
```

### Runtime gate behaviour

- Content scripts call `window.__RUNCTX__.LicenseGate.isBlocked()` on every tick.
- The cached license is hydrated once at content-script start, then kept in
  sync via `chrome.storage.onChanged` (avoids a storage read per tick ~700ms).
- `shouldNotifyBlocked()` returns `true` only the **first** time the gate blocks
  in a session → a single toast, not a spam.
- Before hydration completes, `isBlocked()` returns `false` (fail-open) to avoid
  breaking content scripts that tick before the first read resolves.

---

## 7. Key format

| Prefix | Type | Expire |
|---|---|---|
| `SF-PR-` | Pro lifetime | No |
| `SF-MT-` | Maintenance (update after year 1) | 1 year |
| `SF-POC-` | Demo/test | 30–90 days |

The prefix → expiry mapping lives in `popup/license.js`:

```js
const PREFIX_EXPIRY_DAYS = {
  "SF-PR-":  null,  // lifetime
  "SF-MT-":  365,   // 1 year
  "SF-POC-": 60,    // demo, mid of 30-90
};
```

Any key without a known prefix is treated as `invalid`.

---

## 8. Simulated vs real backend

`popup/license.js` has a single switch at the top:

```js
const SIMULATE = true;
const ACTIVATE_URL = "";
const VALIDATE_URL = "";
const DEACTIVATE_URL = "";
```

| Mode | Behaviour |
|---|---|
| `SIMULATE = true` (current) | Local prefix validation + a short artificial delay. `simulateActivate` / `simulateValidate`. |
| `SIMULATE = false` | Real HTTP calls to the URLs above (LemonSqueezy). Network errors apply the offline grace; only 401/403/404/422 from the server mark the key `invalid`. 5xx / 408 / 425 / 429 are treated as network → grace. |

**Offline grace:** 14 days without a successful check → `status = "stale"` (blocked).
Within grace, the previous status is kept (key stays usable).

---

## 9. Pricing & sales

- **Pro $39 one-time**, max 3 machines. No subscription.
- **Maintenance $15/year** (optional) — minor updates + adapter fixes after the first year.
- **Major Upgrade $29** (optional) — upgrade to v2.0.
- Old versions are never bricked when maintenance expires.
- Increase to $59 after 1000 sales — early adopters keep $39 forever.
- Sold via **Gumroad** + license API **LemonSqueezy**.
- 14-day refund if there's a technical fault on the tool side.

---

## Read next

→ `split/3-workflow.md` — Community repo split/sync process.
