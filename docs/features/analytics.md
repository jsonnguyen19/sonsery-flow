# Payload Analytics — Stats tab extension

> Detailed statistics by tool / AI / timeline + CSV / JSON export. Feeds the
> non-overview sub-tabs of the Stats tab.
>
> **Build:** Community (overview counters) + Pro (By Tool / By AI / Timeline
> sub-tabs + CSV/JSON export).
>
> This doc reflects the current code (`runctx/analytics.py`,
> `popup/stats.js`).

---

## 1. Overview

`runctx/analytics.py` is a ring-buffer metadata store, mirroring
`history.py`: in-memory list + JSON persist at `.state/analytics.json`, atomic
write (`tmp` + `fsync` + `os.replace`), thread-safe via `threading.Lock`.
Rotates FIFO when over `ANALYTICS_CAP` (5000 records, hard-coded; Phase 2 will
add a setting).

A corrupt file self-resets to empty — analytics must never crash the watcher.

### Record schema

```json
{
  "ts": 1234567890000,
  "payload_id": 1234567890,
  "tool": "shell",
  "success": true,
  "duration_ms": 42,
  "tokens_in": 120,
  "tokens_out": 8,
  "ai_role": "chatgpt",
  "error_type": null
}
```

No command content, output, or file paths are stored — **metadata only**.

`ai_role` is one of `KNOWN_AI_ROLES` (adapter keys + `unknown`). `error_type` is
one of `KNOWN_ERROR_TYPES`; classification happens in
`analytics.classify_error(result_text, success)`.

---

## 2. AI attribution (origin)

When the content script copies a payload, it first sends
`RUNCTX_BRIDGE_ORIGIN` to the background; the bridge forwards it to
`POST /analytics/origin` which calls `analytics.set_origin(role)`. The origin
is cached with a TTL (`ORIGIN_TTL_SECONDS`) and read by the watcher right after
running a payload, so each record is tagged with the AI tab it came from.

If no origin is set within the TTL, the record gets `ai_role = "unknown"`.

---

## 3. Aggregation

`analytics.aggregate()` returns:

| Field | Meaning |
|---|---|
| `total` | Number of records |
| `success_count` / `success_rate` | Overall success |
| `by_tool` | Per tool: `count`, `success`, `avg_ms` |
| `by_ai` | Per AI: `count`, `success`, `success_rate`, `avg_ms` |
| `failure_breakdown` | Non-success records grouped by `error_type` |
| `timeline` | 24 hourly buckets (`count`, `failed`), newest = index 23 |

---

## 4. Export

| Format | Endpoint | Function |
|---|---|---|
| CSV | `GET /analytics/export?format=csv` | `analytics.export_csv()` |
| JSON | `GET /analytics/export?format=json` | `analytics.export_json()` |

CSV header:

```
ts,payload_id,tool,success,duration_ms,tokens_in,tokens_out,ai_role,error_type
```

Fields containing `,`, `"`, `\n`, `\r` are quoted and inner quotes doubled.

---

## 5. UI

`popup/stats.js` declares `SUBTABS = ["overview", "bytool", "byai", "timeline"]`.

- **Overview** — the four counters already in the Community build
  (`sessionTokens`, `inputTokens`, `outputTokens`, `opCount`).
- **By Tool** — table of `by_tool`.
- **By AI** — table of `by_ai` with success-rate bars.
- **Timeline** — the 24h timeline; failed buckets in red.

A download button in the toolbar triggers the export via
`RUNCTX_BRIDGE_ANALYTICS_EXPORT` and saves the file client-side.

Data is fetched with `RUNCTX_BRIDGE_ANALYTICS` (background proxy to
`GET /analytics`). When the Stats tab is active, the popup refreshes analytics
every 5 s.

---

## 6. Reset

`POST /analytics/reset` clears the store. The UI exposes the reset action in the
Stats tab toolbar (alongside export).

---

## 7. Split behaviour

Analytics is **Pro only**:

- `runctx/analytics.py` is deleted and the ANALYTICS section in
  `runctx/constants.py` + the wiring in `watcher.py` / `bridge.py` are stripped
  by `02-strip-backend-pro.sh`.
- `popup/stats-analytics.css` is deleted by `03-copy-extension.sh`.
- `popup/stats.js` keeps only the overview code path (the sub-tab bodies are
  stripped).
