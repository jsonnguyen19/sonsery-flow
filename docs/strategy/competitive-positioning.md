# Competitive Positioning — Sonsery Flow vs Cursor

> Single source of truth for competitive positioning.
> Created: 2026-09-25 · Version: v1.0 · Status: LOCKED
>
> This doc compiles the strategy discussion (2026-09-25). All marketing content
> (landing, README, Product Hunt, Reddit, blog) must match this doc.
> If there is a conflict → this doc wins, the other doc must be fixed.

---

## 0. TL;DR — 6 key lines

1. **Sonsery Flow is NOT a Cursor killer.** It is a different choice — can be used alongside Cursor.
2. **Our biggest win is ECONOMICS**, not features.
3. **On quality: a tie**, depends on which web AI / model the user picks.
4. **On UX: we lose** to Cursor on autocomplete + codebase index — accepted, we don't try to compete.
5. **The real killer point:** free web AI (DeepSeek) = **truly unlimited**, no token burn, no quota. Cursor is stuck in its cost structure → forced to limit.
6. **If web AI changes policy** → we charge users via Credits, not competing with web AI but symbiosis.

---

## 1. Context — why this doc exists

When selling Sonsery Flow, the first question users ask is:

> *"I'm already using Cursor, do I need this tool?"*

The answer is not "yes" or "no" — it is **"depends"**. This doc standardizes that answer for everyone (dev, sales, marketing) to use consistently.

**Ethical principle:** no sugarcoating. No false promises. No threatening Cursor. If users find Cursor sufficient → **recommend they keep Cursor**, no need to buy.

---

## 2. The hard truth — most Cursor users do NOT need us

Frankly:

| User group | Need Sonsery Flow? |
|---|---|
| Solo dev, 1 AI, comfortable budget | ❌ No |
| Uses Cursor lightly, never hits quota | ❌ No |
| Doesn't care about multi-agent | ❌ No |
| Company pays for Cursor, doesn't pay themselves | ❌ No |
| Often out of quota mid-month | ✅ Yes |
| Needs multi-agent Dev↔Reviewer | ✅ Yes |
| Has sensitive code that can't leave the machine | ✅ Yes |
| Wants to use DeepSeek/Kimi/Qwen | ✅ Yes |
| Tight budget, wants to save $20/month | ✅ Yes |
| Wants truly unlimited, no token burn | ✅ Yes |

**Consequence:** the landing page **does not say "replace Cursor"**. It says **"cover 4-5 things Cursor can't do"**.

---

## 3. The real killer point — ECONOMICS, not features

### 3.1 Cost structure — we win forever

| | Cursor | Sonsery Flow |
|---|---|---|
| User pays | $20/month | $39 once / $0 Free |
| Who pays AI cost | **Cursor pays Anthropic/OpenAI** | **Web AI pays itself** (DeepSeek hosts their model) |
| Marginal cost per request | High (Cursor loses money if heavily used) | **$0** |
| Result | **Forced to limit** | **No need to limit** |

**This is not "we're better" — this is a DIFFERENT ECONOMY.**
Cursor is stuck in its cost structure (must pay per request → must limit users).
We have no marginal cost → truly unlimited.

**Cursor cannot copy this** because doing so would break their business model ($20/month subscription).

### 3.2 Request limit — the truth Cursor doesn't state clearly

Cursor Pro $20/month:

- ~**500 fast requests/month** for Claude 3.5 / GPT-4.
- Out of fast → **slow pool** (queue wait 5-10 minutes/request).
- Or use cheaper models (Cursor-small, GPT-4o-mini) — low quality.
- **Cursor's "unlimited" is unlimited with crappy models.**

Max mode (Claude 3.7 thinking): billed separately, can be **$1-2/request**.

### 3.3 Token burn — the hidden risk

Cursor counts requests but **does not publish tokens**. Composer/Agent mode:

- Each repo read → 50k-200k tokens.
- With Max mode → can burn all quota **within 1-2 weeks**.
- Power users can't control the real cost.

**Sonsery Flow + DeepSeek web:** no token counting for users. No burn. No quota.

### 3.4 Killer point #1 — DeepSeek unlimited

**This is a structural advantage — not a feature:**

