import { describe, expect, it } from "vitest";
import { judgeSchema } from "@/lib/llm/schemas";
import { JUDGE_PROMPT_VERSION, JUDGE_SYSTEM, judgePrompt } from "@/lib/llm/prompts/judge";
import { decideOutcome, sourceVerdict, type QuoteLike, type SourceInput } from "@/lib/verdict";
import { needsUpdate, propositionTruth } from "@/lib/needs-update";

describe("judge prompt v2", () => {
  it("is versioned so checks record which rules labelled them", () => expect(JUDGE_PROMPT_VERSION).toBe("judge-v2"));

  it("says a range or maximum does not contradict a minimum or default", () =>
    expect(JUDGE_SYSTEM).toMatch(/range, maximum or "up to" value does not contradict a stated minimum, default/));

  it("labels sentences describing a change as past, present-tense plan facts as current", () => {
    expect(JUDGE_SYSTEM).toMatch(/"past": the sentence itself describes an earlier state or a change/);
    expect(JUDGE_SYSTEM).toMatch(/instead of A you now get B/);
    expect(JUDGE_SYSTEM).toMatch(/plan facts stated in the present tense inside an announcement/);
    expect(JUDGE_SYSTEM).not.toMatch(/dated\s+announcement describing a change/);
  });

  it("gives the judge each page's type, brand flag and date", () => {
    const text = judgePrompt("Netlify's Free plan includes 300 build minutes per month", [
      { ref: "P1", url: "https://www.netlify.com/blog/introducing-netlify-free-plan/", pageType: "blog", date: "2024-11-12", isBrand: true, excerpts: ["Each month receives 100 GB bandwidth, 300 build minutes."] },
    ]);
    expect(text).toContain("Statement: Netlify's Free plan includes 300 build minutes per month");
    expect(text).toContain("type: blog (brand site); date: 2024-11-12");
  });
});

/**
 * The labelling path with a fake judge output: labels → page verdicts → outcome → Needs update.
 * Pages and quotes are the real Netlify and Neon cases.
 */
type FakePage = { pageId: string; url: string; pageType: string; tier: number; quotes: Array<{ id: string; stance: QuoteLike["stance"]; as_of: QuoteLike["asOf"] }> };

function run(pages: FakePage[]) {
  // What the model returns, validated by the same schema the pipeline uses.
  const output = judgeSchema.parse({
    pages: pages.map((p) => ({
      page_ref: p.pageId,
      quotes: p.quotes.map((q) => ({ text: `quote ${q.id}`, stance: q.stance, hint: "none", as_of: q.as_of, explanation: "fake" })),
    })),
  });
  const sources: SourceInput[] = pages.map((p, i) => {
    const quotes = output.pages[i].quotes.map((q) => ({ stance: q.stance, asOf: q.as_of, hint: q.hint }));
    return { pageId: p.pageId, url: p.url, pageType: p.pageType, isBrand: true, tier: p.tier, date: null, verdict: sourceVerdict(quotes), quotes };
  });
  const result = decideOutcome(sources);
  const truth = propositionTruth({ outcome: result.outcome, brandInconsistent: result.brandInconsistent, marks: [] });
  const flags = needsUpdate({
    truth: truth.truth,
    truthSource: truth.source,
    quotes: pages.flatMap((p) => p.quotes.map((q) => ({ id: q.id, pageId: p.pageId, isBrand: true, tier: p.tier, stance: q.stance, asOf: q.as_of }))),
    decidingPageId: result.decidingPageId,
    decidingTier: result.decidingTier,
    brandInconsistent: result.brandInconsistent,
  });
  return { outcome: result.outcome, flagged: flags.map((f) => f.quoteId) };
}

describe("labelling path with a fake judge", () => {
  const docs: FakePage = {
    pageId: "docs",
    url: "https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/",
    pageType: "docs",
    tier: 1,
    quotes: [{ id: "no-build-minutes", stance: "contradicts", as_of: "current" }], // "build minutes no longer calculated"
  };

  it("flags an announcement post that states old plan limits in the present tense (Netlify)", () => {
    const blog: FakePage = {
      pageId: "blog",
      url: "https://www.netlify.com/blog/introducing-netlify-free-plan/",
      pageType: "blog",
      tier: 3,
      quotes: [{ id: "each-month-300-min", stance: "supports", as_of: "current" }], // "Each month receives … 300 build minutes"
    };
    expect(run([docs, blog])).toEqual({ outcome: "conflicting", flagged: ["each-month-300-min"] });
  });

  it("does not flag a sentence that describes the change (labelled past)", () => {
    const blog: FakePage = {
      pageId: "blog",
      url: "https://neon.com/blog/new-usage-based-pricing",
      pageType: "blog",
      tier: 3,
      quotes: [{ id: "instead-of", stance: "supports", as_of: "past" }], // "Instead of 0.5 GB total, you now get …"
    };
    expect(run([docs, blog])).toEqual({ outcome: "conflicting", flagged: [] });
  });

  it("a maximum labelled related doesn't contradict the minimum; the docs tier only covers it, so nothing is flagged (Neon 1 GB RAM)", () => {
    const plans: FakePage = {
      pageId: "plans",
      url: "https://neon.com/docs/introduction/plans",
      pageType: "docs",
      tier: 1,
      quotes: [{ id: "up-to-8gb", stance: "related", as_of: "current" }], // "autoscaling up to 2 CU (≈8 GB RAM)"
    };
    const faq: FakePage = {
      pageId: "faq",
      url: "https://neon.com/faqs/free-plan-limits-and-quotas",
      pageType: "faq",
      tier: 2,
      quotes: [{ id: "025cu-1gb", stance: "supports", as_of: "current" }], // "0.25 CU (≈1 GB RAM)"
    };
    // The docs page covers the topic without settling it, so the FAQ alone only gives a lean.
    expect(run([plans, faq])).toEqual({ outcome: "inconclusive", flagged: [] });
  });
});
