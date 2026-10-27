# Sonsery Flow - AI Workflow Automation

[![CI](https://github.com/jsonnguyen19/sonsery-flow/actions/workflows/ci.yml/badge.svg)](https://github.com/jsonnguyen19/sonsery-flow/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Python 3.8+](https://img.shields.io/badge/python-3.8%2B-blue.svg)](https://www.python.org/downloads/)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)

![Sonsery Flow — Turn free web AI into your CLI agent](docs/assets/thumbnail.png)

> **Sonsery Flow** — use free web AI (ChatGPT, Claude, Gemini, DeepSeek, and more)
> as a coding agent, right inside your terminal. No API keys, no subscriptions,
> no token quotas. Copy a payload in the AI chat → the tool runs it on your
> machine → the result is pasted back. Automation loop, end to end.

A tool that automates the workflow between AI Chat (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Z.ai, Kimi, and more) and the terminal.

---

## How it works

1. Copy the payload from AI Chat to the clipboard
2. `watchctx` automatically detects it and executes the command
3. The result is copied back to the clipboard to paste into AI Chat

---

## Setup — step by step

Follow these steps **in order**. Each one ends with something you can verify
before moving on. Takes about 5 minutes.

### Step 1 — Clone the repo

```bash
git clone https://github.com/jsonnguyen19/sonsery-flow.git
cd sonsery-flow
```

### Step 2 — Run setup

```bash
pnpm setup
```

> No `pnpm`? Install it once: `npm install -g pnpm` (or see
> [pnpm.io](https://pnpm.io/installation)).
>
> Don't want pnpm? Run the script directly: `python3 scripts/setup.py`.

This creates the `venv/` folder, installs Python runtime deps, and writes the
wrapper scripts **`run`** and **`sync`** at the repo root.

> Pro builds also create a `run-mobile` wrapper for the mobile remote server.

### Step 3 — Test it runs

```bash
./run
```

You should see the clipboard watcher start and the HTTP bridge announce a port
in the `8765–8785` range. **Leave this terminal running.**

On Windows (cmd/PowerShell) use `run.bat` instead:

```powershell
.\run.bat
```

Open a **second terminal** for the next steps.

### Step 4 — Configure the alias (WSL first)

Setup does **NOT** write aliases for you — add them yourself so you can type
`watchctx` from any directory.

**WSL / Linux / macOS (bash / zsh)** — add to `~/.bashrc` or `~/.zshrc`,
replacing `/path/to/sonsery-flow` with your actual clone path:

```bash
alias watchctx='/path/to/sonsery-flow/run'
alias watchctx-sync='/path/to/sonsery-flow/sync'
```

> Pro builds can also add `alias watchmobile='/path/to/sonsery-flow/run-mobile'`.

<details>
<summary><b>Other shells (Windows PowerShell, cmd, Git Bash) — click to expand</b></summary>

**Windows PowerShell** — add to `$PROFILE`:

```powershell
function watchctx      { & "C:\path\to\sonsery-flow\run.bat" @args }
function watchctx-sync { & "C:\path\to\sonsery-flow\sync.bat" @args }
```

> Pro builds can also add `function watchmobile { & "C:\path\to\sonsery-flow\run-mobile.bat" @args }`.

**Git Bash** — same as WSL, add to `~/.bashrc`:

```bash
alias watchctx='/c/path/to/sonsery-flow/run'
alias watchctx-sync='/c/path/to/sonsery-flow/sync'
```

**cmd.exe** — no native alias. Use `doskey` in a startup script, or just call
`C:\path\to\sonsery-flow\run.bat` directly.

</details>

### Step 5 — Reload your terminal

For the new aliases to take effect, either **open a new terminal** or source
the config file:

```bash
source ~/.zshrc      # zsh
. ~/.bashrc          # bash
```

### Step 6 — Verify the terminal

Still in the second terminal, run:

```bash
watchctx
```

You should see the same output as Step 3 (watcher + bridge). If it runs,
**your terminal setup is done** — Ctrl+C to stop, or leave it as your main
watcher terminal.

> If `watchctx: command not found`, the alias didn't load. Re-check Step 4
> path and re-run `source` from Step 5.

### Step 7 — Load the Chrome extension

The extension lives in `runctx-extension/`. To get its exact path (and the
Windows UNC form for WSL), run:

```bash
pnpm about
```

Copy the **Extension path** it prints. Then:

1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** → paste the path
   (on WSL: paste the **Windows UNC path** — `\\wsl.localhost\<Distro>\home\...\runctx-extension` — into the Explorer address bar and press Enter first).
4. **Pin** the extension (puzzle-piece icon → pin).
5. **Reload** the extension once (the refresh icon on its card).

### Step 8 — Test with DeepSeek

1. Open `chat.deepseek.com`.
2. Click the pinned Sonsery Flow icon → the side panel opens.
3. Flip the **Automation** toggle **ON**.
4. **Copy this ready-made payload** and send it in the chat:

```json
{ "id": 1791016717000, "action": "run_step", "strategy": "sequence", "tasks": ["pwd"] }
```

> Bump the `id` to any newer millisecond timestamp (e.g. `Date.now()`) if the
> extension ever reports the payload as already processed.

5. Watch: the payload is copied → `watchctx` runs it → the result (your current
   working directory) is pasted back into the chat.

If you see the result come back, **setup is complete**. 🎉

---

## Bonus — a dedicated background Chrome for coding

**Recommended.** By default Chrome throttles timers, freezes tabs, and sleeps
background windows — this can pause the automation loop when the AI tab loses
focus. Launch Chrome with a **separate profile** and the flags below so the loop
keeps running even when you minimize or switch away.

| Flag | Purpose |
|---|---|
| `--user-data-dir="..."` | Separate profile, isolated from your daily Chrome |
| `--disable-background-timer-throttling` | Don't slow down timers in background tabs |
| `--disable-backgrounding-occluded-windows` | Don't deprioritize covered/occluded windows |
| `--disable-renderer-backgrounding` | Don't lower renderer priority in the background |
| `--intensive-wake-up-throttling-policy=disabled` | Disable aggressive wake-up throttling |

**Windows (PowerShell)** — creates a Desktop shortcut:

```powershell
$WshShell = New-Object -ComObject WScript.Shell
$ShortcutPath = "$([Environment]::GetFolderPath('Desktop'))\Chrome Agent.lnk"
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)

$Shortcut.TargetPath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$Shortcut.Arguments = '--user-data-dir="%LOCALAPPDATA%\Google\Chrome\User Data Agent" --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --intensive-wake-up-throttling-policy=disabled'

$Shortcut.Save()
```

**macOS** — launch from Terminal:

```bash
open -na "Google Chrome" --args \
  --user-data-dir="$HOME/Library/Application Support/Google/Chrome Agent" \
  --disable-background-timer-throttling \
  --disable-backgrounding-occluded-windows \
  --disable-renderer-backgrounding \
  --intensive-wake-up-throttling-policy=disabled
```

**Linux** — save as `~/.local/share/applications/chrome-agent.desktop`:

```ini
[Desktop Entry]
Name=Chrome Agent
Exec=/usr/bin/google-chrome --user-data-dir=%h/.config/google-chrome-agent --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --intensive-wake-up-throttling-policy=disabled
Type=Application
Terminal=false
```

> **Note:** For Edge, replace the executable path (`chrome.exe` → `msedge.exe`,
> `Google Chrome` → `Microsoft Edge`) — flag names are identical.

> **Tip:** Install the extension into this dedicated profile once. Keep the
> window minimized in the background — the automation loop keeps running.

---

## Pro & Community

The repo you are reading is the **Pro build** — it ships with all Pro features.
The **Community (MIT)** build is produced at build time by
`scripts/split-community.sh` into a separate repo; it contains no Pro code in
any form.

| | Community (MIT) | Pro ($39 one-time) |
|---|---|---|
| Core automation (shell/read/replace/write) | ✅ | ✅ |
| Adapters | chatgpt + claude + gemini + deepseek + fallback | all 13 |
| Tabs | Flow, Stats (overview), History, Settings | + Project, Terminal, Skills |
| License key | not needed | required (max 3 machines) |
| Multi-agent switch, diff preview, @mention, mobile remote | ❌ | ✅ |
| Firefox build | ❌ | ✅ |

For the full split architecture see [`docs/split/0-overview.md`](docs/split/0-overview.md).

### License (Pro)

The Pro build has a runtime **license gate**: automation is paused when the
stored key is `invalid` / `unlicensed` / `stale`. Enter / manage the key in the
**Settings tab → License**. Storage key = `license` in `chrome.storage.local`.

> The current build runs the license subsystem in **simulated mode**
> (`SIMULATE = true` in `popup/license.js`) — no backend calls yet. Real API
> integration (LemonSqueezy) is pending; see
> [`docs/split/5-checklist.md`](docs/split/5-checklist.md) §12.

---

## Firefox (Pro)

Firefox needs a dedicated build folder:

```bash
pnpm ext:firefox        # produces runctx-extension-firefox/
```

Then load `runctx-extension-firefox/manifest.json` via
`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on**.

See [`docs/dev/firefox.md`](docs/dev/firefox.md) for throttling tweaks
(`about:config`) that make Firefox behave like Chrome, and how to move the
sidebar to the right.

---

## Commands

| Command | What it does |
|---|---|
| `pnpm setup` | End-user setup: `venv/` + runtime deps + `run`/`sync` wrappers |
| `./run` | Start `watchctx` (clipboard watcher + HTTP bridge) |
| `./sync` | Sync prompts into the extension |
| `./run-mobile` | Mobile remote server (Pro only; `0.0.0.0:8899`) |
| `pnpm about` | Print extension path, bridge ports, available commands |
| `pnpm setup:dev` | Contributor setup (`.venv-test/` + dev deps) |
| `pnpm ext:firefox` | Build the Firefox folder |

---

## Requirements

- Python 3.8+
- Chrome 100+ / Edge 100+ (Manifest V3), or Firefox (Pro build)

No GPU, no Docker, no admin rights needed.

---

## Documentation

Full docs live in [`docs/`](docs/). Start with the reading-order tip in
[`docs/README.md`](docs/README.md).

| Doc | What it covers |
|---|---|
| [`README.md`](README.md) | This file — overview + setup |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contribution guide |
| [`CHANGELOG.md`](CHANGELOG.md) | Release notes |
| [`SECURITY.md`](SECURITY.md) | Security policy |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | Community code of conduct |
| [`scripts/README.md`](scripts/README.md) | Every script in `scripts/` |
| [`docs/architecture/tabs.md`](docs/architecture/tabs.md) | Every side-panel tab: what it shows, which files implement it |
| [`docs/architecture/automation-flow.md`](docs/architecture/automation-flow.md) | The AI ↔ watchctx loop end to end |
| [`docs/architecture/payload-request.md`](docs/architecture/payload-request.md) | JSON request payload format for each tool |
| [`docs/architecture/payload-response.md`](docs/architecture/payload-response.md) | JSON response format returned by `watchctx` |
| [`docs/features/`](docs/features/) | Feature deep dives (bridge RPC, multi-agent, diff preview, @mention, skills, analytics, sub-run manager) |
| [`docs/adapters/list.md`](docs/adapters/list.md) | Full adapter list + which AI to pick for which job |
| [`docs/adapters/debugging.md`](docs/adapters/debugging.md) | How to debug an adapter when an AI site changes its DOM |
| [`docs/dev/setup.md`](docs/dev/setup.md) | Contributor setup: `.venv-test/`, lint, format, typecheck, tests |
| [`docs/dev/firefox.md`](docs/dev/firefox.md) | Firefox build + install + throttling tweaks |
| [`docs/split/0-overview.md`](docs/split/0-overview.md) | Community/Pro split architecture (internal process docs) |

### Community edition docs

The public **Community (MIT)** build ships a smaller, end-user focused doc set
under [`docs/community/`](docs/community/):

| Doc | What it covers |
|---|---|
| [`docs/community/getting-started.md`](docs/community/getting-started.md) | Install the backend + extension, run the first automation loop, day-to-day usage |
| [`docs/community/tools.md`](docs/community/tools.md) | Payload & response format for `shell` / `read` / `replace` / `write` |
| [`docs/community/tabs.md`](docs/community/tabs.md) | The 4 side-panel tabs and what each one does |
| [`docs/community/adapters.md`](docs/community/adapters.md) | The 5 Community AI adapters + how to debug/add one |
| [`docs/community/architecture.md`](docs/community/architecture.md) | How the content script, watcher, and bridge fit together |

---

## Links

- **Website / Landing page** — <https://sonseryflow.vercel.app/>
- **Community repo** — <https://github.com/jsonnguyen19/sonsery-flow-community>
- **Author portfolio** — <https://jasonnguyen.vercel.app/>
- **LinkedIn** — <https://www.linkedin.com/in/son-nguyen-650628344/>
- **Contact** — hongsonit10@gmail.com
- **Discord** — coming soon

---

## Contributing

Contributor / dev setup (dev venv, lint, format, typecheck, tests) lives in
[`docs/dev/setup.md`](docs/dev/setup.md). End-users never need it.

Repo layout:

- `watchctx.py` — entrypoint: clipboard watcher + HTTP bridge
- `runctx_core.py` — entrypoint: payload processing
- `runctx/` — main package
- `runctx-extension/` — Chrome/Edge extension (Pro build)
- `runctx-extension-firefox/` — Firefox build output (`pnpm ext:firefox`)
- `mobile/` — mobile remote server (Pro)
- `scripts/` — setup scripts (see [`scripts/README.md`](scripts/README.md))
- `scripts/split-community.sh` / `scripts/sync-community.sh` — Community repo
  build + sync (see [`docs/split/3-workflow.md`](docs/split/3-workflow.md))
- `prompts/` — prompt templates
- `tests/python/` — pytest test suite

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full guide.
