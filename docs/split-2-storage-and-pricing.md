# 2. Storage, key format & pricing

> **Doc series:** `split-*`. This file describes the storage shape (license),
> key format, and Pro pricing.
>
> Read `split-0-overview.md` first for context.

---

## 6. Storage shape

> **Current state:** The Pro repo has **no** runtime plan gate, so storage
> no longer has `currentPlan`. The license subsystem is left for the Pro relaunch
> (see `split-5-checklist.md` P1).
>
> The shape below is the **planned** form for the new license subsystem — it will be reused
> at relaunch. During this round, the Pro repo doesn't read/write license storage.

```json
{
  "license": {
    "key": "SF-PR-xxxx-xxxx",
    "instanceId": "uuid-v4-per-machine",
    "status": "active",
    "lastCheck": 1234567890000,
    "expiresAt": null
  }
}
```

| `status` | Meaning |
|---|---|
| `active` | Valid key, in use |
| `expired` | Maintenance expired — old Pro still usable, auto-update disabled |
| `invalid` | Wrong/revoked key → shows a warning (no downgrade since the Pro repo is already Pro) |

> **No more `currentPlan`.** The Pro repo is always Pro; the Community repo is a
> separate build. There is no runtime plan switch.

---

## 7. Key format

| Prefix | Type | Expire |
|---|---|---|
| `SF-PR-` | Pro lifetime | No |
| `SF-MT-` | Maintenance (update after year 1) | 1 year |
| `SF-POC-` | Demo/test | 30–90 days |

---

## 8. Pricing & sales

- **Pro $39 one-time**, max 3 machines. No subscription.
- **Maintenance $15/year** (optional) — minor updates + adapter fixes after the first year.
- **Major Upgrade $29** (optional) — upgrade to v2.0.
- Old versions are never bricked when maintenance expires.
- Increase to $59 after 1000 sales — early adopters keep $39 forever.
- Sold via **Gumroad** + license API **LemonSqueezy**.
- 14-day refund if there's a technical fault on the tool side.

---

## Read next

→ `split-3-workflow.md` — Community repo split/sync process.
