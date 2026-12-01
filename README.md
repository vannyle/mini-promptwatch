# Mini Promptwatch

Track what AI assistants say about a brand, then check whether it is true against the brand's own website.

**Stack:** TypeScript, Next.js 16, Postgres 16 with Drizzle, the Vercel AI SDK for every model call, Zod for every structured output, Vitest and Playwright.

![Overview of the Netlify project](docs/screenshots/14-overview-top.png)

## Start here

Needs Docker with Compose v2.20 or later. The first build takes a few minutes.

```bash
cp .env.example .env      # no keys needed to browse
docker compose up --build # then open http://localhost:3000
```

This starts Postgres and the app, and loads the demo data from real runs on four brands: **Netlify** (the showcase below), **Neon**, **Resend** and **RevenueCat** (prompts only). API keys are only needed to run new checks: add one to `.env` and press **Run → Full check** (it shows the estimated cost first). Port 3000 taken? `APP_PORT=3001 docker compose up --build`.

A 5-minute tour:

1. **Netlify → Overview:** visibility per model, accuracy and what needs fixing.
2. **Claims → Conflicting → "Netlify's free Starter plan includes 300 build minutes per month":** the verdict per source and the verified quotes that decide it.
3. **Needs update:** Netlify's own blog post that still states the old free plan, and what is correct instead.
4. Open the page from there: the stored page text with every quote highlighted.

Running without Docker, all keys and commands: [`docs/REFERENCE.md`](docs/REFERENCE.md).

## Results: Netlify

One real run on 27 Nov 2026: **10 prompts × 2 models**, Claude Sonnet 5.5 with web search and Gemini 3.5 Flash Lite without. Claude Sonnet 5.5 did the fact check.

| | |
|---|---|
| Claims | **142**: 76 Confirmed, 21 Conflicting, 45 Inconclusive, as the Claims tabs show them with the 10 claims marked by hand (evidence alone: 75, 20, 47) |
| Accuracy | **59%** of 210 claim mentions confirmed (Claude 69%, Gemini 46%), including 10 claims marked by hand |
| Market | Netlify **#1 of 6** brands, 40% share of voice, named in 20 of 20 answers |
| Needs update | **1 page, 4 wrong facts**: the 2024 blog post "Introducing Netlify's Free plan" still lists 100 GB bandwidth and 300 build minutes; the pricing page and docs now say 300 credits a month |
| Cost | **$6.74** in total, **$0.022 per claim checked** |
| Hand check | 10 of 10 verdicts hold up against the live pages ([`docs/SPOT-CHECK.md`](docs/SPOT-CHECK.md)) |

**Web search matters more than the model.** Gemini, without search, answered from older training data ("300 build minutes") and had 10 of 25 claims Conflicting in the first round. Claude searched the web and had 5 of 39.

**Claims**: a review queue; a claim opens with its verdict and the verified quotes from Netlify's own pages.

![Claims with a Conflicting claim open](docs/screenshots/13-claim-panel.png)

**Needs update**: the page to fix, the sentence to change and what is correct instead.

![Needs update](docs/screenshots/06-needs-update.png)

**Page viewer**: the stored page text with every quote highlighted; the out-of-date sentence is underlined in red.

![Page viewer](docs/screenshots/07-page-viewer-quote.png)

More: [full overview](docs/screenshots/01-overview.png) · [answers](docs/screenshots/02-answers.png) · [market](docs/screenshots/03-market.png) · [claim page](docs/screenshots/05-claim-conflicting.png) · [cost by step](docs/screenshots/08-cost.png) · [phone](docs/screenshots/09-needs-update-phone.png) · [⌘K menu](docs/screenshots/10-command-menu.png) · [projects](docs/screenshots/11-projects.png) · [cited sources](docs/screenshots/12-cited-sources.png)

## Architecture

