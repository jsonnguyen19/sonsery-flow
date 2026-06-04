# ZSH Tools / ChatGPT Terminal

AI-powered terminal workflow for local development.

## Features

- `smartctx` - collect relevant project context
- `grepctx` - search codebase
- `treectx` - inspect project structure
- `stagedctx` - copy staged diff
- `changesctx` - copy working diff
- `runctx` - execute AI-generated payloads
- `watchctx` - automatic clipboard agent loop

## Agent Loop

```text
AI
↓
Extension Auto Copy
↓
Clipboard Payload
↓
watchctx
↓
runctx
↓
Clipboard Result
↓
Extension Auto Paste
↓
Extension Auto Send
↓
AI
```

## Supported Payloads

### Batch

```json
{
  "type": "batch",
  "items": [
    { "file": "src/app.ts" },
    { "grep": "useQuery" },
    { "changes": true }
  ]
}
```

### Edit

```json
{
  "type": "edit",
  "edits": [
    {
      "file": "src/app.ts",
      "search": "old",
      "replace": "new"
    }
  ]
}
```

### Write

```json
{
  "type": "write",
  "files": [
    {
      "file": "src/example.ts",
      "content": "hello"
    }
  ]
}
```

## Run Targets

```json
{
  "type": "batch",
  "items": [
    {
      "run": "typecheck"
    }
  ]
}
```

Supported:

- `typecheck`
- `lint`
- `test`
- `build`

Output is streamed in real time and copied back to clipboard.

## Browser Extension

- Auto copy payloads from AI responses
- Auto paste run results
- Auto send messages
- Toast notifications
- ChatGPT adapter
- Waits for real Send button
- Avoids clicking Stop / Pause during uploads or processing

## Setup

```bash
git clone git@github.com:jsonnguyen19/zsh-tools.git ~/.config/sonsery
```

Add to `.zshrc`:

```bash
export SONSERY_CONFIG_DIR="$HOME/.config/sonsery"

source "$SONSERY_CONFIG_DIR/ai-dev-agent.zsh"
source "$SONSERY_CONFIG_DIR/ai-dev-help.zsh"
source "$SONSERY_CONFIG_DIR/ai-dev-workflow.zsh"
source "$SONSERY_CONFIG_DIR/watchctx.zsh"
```