- DeepSeek **self-hosts the model** (V3/R1) → gives users a free web, monetizes via enterprise API.
- Users going through Sonsery Flow → **$0 AI cost, unlimited, no token burn**.
- Cursor **cannot copy** — they sell Anthropic/OpenAI APIs, must pay per request.

**Marketing headline (locked):**

> *Cursor runs out. DeepSeek doesn't.*

**Warning:** be honest — **say "currently"**, don't promise "forever".
See §7 (risk of web AI changing policy).

---

## 4. Quality — A TIE, not a win

### 4.1 Quality = 2 independent variables

1. **AI model** (Claude 3.7 vs DeepSeek V3 vs Gemini 2.0).
2. **Bridging method** (context management, codebase index, prompt engineering).

| | Cursor | Sonsery Flow |
|---|---|---|
| **Model** | Cursor picks for you (Claude 3.5, GPT-4o) | **User picks** (DeepSeek, Claude, Gemini, Kimi...) |
| **Context management** | ✅ Auto index of entire repo | ❌ AI reads files via payload |
| **Codebase awareness** | ✅ | ❌ (unless @mention / pin) |
| **Prompt engineering** | Cursor pre-optimized | User builds themselves |

### 4.2 Straight conclusion

Quality **depends entirely on what the user picks:**

- Uses Claude 3.7 / GPT-4o / DeepSeek R1 via web → **on par with Cursor**.
- Uses DeepSeek V3 default → **slightly lower** (missing codebase index).
- Uses Gemini 2.0 / Kimi / Qwen → **depends on case** (sometimes better than Cursor).

**Cannot promise "quality on par with Cursor".** Can say:

> *Quality depends on which AI you pick. Use Claude 3.7 for max, DeepSeek for unlimited.*

---

## 5. UX — WE LOSE, accepted

Can't deny:

| | Cursor | Sonsery Flow |
|---|---|---|
| Inline autocomplete | ✅ | ❌ |
| Tab-completion | ✅ | ❌ |
| 1-click apply diff | ✅ | ❌ (copy-paste or automation) |
| Codebase index | ✅ | ❌ |
| Cmd+K in file | ✅ | ❌ |

**Sonsery Flow is NOT trying to be an IDE.** It is a **bridge** — connecting web AI with the terminal.
This is a deliberate trade-off:

- Trade smooth UX for self-host + unlimited + no subscription.
- Users can use **both** — Cursor for autocomplete, Sonsery Flow for unlimited agent.

---

## 6. Final table — who wins where

| Criterion | Cursor | Sonsery Flow | Who wins |
|---|---|---|---|
| **Economics** (cost, limit) | ❌ $20/month + limit | ✅ $39 once + unlimited | **Us** |
| **Model quality** | Cursor picks | User picks | **Tie** (depends on user) |
| **Workflow quality** | Pre-indexed, optimized prompts | User builds themselves | **Cursor** |
| **UX** | Integrated IDE | Standalone bridge | **Cursor** |
| **Multi-AI** | 1 model | 12 models | **Us** |
| **Self-host** | ❌ | ✅ | **Us** |
| **Open source core** | ❌ | ✅ | **Us** |
| **No vendor lock-in** | ❌ | ✅ (switch web AI anytime) | **Us** |

**Summary:** win **4 rows**, lose **2 rows**, tie **1 row**.

Not "replace Cursor". It's **"win on economics + freedom + self-host,
lose on UX + pre-built workflow"**.

---

## 7. Worst-case scenario — web AI changes policy

### 7.1 The truth

DeepSeek is free today but **does not commit to free forever**. It might:

- Add rate limit (100 requests/day).
- Require payment beyond the free tier.
- Block tools (anti-bot) → adapter breaks.

**Consequence:** the current business model **depends on web AI staying free**.
This is a structural risk — must have a plan B.

### 7.2 Plan B — Credits model (symbiosis, not competition)

**Key insight:** Sonsery Flow **does not compete with web AI**. **Symbiosis.**
If web AI limits/charges → **we charge users again**, sharing the cut, both win.

**Scenario A (current): Web AI free unlimited**

- User uses for free → Sonsery Flow $39 one-time.
- DeepSeek gets data + marketing, we get $39.
- Win-win.

**Scenario B (future): Web AI limits or charges**

