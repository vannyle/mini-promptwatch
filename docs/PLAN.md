# Mini Promptwatch: implementation plan

Status: the original plan, written before any code and kept as a record of the design reasoning. **The README describes what was built and is authoritative where the two differ.** Main differences: the showcase brand became Netlify (Neon, Resend and RevenueCat are also in the demo data); quote repair accepts only the same words (section on quote verification); comparison pages in the docs count as tier 2; there is no CI, so `npm run verify-quotes` is run by hand.

Demo brand at planning time: **Neon** (neon.com). Second project: RevenueCat.

---

## 0. Guiding principles

1. **The fact check is the product.** Most effort goes to claims, quotes and verdicts. The tracker stays simple and reliable.
2. **Verdicts come from verified quotes only.** The model suggests quotes. Code checks them against the stored page text and derives every verdict from the quotes that pass. A quote that can't be verified is never shown and never counts.
3. **Every stored quote is a substring of the stored page text by construction.** We store `page.text.slice(start, end)`, not the model's string. An audit script re-checks all of them.
4. **Rules in code, judgement in the model.** The model labels each quote (supports, contradicts, related; current or past). Verdicts, authority, "Needs update" and the score are pure functions with table-driven tests.
5. **Every step is persisted and can be re-run.** One model failing never loses the others. Re-running a step never duplicates data.
6. **Every model call goes through one wrapper.** It validates output with Zod, retries, and logs tokens and cost.

---

## 1. Stack

| Concern | Choice | Notes |
|---|---|---|
| App | Next.js 16 (App Router), TypeScript, Tailwind 4 | Server components read the DB directly. Server actions handle mutations. |
| LLM | Vercel AI SDK v7 + `@ai-sdk/openai`, `anthropic`, `google`, `perplexity` | **Step 0:** confirm the v7 structured-output and web-search tool APIs before writing the wrappers. |
| Validation | Zod 4 | Every structured output, every form, every API body. |
| DB | Postgres 16 + Drizzle ORM + `postgres.js` driver | Local Postgres here; Neon for your demo; `docker compose` for reviewers. Same code for all three. |
| Search | Postgres full-text search (`tsvector`) for passages; `pg_trgm` for fuzzy claim matching | No pgvector. A few hundred claims and a few thousand chunks are fine with cosine similarity in JS. pgvector is the path if it grows. |
| HTML → text | cheerio, custom extractor | Readability drops pricing tables and cards, so it isn't used. |
| Sentences | `Intl.Segmenter` (built into Node) + rules for table rows and abbreviations | |
| Tests | Vitest (unit), Playwright (one UI smoke test) | Chromium is already installed here. |
| Jobs | In-process: a `jobs` table plus async work with `p-limit`; the UI polls | No queue. Listed as a known limit. |
| Schedule (bonus) | `node-cron` started from `instrumentation.ts` | Vercel Cron would replace it on serverless. |

**One command to start**
- Reviewers: `docker compose up` starts Postgres and the app, runs migrations and seeds a Neon project with prompts.
- Local: `npm run dev` with `DATABASE_URL` pointing at local Postgres or Neon.

---

## 2. Folder layout

```
mini-promptwatch/
  docker-compose.yml        postgres:16 + app
  .env.example              placeholders only, no real keys
  drizzle.config.ts
  drizzle/                  SQL migrations
  scripts/
    seed.ts                 Neon + RevenueCat projects with prompts
    pipeline.ts             CLI: run any step for a project
    verify-quotes.ts        audit: every stored quote is a verbatim substring
    eval.ts                 compare against a hand-labelled gold set
  src/
    app/                    pages (see §9) and route handlers for jobs
    db/
      schema.ts
      client.ts
    lib/
      llm/
        call.ts             one wrapper: Zod validation, retry, usage → llm_calls
        schemas.ts          Zod schemas for extract / group / judge
        prompts/            extract.ts, group.ts, judge.ts (versioned strings)
      providers/            answer providers → { text, citations[], usage }
        openai.ts  anthropic.ts  google.ts  perplexity.ts  registry.ts
      crawl/
        robots.ts  sitemap.ts  fetch.ts  html-to-text.ts
        page-type.ts  dates.ts  select-pages.ts
      text/
        normalize.ts        normalization with an index map back to the original
        sentences.ts
        chunks.ts
        verify-quote.ts
      mentions.ts
      verdict.ts            pure: quotes → source verdict → outcome
      authority.ts          pure: page type + freshness → tier
      needs-update.ts       pure
      score.ts              pure
      cost.ts               price table + usage → USD
    pipeline/
      run-prompts.ts  detect-mentions.ts  extract-claims.ts  group-claims.ts
      crawl-pages.ts  judge-claims.ts  orchestrate.ts
  tests/
    unit/  fixtures/        (saved HTML, recorded LLM outputs, gold set)
```