```mermaid
flowchart TD
    subgraph SETUP["Set up"]
        A["Create project<br/>brand, website, aliases, competitors"]
        B["Add prompts<br/>questions a buyer would ask"]
        A --> B
    end

    subgraph TRACK["Tracker and claims"]
        C["Run prompts<br/>each prompt x each model<br/>run-prompts.ts"]:::model
        D["Detect mentions<br/>visibility, share of voice<br/>mentions.ts"]
        E["Extract claims<br/>one fact per claim<br/>extract-claims.ts"]:::model
        F["Group claims<br/>same, opposite or new<br/>group-claims.ts"]:::model
        C --> D --> E --> F
    end

    subgraph EVID["Evidence"]
        G["Crawl pages<br/>sitemap + cited URLs<br/>crawl-pages.ts"]
        H["Text and chunks<br/>HTML to text, 5-sentence chunks<br/>html-to-text.ts, chunks.ts"]
        I["Retrieve<br/>full-text search, 10 pages, 3 chunks each<br/>retrieve.ts"]
        G --> H --> I
    end

    subgraph CHECK["The check"]
        J["Judge call<br/>quotes + labels only<br/>judge-claims.ts"]:::model
        K["Verify quotes<br/>exact, tidied, near match<br/>verify-quote.ts"]
        L["Verdict per page<br/>supports, contradicts, mixed"]
        M["Outcome per claim<br/>Confirmed, Conflicting, Inconclusive<br/>verdict.ts"]
        J --> K --> L --> M
    end

    subgraph ACT["Act"]
        N["Needs update<br/>brand pages that are now wrong<br/>needs-update.ts"]
        O["Accuracy score<br/>confirmed mentions / all mentions<br/>score.ts"]
        P["User marks a claim<br/>Accurate or Inaccurate"]
    end

    B --> C
    F -- "facts to check" --> I
    B -. "website" .-> G
    C -. "cited URLs" .-> G
    I -- "excerpts" --> J
    K -. "rejected quotes are dropped" .-> X(("discard"))
    M --> N
    M --> O
    P -. "overrides the outcome" .-> N
    P -. "overrides the outcome" .-> O

    classDef model fill:#e5edfc,stroke:#1f5fd1,stroke-width:2px,color:#16202e;
```

Blue boxes call a model; everything else is plain code.

Every step stores its results, so one model failing never loses the others and a re-run never duplicates data. Every model call goes through one wrapper (`src/lib/llm/call.ts`) that validates the output with Zod, retries, and logs tokens and cost.

## How claims, evidence and verdicts work

- **Claims:** one checkable fact each ("Pro costs $19/month"), not opinions. The same fact in other words or from another model is grouped and counted. "Has no free plan" is the opposite of "has a free plan", so it gets the inverse outcome.
- **Evidence:** the judge sees up to 10 pages per claim, found by full-text search: the brand's own pages first (pricing, docs, product, blog), then pages the answers cited.
- **Quotes are verified in code.** The model proposes quotes; code finds each one in the stored page text and stores `page.text.slice(start, end)`, never the model's string. A quote with any changed word or number is rejected. `npm run verify-quotes` re-checks all of them.
- **Verdict per source:** supports → Supports, contradicts → Contradicts, both → Mixed, none → Nothing relevant.
- **Outcome per claim:** the most authoritative pages decide (pricing, legal and docs over product pages, over blog posts). All support → **Confirmed**, all contradict → **Conflicting**, otherwise **Inconclusive**, often with a lean ("leans confirmed"). Pages from other sites alone can only give a lean, so Confirmed always means the brand's own site says so.
- **Needs update:** brand pages that state the opposite of the deciding page (or of your mark), now, not in the past.
- **Your mark** (Accurate / Inaccurate) replaces the evidence outcome.

## Accuracy score

**Accuracy = mentions of confirmed claims ÷ all claim mentions.** A mention is one answer making one claim, so a wrong fact repeated by every model weighs more. Inconclusive claims stay in the total. Shown overall and per model, with two helpers: *verifiable accuracy* (confirmed ÷ confirmed + conflicting) and *coverage* (share of mentions we could decide).

## Cost per check

Every model call is logged with tokens and cost (prices in `src/lib/cost.ts`). Netlify: answers $0.78, claim extraction $0.35, grouping $0.75, checking $4.85, so **$0.022 per claim checked**. Each claim page shows the cost of its checks; the Overview shows cost by step.

## Known limits

- API answers stand in for what people see in the ChatGPT, Claude or Gemini apps.
- Jobs run inside the app process: a restart stops a running job.
- Pages that only render in the browser are flagged, not read.
- The judge sees at most 10 pages per claim, so a claim whose deciding page wasn't found stays Inconclusive.
- Some true facts only "lean confirmed" and need a mark to count as confirmed.
- No sign-in: it is a local, single-user app.

The full list and the design decisions are in [`docs/REFERENCE.md`](docs/REFERENCE.md).

## What I skipped

- OpenAI and Perplexity are wired in, but the demo ran on Claude and Gemini only (the keys I had).
- No browser rendering of pages, no job queue, no accounts.
- Reading the Markdown version that some sites serve to AI agents (see below).

## With another week

1. **Claim quality:** a larger hand-labelled set across several brands, to measure extraction and verdicts.
2. **Rendered pages:** a Playwright fallback for pages that need a browser.
3. **Durable jobs:** a queue with retries per step.
4. **Read what AI agents read:** Neon and Netlify serve a Markdown version of their pages to AI agents. Netlify's pricing page is 2.6 KB of clean Markdown against 17.6 KB of text from the HTML, which gives the judge cleaner evidence. Next to it, an "AI readiness" check per brand (Markdown served, `llms.txt`, bots allowed).
5. **Snooze a claim** until its outcome changes, and "new since last run" on the Overview.