- DeepSeek changes policy: free 100 requests/day, beyond that → pay $X.
- **Sonsery Flow becomes a payment intermediary** — user pays through us,
  we pay DeepSeek, keep margin.
- User doesn't have to sign up for an API key, doesn't have to manage quota.
- Win-win-win: user (convenience) + us (margin) + DeepSeek (volume).

**Result:** in scenario B, **API keys and Cursor become "expensive + annoying"**,
while Sonsery Flow stays **cheap + convenient**.

### 7.3 Comparison when web AI changes policy

| | API key (OpenAI/Anthropic) | Sonsery Flow metered |
|---|---|---|
| Setup | Signup, credit card, create key | 1 click in extension |
| Billing | Per token, hard to estimate | Per request, easy to understand |
| Model | Locked to 1 provider | Switch web AI anytime |
| Rate limit | Hard (RPM/TPM) | Per web AI, usually softer |
| Free tier | None | Web AI still has a base free tier |
| Cost | $10-30/month for heavy users | Thinner margin, easier on users |

**Conclusion:** API keys don't die — but become **less attractive**. Sonsery Flow can
price **20-30% cheaper** than direct API keys.

### 7.4 Three risk layers of the Credits model

**Risk 1 — Can't easily "buy in bulk" from web AI.**
DeepSeek web has no commercial API for resellers. To do Credits, we need:

- **Or** self-host the model (DeepSeek V3 is open source → self-host needs GPU).
- **Or** agree with DeepSeek (hard for an individual).
- **Or** use DeepSeek API (cheaper than OpenAI) → resell.

**Risk 2 — Technical users can "DIY".**
They buy a DeepSeek API key themselves (cheap), set it up. Why pay us?

- Our value proposition: convenience + unified billing + automatic fallback + prompt tuning.
- Only sells to non-technical users + people who don't want to manage.

**Risk 3 — Depending too much on 1 web AI.**
Mitigation: diversify adapters (12 web AIs). If DeepSeek changes → users switch to Gemini/Qwen/Kimi.

---

## 8. Business model evolution — 3 phases

### Phase 1 (current — 2026-09)

```
Free ($0)  →  Pro ($39 one-time)  →  Maintenance ($15/year)
```

Depends on: free web AI (DeepSeek, ChatGPT free).

### Phase 2 (when web AI limits for the first time)

```
Free ($0)
  ↓
Pro ($39 one-time)
  ↓
Pro + Credits ($5-15/month, use beyond free tier)  ← NEW
```

**Trigger:** only when the user exceeds the web AI's free tier.
Before that Free/Pro is enough.

### Phase 3 (once volume is sufficient)

```
Free ($0)
  ↓
Pro ($39 one-time)
  ↓
Pro + Credits ($5-15/month)
  ↓
Pro + Multi-AI Credits ($20-30/month, use many AIs)  ← NEW
  ↓
Enterprise ($999/year)  ← NEW
```

**The nice point:** transitions don't break old promises.

- Pro $39 stays **lifetime**, usable forever.
- Credits is an **optional add-on**, not mandatory.
- Users are not forced to buy — only buy if they need it.

---

## 9. Positioning statement — 3 phases

### Phase 1 (now — used for landing/Product Hunt/Reddit)

**Main headline:**

> **Use DeepSeek like Cursor. Unlimited. $39 once.**

**Sub-hero:**

> Bridge any web AI to your terminal. Quality depends on which AI you pick —
> use Claude 3.7 for max, DeepSeek for unlimited. Not an IDE.
> Works alongside Cursor.

**Bullets:**

- No subscription · No request limit · 12 models · Self-host · Open source core

**Product Hunt tagline:**

> *Cursor runs out. DeepSeek doesn't.*

### Phase 2 (when web AI limits for the first time)

**Headline:**

> **Still unlimited. Now with Credits.**

**Body:**

> DeepSeek limits free? Sonsery Flow Credits keep you running.
> Pay-as-you-go. Switch AI anytime. No lock-in.

### Phase 3 (once credits volume is sufficient)

**Headline:**

> **All AI. One bridge. One bill.**

**Body:**

> Unified access to 12 AI models. Better than API keys. Cheaper than Cursor.

---

## 10. How to talk to Cursor users

### 10.1 What to say