---

## 3. Data model

| Table | Key columns | Notes |
|---|---|---|
| `projects` | name, website_url, brand_domains[], aliases (jsonb: `{text, caseSensitive}`), competitors (jsonb: `{name, domain, aliases}`) | |
| `prompts` | project_id, text, timestamps | Hard delete. Runs keep a copy of the prompt text, so history survives. |
| `run_batches` | project_id, trigger (manual or scheduled), started_at, finished_at | One "Run all" click. |
| `runs` | batch_id, prompt_id (nullable), prompt_text, provider, model, status (ok or error), error, answer_text, citations (jsonb `{url, title}`), web_search_used, latency_ms, cost_usd, created_at | One row per prompt × model, failures included. |
| `run_mentions` | run_id, entity (brand or competitor name), is_brand, count, first_offset | |
| `propositions` | project_id, statement (neutral, affirmative), topic, attribute, created_at | The thing that gets fact-checked. |
| `claims` | proposition_id, polarity (affirms or denies), canonical_text | "Has a free plan" and "has no free plan" are two claims on one proposition. |
| `claim_mentions` | claim_id, run_id, text_as_extracted, answer_span, span_start, span_end | One per answer per claim. **The score counts these.** |
| `pages` | project_id, url, final_url, origin (sitemap, seed, claim-driven, citation, manual), is_brand, fetch_status, http_status, title, text, text_hash, fetched_at, last_modified, sitemap_lastmod, published_at, modified_at, page_type, tier | |
| `page_chunks` | page_id, idx, text, start_offset, end_offset, tsv (generated) | Offsets point into `pages.text`. |
| `checks` | proposition_id, started_at, model, outcome, leaning, deciding_page_id, explanation, cost_usd | One per fact-check run. Gives check history per claim (bonus). |
| `evidence_quotes` | check_id, page_id, quote, start_offset, end_offset, stance (supports, contradicts, related), hint (toward_true, toward_false, none), as_of (current or past), explanation, match_method (exact, normalized, repaired) | |
| `source_verdicts` | check_id, page_id, verdict (supports, contradicts, mixed, nothing_relevant) | Derived in code from quotes. |
| `page_flags` | check_id, page_id, quote_id, authoritative_quote_id, reason | The "Needs update" list. |
| `user_marks` | claim_id, mark (accurate or inaccurate), note, created_at | Bonus. |
| `llm_calls` | purpose (answer, extract, group, judge, embed), provider, model, input_tokens, output_tokens, web_search_calls, cost_usd, ref_type, ref_id, created_at | Single source of truth for cost. |
| `jobs` | project_id, kind, status, progress (done/total), error, started_at, finished_at | |

---

## 4. Tracker steps

### 4.1 Run prompts
- Loop over each prompt × each **enabled** provider. A provider is enabled when its key is set.
- Turn on the provider's web search tool:
  - OpenAI: web search tool
  - Anthropic: web search tool
  - Gemini: Google Search grounding
  - Perplexity: always on
- Send the prompt as the user message with **no system prompt**, which is the closest we can get to a raw answer. The trade-off goes in the README.
- Run at most 4 calls at once, with a 90 s timeout. Retry once on 429 or 5xx.
- Wrap each call in its own try/catch. It writes `status = error` with the error message, and the batch carries on.
- Citations:
  - Take them from the AI SDK `sources` field, plus any inline URLs.
  - Strip `utm_*` parameters, remove duplicates, keep the title.
  - Empty is fine.

