# Mini Promptwatch

Track what AI assistants say about a brand, then check whether it is true against the brand's own website.

- **Tracker:** run prompts on several models with web search on, detect brand and competitor mentions, and show visibility per model.
- **Fact check:** extract atomic claims from the answers, group them across models, fetch the brand's pages, and check each claim with quotes that are verified against the stored page text.
- **Needs update:** list brand pages that currently state something the authoritative page contradicts.

This README describes what is built. [`docs/PLAN.md`](docs/PLAN.md) is the original plan, kept for its reasoning; where the two differ, the README is right.

**Stack:** TypeScript, Next.js 16 (App Router, server actions), Postgres 16 with Drizzle, the Vercel AI SDK for every model call, Zod for every structured output, Vitest and Playwright for tests.

## Start here (5 minutes)

1. `cp .env.example .env && docker compose up --build`, then open http://localhost:3000. No API key is needed to browse; the demo data loads on first start.
2. Open **Netlify** → **Overview**: visibility per model, accuracy and what needs fixing, from one real run.
3. **Claims** → the *Conflicting* tab → *Netlify's free tier includes 100 GB of bandwidth per month*: the verdict per source, the verified quotes that decide it, and the check history with cost.
4. **Needs update**: Netlify's own blog post that still states the old free plan, the sentence to change and the pricing and docs sentences that say what is correct.
5. Open a page from there to see the stored page text with every quote highlighted.