> **Already using Cursor? Good. Keep it.**
>
> Sonsery Flow doesn't replace Cursor. It covers 4-5 things Cursor can't do:
>
> - Out of quota mid-month → still have an AI agent.
> - Need another AI to review code → automatic multi-agent.
> - Code that can't leave the machine → self-host.
> - Want DeepSeek/Kimi/Qwen → 13 adapters.
> - Want truly unlimited, no token burn → DeepSeek web free.
>
> **$39 one-time. Use alongside Cursor.**

### 10.2 What NOT to say

- ❌ "Drop Cursor, use Sonsery Flow!" → flame war, refunds.
- ❌ "Sonsery Flow replaces Cursor." → self-sabotage because it lacks autocomplete.
- ❌ "Quality on par with Cursor." → false promise, users disappointed when the model is weaker.
- ❌ "Unlimited forever." → DeepSeek might change policy, lose credibility.
- ❌ "Cursor limits because they're greedy." → wrong, they're stuck in a cost structure.

### 10.3 Communication principles

1. **Honest about weaknesses** — worse UX, quality depends on model.
2. **Specific about strengths** — economics, unlimited, self-host.
3. **Don't threaten** — Cursor is a complement, not an enemy.
4. **Don't make false promises** — "currently" instead of "forever".
5. **Let users decide** — if they find Cursor sufficient → no need to buy.

---

## 11. What to prepare BEFORE scenario B happens

### 11.1 Technical

- [ ] **Abstract AI access layer** — currently the extension calls web AI via DOM.
  Need an abstraction allowing injecting API key/credit flow into the same interface.
- [ ] **Usage tracking** — count requests/day per user, per adapter.
- [ ] **Fallback chain** — auto switch web AI when one runs out.
- [ ] **Credits system (backend)** — Stripe + tracking + auto-recharge.

### 11.2 Business

- [ ] **Legal** — reseller agreement with web AI (if possible).
- [ ] **Pricing model** — decide $X/month or $Y/1000 requests.
- [ ] **Communication** — notify users in advance that the model may change.

### 11.3 Marketing

- [ ] **Current message** — **don't promise "free forever"**. Say "currently free".
- [ ] **Docs** — `split/0-overview.md` §1 add the line:
  *"We don't control web AI policy. If they limit,
  we'll have a solution — we won't abandon users."*
- [ ] **FAQ** — add the question: *"What if DeepSeek stops being free?"*
  → answer with the Credits model.

---

## 12. Open questions — need the boss to decide

1. **Who is the main target user?**
   - (A) People who **can't pay $20/month** (students, devs in developing countries).
   - (B) People who **already have Cursor but want unlimited**.
   - (C) Both.

2. **Dare we promise "on-par quality"?**
   - Proposal: **NO**. Say "depends on model".

3. **When web AI limits/changes policy → is plan B ready?**
   - Proposal: prepare the abstraction layer + usage tracking **now**,
     don't wait until needed.

4. **Main positioning: "add-on for Cursor" or "alternative to Cursor"?**
   - Proposal: **add-on** (phases 1-2), may reposition to **alternative**
     in phase 3 if features are sufficient.

---

## 13. Cross links

| Doc | Content |
|---|---|
| `business-decisions.md` §4 | Official slogan (will sync with this doc) |
| `split/2-storage-and-pricing.md` §9 | Pricing table (supersedes the old `pricing-strategy.md`) |
| `split/0-overview.md` §1, §2 | Community/Pro boundary + philosophy (supersedes the old `free-edition.md` / `pricing-strategy.md`) |
| `faq.md` §F1-F5 | Objection handling |
| `landing-page.md` §3.1, §3.5 | Hero copy + pricing card |

---

## 14. Changelog

- **2026-09-25 (v1.0):** New doc. Compiles the strategy discussion with the boss.
  - Locked positioning: **add-on for Cursor, not an alternative**.
  - Main win: **economics** (unlimited via DeepSeek web), not features.
  - Real killer point: **structural cost advantage** — Cursor is forced to limit, we aren't.
  - Plan B: **Credits model** — symbiosis with web AI, not competition.
  - 3-phase positioning (free unlimited → metered credits → unified bill).
  - Prepare ahead: abstraction layer + usage tracking + credits backend.
  - Communication principles: **honest, specific, don't threaten, don't make false promises**.