### 4.2 Mentions and visibility
- Matching is deterministic: aliases plus brand domains, at word boundaries, after Unicode normalization.
- **Ambiguous names.** "Neon" is also an everyday word ("neon lights"):
  - Bare-word aliases can be **case-sensitive**: "Neon" matches, "neon" doesn't.
  - Domains (`neon.com`, `neon.tech`) and multi-word aliases ("Neon Postgres") are case-insensitive.
  - Unit tests cover both cases.
- **Visibility** for a model = successful answers that mention the brand ÷ successful answers. Failed runs don't count in either number.
- Competitors use the same matcher. That gives share of voice for almost no extra work.
- **Re-run on demand:** "Run all", or run a single prompt, or a single prompt on a single model. Each creates new rows. Old runs are kept.

---

## 5. Claims

### 5.1 Extraction (one LLM call per answer that mentions the brand)

Zod schema:
```ts
{ claims: Array<{
    statement: string        // standalone, names the brand, ≤ 25 words
    answer_quote: string     // verbatim span of the answer it came from
    topic: 'pricing'|'plans_limits'|'features'|'integrations'|'performance'
         |'security_compliance'|'company'|'support'|'other'
    attribute: string        // e.g. "Launch plan monthly price"
    value: string | null     // e.g. "$19/month"
    polarity: 'affirms'|'denies'
    time_qualifier: string | null   // "as of 2024", "currently"
}> }
```

What the prompt asks for:
- **One fact per claim.** Split compound sentences. For example, "a free plan with 0.5 GB and 190 hours" becomes two claims.
- **Resolve pronouns.** "It" becomes "Neon".
- **Keep qualifiers:** plan names, units, "starting at", regions.
- **Leave out:** opinions ("a solid pick"), recommendations, unmeasurable comparisons ("easier than X"), claims only about competitors, and hedged speculation.
- **Few-shot examples use a made-up brand**, so the prompt doesn't leak Neon facts into extraction.

Checks in code after the call:
- `answer_quote` must be found in the answer (normalized match). If not, the claim is dropped. This stops the model inventing claims.
- `statement` must refer to the brand or one of its products.
- Remove duplicates within the same answer.
- Count how many claims each check dropped. Those counts go in the eval report.

### 5.2 Grouping (incremental, so IDs stay stable across re-runs)

For each new claim:
1. **Find candidates.** Take the 8 nearest existing propositions, by embedding cosine if an embedding key is set, otherwise by `pg_trgm` similarity on statement + attribute.
2. **Ask the LLM to decide:**
   ```ts
   { decision: 'same'|'opposite'|'new', proposition_id?: string, reason: string }
   ```
   - `same`: joins the proposition with the same polarity.
   - `opposite`: joins the proposition with the **inverted polarity**. "Has no free plan" lands on "has a free plan" (bonus).
   - `new`: creates a new proposition, written as a neutral affirmative statement.
3. **Same attribute, different value is not the same claim.** "Launch costs $19" and "Launch costs $5" are different propositions. They share an `attribute`, so the UI can show "models disagree about the Launch plan price".
4. **The count** for a claim = number of `claim_mentions`, broken down by model.

---

## 6. Evidence

### 6.1 Which brand pages to fetch
1. Read `robots.txt` (follow its rules, find `Sitemap:` lines). Then read `sitemap.xml`, following sitemap indexes up to a limit.
2. **Fixed set (about 20):**
   - Score sitemap URLs by keywords in the path: pricing, plans, billing, limits, free, faq, features, compare, security, compliance, about, changelog, docs/introduction.
   - The homepage and `/pricing` are always included.
   - The set can be edited per project.
3. **Claim-driven top-up (up to 10 more):**
   - After extraction, match words from claim attributes against URL paths. For example, a "branching" claim pulls in `/docs/.../branching`.
   - Fetch those pages too.
4. **Cited pages:** every URL from `runs.citations`. `is_brand` is true when the host matches one of the brand's domains.