The rules are under [How it works](#how-it-works), the numbers under [Results](#results-netlify-27-nov-2026), and what is not built under [What I skipped](#what-i-skipped).

## Quick start

### Docker (reviewers)

Needs Docker with Compose v2.20 or later. The first build takes a few minutes.

```bash
cp .env.example .env      # keys are only needed for new runs
docker compose up --build
```

This starts Postgres 16 and the app on http://localhost:3000, runs the migrations and loads the demo data from [`demo/snapshot.json.gz`](demo/snapshot.json.gz): the demo projects with their answers, claims, checked sources, Needs update list and costs, exactly as they were after real runs. Everything can be browsed without any API key: with no key, the pages show the models that produced the stored answers. Page text in the snapshot is cut to the passages the evidence quotes point at, so the repo doesn't carry full copies of other sites' pages; the quotes and their highlights are complete, and a crawl fetches the full pages again. To run prompts again, add a key to `.env` and press **Run → Full check** (the menu shows an estimated cost first).

What the demo data holds:

| Project | Answers | Answer models | Fact-check model |
|---|---|---|---|
| Netlify (the showcase, see Results) | 20, 27 Nov 2026 | Claude Sonnet 5.5 with web search, Gemini 3.5 Flash Lite without | Claude Sonnet 5.5 |
| Neon | 39, 26 to 28 Nov 2026 (three runs; 185 claims) | Claude Sonnet 5.5 with web search (28 Nov), Gemini 3.5 Flash Lite and Gemini 3.8 Flash without | Claude Sonnet 5.5 (earlier checks also Gemini 3.5 Flash Lite) |
| Resend | 5, 27 Nov 2026 | Gemini 3.5 Flash Lite, without web search | Gemini 3.5 Flash Lite |
| RevenueCat | none: prompts only | | |

Prices and plan limits on these sites change; each project's Overview says when it last ran.

If port 3000 is taken: `APP_PORT=3001 docker compose up --build`. The database isn't published on a host port, so a local Postgres on 5432 doesn't get in the way.

### Local

Needs Node 22 or later and Postgres 16.

```bash
npm ci
cp .env.example .env      # set DATABASE_URL and keys
npm run db:migrate
npm run db:seed
npm run dev
```

`DATABASE_URL` can point at a local Postgres or at Neon. It needs the `pg_trgm` extension, which the first migration creates.

`npm run db:seed` loads the demo data into an empty database and leaves a database that already has projects alone. To start over: drop and recreate the database (with Docker, `docker compose down -v`), then migrate and seed again. `npm run db:seed -- --prompts-only` creates just the Neon and RevenueCat projects with prompts and no results.

### Keys

All keys are optional. A provider without a key is shown as "not configured" and is skipped, never faked. The **Models** page in the app lists which models are configured and, for Gemini, the current options: `gemini-4-carbon` (most capable, paid), `gemini-3.8-flash` (the default here) and `gemini-3.5-flash-lite` (cheapest, higher free-tier limits). A free-tier Gemini key has no Google Search grounding and small rate limits; set `WEB_SEARCH_OFF=google` and `PROVIDER_RPM=google=12` for it. The fact-check steps (extract, group, judge) use `EXTRACT_MODEL`, `GROUP_MODEL` and `JUDGE_MODEL`, Claude Sonnet 5.5 by default, so they need `ANTHROPIC_API_KEY` unless you point them at another provider. Check model IDs against each provider's documentation before a run.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | App with hot reload |
| `npm test` | Unit tests (no keys, no database) |
| `npm run test:integration` | The whole pipeline end to end with a fake model and a local test website. Needs `TEST_DATABASE_URL` (a database it may truncate). |
| `npm run e2e` | Browser smoke test against a running app (`BASE_URL`, default http://localhost:3000): create a project, add suggested prompts, open the claims, overview and Needs update pages. To also check Settings → Suggest with AI → Apply with a fixed answer (no model call, no key needed), set `E2E_FAKE_AUTOFILL=1` both when starting the app and when running `npm run e2e` |
| `npm run pipeline -- Neon all` | Run the pipeline from the command line. Steps: `all`, `run`, `extract`, `group`, `crawl`, `judge`, `judge-all`, `recompute` (re-decide stored checks with the current rules, no model calls), `recheck-weak` (see below); add `--force` to re-extract or re-fetch |
| `npm run pipeline -- Netlify recheck-weak` | Finds claims the evidence didn't settle (Inconclusive, or decided by a single page), prints how many and the estimated cost, and stops. With `--yes` it fetches up to 5 brand pages per claim whose URL or title matches the claim's key terms (40 per pass, docs hosts included) and re-checks those claims with them in front of the judge. `--inconclusive-only` skips the single-page ones; `--inconclusive-and-single-conflicting` keeps the single-page Conflicting ones too. |
| `npm run demo:export` | Write the current database to `demo/snapshot.json.gz`, the demo data `npm run db:seed` loads. Keys live in `.env`, never in the database, so none are exported. Page text is cut to the quoted passages; `-- --full-text` keeps it whole. |
| `npm run verify-quotes` | Audit: every stored quote equals `page.text.slice(start, end)`. Exits 1 if not. |
| `npm run eval -- tests/fixtures/gold/netlify.json` | Compare outcomes with a hand-labelled gold set (no model calls). `netlify.json` holds the 10 spot-checked Netlify claims; `neon.json` is an unlabelled template. |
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

- **Which pages the judge sees:** at most 10 per claim (`MAX_PAGES` in `src/pipeline/retrieve.ts`), found by Postgres full-text search, in this order: on a re-check, the pages that carried the claim's earlier verdicts (`PREVIOUS_CHECKS`); extra evidence URLs from Settings that match the claim at all; pages found for the claim by claim-driven discovery (`recheck-weak`); pricing or legal pages boosted by the claim's topic; the brand's own pages up to 6 (`BRAND_PAGE_RESERVE`); then the best of the rest. Third-party pages from web-search citations can't crowd out the brand's pages.

- **Verdicts come only from verified quotes.** The judge model proposes quotes and labels them (supports, contradicts, related; current or past). Code checks each quote against the stored page text: exact, then normalized (quotes, dashes, spaces, NFKC) with an index map back to the original, then a repair against nearby sentences that only accepts the same words in the same order (case, punctuation and spacing may differ; numbers, currencies and units must match exactly). A quote with any changed word is rejected, even one letter apart ("now available" is never matched to "not available"), and is never shown. The claim page marks quotes that were not exact matches.
- **Stored quotes are substrings by construction.** We store `page.text.slice(start, end)`, never the model's string. `npm run verify-quotes` re-checks all of them, and the page viewer highlights each one in the stored text.
- **Verdict per source** (current quotes only): supports only → Supports; contradicts only → Contradicts; both → Mixed; none → Nothing relevant.
- **Outcome:** the highest tier of brand pages with a verdict decides (tier 1: pricing, legal, docs; tier 2: product, FAQ, other; tier 3: blog, changelog). All supports → **Confirmed**; all contradicts → **Conflicting**. If that tier disagrees, a page more than 30 days newer decides; otherwise the outcome is Conflicting with "the brand site disagrees with itself". If a higher tier covers the topic with only *related* quotes (on topic, settles nothing), a lower tier alone can't decide: the outcome is **Inconclusive** with a lean from the lower tier ("Pricing pages cover this topic but don't settle it; the blog page alone can't confirm it"). A higher tier with no quotes at all doesn't block. Third-party evidence alone gives **Inconclusive** with a lean. Nothing at all → Inconclusive (related quotes can still give a lean).
- **Polarity:** "has no free plan" is a claim that *denies* the proposition "has a free plan", so its outcome is the inverse.
- **Needs update:** flags brand pages whose current quotes disagree with the truth (your mark if there is one, otherwise the winning side at the deciding tier). Past statements and third-party pages are never flagged, and nothing is flagged when the deciding tier disagrees with itself and you haven't marked the claim.

### Scores

- **Accuracy score** = mentions of confirmed claims ÷ all claim mentions. A mention is one answer making one claim, so a wrong claim repeated by every model weighs more. Inconclusive claims stay in the denominator. Your mark replaces the evidence outcome.
- **Verifiable accuracy** = confirmed ÷ (confirmed + conflicting).
- **Coverage** = (confirmed + conflicting) ÷ all.

The last two separate "the model is wrong" from "we couldn't check it". All three are shown overall and per model.

### Cost

Every call writes a row to `llm_calls` with tokens, web-search calls and cost. Prices live in a versioned table in `src/lib/cost.ts`; models that are not in it show as "price not set" rather than a guess. Add prices with `PRICES_JSON` in `.env`. The Claude, Gemini and GPT-6 Astra rows were checked against each provider's pricing page (table version `2026-11-28`). Perplexity Sonar is not in the table and shows "price not set" until you add it with `PRICES_JSON`.

## Using the app

The sidebar follows the workflow. Each page starts with what needs a decision.

| Page | What it shows |
|---|---|
| **Projects** | One card per brand. **New project** (`/projects/new`) asks for the brand, website, domains, aliases and competitors; *Fill with AI* drafts them from the website. |
| **Overview** | *Needs attention* (pages that need an update, conflicting claims, a drop in mention rate, failed answers), then mention rate with its trend, share of voice, accuracy and pages to fix, then three sections: *Are we visible?*, *Is what they say true?*, *What should we fix?* Single steps and cost are collapsed at the bottom. |
| **Answers** | One grid of prompt × model with the latest answer per cell; edit prompts in place, re-run one cell. *Suggest prompts* proposes prompts by group (discovery, comparison, alternatives, pricing, features), optionally researched from the brand's website. *Batch history* lists every run. |
| **Market** | Rank, share of voice, visibility and average position for the brand and each competitor, which brands each prompt's answers name, and the split per model. |
| **Cited sources** | The websites the models link to in their latest answers, grouped by site: your own site, competitors and everyone else, how many answers cite each and which models. Cited pages that state something your own site contradicts (or deny what it confirms) are listed first, each with the facts and a link to the claim. |
| **Claims** | A review queue: *Needs review* (unmarked claims the evidence doesn't confirm) first, worst and most repeated on top, 30 claims per page. Opening a claim shows a side panel with the verdict, quotes and mark buttons. Keys: `j`/`k` move, `Enter` open, `a` accurate, `x` inaccurate, `Esc` close. |
| **Claim page** | Verdict and explanation, how each model said it, and the evidence quotes; all sources read and the check history are collapsed. |
| **Needs update** | Brand pages to fix, one card per page, most model mentions first ("1 page · 4 wrong facts"). Each card is a task: the sentence to change, what is correct instead with the deciding page it comes from, and three actions: **Open page to edit** (opens the live page scrolled to the sentence), **Copy fix notes** (a plain-text brief for whoever edits the page) and **Re-check page** (fetches the page again and re-checks only its flagged facts, with the cost shown). |
| **Settings** | Brand, domains, aliases, competitors and extra evidence URLs; *Suggest with AI* proposes changes from the website, applied only when you press Apply. *Evidence pages* lists every page the fact check read, with type, tier, date and fetch status, and pages that couldn't be read; add a page by URL or re-fetch all. The page viewer shows the stored text with each quote highlighted (out-of-date sentences underlined in red), a side list of the claims found on the page with links into the text, and the page type under *Page details*. Its back link returns to where you opened it: Needs update, Cited sources, a claim, or Settings. |
| **Models** | Which answer and fact-check models are configured, which are skipped for lack of a key, and what each has cost so far. |

Projects and competitors show their own logos: the app fetches each site's icon once (SVG or the largest declared icon, else `/favicon.ico`), stores it in the `site_icons` table and serves it from `/api/icon/<domain>`, so the browser never contacts the brands' sites; sites without a usable icon get their initial. Press **⌘K** (Ctrl+K) anywhere to jump to a page, a project or a claim, start a full check or switch theme. Actions confirm with a short message that screen readers announce too. On phones, Answers and Claims switch to cards, so nothing scrolls sideways. Light, dark and system themes are in the sidebar footer. The design notes are in [`docs/UX-RESEARCH.md`](docs/UX-RESEARCH.md) and [`docs/VISUAL-DESIGN.md`](docs/VISUAL-DESIGN.md).

## Results (Netlify, 27 Nov 2026)

One real run on [netlify.com](https://www.netlify.com), with **10 prompts × 2 answer models** (Claude Sonnet 5.5 with web search, Gemini 3.5 Flash Lite without). Claude Sonnet 5.5 did the fact check. Four prompts were written by hand (Free plan limits); six came from **Suggest prompts → Research from the website** (discovery, comparison, alternatives, features).

| | |
|---|---|
| Answers | 20 (one Claude answer timed out and was retried once) |
| Claims | 142: **75 Confirmed**, **20 Conflicting**, 47 Inconclusive from the evidence (most lean one way). With the 10 claims marked by hand, the Claims tabs show 76, 21 and 45. Before the claim-driven re-checks: 60, 16 and 66. |
| Accuracy | **59%**: 123 of 210 claim mentions confirmed (Claude 69%, Gemini 46%), counting the 10 claims marked by hand (a mark replaces the evidence outcome). Evidence alone: 58%, 121 of 210 (Claude 67%, Gemini 46%). Before the re-checks: 46% (Claude 52%, Gemini 39%). |
| Market | Netlify **#1 of 6** tracked brands, **40% share of voice**, named in 20 of 20 answers, average position 1.4; Vercel is second (20%) and comes first on the head-to-head and "alternatives to Vercel" prompts |
| Needs update | 1 page, 4 wrong facts: Netlify's Nov 2024 blog post "Introducing Netlify's Free plan" still says, in the present tense, "Each month receives 100 GB bandwidth, 300 build minutes, 125,000 function and 1 million edge function invocations…". The pricing page and docs now say the Free plan is 300 credits a month ("build minutes no longer calculated"). It affects 15 model mentions. |
| Cost | **$6.74** for the whole project, all logged in `llm_calls`: answers $0.78, claim extraction $0.35, grouping $0.75, checking $4.85 (including the $1.44 and $0.06 re-check passes and one $0.02 re-check from the UI). That is **$0.022 per claim checked** (221 checks). |

**Web search matters more than the model.** Gemini ran without web search (the free key doesn't include it) and answered from older training data. It said "Netlify's free plan (known as the **Starter** plan) includes **300 build minutes** per month", and 10 of its 25 claims in the first round were Conflicting. Claude searched the web (114 citations over 10 answers), described the current 300-credit plan, and had 5 Conflicting out of 39 in that round.

Screenshots (light mode, 1440 wide at 2×) are in [`docs/screenshots/`](docs/screenshots):
[Overview](docs/screenshots/01-overview.png) ·
[Answers](docs/screenshots/02-answers.png) ·
[Market](docs/screenshots/03-market.png) ·
[Claims](docs/screenshots/04-claims.png) ·
[A Conflicting claim with verified quotes](docs/screenshots/05-claim-conflicting.png) ·
[Needs update](docs/screenshots/06-needs-update.png) ·
[Page viewer with the stale sentence highlighted](docs/screenshots/07-page-viewer-quote.png) ·
[Cost by step](docs/screenshots/08-cost.png) ·
[Needs update on a phone](docs/screenshots/09-needs-update-phone.png) ·
[⌘K command menu](docs/screenshots/10-command-menu.png) ·
[Projects with logos](docs/screenshots/11-projects.png) ·
[Cited sources](docs/screenshots/12-cited-sources.png).

A hand check of 10 verdicts against the live pages is in [`docs/SPOT-CHECK.md`](docs/SPOT-CHECK.md). On the first pass 7 of 10 held up: AI Gateway "rate limits" was confused with a usage limit, and two true claims only leaned confirmed because the page that settles them wasn't retrieved.

**Claim-driven re-check** (`npm run pipeline -- Netlify recheck-weak --inconclusive-and-single-conflicting --yes --max-usd=2`): the 72 claims the evidence hadn't settled (Inconclusive, or Conflicting on a single page) got up to 5 brand pages each whose URL or title matched their key terms. That fetched 40 new pages (34 of them docs) and re-checked the 72 claims for **$1.44** (estimate $1.66). 37 outcomes changed, 13 of them from "leans confirmed" to Confirmed: "15 credits per production deploy" and "Edge Functions are based on Deno" are now Confirmed from docs pages. The spot check still scores 7 of 10, but a different 7: the two retrieval misses are fixed, while two other claims got worse because the new pages pushed the pages that had settled them out of the judge's 10 slots (see the spot check).

**Fix: a re-check keeps its earlier evidence.** The judge's pages are now chosen in this order: the pages that carried supports or contradicts quotes in the claim's last 3 checks (`PREVIOUS_CHECKS`), with the chunks holding those quotes; then extra evidence URLs; then discovered pages in the slots left; then the usual ranking. `recheck-weak --claims=id1,id2` re-checks chosen claims, with the same dry run and `--max-usd`. A targeted re-check of 3 claims cost **$0.06** and fixed all three: AI Gateway "built-in rate limits" is now Confirmed by the AI Gateway docs ("Netlify applies rate limits for your team's usage of the AI Gateway…"); "previous bandwidth rate was 10 credits per GB" leans confirmed again from the April 2026 changelog; and "every deploy is immutable and kept" is Conflicting again, with the Enterprise-only deploy retention row back in. The spot check now scores **10 of 10** (one of them a half-true claim; see the spot check).

`npm run eval -- tests/fixtures/gold/netlify.json` (the same 10 claims as a gold set): outcome agreement **10/10 (100%)**, deciding page 3/4. These are the claims the fixes were made against, so this shows the fixes hold, not accuracy on unseen claims; a larger gold set is the first item under "With another week".

Note: the prompts were added and run in three goes (4 Pricing prompts, then 6 more, then one retried answer). To show them as one run, the three runs were merged into one batch by hand in the database. The app itself starts a new run each time you press Run.

## The brief, point by point

| Brief | Where |
|---|---|
| 1–2. Project with brand, website, competitors; add, edit and delete prompts | **New project**, **Settings**, **Answers** (edit prompts in place) |
| 3–4. Every prompt on 2+ providers with web search; store prompt, model, time, answer and cited URLs | `src/pipeline/run-prompts.ts`; tables `run_batches`, `runs`. Anthropic, Google, OpenAI and Perplexity are wired in; the demo ran Claude and Gemini. |
| 5. Mentions and visibility per model | `src/lib/mentions.ts`; **Overview** and **Answers** |
| 6. Re-run on demand; one failing model never loses the others | **Run** menu and per-cell re-run; every answer is stored on its own |
| 7–8. Atomic claims, grouped across wordings and models, with counts | `src/pipeline/extract-claims.ts`, `group-claims.ts`; **Claims** (mentions per claim and model) |
| 9. Evidence from the brand's site plus cited pages | `src/pipeline/crawl-pages.ts`, `retrieve.ts` |
| 10. Quotes verified as verbatim substrings | `src/lib/text/`; stored as `page.text.slice(start, end)`; `npm run verify-quotes` |
| 11. Verdict per source and overall outcome | `src/lib/verdict.ts`; the claim page |
| 12. Needs update | `src/lib/needs-update.ts`; **Needs update** |
| 13. Accuracy score, defined | [Scores](#scores) |
| Bonus: mark Accurate / Inaccurate | Claims (`a` / `x`); the mark replaces the outcome in the score and in Needs update |
| Bonus: opposite claims | Polarity: "has no free plan" denies the proposition "has a free plan" |
| Bonus: leans confirmed / conflicting | Inconclusive outcomes carry a lean from related or lower-tier quotes |
| Bonus: scheduled daily runs and check history | `SCHEDULE_CRON` (off by default); **Check history** on each claim page |
| Bonus: cost per check in the UI | Each check shows its cost on the claim page; cost by step on the Overview; cost per model on **Models** |

## What I skipped

- **OpenAI and Perplexity in the demo run.** Both are wired in through the AI SDK, but the demo data comes from Claude and Gemini only, the keys I had.
- **Pages rendered in the browser.** They are flagged when the fetched text is nearly empty, not rendered (no Playwright fallback).
- **Durable jobs.** Jobs run in the app process; a restart marks running jobs as failed.
- **Accounts.** It is a single-user local app with no sign-in, so it should not be hosted as is.
- **Markdown for AI agents.** Some brands, Neon and Netlify among them, serve AI agents a Markdown version of their pages. The crawler reads the HTML version. See "With another week".

## Decisions

1. Third-party-only evidence gives **Inconclusive with a lean**, not Confirmed, so "Confirmed" always means "the brand's own site says so". Cited pages are often where the model got the claim in the first place, so they are weak independent evidence.
2. User marks replace the evidence outcome in the score and in Needs update.
3. Answers are generated with **no system prompt**, the closest an API call gets to the raw answer a user sees. Apps add their own system prompts, so answers can differ from the consumer apps.
4. No pgvector: grouping uses `pg_trgm` (or embeddings with cosine in JS if `EMBEDDING_MODEL` is set). At a few hundred claims that is fine.
5. Page type comes from URL rules and can be edited per page; the type sets the tier. Docs and help often live on their own host, so the crawler also reads the robots.txt and sitemap of `docs.`, `help.` and `support.` on each brand domain, within the same page budget; those pages count as docs (tier 1) or FAQ (tier 2).
6. A lower tier can't overrule a higher tier that is on topic but undecided. Otherwise an old blog post ("300 build minutes") confirms a claim the pricing pages only describe in other terms ("300 credits"). It costs some true facts: they show as "leans confirmed" until someone marks them.
7. When a page's text changes on re-fetch, its old quotes no longer line up with the new text, so they are removed and the affected checks are marked "re-run the check".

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
- Gemini runs without web search on a free API key (`WEB_SEARCH_OFF=google`), so its answers come from training data and are often out of date. Compare models with search on for all of them where you can.
- A slow answer can time out (one Claude answer did in the Netlify run). It is recorded as an error and you can run that cell again; there is no automatic retry yet.
- "Leans confirmed" outcomes don't count as Confirmed in the accuracy score. When a higher-tier page is on topic but undecided, a lower tier only gives a lean, so some true facts need a mark (Accurate) to count.
- The judge sees at most 10 pages per claim, so a claim whose deciding page wasn't fetched or ranked (for example a docs page outside the crawl budget) stays Inconclusive. Claims about the past ("the previous rate was…") can only lean, because past statements are never counted.

## With another week

1. **Claim quality first:** grow the gold set to a few brands and track extraction precision, quote rejection and outcome agreement per prompt version.
2. **Rendered pages:** a Playwright fallback for pages that only render in the browser, so their claims can be checked.
3. **Durable jobs:** a queue (for example pg-boss on the same Postgres) instead of in-process jobs, with retries per step.
4. **Ignore / snooze a claim** that comes back when its outcome changes, and "new since last run" on the Overview.
5. **Accounts:** sign-in and per-team projects if the tool were shared; not needed for a local demo.
6. **Read what AI agents read.** Neon and Netlify answer `Accept: text/markdown` with a Markdown version of their pages, which is what AI assistants fetch. Netlify's pricing page is 2.6 KB of clean Markdown with one credit cost per line, against 17.6 KB of text from the HTML. Asking for Markdown first gives the judge cleaner evidence for price claims (our crawler sends an honest user agent and only asks; it never poses as an AI bot). Next: an "AI readiness" check per project (Markdown served, `llms.txt`, AI bots allowed in `robots.txt`, pricing readable without JavaScript), and a check that the Markdown agents read says the same as the HTML people read.

## Project layout

```
scripts/         seed, demo export, pipeline CLI, verify-quotes audit, eval
demo/            snapshot.json.gz: the demo data the seed loads
src/app/         pages, server actions, job status route
src/lib/         pure logic: text, crawl, verdict, authority, needs-update, score, cost, mentions,
                 market, claim-discovery, prompt suggestions
src/lib/llm/     model registry, call wrapper, Zod schemas, prompts
src/pipeline/    run-prompts, extract, group, crawl, retrieve, judge, discover-for-claims,
                 orchestrate, jobs, schedule
tests/unit/      table-driven tests for the pure rules and utilities
tests/integration/  the full pipeline with a fake model and a local website
tests/e2e/       browser smoke test
```
