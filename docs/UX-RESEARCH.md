# Dashboard and workflow: UX research and recommendations

Status: research notes, 26 Nov 2026. Everything in section 5 is implemented; section 6 lists what is still left.

## 1. The job the user is hiring the app for

A marketer at a brand asks three questions, in this order:

1. **Are we visible?** Do AI engines mention us, and how often compared to competitors?
2. **Is what they say true?** Which claims are confirmed, contradicted or unverifiable?
3. **What do I fix?** Which page on our own site causes a wrong or stale answer?

Every screen should help answer one of these, and the app should move the user from 1 to 3. Right now the Overview opens with accuracy tiles and spends equal space on cost, so it reads as a report, not a to-do list.

## 2. What the GEO tools do (competitors and Promptwatch itself)

| Tool | Pattern worth copying |
|---|---|
| **Promptwatch** | Prompt tracking with share of voice, a citations view you can search and filter by prompt tag, crawler logs. Users think in prompts and tags. |
| **Peec AI** | One Overview hub with visibility, position, sentiment and share of voice. Deeper work lives in separate sections. Reviewers praise it for fast setup and clear UX. |
| **Profound** | Configurable dashboards (visibility score, share of voice, average position, citation rank), a share-of-voice donut plus rank table, PDF export and public share links. |

**Takeaway:** all three lead with visibility and share of voice. None of them is known for fact-checking. That makes the claim check, with quotes and "Needs update", this project's point of difference, so the UI should make it the most prominent thing on screen.

## 3. What good design systems and product teams agree on

- **Glanceable first screen** (Stephen Few): a dashboard should tell you at a glance whether you need to act, ideally on one screen.
- **Most important at top left**, one consistent colour scheme, no clutter (Carbon, Elastic EUI, general dashboard guidance).
- **Encode numbers as length and position**, not area or angle (NN/g on preattentive processing). Use bars and dot plots, and avoid donuts and gauges for anything people need to compare.
- **Table-first, charts only where a shape matters** (Stripe and Linear style). Sparklines inline in tables for trends.
- **Status first** (Linear): show whether something is blocked, done or open before its title.
- **Colour means something** (Vercel/Geist): a mostly neutral UI where colour appears only for status.
- **Sparse chrome, dense content**; secondary actions appear on hover (progressive disclosure).
- **Triage states** (Sentry): Open → Resolved, plus Ignore/Archive that comes back automatically if things get worse; regressions reopen on their own.
- **Accessible charts** (GitHub Primer): axis labels at 4.5:1 contrast, axes at 3:1, a table view behind every chart, a legend when there is more than one series.
- **Empty, loading and error states are different things** (Primer): say why something is empty, give loading labels that name the step ("Checking 42 claims…"), and don't hide errors.
- **Evidence next to the claim** (fact-checking research such as Facts&Evidence and CANote): each claim gets an evidence panel with sources you can click, and the user can include or exclude source types. How a verdict is presented matters as much as how accurate it is.

## 4. Recommendations for this app

### 4.1 Navigation follows the workflow

Today: Overview · Prompts · Runs · Claims · Sources · Settings.

Proposed: **Overview · Answers · Claims · Fixes · Sources · Settings**