### 6.2 Fetching
- Plain `fetch`: 15 s timeout, 2 MB limit, HTML only, follow redirects.
- Honest user agent. At most 4 requests at once per host.
- Cache by URL with ETag. `text_hash` lets us skip re-chunking when a page hasn't changed.
- Failures are recorded (blocked, 403, timeout, not HTML), never silently dropped.
- If a page has fewer than 200 characters of text, mark it "probably rendered in the browser". Optional fallback: render it with Playwright.

### 6.3 HTML → text (cheerio)
- Remove `script`, `style`, `noscript`, `svg`, `nav`, `footer`, cookie banners, and `[aria-hidden]`.
- Block elements become line breaks. Table cells are joined with ` | ` and each table row becomes one line, so pricing tables stay readable as sentences.
- Collapse whitespace. **The result is `pages.text`, and every offset refers to it.**

### 6.4 Page metadata
- **Dates**, in order of preference:
  1. `article:published_time` / `modified_time`
  2. JSON-LD `datePublished` / `dateModified`
  3. `<time datetime>`
  4. `Last-Modified` header
  5. sitemap `lastmod`
- **Page type** comes from URL rules, can be edited in the UI, and is shown everywhere:

  | Type | Example paths |
  |---|---|
  | pricing | `/pricing`, `/plans` |
  | legal | `/terms`, `/privacy`, `/dpa`, `/legal` |
  | docs | `/docs/*` |
  | faq | `/faq`, `/help` |
  | product | homepage, `/features`, `/product/*` |
  | blog | `/blog/*` |
  | changelog | `/changelog` |
  | other | anything else |
- **Tier:**
  - Tier 1: pricing, legal, docs
  - Tier 2: product, faq, other
  - Tier 3: blog, changelog
  - Third-party pages have no tier.

### 6.5 Chunks
- Split into sentences, then group about 5 sentences per chunk with 1 sentence of overlap.
- Store offsets for each chunk. A generated `tsvector` column makes chunks searchable.

---

## 7. The check (the part they grade most)

### 7.1 Retrieval for one proposition
1. Full-text search over the project's chunks, using the statement + attribute + value. Use `websearch_to_tsquery` and rank results.
2. Boost by topic. Pricing and plan-limit claims always include chunks from pricing pages. Security claims always include legal and security pages.
3. Spread results across pages: at most 3 chunks per page and at most 10 pages, about 6k tokens in total.
4. Tests for known claims check that retrieval returns the right page.

### 7.2 Judge call
- **Input:**
  - The proposition, in its affirmative form only. Polarity is handled in code.
  - Pages labelled `[P1]…[Pn]`, each with URL, type and date, and its chunk text.
- **Output:**
  ```ts
  { pages: Array<{
      page_ref: string
      quotes: Array<{
        text: string                       // copied exactly: whole sentences, no ellipses
        stance: 'supports'|'contradicts'|'related'
        hint: 'toward_true'|'toward_false'|'none'   // only for 'related'
        as_of: 'current'|'past'
        explanation: string                // one sentence
      }>
  }> }
  ```
- **Definitions in the prompt:**
  - **supports:** the sentence on its own (plus its page context) says the proposition is true.
  - **contradicts:** it says something incompatible, such as a different price, the feature missing, or a different limit.
  - **related:** same topic, but it doesn't settle the question.
  - **past:** the text itself frames this as an earlier state (for example "previously…", or a dated announcement that describes a change). Permanent facts like a founding year count as **current**.
- **The judge does not output verdicts.** Code derives them (§7.4).

### 7.3 Quote verification (`verify-quote.ts`)
1. **Exact** substring of `pages.text`: accept.
2. **Normalized match.** Normalize both sides: NFKC, straight quotes, standard dashes, nbsp → space, collapsed whitespace.
   - An index map converts the match back to offsets in the original text.
   - **We store the original page substring.**
