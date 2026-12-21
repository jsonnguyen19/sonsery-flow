# Ask API — prompt-in / answer-out HTTP API for Sonsery Flow

A **standalone** relay module. It does **not** touch `watchctx`, `runctx/`, or
`mobile/`. It lets an external caller (harness, curl, opencode, ...) send a
prompt to the web AI tab and receive the assistant's answer as JSON.

```
POST /ask  {prompt, context?, timeout_s?}
   -> relay -> WebSocket /ext -> extension injects into composer, waits for
      the assistant reply, reads it from the DOM
   -> relay -> JSON {success, data: {message, payload, payload_raw, text, ...}}
```

### Answer format

The web chat is expected to answer with **one short description sentence
followed by a fenced JSON block** (same shape as the automation payloads):

```
Đây là kết quả tôi chạy payload ...

```json
{"success": true, "data": [...]}
```
```

The relay splits that for you, so `data` contains:

| Field         | Meaning |
|---------------|---------|
| `message`     | Prose before the JSON block (trimmed; `""` if none). |
| `payload`     | The fenced JSON block **parsed** into a value (`None` if the model returned no block or it was invalid JSON). |
| `payload_raw` | Raw text inside the fence (`""` if none). |
| `text`        | The full raw answer, kept for back-compat. |

Example response:

```json
{
  "success": true,
  "data": {
    "message": "Đây là kết quả tôi chạy payload",
    "payload": {"success": true, "data": []},
    "payload_raw": "{\"success\": true, \"data\": []}",
    "text": "Đây là kết quả tôi chạy payload\n\n```json\n{...}\n```",
    "reqId": "ask-1",
    "elapsed_ms": 1234,
    "build": "2024-12-21f"
  },
  "error": null
}
```

## Why a relay and not "extension only"

Chrome MV3 extensions **cannot open a TCP/HTTP server**. The relay is the
HTTP front end; the extension connects to it over WebSocket (same pattern as
`mobile/server.py` + `mobile-bridge.js`).

## Two ports (one process)

| Listener | Default | Purpose |
|----------|---------|---------|
| HTTP     | 8790    | `POST /ask`, `GET /health`, `GET /state` |
| WS       | 8791    | `/ext` channel — the extension connects here |

They are split because `websockets>=17` rejects plain HTTP requests with a
body ("unsupported request body") inside `process_request`, so `POST /ask`
can't go through the WS server. The HTTP side uses `ThreadingHTTPServer`
(the same pattern as `runctx/bridge.py`).

## Run

```bash
# 1) Start the relay (loopback only). The API token has ONE source:
#    ask-api/.state/api-token (auto-generated on first run, 0600).
#    ASK_API_TOKEN in the environment or .env is ignored on purpose.
bash ask-api/run.sh

# 2) Load the extension (it connects to ws://127.0.0.1:8791/ext)
#    The ext token is written to ask-api/.state/ext-token — paste it into
#    the extension popup -> Settings -> Ask API -> Ext Token -> Save,
#    then tick "Enable Ask API".

# 3) Call it (token from the file the server printed at startup)
TOKEN="$(cat ask-api/.state/api-token)"
curl -s -X POST http://127.0.0.1:8790/ask \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Thủ đô nước Việt Nam là gì?"}'
```

Public URL (tunnel):

```bash
bash ask-api/run.sh --tunnel
# prints https://xxx.trycloudflare.com — send it with the same Bearer token
```

Note: the tunnel only exposes the HTTP port (8790). The extension keeps
connecting to the WS port on loopback (8791), so nothing extra is exposed.

## Endpoints

| Method | Path        | Auth   | Description                              |
|--------|-------------|--------|------------------------------------------|
| POST   | `/ask`      | Bearer | `{prompt, context?, timeout_s?}` -> `{message, payload, payload_raw, text}` |
| GET    | `/health`   | none   | `{ok, ext_connected}`                    |
| GET    | `/state`    | Bearer | `{ext_connected, pending}`               |

## Env vars

| Var | Default | Meaning |
|-----|---------|---------|
| `ASK_API_HTTP_PORT` | `8790` | HTTP listener. |
| `ASK_API_WS_PORT` | `8791` | WS listener (`/ext`). |
| `ASK_API_EXT_TOKEN` | generated | Ext token for the `/ext` channel. Written to `ask-api/.state/ext-token`. |
| `ASK_API_PUBLIC_URL` | — | Only for the startup banner (tunnel URL). |

## Security notes

- The relay binds `127.0.0.1` by default. Public exposure is **only** via a
  tunnel, and the Bearer token is the single gate — keep it secret.
- The extension's `/ext` WS only accepts loopback connections.
- The extension never executes shell/filesystem tools from this path; it only
  injects a prompt and reads the answer. (The tool payload flow is unchanged
  and still lives in `watchctx` + the bridge.)
