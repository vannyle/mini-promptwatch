import { describe, expect, it } from "vitest";
import {
  decideOutcome,
  invertLeaning,
  invertOutcome,
  sourceVerdict,
  type QuoteLike,
  type SourceInput,
  type SourceVerdict,
} from "@/lib/verdict";
import { needsUpdate, propositionTruth, type FlagQuote } from "@/lib/needs-update";
import { effectiveOutcome, score, visibility } from "@/lib/score";
import { costUsd, sumCosts } from "@/lib/cost";

const q = (stance: QuoteLike["stance"], asOf: QuoteLike["asOf"] = "current", hint: QuoteLike["hint"] = "none") => ({
  stance,
  asOf,
  hint,
});

describe("sourceVerdict", () => {
  const table: Array<[QuoteLike[], SourceVerdict]> = [
    [[q("supports")], "supports"],
    [[q("contradicts")], "contradicts"],
    [[q("supports"), q("contradicts")], "mixed"],
    [[], "nothing_relevant"],
    [[q("related")], "nothing_relevant"],
    [[q("supports", "past")], "nothing_relevant"],
    [[q("contradicts", "past"), q("supports")], "supports"],
  ];
  it.each(table)("%j → %s", (quotes, v) => expect(sourceVerdict(quotes)).toBe(v));
});

let n = 0;
function src(p: Partial<SourceInput> & { verdict: SourceVerdict }): SourceInput {
  n++;
  return {
    pageId: p.pageId ?? `p${n}`,
    url: p.url ?? `https://neon.com/page-${n}`,
    pageType: p.pageType ?? "pricing",
    isBrand: p.isBrand ?? true,
    tier: p.tier === undefined ? 1 : p.tier,
    date: p.date ?? null,
    verdict: p.verdict,
    quotes: p.quotes ?? (p.verdict === "supports" ? [q("supports")] : p.verdict === "contradicts" ? [q("contradicts")] : []),
  };
}

describe("decideOutcome", () => {
  it("highest tier all supports → confirmed", () => {
    const r = decideOutcome([src({ pageId: "a", verdict: "supports" }), src({ verdict: "contradicts", tier: 3, pageType: "blog" })]);
    expect(r).toMatchObject({ outcome: "confirmed", decidingPageId: "a", decidingTier: 1, brandInconsistent: false });
    expect(r.explanation).toMatch(/^Supported by neon\.com\/page-\d+ \(pricing page, undated\)/);
  });

  it("highest tier all contradicts → conflicting", () => {
    expect(decideOutcome([src({ verdict: "contradicts" }), src({ verdict: "supports", tier: 2 })]).outcome).toBe(
      "conflicting",
    );
  });

  it("nothing-relevant pages don't decide the tier", () => {
    expect(decideOutcome([src({ verdict: "nothing_relevant" }), src({ verdict: "supports", tier: 2 })])).toMatchObject({
      outcome: "confirmed",
      decidingTier: 2,
    });
  });

  it("tier disagrees, undated → conflicting and inconsistent", () => {
    const r = decideOutcome([src({ verdict: "supports" }), src({ verdict: "contradicts" })]);
    expect(r).toMatchObject({ outcome: "conflicting", brandInconsistent: true, decidingPageId: null });
    expect(r.explanation).toMatch(/disagrees with itself/);
  });

  it("tier disagrees, one page more than 30 days newer → the newer page decides", () => {
    const r = decideOutcome([
      src({ pageId: "old", verdict: "contradicts", date: new Date("2025-01-01") }),
      src({ pageId: "new", verdict: "supports", date: new Date("2026-06-01") }),
    ]);
    expect(r).toMatchObject({ outcome: "confirmed", decidingPageId: "new", brandInconsistent: false });
  });

  it("tier disagrees, dates within 30 days → inconsistent", () => {
    const r = decideOutcome([
      src({ verdict: "contradicts", date: new Date("2026-05-20") }),
      src({ verdict: "supports", date: new Date("2026-06-01") }),
    ]);
    expect(r.brandInconsistent).toBe(true);
  });

  it("a mixed page at the top tier is inconsistent", () => {
    expect(decideOutcome([src({ verdict: "mixed", quotes: [q("supports"), q("contradicts")] })]).brandInconsistent).toBe(true);
  });

  it("third-party only → inconclusive with a lean", () => {
    const r = decideOutcome([
      src({ verdict: "supports", isBrand: false, tier: null }),
      src({ verdict: "supports", isBrand: false, tier: null }),
      src({ verdict: "contradicts", isBrand: false, tier: null }),
    ]);
    expect(r).toMatchObject({ outcome: "inconclusive", leaning: "leans_confirmed" });
  });

  it("third-party tie → inconclusive, no lean", () => {
    const r = decideOutcome([
      src({ verdict: "supports", isBrand: false, tier: null }),
      src({ verdict: "contradicts", isBrand: false, tier: null }),
    ]);
    expect(r).toMatchObject({ outcome: "inconclusive", leaning: null });
  });

  it("nothing anywhere → inconclusive; related hints give a lean", () => {
    expect(decideOutcome([])).toMatchObject({ outcome: "inconclusive", leaning: null });
    const r = decideOutcome([
      src({ verdict: "nothing_relevant", quotes: [q("related", "current", "toward_false"), q("related", "current", "toward_false")] }),
    ]);
    expect(r).toMatchObject({ outcome: "inconclusive", leaning: "leans_conflicting" });
  });

  it("past-only evidence is not counted", () => {
    const r = decideOutcome([src({ verdict: "nothing_relevant", quotes: [q("supports", "past")] })]);
    expect(r.outcome).toBe("inconclusive");
    expect(r.explanation).toMatch(/Only past statements/);
  });
});