3. **Repair.** Compare against the sentences (and pairs of sentences) in the retrieved chunks, and accept a match only when the words are the same and in the same order (case, punctuation and spacing may differ). *Built version: the plan said similarity ≥ 0.9, which let "now available" match "not available"; see the README.*
   - **Numbers, currencies and units must match exactly.** "$19" can never be repaired to "$29".
   - The quote is marked `repaired`.
4. **Reject** anything else, including quotes with ellipses or quotes stitched together from several places. Log the rejection rate.
5. `scripts/verify-quotes.ts` re-checks `page.text.slice(start, end) === quote` for every row. It is documented for reviewers and run by hand (there is no CI).

### 7.4 Verdicts (`verdict.ts`, pure and tested with tables)

**Verdict per source** (from verified quotes where `as_of = current`):

| Supporting quotes | Contradicting quotes | Verdict |
|---|---|---|
| ≥ 1 | 0 | **Supports** |
| 0 | ≥ 1 | **Contradicts** |
| ≥ 1 | ≥ 1 | **Mixed** |
| 0 | 0 | **Nothing relevant** (related and past quotes are still shown) |

For a claim with `polarity = denies`, Supports and Contradicts swap.

**Overall outcome:**
1. Start with the **highest tier** of brand pages that has a verdict other than Nothing relevant.
   - All of them Supports → **Confirmed**.
   - All of them Contradicts → **Conflicting**.
   - They disagree (or one is Mixed):
     - If both pages are dated and one is more than 30 days newer, the newer page decides.
     - Otherwise the outcome is **Conflicting** with the note "brand site disagrees with itself, mark this claim".
2. **No relevant brand page, only third-party evidence → Inconclusive**, with a lean: "Leans confirmed" or "Leans conflicting". *Decision to confirm:* this keeps "Confirmed" meaning "the brand's own site says so". Cited pages are often where the model got the claim in the first place, so they're weak independent evidence.
3. **Nothing anywhere → Inconclusive.** If related quotes have hints, show a lean (bonus).
4. **Generated explanation sentence**, built from a template, not by an LLM. For example: *"Contradicted by neon.com/pricing (pricing page, current). Supported only by neon.com/blog/… (blog, 2024, past)."*

### 7.5 Needs update (`needs-update.ts`)
1. **Work out the truth for the proposition:**
   - The user's mark if there is one (bonus).
   - Otherwise the side that won at the deciding tier.
   - If there's no truth (inconsistent site with no mark, or only third-party evidence), **flag nothing**.
2. **Flag every brand page that has a `current` quote disagreeing with the truth.** Each flag records:
   - the wrong quote,
   - the authoritative quote it conflicts with,
   - the affected claims,
   - how many mentions they have.
