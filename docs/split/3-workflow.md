# 3. Workflow — split & sync Community repo

> **Doc series:** `split-*`. This file describes how to build the Community repo
> from Pro, and how to sync new fixes.
>
> Read `split/0-overview.md` first for context.

---

## 10. Sync code Pro → Community repo

Problem: many commits of fixes in the Pro repo, don't remember which files belong to Community,
copying manually is tedious.

### How to sync — use the automatic script (2 scripts)

No need to grep + copy manually. There are 2 scripts in `scripts/`:

| Script (pnpm wrapper) | When to use |
|---|---|
| `pnpm split:community [DEST]` | **First time** creating the Community repo, or rebuilding entirely from scratch |
| `pnpm sync:community [COMMUNITY_REPO]` | **Every time** there's a new fix in the Pro repo to push to an existing Community repo |

Running directly with `bash scripts/split-community.sh` also works — `pnpm
split:community` is just a convenience wrapper.

Both scripts understand the Community/Pro file list in `split/1-file-classification.md`
and automatically strip Pro references from shared files (`popup.html`,
`manifest.json`, `background.js`, `popup/settings.js`, `popup/tabs.js`,
`popup/actions.js`, `services/payload-detector.js`, `services/payload-watcher.js`,
`services/result-watcher.js`, `services/rpc-client.js`). The result is that the
Community repo is always "Pro repo minus Pro files/references".

> **`popup/features.js` no longer exists.** The `05-strip-actions.sh` module
> used to strip a features-plan block; that reference is gone. If you see a
> mention of `features.js` in an old commit, ignore it.

### Split vs Sync — what's the difference?

| | `split:community` | `sync:community` |
|---|---|---|
| Handle `.git` | Keep if target has it | Keep |
| Result files | Copy fresh + strip Pro | Copy fresh + strip Pro (identical) |
| Create tag | No | Yes (`sync-to-community-YYYYMMDD`) |
| Requires `.git` present | No | **Yes** (fail if not `git init`ed) |
| Warn about Community-only files | No | Yes (`COMMUNITY_ONLY_EXCLUDES`) |

In practice the 2 scripts do almost exactly the same thing. `sync` = a wrapper that calls `split` + tag +
a `.git` guard. You can use `split:community` for both jobs — but you should use
`sync:community` for updates to get tag tracking.

### Step 1 — Create the Community repo (do once)

```bash
# In the Pro repo
pnpm split:community ../sonsery-flow-community

cd ../sonsery-flow-community
git init
git add -A
git commit -m "community: initial split"
git remote add origin <url-community-repo>
git push -u origin main
```

> `split-community.sh` does NOT copy the old `.git` (history contains Pro code). The Community
> repo starts with clean history.

### Step 2 — Sync new fixes (every time)

```bash
# In the Pro repo — after committing the fix
pnpm sync:community ../sonsery-flow-community

cd ../sonsery-flow-community
git add -A
git commit -m "sync: core fixes from Pro ($(date +%Y-%m-%d))"
git push origin main
```

`sync-community.sh` will:

1. Rebuild the Community tree from the current Pro tree (using `split-community.sh`)
   into a staging temp.
2. `rsync -a --delete` staging into the Community repo — **keeping `.git`**
   and `.community-synced-at`.
3. Automatically tag `sync-to-community-YYYYMMDD` in the Pro repo so the next diff knows the milestone.

Thanks to this, just run 1 command and every Community fix (backend Python, adapter
chatgpt/claude/gemini/deepseek/fallback, Community popup, utils, transports,
Community services) is pushed to the Community repo — including fixes touching
shared files like `popup/tabs.js` or `background.js` (the script re-strips the Pro part
on every build).

### Prompt files — EN / VI / standalone (`SYNC_PROMPTS_MODE`)

`prompts/agentctx.txt` is the base context template injected into the AI chat.
It is the *only* prompt file the Community build ships (`dev.txt`, `reviewer.txt`,
the `*-skill.txt` files, … are all Pro-only and stripped during split).

The seeding is done by `scripts/split/03b-seed-community-prompts.sh`, which runs
right after `03-copy-extension.sh`.

Because the Pro repo keeps a **Vietnamese** copy for the author's personal
workflow, while the public Community repo should ship an **English** copy for
international contributors, the two copies are decoupled:

