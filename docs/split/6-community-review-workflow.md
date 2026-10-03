# 6. Workflow — update shared code & verify Community

> **Doc series:** `split-*`. This file describes the daily workflow when there's an update
> to shared code between Pro (`sonsery-flow`) and Community (`sonsery-flow-community`).
>
> Read `split/0-overview.md` first for context.

---

## When to use

When editing **Community** code in the Pro repo (backend Python, adapter
chatgpt/claude/gemini/deepseek/fallback, Community popup, services, transports,
utils, tests...) and needing to push it to the Community repo.

---

## Workflow

### 1. Fix in the Pro repo (not yet committed)

Edit code + test in the Pro repo. This is the single source of truth.
**Don't commit yet** — leave the working tree as-is for the sync step.

### 2. Run split/sync to Community

```bash
pnpm sync:community ../sonsery-flow-community
```

The script rebuilds the Community tree from the Pro working tree (strip Pro code), rsyncs
over the Community repo. This way Community gets exactly the in-progress Pro edits.

### 3. In the Community repo — check changes

```bash
cd ../sonsery-flow-community
git status --short
git diff
```

Read every changed file carefully, ensure:

- The changed files are **exactly as expected** (only Community files related to the fix).
- No Pro file/line leaked in (analytics, tools, mention, role-manager, license /
  license-gate, pro adapters, mobile, diff-preview, terminal, skills, Firefox shims).
- The post-strip content reads sensibly, no syntax breakage.

### 4. Run the check in the Community repo

```bash
pnpm check
```

Everything passes (ruff, pytest, basedpyright, eslint, prettier, vitest) before considering done.

### 5. Community OK → commit both repos

Only commit when Community fully passes:

```bash
# In the Community repo
cd ../sonsery-flow-community
git add -A
git commit -m "..."

# In the Pro repo
cd ../sonsery-flow
git add -A
git commit -m "..."
```

Commit Pro **last** — so if Community fails, you can fix in Pro and re-sync, without a half-commit.

### 6. Report

Report back: which files changed in both repos, whether checks passed, anything unusual.

---

## Notes

- **Don't edit the Community repo directly.** `sync-community.sh` uses
  `rsync --delete` → every manual fix will be overwritten at the next sync. Fix in Pro then re-sync.
- **Commit Pro last.** Only commit Pro when Community is verified.
- **Community = Pro minus Pro files.** Shared files must be identical to Pro (except for Pro blocks
  stripped deliberately). Current stripped/shared files include: `bridge.py`,
  `constants.py`, `dispatcher.py`, `manifest.json`, `popup.html`, `popup.js`,
  `background.js`, `popup/settings.js`, `popup/tabs.js`, `popup/actions.js`,
  `services/payload-detector.js`, `services/payload-watcher.js`,
  `services/result-watcher.js`, `services/rpc-client.js`, `content.js`,
  `adapters/gemini.js`, `adapters/deepseek.js`, `adapters/index.js`.
- **Unused-var warnings after strip** are traces to clean up — fix in the Pro repo, not
  by editing Community.
- **Firefox build is Pro-only.** Do not re-add `browser-polyfill.js` /
  `firefox-shim.js` / `build-firefox.sh` to a Community-only list; they are
  stripped on purpose and the Community repo ships Chrome-only.