describe("decideOutcome: a higher tier that covers the topic but doesn't settle it", () => {
  const related = (tier: number, pageType = "pricing") => src({ verdict: "nothing_relevant", tier, pageType, quotes: [q("related")] });
  const table: Array<[string, SourceInput[], { outcome: string; leaning: string | null; decidingTier: number | null }]> = [
    [
      "related-only tier 1 + supporting tier 3 → leans confirmed",
      [related(1), src({ verdict: "supports", tier: 3, pageType: "blog" })],
      { outcome: "inconclusive", leaning: "leans_confirmed", decidingTier: null },
    ],
    [
      "related-only tier 1 + contradicting tier 3 → leans conflicting",
      [related(1), src({ verdict: "contradicts", tier: 3, pageType: "blog" })],
      { outcome: "inconclusive", leaning: "leans_conflicting", decidingTier: null },
    ],
    [
      "no tier-1 quotes + supporting tier 2 → still Confirmed",
      [src({ verdict: "nothing_relevant", tier: 1, quotes: [] }), src({ verdict: "supports", tier: 2, pageType: "faq" })],
      { outcome: "confirmed", leaning: null, decidingTier: 2 },
    ],
    [
      "a past related quote on tier 1 doesn't block",
      [src({ verdict: "nothing_relevant", tier: 1, quotes: [q("related", "past")] }), src({ verdict: "supports", tier: 2, pageType: "faq" })],
      { outcome: "confirmed", leaning: null, decidingTier: 2 },
    ],
    [
      "related tier 1 + a deciding tier-1 page → tier 1 decides as before",
      [related(1), src({ verdict: "contradicts", tier: 1 }), src({ verdict: "supports", tier: 3, pageType: "blog" })],
      { outcome: "conflicting", leaning: null, decidingTier: 1 },
    ],
    [
      "related-only tier 1 + mixed tier 3 → inconclusive, no lean",
      [related(1), src({ verdict: "supports", tier: 3, pageType: "blog" }), src({ verdict: "contradicts", tier: 3, pageType: "changelog" })],
      { outcome: "inconclusive", leaning: null, decidingTier: null },
    ],
  ];
  it.each(table)("%s", (_name, sources, expected) => expect(decideOutcome(sources)).toMatchObject(expected));

  it("says why on the claim page", () => {
    const r = decideOutcome([related(1), src({ verdict: "supports", tier: 3, pageType: "blog", url: "https://www.netlify.com/blog/introducing-netlify-free-plan" })]);
    expect(r.explanation).toMatch(/^Pricing pages cover this topic but don't settle it; the blog page alone can't confirm it\./);
  });

  it("flags nothing on Needs update without a mark", () => {
    const r = decideOutcome([related(1), src({ verdict: "contradicts", tier: 3, pageType: "blog" })]);
    const t = propositionTruth({ outcome: r.outcome, brandInconsistent: r.brandInconsistent, marks: [] });
    expect(t.truth).toBeNull();
  });
});

describe("polarity inversion", () => {
  it("swaps confirmed and conflicting for denies", () => {
    expect(invertOutcome("confirmed", "denies")).toBe("conflicting");
    expect(invertOutcome("conflicting", "denies")).toBe("confirmed");
    expect(invertOutcome("inconclusive", "denies")).toBe("inconclusive");
    expect(invertOutcome("confirmed", "affirms")).toBe("confirmed");
    expect(invertLeaning("leans_confirmed", "denies")).toBe("leans_conflicting");
  });
});