| File | Repo | Language |
|---|---|---|
| `prompts/agentctx.txt` | Pro | Vietnamese (author's personal copy) |
| `scripts/split/assets/agentctx.en.txt` | Pro | English (template for Community) |
| `prompts/agentctx.txt` in the built Community tree | Community | depends on `SYNC_PROMPTS_MODE` |

`sync-community.sh` (and `split-community.sh`) read the env var
**`SYNC_PROMPTS_MODE`** to decide which copy the Community build ends up with:

| Mode | What the Community repo gets | When to use |
|---|---|---|
| `en` *(default)* | The English template `scripts/split/assets/agentctx.en.txt` | Normal operation — Community always ships English |
| `vi` | The Vietnamese copy inherited from the Pro repo | You want to temporarily push the Pro copy (e.g. testing a Pro-only edit) |
| `standalone` | **Nothing** — the Community repo's own `prompts/agentctx.txt` and `runctx-extension/popup/prompts.js` are left untouched (excluded from the `--delete` rsync) | The Community repo owns its prompt; local edits survive every sync |

Usage:

```bash
# Default — Community ships the English template
pnpm sync:community ../sonsery-flow-community

# Push the Vietnamese Pro copy into Community instead
SYNC_PROMPTS_MODE=vi pnpm sync:community ../sonsery-flow-community

# Freeze the Community prompt: sync everything else but never touch
# prompts/agentctx.txt or popup/prompts.js in the Community repo
SYNC_PROMPTS_MODE=standalone pnpm sync:community ../sonsery-flow-community
```

Notes:

- Switching mode **overwrites** the Community file — there is no backup. Re-run
  with another mode to switch back (e.g. `SYNC_PROMPTS_MODE=en` restores the
  English template).
- In `standalone` mode the Community repo is the source of truth for the prompt.
  Syncs still update every other file; only the two prompt files above are
  preserved.
- Adding a new prompt file that Community should ship? Add it to `PROMPT_NAMES`
  + `CONST_NAMES` in `sync-prompts.py` (the Pro repo's copy), and to the
  Community-only trim rule in `scripts/split/01-copy-backend.sh` if it is a
  Pro-only name that must be dropped. Document the new file here.

### Cleanup after split (optional)

`split-community.sh` strips many HTML/JS blocks with regex so it may leave
1-2 blank lines where it just stripped. No runtime impact — if you want it clean:

```bash
cd ../sonsery-flow-community
npx prettier --write "runctx-extension/**/*.{js,css,html}"
```

### Smoke test before pushing the Community repo public

Static grep + `node --check` **won't** catch:
- Global scope conflict (2 files with the same `const X` → Chrome SyntaxError when
  injected in the same scope).
- Malformed DOM after strip (depth counter if the HTML is bad can leave a stray
  `</div>`).
- Chrome caching the old manifest (`content-marker.js` not actually running first).

Run at minimum 5 steps:

1. Load the unpacked Community repo into Chrome.
2. Open the popup → DevTools Console: **NO** ReferenceError.
3. Open `chatgpt.com` → Console: `window.__RUNCTX_IS_CONTENT_SCRIPT__ === true`;
   `window.__RUNCTX__.AdapterRegistry._getVisibleAdapters()` returns **5 adapters**
   in the Community build (chatgpt, claude, gemini, deepseek, fallback).
4. Community Settings tab: **NO** 'License' section, **NO** 'Diff Preview' /
   'Mobile Remote' sections.
5. Automation toggle ON → send a payload → the pipeline runs.

After all 5 pass → push the Community repo.

### Verify the sync is correct

```bash
# In the Community repo — only Community files should show as changed
cd ../sonsery-flow-community
git status --short

# Sanity check: Community repo no longer references Pro
grep -rn 'mention/\|diff-preview\|mobile-bridge\|role-manager\|license-gate\|license\.js' runctx-extension/ 2>/dev/null
grep -n 'mention\|mobile\|qwen\|zai\|kimi\|aistudio' runctx-extension/manifest.json
```

Both `grep` commands must return NO results.

`scripts/split/12-verify.sh` also asserts the Community `popup.html` has exactly
**4 distinct `data-tab="…"` values** (flow, stats, history, settings). If a
future Pro build adds a new tab that the strip rules don't know about, the
verify step fails instead of silently shipping a Pro tab.

### Set the sync tag after each sync (automatic)

`sync-community.sh` auto-creates the tag `sync-to-community-YYYYMMDD` in the Pro repo after each
run. If you want to see which files changed since the last sync:

```bash
# In the Pro repo
git diff sync-to-community-20260926..HEAD --name-only
```

### Case: a fix affects both Pro and Community in the same file

Example: editing `popup/tabs.js` (Community) but the file also has Pro-related changes.
**No need to worry** — `sync-community.sh` rebuilds `tabs.js` from Pro
then `rsync`s over the Community repo, keeping the Pro logic in the Pro repo.
As long as `tabs.js` has no **Pro code** (hard dependency on a Pro module),
the file stays 100% Community.

Only worry if you add actual Pro code (hard dependency on a Pro module) into
a file marked Community in `split/1-file-classification.md` — then you must split the Pro code into its own file.

---

## Read next

→ `split/4-rules.md` — architecture rules ensuring a clean split.