- **Answers** merges Prompts and Runs into one prompt × model matrix (rows = prompts, columns = models, cell = mentioned / not mentioned / error). Click a cell to open the answer in a side panel.
- **Fixes** (since renamed **Needs update**, the assignment's term) promotes "Needs update" out of a Sources tab. It is the deliverable a marketer actually acts on.
- Cost moves into Settings → Usage, keeping a small "last run $0.42" line in the run bar.

### 4.2 Overview: three rows that answer the three questions

```
┌ Run bar: [Run all]  last run 2h ago · 4 models · $0.42   ● Extracting claims 12/40 ┐
│                                                                                    │
│ 1 VISIBLE?   Mention rate 62% ▲8   Share of voice 31% (#2 of 5)   per-model bars   │
│ 2 TRUE?      Accuracy 78%  ▓▓▓▓▓▓▓░░  confirmed · contradicted · inconclusive      │
│ 3 FIX        3 pages need an update →   top 3 listed with the claim they cause     │
└────────────────────────────────────────────────────────────────────────────────────┘
```

- Use one stacked bar for claim outcomes instead of separate numbers, so the mix reads at a glance.
- Show a delta against the previous batch on every headline number once there are two batches, plus a sparkline. A single number without a trend doesn't tell the user whether to act.
- The Fix row is a short list, not a count, with a link per item that opens the evidence.

### 4.3 Claims becomes a triage queue

- Columns: **status badge first**, then statement, models that said it (small chips), mentions count, deciding source.
- Default filter: "Needs review" (contradicted plus inconclusive with a lean), sorted by how many models repeat it. Most-repeated wrong claims first.
- Review states: *Open → Accepted / Marked wrong / Ignored*. An ignored claim comes back if a new batch changes its outcome, the way Sentry reopens regressions.
- Keyboard: `j`/`k` to move, `c` confirm, `x` wrong, `i` ignore, `Enter` opens detail. That's cheap to build and feels Linear-like. *Built: `j`/`k`, `Enter`, `a` accurate, `x` inaccurate, `Esc` closes the panel; ignore is not built.*
- Group by attribute ("Launch plan price") so disagreements between models show as one row with a "models disagree" badge.

### 4.4 Claim detail: claim left, evidence right

- Left: the outcome and the template-generated explanation sentence (already in the plan), the model wordings, and the mark buttons.
- Right: the source page text with the quote highlighted and scrolled into view, plus page type, tier, date and an "open on site" link (`#:~:text=`).
- Source-type toggles (pricing / docs / blog / third party) let the user see why a lean changes. That also shows *why* third-party-only evidence is capped at "Inconclusive".

### 4.5 Visual system

- Keep the neutral token palette in `globals.css`. Add **one semantic set** used everywhere and only for outcomes: confirmed (green), contradicted (red), inconclusive or leaning (amber), not checked (neutral). Give each a text label and an icon too, never colour alone.
- Model identity: neutral chips with the provider name, not brand colours. That avoids a rainbow fighting with the outcome colours.
- Numbers: tabular figures (`font-variant-numeric: tabular-nums`), right-aligned in tables.
- Density: 13–14px table text and compact rows. Row actions such as mark buttons appear on hover and on focus.

### 4.6 States and feedback

- The run bar shows the current step and progress ("Fetching evidence 8/20 pages") and keeps it visible on every tab. `JobStatus` already exists, so it needs a clearer label and a progress bar.
- Empty states should name the cause and the fix: "No answer model configured: add `ANTHROPIC_API_KEY` to `.env` and restart." For a first run: "Run all to get the first answers (about 2 min, about $0.40)."
- Partial failure: if one model errors, show the cell as an error with the message on hover, and keep the rest. That matches the pipeline's "keep the rest" behaviour.

## 5. Priority if time is short

1. Overview reorder into the three questions, with the Fix list (biggest effect for the demo).
2. Claims as a triage queue with status first and a "Needs review" default filter.
3. Claim detail split view with the highlighted quote.
4. Semantic outcome colours and labels, used consistently.
5. Answers matrix merging Prompts and Runs.
6. Trends and deltas (they only matter once there are several batches).

## 6. Still to do

Built so far: the Overview in three questions with a trend line and change since the previous run; Claims as a review queue with keyboard keys; claim detail as a split view; navigation in workflow order (Overview · Answers · Claims · Fixes · Sources · Settings, with the current tab marked); Answers as one prompt × model grid; a Fixes page; one outcome colour set; tabular numbers in all tables.

Left, roughly in order of value:

1. **Ignore / snooze a claim.** A third review state that comes back on its own if a later batch changes the outcome (Sentry's archive). Needs a column on `user_marks` (or a new table) and a migration.
2. **Accuracy trend.** The trend only covers mention rate. Accuracy per batch needs claim mentions grouped by the batch of their run, plus a small query.
3. **Share of voice by model and over time.** Today it is one list for the last batch.
4. **Prompt tags and filters.** Promptwatch filters by prompt tag; tags would let the Overview and Answers be cut by topic (pricing, features, comparisons). Needs a schema change.
5. **Row actions on hover.** Run / Edit / Delete on Answers and the mark buttons on Claims are always visible; hiding them until hover or focus would calm the tables (keep them visible on touch screens).
6. **Readable run progress on every tab.** `JobStatus` shows the job kind and a bar; naming the step in words ("Fetching evidence 8/20 pages") needs the pipeline to write a friendlier `message`.
7. **Table view and CSV behind each chart** (Primer). The bars are already next to their numbers, so this is mostly an export button.
8. **Dark mode pass.** Tokens exist and the outcome colours have dark variants, but no screen has been checked in dark mode.
9. **Answer view.** Not touched yet: brand mentions and claim spans are highlighted, but it could reuse the evidence split layout (answer left, claims and outcomes right).
10. **README.** Describe the new tabs (Answers, Needs update) and the Claims keyboard keys.

## Sources

- Promptwatch: https://promptwatch.com, https://promptwatch.com/prompt-tracking, https://promptwatch.com/changelog
- Peec AI: https://peec.ai/product/ai-visibility, https://docs.peec.ai/understanding-your-performance
- Profound: https://www.tryprofound.com/features/answer-engine-insights/aeo-dashboard
- Carbon dashboards: https://carbondesignsystem.com/data-visualization/dashboards
- Elastic EUI: https://eui.elastic.co/docs/dataviz/dashboard-good-practices/
- GitHub Primer: https://primer.style/ui-patterns/data-visualization, https://primer.style/ui-patterns/empty-states, https://primer.style/ui-patterns/loading/
- NN/g preattentive processing: https://www.nngroup.com/articles/dashboards-preattentive/
- Stephen Few, "Why most dashboards fail": https://blogs.ischool.berkeley.edu/i247s13/files/2013/02/WhyMostDashboardsFail.pdf
- Sentry issue states: https://docs.sentry.io/product/issues/states-triage/, https://docs.sentry.io/product/issues/inbox/
- Facts&Evidence: https://arxiv.org/html/2503.14797v1
- Dashboard examples (Linear, Stripe, Vercel; secondary source): https://adminlte.io/blog/25-best-dashboard-design-examples-for-2026-real-products-principles/