describe("propositionTruth", () => {
  it("prefers marks, then evidence", () => {
    expect(propositionTruth({ outcome: "confirmed", brandInconsistent: false, marks: [] })).toEqual({
      truth: true,
      source: "evidence",
    });
    expect(
      propositionTruth({ outcome: "confirmed", brandInconsistent: false, marks: [{ polarity: "affirms", mark: "inaccurate" }] }),
    ).toEqual({ truth: false, source: "mark" });
    expect(
      propositionTruth({ outcome: null, brandInconsistent: false, marks: [{ polarity: "denies", mark: "accurate" }] }),
    ).toEqual({ truth: false, source: "mark" });
  });
  it("has no truth for inconsistent sites, inconclusive outcomes, or contradictory marks", () => {
    expect(propositionTruth({ outcome: "conflicting", brandInconsistent: true, marks: [] }).truth).toBeNull();
    expect(propositionTruth({ outcome: "inconclusive", brandInconsistent: false, marks: [] }).truth).toBeNull();
    expect(
      propositionTruth({
        outcome: "confirmed",
        brandInconsistent: false,
        marks: [
          { polarity: "affirms", mark: "accurate" },
          { polarity: "denies", mark: "accurate" },
        ],
      }).truth,
    ).toBeNull();
  });
});

describe("needsUpdate", () => {
  const quotes: FlagQuote[] = [
    { id: "auth", pageId: "pricing", isBrand: true, tier: 1, stance: "supports", asOf: "current" },
    { id: "wrong-blog", pageId: "blog", isBrand: true, tier: 3, stance: "contradicts", asOf: "current" },
    { id: "old-blog", pageId: "blog2", isBrand: true, tier: 3, stance: "contradicts", asOf: "past" },
    { id: "third", pageId: "review", isBrand: false, tier: null, stance: "contradicts", asOf: "current" },
  ];

  it("flags current brand quotes that disagree with the truth, never past or third-party", () => {
    const flags = needsUpdate({
      truth: true,
      truthSource: "evidence",
      quotes,
      decidingPageId: "pricing",
      decidingTier: 1,
      brandInconsistent: false,
    });
    expect(flags).toEqual([
      expect.objectContaining({ pageId: "blog", quoteId: "wrong-blog", authoritativeQuoteId: "auth" }),
    ]);
  });

  it("flags nothing without a truth", () => {
    expect(
      needsUpdate({ truth: null, truthSource: null, quotes, decidingPageId: null, decidingTier: 1, brandInconsistent: true }),
    ).toEqual([]);
  });

  it("with a mark, flags pages on the wrong side", () => {
    const flags = needsUpdate({
      truth: false,
      truthSource: "mark",
      quotes,
      decidingPageId: null,
      decidingTier: 1,
      brandInconsistent: true,
    });
    expect(flags.map((f) => f.quoteId)).toEqual(["auth"]);
  });
});

describe("score", () => {
  it("counts mentions, keeps inconclusive in the denominator, and applies marks", () => {
    const s = score([
      { model: "a", outcome: "confirmed" },
      { model: "a", outcome: "confirmed" },
      { model: "a", outcome: "conflicting" },
      { model: "b", outcome: "inconclusive" },
      { model: "b", outcome: "inconclusive", mark: "accurate" },
    ]);
    expect(s.overall).toMatchObject({ mentions: 5, confirmed: 3, conflicting: 1, inconclusive: 1 });
    expect(s.overall.accuracy).toBeCloseTo(3 / 5);
    expect(s.overall.verifiableAccuracy).toBeCloseTo(3 / 4);
    expect(s.overall.coverage).toBeCloseTo(4 / 5);
    expect(s.byModel.b.accuracy).toBeCloseTo(1 / 2);
  });
  it("has no score without mentions", () => {
    expect(score([]).overall.accuracy).toBeNull();
    expect(effectiveOutcome(null)).toBe("inconclusive");
  });
  it("visibility ignores failed runs", () => {
    expect(
      visibility([
        { ok: true, mentionsBrand: true },
        { ok: true, mentionsBrand: false },
        { ok: false, mentionsBrand: false },
      ]),
    ).toBe(0.5);
    expect(visibility([{ ok: false, mentionsBrand: true }])).toBeNull();
  });
});

describe("cost", () => {
  it("prices tokens and web searches", () => {
    expect(
      costUsd("anthropic", "claude-sonnet-5-5", { inputTokens: 1_000_000, outputTokens: 100_000, webSearchCalls: 2 }),
    ).toBeCloseTo(2 + 1 + 0.02);
  });
  it("returns null for unknown models and sums what is known", () => {
    expect(costUsd("openai", "made-up", { inputTokens: 1, outputTokens: 1 })).toBeNull();
    expect(sumCosts([0.1, null, 0.2])).toEqual({ total: 0.3, unknown: 1 });
  });
});
