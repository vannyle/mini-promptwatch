import { describe, expect, it } from "vitest";
import { groupByPage, pagesAndFacts } from "@/lib/needs-update-groups";
import type { FlagRow } from "@/lib/queries";

const SENTENCE = "Generous monthly limits: Each month receives 100 GB bandwidth, 300 build minutes, …";
const flag = (p: Partial<FlagRow> & Pick<FlagRow, "flagId" | "pageId" | "quote" | "propositionId" | "mentions">): FlagRow => ({
  pageUrl: `https://www.netlify.com/${p.pageId}`,
  pageTitle: p.pageId,
  pageType: "blog",
  quoteId: `q-${p.quote.slice(0, 8)}`,
  authoritativeQuote: "Free includes 300 credits per month.",
  authoritativeUrl: "https://www.netlify.com/pricing/pro-vs-free",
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
