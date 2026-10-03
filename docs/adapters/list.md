# List of supported Web AI (adapters)

Compiled from `runctx-extension/adapters/`. Each adapter corresponds to a Web AI that can paste a prompt + auto-click send.

**Community vs Pro:** the Community build ships only 5 adapters — `chatgpt`, `claude`, `gemini`, `deepseek`, `fallback`. The rest are Pro-only and are deleted from the Community build (`adapters/*.js` + `manifest.json` entries). See `split/1-file-classification.md`.

## Adapter list

| # | Adapter | Host / URL | Pro | Community | Notes |
|---|---------|-----------|:---:|:---:|---------|
| 1 | `chatgpt` | chatgpt.com | ✅ | ✅ | Stable, clear selectors |
| 2 | `claude` | claude.ai | ✅ | ✅ | Contenteditable, needs click to focus |
| 3 | `gemini` | gemini.google.com | ✅ | ✅ | Quill editor |
| 4 | `aistudio` | aistudio.google.com | ✅ | ❌ | Angular, many free models |
| 5 | `deepseek` | chat.deepseek.com | ✅ | ✅ | Has collapse sidebar |
| 6 | `qwen` | chat.qwen.ai | ✅ | ❌ | Has collapse sidebar |
| 7 | `kimi` | kimi.ai / kimi.com | ✅ | ❌ | Lexical editor |
| 8 | `zai` | chat.z.ai | ✅ | ❌ | GLM |
| 9 | `duck` | duck.ai | ✅ | ❌ | Free, anonymous |
| 10 | `arena` | arena.ai | ✅ | ❌ | Model comparison |
| 11 | `huggingface` | huggingface.co | ✅ | ❌ | Many open models |
| 12 | `ptero` | ptero.pro | ✅ | ❌ | Selectors by id, quite solid |
| 13 | `fallback` | any other host | ✅ | ✅ | Only used when nothing matches |

## Priority ranking by need

### 1. Daily coding (general coding, scripts, small bugs)
1. **ChatGPT** — most stable, good context, few formatting errors.
2. **Claude** — clean code, good reasoning, often used for refactoring.
3. **DeepSeek** — strong at code, free, good speed.
4. **Qwen** — decent backup when out of quota.
5. **Gemini** — backup, sometimes slow.

### 2. Frontend code (React/Vue/CSS/UI)
1. **Claude** — great at writing components, styles, refactoring JSX.
2. **ChatGPT** — strong UI copy, explaining layouts.
3. **Gemini** — good when vision is needed (design image → code).
4. **Qwen** — backup.
5. **Kimi** — backup when long context is needed.

### 3. Backend code (API, DB, system, heavy logic)
1. **DeepSeek** — strong at algorithms, backend logic, cheap.
2. **ChatGPT** — stable across languages.
3. **Claude** — good for large architecture refactors.
4. **Qwen** — backup.
5. **Z.ai (GLM)** — backup, sometimes good reasoning.

### 4. Code review / audit
1. **Claude** — thorough review, catches subtle bugs, clear comments.
2. **ChatGPT** — fast review, general.
3. **DeepSeek** — logic review, edge cases.
4. **Gemini** — overall review, sometimes shallow.
5. **Kimi** — long file review.

### 5. Debug / root cause
1. **DeepSeek** — good logical reasoning.
2. **ChatGPT** — fast debug, suggests logs.
3. **Claude** — reads stack traces carefully.
4. **Qwen** — backup.
5. **Z.ai** — backup.

### 6. Quick Q&A / lookup (no heavy code)
1. **Duck.ai** — fast, anonymous, free.
2. **ChatGPT** — standard.
3. **Gemini** — good when search is needed.
4. **Kimi** — good at reading long links.
5. **Arena** — when comparing 2 models at once.

### 7. Model comparison / prompt testing
1. **Arena** — side-by-side comparison specialist.
2. **AI Studio** — many free Google models.
3. **HuggingFace** — open-source models.
4. **ChatGPT** — baseline.
5. **Claude** — baseline.

### 8. Extra-long context (large files, many repos)
1. **Kimi** — long context, good at reading links.
2. **Gemini** — large context (1M+).
3. **Claude** — large context, high quality.
4. **Qwen** — fairly good.
5. **DeepSeek** — average.

### 9. Free / save quota
1. **Duck.ai** — free, anonymous.
2. **DeepSeek** — cheap, strong at code.
3. **Qwen** — good free tier.
4. **Z.ai** — free tier.
5. **AI Studio** — Google free tier.

### 10. When the main site is broken / adapter fails
Suggested fallback order:
`ChatGPT → Claude → DeepSeek → Qwen → Gemini → Kimi → Z.ai → Duck → HuggingFace → Ptero → Arena → AI Studio`

## Quick summary table

| Need | Priority 1 | Priority 2 | Priority 3 |
|------|------------|------------|------------|
| Daily coding | ChatGPT | Claude | DeepSeek |
| Frontend | Claude | ChatGPT | Gemini |
| Backend | DeepSeek | ChatGPT | Claude |
| Code review | Claude | ChatGPT | DeepSeek |
| Debug | DeepSeek | ChatGPT | Claude |
| Quick Q&A | Duck.ai | ChatGPT | Gemini |
| Model comparison | Arena | AI Studio | HuggingFace |
| Long context | Kimi | Gemini | Claude |
| Save quota | Duck.ai | DeepSeek | Qwen |

## Notes
- `fallback` only runs when no host matches — never selected actively.
- `deepseek` and `qwen` have `collapseSidebar` — use when you want a compact UI.
- `claude` needs a focus click on contenteditable before pasting (already handled in `index.js`).
- Adapters without `collapseSidebar` return `false` — no error.
