# Mini Promptwatch

Track what AI assistants say about a brand, then check whether it is true against the brand's own website.

- **Tracker:** run prompts on several models with web search on, detect brand and competitor mentions, and show visibility per model.
- **Fact check:** extract atomic claims from the answers, group them across models, fetch the brand's pages, and check each claim with quotes that are verified against the stored page text.
- **Needs update:** list brand pages that currently state something the authoritative page contradicts.

The full design is in [`docs/PLAN.md`](docs/PLAN.md).

## Quick start

### Docker (reviewers)

```bash
cp .env.example .env      # add at least one provider key
docker compose up --build
```

This starts Postgres 16 and the app on http://localhost:3000, runs the migrations and seeds the Neon and RevenueCat projects. Open a project and press **Run all**.

### Local

```bash
npm ci
cp .env.example .env      # set DATABASE_URL and keys
npm run db:migrate
npm run db:seed
npm run dev
```

`DATABASE_URL` can point at a local Postgres or at Neon. It needs the `pg_trgm` extension, which the first migration creates.

### Keys

All keys are optional. A provider without a key is shown as "not configured" and is skipped, never faked. The fact-check steps (extract, group, judge) use `EXTRACT_MODEL`, `GROUP_MODEL` and `JUDGE_MODEL`, Claude Sonnet 5.5 by default, so they need `ANTHROPIC_API_KEY` unless you point them at another provider. Check model IDs against each provider's documentation before a run.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | App with hot reload |
| `npm test` | Unit tests (no keys, no database) |
| `npm run test:integration` | The whole pipeline end to end with a fake model and a local test website. Needs `TEST_DATABASE_URL` (a database it may truncate). |
| `npm run e2e` | Browser smoke test against a running app (`BASE_URL`, default http://localhost:3000): create a project, add a prompt, open the claims page |
| `npm run pipeline -- Neon all` | Run the pipeline from the command line. Steps: `all`, `run`, `extract`, `group`, `crawl`, `judge`, `judge-all`; add `--force` to re-extract or re-fetch |
| `npm run verify-quotes` | Audit: every stored quote equals `page.text.slice(start, end)`. Exits 1 if not. |
| `npm run eval -- tests/fixtures/gold/neon.json` | Compare outcomes with a hand-labelled gold set |
| `npm run typecheck`, `npm run lint` | Types and lint |

## How it works

```
prompts × models ──► runs (answer, citations) ──► mentions ──► visibility
                          │
                          ▼
                  claim extraction (LLM) ──► checks in code ──► claim_mentions
                          │
                          ▼
                  grouping (LLM, incremental) ──► propositions + claims (affirms / denies)
                          │
brand site ─► robots + sitemap ─► page selection ─► fetch ─► text, dates, type, tier, chunks
                          │
                          ▼
         retrieval (Postgres full-text) ─► judge (LLM: quotes + labels only)
                          │
                          ▼
     quote verification ─► verdict per source ─► outcome ─► needs-update ─► score
```

Every step persists its results. One model failing never loses the others, and re-running a step never duplicates data. Every model call goes through one wrapper (`src/lib/llm/call.ts`) that validates the output with Zod, retries, and writes tokens and cost to `llm_calls`.

### The rules that matter

- **Verdicts come only from verified quotes.** The judge model proposes quotes and labels them (supports, contradicts, related; current or past). Code checks each quote against the stored page text: exact, then normalized (quotes, dashes, spaces, NFKC) with an index map back to the original, then a repair against nearby sentences at ≥ 0.9 similarity, where numbers, currencies and units must match exactly. Anything else is rejected and never shown.
- **Stored quotes are substrings by construction.** We store `page.text.slice(start, end)`, never the model's string. `npm run verify-quotes` re-checks all of them, and the page viewer highlights each one in the stored text.
- **Verdict per source** (current quotes only): supports only → Supports; contradicts only → Contradicts; both → Mixed; none → Nothing relevant.
- **Outcome:** the highest tier of brand pages with a verdict decides (tier 1: pricing, legal, docs; tier 2: product, FAQ, other; tier 3: blog, changelog). All supports → **Confirmed**; all contradicts → **Conflicting**. If that tier disagrees, a page more than 30 days newer decides; otherwise the outcome is Conflicting with "the brand site disagrees with itself". Third-party evidence alone gives **Inconclusive** with a lean. Nothing at all → Inconclusive (related quotes can still give a lean).
- **Polarity:** "has no free plan" is a claim that *denies* the proposition "has a free plan", so its outcome is the inverse.
- **Needs update:** flags brand pages whose current quotes disagree with the truth (your mark if there is one, otherwise the winning side at the deciding tier). Past statements and third-party pages are never flagged, and nothing is flagged when the deciding tier disagrees with itself and you haven't marked the claim.

### Scores

- **Accuracy score** = mentions of confirmed claims ÷ all claim mentions. A mention is one answer making one claim, so a wrong claim repeated by every model weighs more. Inconclusive claims stay in the denominator. Your mark replaces the evidence outcome.
- **Verifiable accuracy** = confirmed ÷ (confirmed + conflicting).
- **Coverage** = (confirmed + conflicting) ÷ all.

The last two separate "the model is wrong" from "we couldn't check it". All three are shown overall and per model.

### Cost

Every call writes a row to `llm_calls` with tokens, web-search calls and cost. Prices live in a versioned table in `src/lib/cost.ts`; models that are not in it show as "price not set" rather than a guess. Add prices with `PRICES_JSON` in `.env`. Only the Claude rows were checked against Anthropic's list prices; fill in the other providers from their pricing pages before a demo.

## Using the app

The sidebar follows the workflow. Each page starts with what needs a decision.

| Page | What it shows |
|---|---|
| **Projects** | One card per brand. **New project** (`/projects/new`) asks for the brand, website, domains, aliases and competitors. |
| **Overview** | *Needs attention* (pages to fix, conflicting claims, a drop in mention rate, failed answers), then mention rate with its trend, share of voice, accuracy and pages to fix, then three sections: *Are we visible?*, *Is what they say true?*, *What should we fix?* Single steps and cost are collapsed at the bottom. |
| **Answers** | One grid of prompt × model with the latest answer per cell; edit prompts in place, re-run one cell. *Batch history* lists every run. |
| **Claims** | A review queue: *Needs review* (unmarked claims the evidence doesn't confirm) first, worst and most repeated on top. Opening a claim shows a side panel with the verdict, quotes and mark buttons. Keys: `j`/`k` move, `Enter` open, `a` accurate, `x` inaccurate, `Esc` close. |
| **Claim page** | Verdict and explanation, how each model said it, and the evidence quotes; all sources read and the check history are collapsed. |
| **Fixes** | Brand pages to update: the wrong sentence next to the authoritative one, most repeated first. |
| **Sources** | Pages read as evidence, with type, tier and date; the page viewer highlights every stored quote. |
| **Models** | Which answer and fact-check models are configured, and which are skipped for lack of a key. |

Light, dark and system themes are in the sidebar footer. The design notes are in [`docs/UX-RESEARCH.md`](docs/UX-RESEARCH.md) and [`docs/VISUAL-DESIGN.md`](docs/VISUAL-DESIGN.md).

## Decisions

1. Third-party-only evidence gives **Inconclusive with a lean**, not Confirmed, so "Confirmed" always means "the brand's own site says so". Cited pages are often where the model got the claim in the first place, so they are weak independent evidence.
2. User marks replace the evidence outcome in the score and in Needs update.
3. Answers are generated with **no system prompt**, the closest an API call gets to the raw answer a user sees. Apps add their own system prompts, so answers can differ from the consumer apps.
4. No pgvector: grouping uses `pg_trgm` (or embeddings with cosine in JS if `EMBEDDING_MODEL` is set). At a few hundred claims that is fine.
5. Page type comes from URL rules and can be edited per page; the type sets the tier.
6. When a page's text changes on re-fetch, its old quotes no longer line up with the new text, so they are removed and the affected checks are marked "re-run the check".

## Known limits

- Jobs run in the app process with no queue or durability. A restart marks running jobs as failed.
- API answers stand in for what users see in the apps.
- Pages rendered in the browser (under 200 characters of fetched text) are flagged but not rendered; a Playwright fallback is not built yet.
- Cited pages on hosts that block bots are recorded as not fetched.
- Page type comes from URL rules, which can be wrong; edit it in the page viewer.
- Claims are only as good as the extraction model; the gold set measures this.
- The scheduler (`SCHEDULE_CRON`, node-cron) only works on a long-running server. On serverless hosts, use the platform's cron to call a route instead.
- Single-user demo with no sign-in. Anyone who can reach the app can see and change every project; it is meant to run locally.
- "Needs attention" on the Overview shows the current state, not a strict diff since the last run.

## With another week

1. **Claim quality first:** grow the gold set to a few brands and track extraction precision, quote rejection and outcome agreement per prompt version.
2. **Rendered pages:** a Playwright fallback for pages that only render in the browser, so their claims can be checked.
3. **Durable jobs:** a queue (for example pg-boss on the same Postgres) instead of in-process jobs, with retries per step.
4. **Ignore / snooze a claim** that comes back when its outcome changes, and "new since last run" on the Overview.
5. **Accounts:** sign-in and per-team projects if the tool were shared; not needed for a local demo.

## Project layout

```
scripts/         seed, pipeline CLI, verify-quotes audit, eval
src/app/         pages, server actions, job status route
src/lib/         pure logic: text, crawl, verdict, authority, needs-update, score, cost, mentions
src/lib/llm/     model registry, call wrapper, Zod schemas, prompts
src/pipeline/    run-prompts, extract, group, crawl, retrieve, judge, orchestrate, jobs, schedule
tests/unit/      table-driven tests for the pure rules and utilities
tests/integration/  the full pipeline with a fake model and a local website
tests/e2e/       browser smoke test
```
