# Spot check: 10 Netlify verdicts against the live pages

27 Nov 2026. I opened each claim's deciding page (or, for Inconclusive claims, the page that should have decided it) on the live site and read the sentence in context, the way a reviewer would. Nothing in the data was changed. The judge was Claude Sonnet 5.5 with prompt `judge-v2`.

**Result:** 7 of 10 outcomes hold up. One is wrong: the AI Gateway rate limits claim is marked Conflicting, but the claim is true. Two "leans confirmed" claims are true and should be Confirmed, but the page that settles them wasn't among the 10 pages the judge was given. The third "leans confirmed" claim is true, but it describes a past price, and past statements are never counted.

| Claim | Outcome | Deciding page | Holds up? | Note |
|---|---|---|---|---|
| Netlify's Pro plan costs $20 per month for unlimited members | Confirmed | netlify.com/pricing/pro-vs-free (pricing, tier 1) | Yes | "…starting at $20/month", and the same page says "unlimited seats, with no additional per-seat charges". |
| Netlify bandwidth costs 20 credits per GB | Confirmed | netlify.com/pricing (pricing, tier 1) | Yes | The pricing table lists "Bandwidth 1 GB, 20 credits per GB". |
| Netlify has built-in split testing (A/B testing) | Confirmed | docs.netlify.com/build/edge-functions/limits (docs, tier 1) | Yes, weakly | It's decided by an incidental sentence: "If a site has Netlify's Split Testing enabled, requests to that site will not execute edge functions." That's true, but it's not the page you'd choose. |
| Netlify's Pro plan costs around $19 per user per month | Conflicting | netlify.com/pricing/pro-vs-free (pricing, tier 1) | Yes | $19 per member was the legacy Pro price. Pro is now "starting at $20/month" with unlimited seats. |
| Netlify's free tier allows unlimited team members | Conflicting | docs.netlify.com/…/credit-based-pricing-plans (docs, tier 1) | Yes | The pricing page says "Limited to 1 free member" and "If you have a Free or Personal plan, you cannot add any additional team member seats." |
| Every Netlify deploy is immutable and kept | Conflicting | netlify.com/pricing (pricing, tier 1) | Mostly | Deploys are immutable, but "kept" isn't true on every plan: "Preserve deploys older than 90 days" is listed as Enterprise-only. The claim mixes a true half with a false half. |
| Netlify AI Gateway includes built-in rate limits | Conflicting | docs.netlify.com/…/credit-based-pricing-plans (docs, tier 1) | **No** | The quotes are about the *AI credit usage limit* not applying to AI Gateway, which is a different thing from rate limits. Netlify's AI Gateway docs have a "Rate limits" section and describe "built-in security, usage analytics, and rate limiting". The judge mixed up a usage cap with rate limiting, and the AI Gateway docs page wasn't among the pages it was shown. |
| Under Netlify's credit-based model, each production deploy costs 15 credits | Inconclusive, leans confirmed | none (pricing page only "related") | True, should be Confirmed | Both netlify.com/pricing and docs.netlify.com/…/how-credits-work say "15 credits each". The judge only got a generic sentence from the pricing page, so this is a retrieval miss. |
| Netlify Edge Functions are based on Deno | Inconclusive, leans confirmed | none | True, should be Confirmed | docs.netlify.com/build/edge-functions/overview says "a secure runtime based on Deno". That page wasn't fetched: the crawler's page budget went to billing pages. |
| Netlify's previous bandwidth rate was 10 credits per GB | Inconclusive, leans confirmed | none | True, but can't be Confirmed by design | The 14 Apr 2026 changelog says "Bandwidth 10 credits per GB → 20 credits per GB". The judge correctly labelled it *past*, and past statements never count, so a claim *about* the past can only ever lean. |

## What this suggests

- **Retrieval is the weakest link, not the labels.** Two of the misses are pages the judge never saw, and the wrong Conflicting partly comes from that too. Raising the page budget for docs hosts, or crawling pages that match a claim's subject ("AI Gateway", "Edge Functions"), would help more than prompt changes.
- **Usage limits and rate limits get confused.** A one-line judge rule could say that a usage or spend limit is not a rate limit. That would need a re-check of the claim to confirm.
- **Claims about the past.** A claim that says "previously…" could be checked against past statements instead of current ones. That's a small change to the verdict rules, and I haven't made it.

## After claim-driven discovery (28 Nov 2026)

`npm run pipeline -- Netlify recheck-weak --inconclusive-and-single-conflicting --yes --max-usd=2` re-checked 72 claims: those that were Inconclusive, or Conflicting on a single page. Each got up to 5 brand pages whose URL or title matched its key terms, and the pass fetched 40 new pages, 34 of them docs. It cost $1.44 against an estimate of $1.66. The same 10 claims, after the pass:

| Claim | Before | After | Deciding page now | Holds up now? | Note |
|---|---|---|---|---|---|
| Pro costs $20 per month for unlimited members | Confirmed | Confirmed (not re-checked) | netlify.com/pricing/pro-vs-free | Yes | Unchanged. |
| Bandwidth costs 20 credits per GB | Confirmed | Confirmed (not re-checked) | netlify.com/pricing | Yes | Unchanged. |
| Built-in split testing | Confirmed | Confirmed (not re-checked) | docs.netlify.com/build/edge-functions/limits | Yes, weakly | Unchanged. |
| Pro is about $19 per user per month | Conflicting | Conflicting (not re-checked) | netlify.com/pricing/pro-vs-free | Yes | Unchanged. |
| Free tier allows unlimited team members | Conflicting | Conflicting (not re-checked) | docs.netlify.com/…/credit-based-pricing-plans | Yes | Unchanged. |
| Every deploy is immutable and kept | Conflicting | Inconclusive, leans confirmed | none (third party only) | Debatable | It was in the pass as "Conflicting on one page". The 5 new deploy docs pushed netlify.com/pricing (the Enterprise-only "preserve deploys older than 90 days" row) out of the judge's 10 pages, so only netguru.com was quoted. The claim is half true either way. |
| AI Gateway includes built-in rate limits | Conflicting | Conflicting (not re-checked) | docs.netlify.com/…/credit-based-pricing-plans | **No** | It wasn't in the pass: four docs pages contradict it, so it doesn't count as weak. The pass fetched docs.netlify.com/…/rate-limiting for another claim, but that page covers site rate limiting, not AI Gateway, and this claim wasn't re-checked. It needs a mark or a single re-check. |
| Each production deploy costs 15 credits | Leans confirmed | **Confirmed** | docs.netlify.com/…/credit-based-pricing-plans | **Yes, fixed** | "Production deploys consume 15 credits." |
| Edge Functions are based on Deno | Leans confirmed | **Confirmed** | docs.netlify.com/build/edge-functions/overview (new) | **Yes, fixed** | "…a secure runtime based on Deno…". The page was found by discovery. |
| Previous bandwidth rate was 10 credits per GB | Leans confirmed | Inconclusive, leans conflicting | none | **No, worse** | The 14 Apr 2026 changelog ("Bandwidth 10 credits per GB → 20 credits per GB") didn't make the judge's 10 pages this time, so nothing past-tense supported it. |

**Result:** still 7 of 10, but a different 7. Discovery fixed both retrieval misses. It also showed a new failure: the up-to-5 discovered pages take slots ahead of everything else, so a page that had settled a claim before can be pushed out.

**Suggested follow-up (not done):**
- When re-checking a claim, always include the pages that carried its previous check's verdict. Give the discovered pages only the slots that are left.
- Let `recheck-weak` take a list of claim IDs, so a claim like AI Gateway can be re-checked on its own.

## After the "keep earlier evidence" fix (28 Nov 2026)

A re-check now always puts the pages that carried supports or contradicts quotes in the claim's last 3 checks in front of the judge first, along with the chunks that hold those quotes. Extra evidence URLs come next, then discovered pages in the slots left. I re-checked the three claims that were still wrong or had got worse with `recheck-weak --claims=… --yes --max-usd=0.25`. It cost **$0.059**, and discovery fetched 10 new pages.

| Claim | Before the fix | Now | Deciding page | Quote | Holds up? |
|---|---|---|---|---|---|
| AI Gateway includes built-in rate limits | Conflicting (wrong) | **Confirmed** | docs.netlify.com/build/ai-gateway/overview (docs, tier 1, found by discovery) | "Netlify applies rate limits for your team's usage of the AI Gateway, across all of your team's projects." and "The rate limit is per minute and differs by plan…" | **Yes, fixed** |
| Previous bandwidth rate was 10 credits per GB | Leans conflicting (worse) | Inconclusive, **leans confirmed** | none (only past statements) | changelog 2026-04-14, past, supports: "Bandwidth \| 10 credits per GB \| 20 credits per GB" | **Yes** (as far as the rules allow: claims about the past can only lean) |
| Every deploy is immutable and kept | Leans confirmed (third party only) | **Conflicting** | docs.netlify.com/deploy/deploy-notifications (docs, tier 1) | "Deploy deleted: event emitted when a deploy is manually deleted." The pricing row is also back, labelled contradicts: "Preserve deploys older than 90 days … Not included … Retention policies up to 365 days" | Mostly, as on the first pass: the claim is half true |

**Result: 10 of 10 hold up**, counting the same way as the first pass: "deploys kept" is half true, and the past-rate claim can only lean.
