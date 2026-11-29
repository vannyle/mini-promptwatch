import { describe, expect, it } from "vitest";
import { authorityPhrase, corrections, fixNotes, groupByPage, pagesAndFacts } from "@/lib/needs-update-groups";
import type { FlagRow } from "@/lib/queries";

const SENTENCE = "Generous monthly limits: Each month receives 100 GB bandwidth, 300 build minutes, …";
const flag = (p: Partial<FlagRow> & Pick<FlagRow, "flagId" | "pageId" | "quote" | "propositionId" | "mentions">): FlagRow => ({
  pageUrl: `https://www.netlify.com/${p.pageId}`,
  pageTitle: p.pageId,
  pageType: "blog",
  quoteId: `q-${p.quote.slice(0, 8)}`,
  authoritativeQuote: "Free includes 300 credits per month.",
  authoritativeUrl: "https://www.netlify.com/pricing/pro-vs-free",
  authoritativeTitle: "Pro vs free",
  authoritativePageId: "pricing",
  authoritativePageType: "pricing",
  statement: `claim ${p.propositionId}`,
  reason: "Disagrees with the authoritative page.",
  claims: [],
  ...p,
});

describe("groupByPage", () => {
  // The Netlify case: one blog sentence states two wrong facts; another page has one.
  const flags = [
    flag({ flagId: "f1", pageId: "blog", quote: SENTENCE, propositionId: "100gb", mentions: 4 }),
    flag({ flagId: "f2", pageId: "blog", quote: SENTENCE, propositionId: "300min", mentions: 3 }),
    flag({ flagId: "f3", pageId: "faq", quote: "Starter includes 300 build minutes.", propositionId: "300min", mentions: 3, pageType: "faq" }),
    flag({ flagId: "f4", pageId: "blog", quote: SENTENCE, propositionId: "100gb", mentions: 4 }), // duplicate
  ];
  const pages = groupByPage(flags);

  it("makes one card per page, most model mentions first", () => {
    expect(pages.map((p) => [p.pageId, p.facts, p.mentions])).toEqual([
      ["blog", 2, 7],
      ["faq", 1, 3],
    ]);
  });

  it("shows a sentence once, with every wrong fact it states and the deciding sentence for each", () => {
    expect(pages[0].sentences).toHaveLength(1);
    expect(pages[0].sentences[0].facts.map((f) => [f.propositionId, f.authoritativeQuote])).toEqual([
      ["100gb", "Free includes 300 credits per month."],
      ["300min", "Free includes 300 credits per month."],
    ]);
  });

  it("counts pages and facts separately", () => {
    expect(pagesAndFacts(pages)).toBe("2 pages · 3 wrong facts");
    expect(pagesAndFacts(pages.slice(0, 1))).toBe("1 page · 2 wrong facts");
    expect(pagesAndFacts([])).toBe("0 pages · 0 wrong facts");
  });
});

describe("corrections and fix notes", () => {
  const pages = groupByPage([
    flag({ flagId: "f1", pageId: "blog", quote: SENTENCE, propositionId: "100gb", mentions: 4 }),
    flag({
      flagId: "f2",
      pageId: "blog",
      quote: SENTENCE,
      propositionId: "300min",
      mentions: 3,
      authoritativeQuote: "Monthly credit allotment, such as 300 credits for the free plan.",
      authoritativeUrl: "https://docs.netlify.com/plans",
      authoritativeTitle: "Credit based pricing plans",
      authoritativePageType: "docs",
    }),
    flag({ flagId: "f3", pageId: "blog", quote: SENTENCE, propositionId: "1m", mentions: 1 }),
    flag({ flagId: "f5", pageId: "blog", quote: SENTENCE, propositionId: "marked", mentions: 1, authoritativeQuote: null, authoritativeUrl: null, authoritativeTitle: null, authoritativePageId: null, authoritativePageType: null }),
  ]);
  const blog = pages[0];

  it("shows a deciding sentence once for all the facts it settles, marked facts last", () => {
    expect(corrections(blog.sentences[0]).map((c) => [c.title, c.facts.map((f) => f.propositionId)])).toEqual([
      ["Pro vs free", ["100gb", "1m"]],
      ["Credit based pricing plans", ["300min"]],
      [null, ["marked"]],
    ]);
  });

  it("names the kinds of page that settle the facts", () => {
    expect(authorityPhrase(blog)).toBe("your docs and pricing pages");
  });

  it("writes a brief someone can act on without opening the app", () => {
    const notes = fixNotes(blog);
    expect(notes.split("\n").slice(0, 4)).toEqual([
      'Please update "blog" (https://www.netlify.com/blog).',
      "",
      "This sentence is out of date:",
      `"${SENTENCE}"`,
    ]);
    expect(notes).toContain('- Wrong: claim 100gb\n- Wrong: claim 1m\n  Correct, per "Pro vs free" (https://www.netlify.com/pricing/pro-vs-free):\n  "Free includes 300 credits per month."');
    expect(notes).toContain("- Wrong: claim marked\n  Marked wrong in our fact check; no source quote.");
  });
});