3. **Never flag:**
   - quotes marked past (a 2024 announcement isn't wrong),
   - third-party pages,
   - pages at the deciding tier when they disagree among themselves.

### 7.6 User marks (bonus)
- Buttons on each claim: Accurate / Inaccurate.
- The claim page then shows the result relative to the mark:
  - "Evidence agrees with your mark", or
  - "Evidence disagrees: these pages say otherwise".
- The mark becomes the truth for "Needs update" and for the score (§8).

---

## 8. Accuracy score and cost

**Accuracy score** = mentions of confirmed claims ÷ all claim mentions.
- A mention is one answer making one claim.
- Counting mentions means a wrong claim repeated by every model weighs more than one said once.
- Inconclusive claims stay in the denominator, as the spec says.
- A user mark, if present, replaces the evidence outcome.
- Shown overall and **per model**.

Two companion numbers, both defined in the README:
- **Verifiable accuracy** = confirmed ÷ (confirmed + conflicting).
- **Coverage** = (confirmed + conflicting) ÷ all.

These separate "the model is wrong" from "we couldn't check it".

**Cost**
- Every model call writes to `llm_calls`.
- A versioned price table lives in `lib/cost.ts`, filled in from the official pricing pages when we pick the models.
- **Cost per check** = retrieval embedding, if any, plus the judge call for that proposition.
- The UI also shows totals per batch and per step: answers (including web-search fees), extraction, grouping, judging.

---

## 9. UI

1. **Projects:** list, create and edit (name, website, aliases with a case-sensitive toggle, competitors).
2. **Overview:**
   - Tiles: visibility per model, accuracy score overall and per model, claims by outcome, Needs update count, cost of the last batch.
   - "Run all" button with job progress.
3. **Prompts:** add, edit and delete inline, plus a matrix showing which model mentioned the brand for each prompt.
4. **Runs:**
   - Grid of batch × prompt × model. Each cell shows ✓, ✗ or an error.
   - Answer view: brand mentions highlighted, claim spans highlighted, citations listed.
5. **Claims:**
   - Grouped by topic and attribute. Columns: statement, count (per model), outcome badge or lean, mark buttons.
   - Filter by outcome.
6. **Claim detail:**
   - The variants as each model worded them, with links to the answers.
   - Table of sources: page, type, tier, date, verdict.
   - Quotes coloured by stance, with a past badge and an "open on page" link that uses `#:~:text=`.
   - Outcome and explanation, check history (bonus), and cost.
7. **Sources:**
   - Crawled pages with type, date, fetch status, word count and quote count.
   - A **page viewer** showing the stored text with every quote highlighted, so a reviewer can see each quote really is in the page.
   - **Needs update** tab.

---

## 10. Testing and evaluation

- **Unit tests (no keys):**
  - normalize / verify-quote, including the number guard and offset round-trips
  - sentences and chunks
  - html-to-text on saved Neon-style HTML fixtures
  - mentions (Neon vs. neon)
  - page-type and date extraction
  - verdict, authority, needs-update and score as truth tables
  - cost calculation
  - citation normalization
- **LLM steps (no keys):** recorded model outputs replayed through the Zod schemas and the checks after each call. A fake provider tests "one model fails, the rest are kept".
- **Gold set (keys needed):** about 25 Neon claims labelled by hand (by you, since you know Neon) with the expected outcome and deciding page. `npm run eval` reports:
  - how many extracted claims are atomic and checkable,
  - how often our outcome matches the label,
  - the quote rejection and repair rates.

  The numbers go in the README.
- **One Playwright smoke test:** create a project, add a prompt, open the claim page.

---

## 11. Build order

| # | Phase | Needs keys? |
|---|---|---|
| 0 | Scaffold: Next 16, Tailwind, Drizzle, local Postgres, docker-compose, `.env.example`, Vitest. Confirm AI SDK v7 APIs. | No |
| 1 | Schema, projects and prompts editing, seed script | No |
| 2 | Text utils: normalize, sentences, chunks, **verify-quote** | No |
| 3 | Crawler: robots, sitemap, fetch, html-to-text, dates, page types, chunks | No (needs neon.com allowed) |
| 4 | Rules: verdict, authority, needs-update, score, cost (pure functions + tests) | No |
| 5 | Provider layer + run-prompts + mentions + visibility UI | Real runs need keys; the fake provider works without |
| 6 | Extraction + grouping | Yes |
| 7 | Retrieval + judge + verification wired to rules, claim pages, sources and page viewer | Yes (retrieval itself: no) |
| 8 | Overview dashboard, cost UI | No |
| 9 | Bonus: marks, opposites (in the schema from day 1), leans, schedule + check history | Partly |
| 10 | Real Neon run, gold-set eval, prompt tuning, screenshots or recording, README | Yes |

Phases 0–4 and 8 can start now.

---

## 12. Open decisions

1. Third-party-only evidence gives **Inconclusive with a lean** rather than Confirmed (§7.4).
2. User marks replace the evidence outcome in the score (§8).
3. Answers are generated with no system prompt (§4.1).
4. No pgvector: JS cosine + `pg_trgm` at this scale (§1).
5. Repository name `mini-promptwatch`, pushed to your GitHub when ready.

## 13. Known limits (start of the README list)
- Jobs run in the app process with no queue or durability.
- API answers stand in for what users see in the apps; the assignment allows this.
- Pages rendered in the browser need the Playwright fallback.
- Cited pages on hosts this environment blocks are recorded as not fetched.
- Page type comes from URL rules, which can be wrong; it can be edited in the UI.
- Claims are only as good as the extraction model; the gold set measures this.
