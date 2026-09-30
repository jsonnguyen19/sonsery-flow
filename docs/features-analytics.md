# Payload Analytics — Stats tab extension

> Detailed statistics by tool / AI / timeline, CSV/JSON export. Created: 2026-09-24 · Status: DESIGN (not coded yet)

---

## 1. Problem

The Stats tab currently only has 4 metrics: `sessionTokens`, `inputTokens`, `outputTokens`, `opCount`. Enough to know "how much is running", but doesn't answer:

- Which tool takes the most time?
- Which AI (ChatGPT / Claude / DeepSeek) is the most efficient?
- Where do failures come from?
- Which hour is the most productive?

Power users need data to optimize their workflow.

---

## 2. Goals

1. Statistics by **tool** (shell/read/replace/write/switch).
2. Statistics by **AI origin** (which tab copied the payload).
3. **Failure breakdown** — reasons for failure.
4. **Timeline** for the last 24h.
5. Export CSV / JSON.
6. Don't break the old Stats tab — just add a sub-tab.

---

## 3. Principles

1. **Additive** — the old Stats tab stays as the "Overview" sub-tab.
2. **Local only** — data stored in `.state/analytics.json`, never sent to a server.
3. **Ring buffer** — cap the number of records (default 5000) to avoid file bloat.
4. **Don't track content** — only metadata (tool, success, duration, tokens, ai_role). Do NOT store command/output/file path.
5. **Opt-in export** — the user actively exports, no automatic export.

---

## 4. Data model

File: `.state/analytics.json`

```json
{
  "version": 1,
  "records": [
    {
      "ts": 1790208053903,
      "payload_id": 1790208053903,
      "tool": "shell",
      "success": true,
      "duration_ms": 1200,
      "tokens_in": 45,
      "tokens_out": 320,
      "ai_role": "chatgpt",
      "error_type": null
    }
  ]
}
```

- `ai_role`: `chatgpt | claude | deepseek | qwen | gemini | kimi | zai | duck | arena | aistudio | huggingface | ptero | unknown`.
- `error_type`: `replace_no_match | replace_multiple_match | file_not_found | timeout | permission | unknown | null`.
- `duration_ms`: from when the watcher receives the payload until it publishes the result.
- `tokens_*`: estimated as `chars/4` (consistent with the current `sessionTokens`).

Ring buffer cap: 5000 records, drop the oldest when exceeded.

---

## 5. Data collection

### 5.1 Backend — hook the watcher

`runctx/watcher.py::_publish_result` (where history is already hooked):

```python
analytics.append(
    {
        "ts": now_ms(),
        "payload_id": payload.get("id"),
        "tool": payload.get("tool"),
        "success": result["success"],
        "duration_ms": now_ms() - started_at,
        "tokens_in": estimate_tokens(raw_payload_text),
        "tokens_out": estimate_tokens(result_text),
        "ai_role": payload.get("_origin_ai"),  # see 5.2
        "error_type": classify_error(result),
    }
)
```

### 5.2 AI origin attribution

Need to know which AI tab the payload was copied from. How:

- The extension, when copying the payload (`payload-watcher.js`), attaches metadata to the clipboard? Not possible — the clipboard is plain text.
- **Solution:** the background writes `lastPayloadOrigin` to storage when the watcher copies:
  ```js
  chrome.storage.local.set({ lastPayloadOrigin: { role: "chatgpt", tabId: 123, ts: Date.now() } });
  ```
- When the watcher receives a new payload → calls RPC `get_origin` (new endpoint `GET /origin`) → receives role + ts.
- If ts differs >5s (due to manual paste) → `ai_role = "unknown"`.

**Technical detail (simpler):**

- Instead of a new endpoint, reuse the `/result` format — but `/result` is a result, not a request.
- **Locked:** add `POST /origin { role }` — the extension calls it right before copying the payload. The watcher reads the latest origin when publishing the result.
- `state.last_origin = { role, ts }` — TTL 5s.

---

## 6. UI — Extended Stats tab

### 6.1 Layout

```
┌───────────────────────────────────────────────┐
│  [Flow][Project][Terminal][Chat][Skills][Stats][History]│
├───────────────────────────────────────────────┤
│  [ Overview ][ By Tool ][ By AI ][ Timeline ] │  ← sub-tabs
├───────────────────────────────────────────────┤
│  (panel per sub-tab)                          │
│                                               │
│  [ Export CSV ]  [ Export JSON ]  [ Reset ]   │
└───────────────────────────────────────────────┘
```

### 6.2 Overview (unchanged + added summary)

```
THIS SESSION
┌─────────────────────────────────────────┐
│  12,480 tokens · 42 ops · 98% success   │
└─────────────────────────────────────────┘

INPUT / OUTPUT bars (as before)

OPERATIONS
42 total · 210 avg tokens
```

### 6.3 By Tool

```
── BY TOOL ──────────────────────────────
shell      ████████████░░░░  18 (43%)  avg 1.2s
read       ███████░░░░░░░░░  12 (29%)  avg 0.1s
replace    ████░░░░░░░░░░░░   8 (19%)  avg 0.3s
write      ██░░░░░░░░░░░░░░   3 ( 7%)  avg 0.4s
switch     █░░░░░░░░░░░░░░░   1 ( 2%)  avg 0.05s

── FAILURE BREAKDOWN ────────────────────
✗ replace: search matched 0 times     ×2
✗ read: file not found                ×1
```

Bar chart with pure HTML/CSS (no library).

### 6.4 By AI

```
ChatGPT     ████████████░░  22 ops   72% success  avg 1.8s
Claude      ███████░░░░░░░  13 ops   100% success avg 0.9s
DeepSeek    █████░░░░░░░░░   7 ops   85% success  avg 2.1s
```

### 6.5 Timeline (last 24h)

```
        ▁▁▃▅█▃▁▁▂▄▆█▄▂▁▁▃▅▃▁▁▂▄▃▁
        0h    6h    12h   18h   24h
```

Each column = 1 hour, height = number of payloads. Failed portion shown in red.

---

## 7. Export

### 7.1 CSV format

```csv
ts,payload_id,tool,success,duration_ms,tokens_in,tokens_out,ai_role,error_type
1790208053903,1790208053903,shell,true,1200,45,320,chatgpt,
```

### 7.2 JSON format

Return the raw `analytics.json` file (pretty).

### 7.3 How to export

- Export button → calls new RPC `export_analytics { format }` → backend reads the file + returns text.
- Extension uses `Blob` + `URL.createObjectURL` → trigger download.
- Filename: `sonsery-analytics-<YYYY-MM-DD>.csv/json`.

---

## 8. Reset

- Reset session button → deletes `.state/analytics.json` + re-inits.
- **Different from the old token Reset** (which only clears counters in extension storage). Keep both:
  - Reset session (old) — current counter only.
  - Reset analytics — clears historical data.

---

## 9. Files to touch

| File | Change |
|---|---|
| `runctx/analytics.py` | **New** — append, read, cap, aggregate |
| `runctx/watcher.py` | Hook into `_publish_result` |
| `runctx/state.py` | `last_origin` + TTL |
| `runctx/bridge.py` | Endpoints `POST /origin`, `GET /analytics`, `POST /analytics/export`, `POST /analytics/reset` |
| `runctx-extension/background.js` | Handlers `RUNCTX_BRIDGE_ORIGIN`, `RUNCTX_BRIDGE_ANALYTICS`, `RUNCTX_BRIDGE_ANALYTICS_EXPORT`, `RUNCTX_BRIDGE_ANALYTICS_RESET` |
| `runctx-extension/services/payload-watcher.js` | Call `POST /origin` before copying |
| `runctx-extension/popup/stats.js` | Add sub-tab + render 4 panels |
| `runctx-extension/popup/stats.css` | Style sub-tab + bar chart + timeline |
| `runctx-extension/popup.html` | Add sub-tab markup |

---

## 10. Test plan

**Backend:**
- Append 10 records → file has 10 records in correct format.
- Cap 5000 → append the 5001st → oldest record is dropped.
- Aggregate by tool → totals correct.
- Export CSV → correct header + escape commas inside fields.

**Attribution:**
- Extension calls `/origin` with role `chatgpt` → watcher stores correctly.
- Doesn't call `/origin` → `ai_role = unknown`.
- Origin older than 5s → `unknown`.

**UI:**
- By Tool sub-tab → bars in correct proportions.
- Failure breakdown shows the correct top errors.
- Export → downloads file, opens in Excel.
- Reset → file deleted, UI empty state.

---

## 11. Invariants

- Do not store command content / output / file path — only metadata.
- Corrupt file → the analytics module resets to empty, doesn't crash the watcher.
- Hard cap 5000 records, not configurable (Phase 2 adds a setting).
- Export doesn't touch the original file.
- The old Stats tab (Overview) still works if the analytics file doesn't exist.

---

## 12. To do

- [ ] `runctx/analytics.py` + tests
- [ ] Hook watcher + `/origin` endpoint
- [ ] `/analytics` + export + reset endpoints
- [ ] Extension: background handler + payload-watcher calls origin
- [ ] UI 4-panel sub-tab
- [ ] Bar chart + timeline in pure CSS
- [ ] Export download
- [ ] Docs update

---

## 13. Out of scope

- Real-time chart updates (SSE) — use manual refresh.
- Multi-session analytics (aggregate across sessions) — Phase 2.
- Cost estimation by token price (Ollama local is free, web AI doesn't expose) — Phase 3.
- Export PDF.
- Cloud sync analytics.

---

## 14. Cross links

- `ui-4-stats.md` — current Stats tab.
- `features-todo.md` — #5 Analytics in the proposals.
- `features-shell-dryrun.md` — track blocked commands in analytics.
